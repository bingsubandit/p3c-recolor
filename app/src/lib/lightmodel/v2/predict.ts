// Prediction API of the v2 model (WS4): kernel inputs from a ModelV2, a recipe and an ObsGeometry, and the
// predictions used by the fit, the bake and the tests.
import type { RGB } from '../../color';
import { bakeGeometry, farRecipe } from './backing';
import { chainToBase, composeMaterials, NO_BLACK } from './materials';
import { adTail, tailMaterial } from './ad';
import { runKernel } from './kernel';
import { cloneModelV2 } from './model';
import type {
  GradTally,
  KernelGradFlags,
  KernelInput,
  KernelOutput,
  KernelMaterials,
  KernelStack,
  DerivedMap,
  GeneralGrad,
  ModelV2,
  ObsGeometry,
  Prediction,
  PrintGeometry,
  RecipeRef,
} from './types';

/**
 * Woodcock majorant = max(MAJORANT_FLOOR, MAJORANT_MARGIN x the largest mu_t among the materials a prediction
 * actually uses). A majorant far above the media's mu_t only adds null collisions (a C-rich wall in red, mu_t
 * about 2-6/mm, under the former global 60/mm floor spent up to 29 of 30 steps on them); the margin keeps a
 * rejection probability of at least 20 % for every material, which the likelihood-ratio mu_t gradient needs.
 * The floor is a workaround, not physics: it keeps depth x majorant >= 25 on 1.26 mm walls, because the kernel's
 * Lambert return (an extra collision) and thin-slab mirror fold have O(mu_t / mumax) defects
 * (lightmodel/verify/knownIssues.test.ts) that a majorant close to a thin, weak medium's mu_t would expose. Once
 * those are fixed the floor can drop to the margin rule alone.
 */
const MAJORANT_MARGIN = 1.25;
const MAJORANT_FLOOR = 20;
/**
 * BRANCH claude/cpu-majorant (not adopted): 'always' is the shipped rule (floor on every prediction); 'mirror' keeps the
 * floor only where a mirror exists (a mirror interior or a mirror backing: the thin-slab fold defect) and uses the margin
 * rule alone elsewhere. Same expectation, different random numbers (fewer null collisions).
 */
export const majorantConfig: {
  floor: 'always' | 'mirror' | 'mirrorLambert';
} = {
  floor: 'mirror',
};

/** True when a mirror reflects somewhere in the prediction (interior or any backing of the geometry). */
function hasMirror(m: ModelV2, geom: ObsGeometry): boolean {
  if (m.interior.kind === 'mirror') return true;
  const lambert = majorantConfig.floor === 'mirrorLambert';
  let found = false;
  const walk = (x: unknown): void => {
    if (!x || typeof x !== 'object' || found) return;
    const o = x as Record<string, unknown>;
    if (o.kind === 'mirror' || (lambert && o.kind === 'lambert')) found = true;
    else for (const k of Object.keys(o)) walk(o[k]);
  };
  walk(geom.backing);
  walk(geom.window);
  return found;
}
/** Anchored majorant = ANCHOR_ROOM x the anchor's largest mu_t: room for a +/- 40 % step of the true mu_t. */
const ANCHOR_ROOM = 1.6;

/** Kernel material indices a prediction can reach: its stacks and every solid of its backing chains. */
export function usedMaterials(
  geom: ObsGeometry,
  stacks: readonly KernelStack[],
): Set<number> {
  const out = new Set<number>();
  for (const st of stacks) for (const m of st.mat) out.add(m);
  const walk = (b: unknown): void => {
    if (!b || typeof b !== 'object') return;
    const o = b as Record<string, unknown>;
    if ('zSplit' in o) {
      walk(o.below);
      walk(o.above);
      return;
    }
    if (o.kind === 'solid') out.add(o.material as number);
    walk(o.then);
  };
  walk(geom.backing);
  if (geom.window && 'xEdge' in geom.window) {
    walk(geom.window.left);
    walk(geom.window.right);
  }
  return out;
}
/** Finite-difference half steps of the stack-geometry terms (common random numbers, fixed majorant). */
export const FD_STEP: Record<keyof typeof NO_BLACK, number> = {
  dK: 0.0007,
  dC: 0.0007,
  hW: 0.04,
  hC: 0.04,
};
export const FD_UPPER: Record<keyof typeof NO_BLACK, number> = {
  dK: Infinity,
  dC: Infinity,
  hW: 1,
  hC: 1,
};

/** Central-difference half step of the deposit (mm); bounded by [0, DEPOSIT_MAX] like the fit. */
export const FD_DEPOSIT = 0.002;
export const DEPOSIT_MAX = 0.05;

/** Reflectance of the first lambert backing of a geometry (paper, bed), or undefined. */
export function lambertOf(g: ObsGeometry): number | undefined {
  let r: number | undefined;
  const walk = (x: unknown): void => {
    if (!x || typeof x !== 'object' || r !== undefined) return;
    const o = x as Record<string, unknown>;
    if (o.kind === 'lambert') {
      r = o.r as number;
      return;
    }
    for (const k of Object.keys(o)) walk(o[k]);
  };
  walk(g.backing);
  if (r === undefined && g.window && 'xEdge' in g.window) {
    walk(g.window.left);
    walk(g.window.right);
  }
  return r;
}

/** A copy of a geometry with every lambert backing set to r. */
export function withLambert(g: ObsGeometry, r: number): ObsGeometry {
  const walk = (x: unknown): unknown => {
    if (!x || typeof x !== 'object') return x;
    if (Array.isArray(x)) return x.map(walk);
    const o = x as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(o)) out[k] = walk(o[k]);
    if (o.kind === 'lambert') out.r = r;
    return out;
  };
  return walk(g) as ObsGeometry;
}

export interface BuiltInput {
  input: KernelInput;
  derived: DerivedMap;
  nBase: number;
}

/** Kernel input of one channel (finite differences pass the base run's majorant to stay CRN). */
export function buildKernelInput(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  ch: number,
  photons: number,
  seed: number,
  grad?: KernelGradFlags,
  anchor?: ModelV2,
): BuiltInput {
  const far = farRecipe(geom);
  const c = composeMaterials(m, far ? [recipe, far] : [recipe], ch, geom.layer);
  let mumax =
    majorantConfig.floor === 'always' || hasMirror(m, geom)
      ? MAJORANT_FLOOR
      : 0;
  // anchored: the majorant follows the anchor (fixed through a stage) with room for the true mu_t to move by
  // ANCHOR_ROOM; only a true mu_t beyond that lifts it
  const c0 = anchor
    ? composeMaterials(anchor, far ? [recipe, far] : [recipe], ch, geom.layer)
    : undefined;
  for (const k of usedMaterials(geom, c.stacks)) {
    if (c0) {
      mumax = Math.max(
        mumax,
        ANCHOR_ROOM * c0.materials.mut[k],
        MAJORANT_MARGIN * c.materials.mut[k],
      );
    } else mumax = Math.max(mumax, MAJORANT_MARGIN * c.materials.mut[k]);
  }
  const input: KernelInput = {
    geometry: geom,
    stack: c.stacks[0],
    ...(far ? { farStack: c.stacks[1] } : {}),
    materials: c.materials,
    ri: m.ri,
    photons,
    seed: seed + ch,
    mumax,
    // the fit's paper parameter needs a smooth, pathwise reflectance derivative
    lambertWeight: true,
    ...(m.interior.kind === 'mirror' ? { rback: m.interior.rback } : {}),
    ...(m.rLayer || m.rLoop
      ? {
          interfaces: {
            rLayer: m.rLayer ?? 0,
            rLoop: m.rLoop ?? 0,
            ...(m.loopWidth !== undefined ? { loopWidth: m.loopWidth } : {}),
          },
        }
      : {}),
    ...(c0 && anchor
      ? {
          anchor: {
            mut: Float64Array.from(c0.materials.mut, (v) => Math.max(v, 1e-3)),
            ri: anchor.ri,
            rLayer: anchor.rLayer ?? 0,
            rLoop: anchor.rLoop ?? 0,
          },
        }
      : {}),
    ...(grad ? { grad } : {}),
  };
  return { input, derived: c.derived, nBase: m.filaments.length };
}

function baseArrays(m: ModelV2, ch: number): KernelMaterials {
  return {
    mut: Float64Array.from(m.filaments, (f) => f.mut[ch]),
    alb: Float64Array.from(m.filaments, (f) => f.alb[ch]),
    g: Float64Array.from(m.filaments, (f) => f.g ?? 0),
  };
}

export interface PredictObsOptions {
  photons: number;
  seed: number;
  grad?: boolean;
  /** Extra gradients of the general terms (deposit, rLayer, rLoop); absent leaves the run unchanged. */
  general?: GeneralGrad;
  /** Anchored importance sampling around this model (the fit); absent is the legacy path. */
  anchor?: ModelV2;
  /**
   * Homogeneous-tail kernel (multi-fidelity fit): the photon path ends at the first solid core, whose reflection
   * operator comes from adding-doubling; the gradient adds central differences (common random numbers) of the
   * tail's own parameters. Rows without such a tail run as usual.
   */
  tail?: boolean;
}
/**
 * Prediction of one observation geometry, per channel (seed + channel). With `grad`, also the derivatives of
 * every channel's value, w.r.t. the natural parameters 'mut:<f>', 'alb:<f>', 'g:<f>', 'ri', 'rback' (mirror
 * interior only), 'lambert' (the reflectance of the paper, every lambert backing) from the same Monte Carlo run (chain-ruled through virtual materials), and 'dK', 'dC', 'hW',
 * 'hC' (physical black model only) by central finite differences with common random numbers.
 */
export function* predictObsGen(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: PredictObsOptions,
): Generator<KernelInput, Prediction, KernelOutput> {
  const value: RGB = [0, 0, 0];
  const variance: RGB = [0, 0, 0];
  let steps = 0;
  let ess = 1;
  const grads: [GradTally, GradTally, GradTally] = [{}, {}, {}];
  const flags: KernelGradFlags | undefined = opts.grad
    ? {
        mut: true,
        alb: true,
        g: true,
        ri: true,
        rback: m.interior.kind === 'mirror',
        lambert: true,
        ...(opts.general?.rLayer ? { rLayer: true } : {}),
        ...(opts.general?.rLoop ? { rLoop: true } : {}),
      }
    : undefined;
  // deposit terms by central differences (CRN, fixed majorant); only a multi-component recipe is affected
  const depKeys: { key: string; fil: number }[] =
    opts.grad && opts.general?.deposit && recipe.comps.length > 1
      ? opts.general.deposit === 'shared'
        ? [{ key: 'deposit', fil: -1 }]
        : (opts.general.depositFilaments ?? []).map((f) => ({
            key: `deposit:${f}`,
            fil: f,
          }))
      : [];
  const fdKeys: (keyof typeof NO_BLACK)[] =
    opts.grad && m.blackModel === 'physical' && recipe.comps.length > 1
      ? ['dK', 'dC', 'hW', 'hC']
      : [];
  for (let ch = 0; ch < 3; ch++) {
    const b = buildKernelInput(
      m,
      recipe,
      geom,
      ch,
      opts.photons,
      opts.seed,
      flags,
      opts.anchor,
    );
    if (opts.tail) b.input.tail = adTail(b.input);
    const out: KernelOutput = yield b.input;
    value[ch] = out.value;
    if (out.ess !== undefined) ess = Math.min(ess, out.ess);
    variance[ch] = out.variance ?? 0;
    steps += out.steps;
    if (!opts.grad) continue;
    const base = baseArrays(m, ch);
    const nb = b.nBase;
    const gr = chainToBase(
      {
        dMut: out.dMut ?? new Float64Array(0),
        dAlb: out.dAlb ?? new Float64Array(0),
        dG: out.dG ?? new Float64Array(0),
      },
      b.derived,
      base,
      nb,
      b.input.materials,
    );
    const t = grads[ch];
    for (let f = 0; f < nb; f++) {
      t[`mut:${f}`] = gr.dMut[f];
      t[`alb:${f}`] = gr.dAlb[f];
      t[`g:${f}`] = gr.dG[f];
    }
    if (b.input.tail) {
      // parameters of the tail itself: central differences with common random numbers (the kernel does not see through it)
      const tm = tailMaterial(geom);
      const base0 = b.input;
      function* at(
        mat: KernelMaterials,
        geo: ObsGeometry,
      ): Generator<KernelInput, number, KernelOutput> {
        const i2: KernelInput = { ...base0, materials: mat, geometry: geo };
        i2.tail = adTail(i2);
        const o2: KernelOutput = yield i2;
        steps += o2.steps;
        return o2.value;
      }
      const mats = base0.materials;
      const cp = (): KernelMaterials => ({
        mut: Float64Array.from(mats.mut),
        alb: Float64Array.from(mats.alb),
        g: Float64Array.from(mats.g),
      });
      if (tm >= 0 && tm < nb) {
        function* step(
          a: 'mut' | 'alb' | 'g',
          h: number,
        ): Generator<KernelInput, number, KernelOutput> {
          const hi = cp();
          const lo = cp();
          hi[a][tm] += h;
          lo[a][tm] -= h;
          return ((yield* at(hi, geom)) - (yield* at(lo, geom))) / (2 * h);
        }
        t[`mut:${tm}`] += yield* step('mut', 0.01 * mats.mut[tm]);
        t[`alb:${tm}`] += yield* step(
          'alb',
          Math.min(0.005, (1 - mats.alb[tm]) / 2),
        );
        t[`g:${tm}`] += yield* step('g', 0.01);
      }
      const r0 = lambertOf(geom);
      if (r0 !== undefined) {
        const h = Math.min(0.01, (1 - r0) / 2, r0 / 2);
        t.lambert +=
          ((yield* at(mats, withLambert(geom, r0 + h))) -
            (yield* at(mats, withLambert(geom, r0 - h)))) /
          (2 * h);
      }
    }
    t.ri = out.dRi ?? 0;
    if (flags?.rback) t.rback = out.dRback ?? 0;
    t.lambert = out.dLambert ?? 0;
    if (opts.general?.rLayer) t.rLayer = out.dRLayer ?? 0;
    if (opts.general?.rLoop) t.rLoop = out.dRLoop ?? 0;
    if (opts.general?.deposit) {
      t.deposit = 0;
      for (const f of opts.general.depositFilaments ?? [])
        t[`deposit:${f}`] = 0;
    }
    for (const dk of depKeys) {
      const dep0 = m.deposit;
      const cur =
        dk.fil < 0
          ? typeof dep0 === 'number'
            ? dep0
            : 0
          : typeof dep0 === 'number'
            ? dep0
            : (dep0?.[dk.fil] ?? 0);
      const lo = Math.max(0, cur - FD_DEPOSIT);
      const hi = Math.min(DEPOSIT_MAX, cur + FD_DEPOSIT);
      function* at(p: number): Generator<KernelInput, number, KernelOutput> {
        const mm = cloneModelV2(m);
        if (dk.fil < 0) mm.deposit = p;
        else {
          const arr = m.filaments.map((_, i) =>
            typeof dep0 === 'number' ? dep0 : (dep0?.[i] ?? 0),
          );
          arr[dk.fil] = p;
          mm.deposit = arr;
        }
        const bi = buildKernelInput(
          mm,
          recipe,
          geom,
          ch,
          opts.photons,
          opts.seed,
          undefined,
          opts.anchor,
        ).input;
        if (opts.tail) bi.tail = adTail(bi);
        const o: KernelOutput = yield { ...bi, mumax: b.input.mumax };
        steps += o.steps;
        return o.value;
      }
      t[dk.key] = hi > lo ? ((yield* at(hi)) - (yield* at(lo))) / (hi - lo) : 0;
    }
    for (const k of fdKeys) {
      const p0 = (m.black ?? NO_BLACK)[k];
      const lo = Math.max(0, p0 - FD_STEP[k]);
      const hi = Math.min(FD_UPPER[k], p0 + FD_STEP[k]);
      function* at(p: number): Generator<KernelInput, number, KernelOutput> {
        const mm = cloneModelV2(m);
        mm.black = { ...(m.black ?? NO_BLACK), [k]: p };
        // same majorant as the base run, so the difference stays CRN
        const bi = buildKernelInput(
          mm,
          recipe,
          geom,
          ch,
          opts.photons,
          opts.seed,
          undefined,
          opts.anchor,
        ).input;
        if (opts.tail) bi.tail = adTail(bi);
        const o: KernelOutput = yield { ...bi, mumax: b.input.mumax };
        steps += o.steps;
        return o.value;
      }
      t[k] = hi > lo ? ((yield* at(hi)) - (yield* at(lo))) / (hi - lo) : 0;
    }
  }
  return {
    value,
    variance,
    steps,
    ...(opts.anchor ? { ess } : {}),
    ...(opts.grad ? { grad: grads } : {}),
  };
}

/** One observation on the CPU (WebAssembly) kernel, run by run. */
export function predictObs(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: PredictObsOptions,
): Prediction {
  const g = predictObsGen(m, recipe, geom, opts);
  let st = g.next();
  while (!st.done) st = g.next(runKernel(st.value));
  return st.value;
}

/**
 * Bake entry point: linear RGB of a recipe at a wall angle (degrees to horizontal) or on a flat top. The
 * geometry comes from the model's defaults, or from `print` (wall loops, shells, infill, layer).
 */
export function predictRecipe(
  m: ModelV2,
  comps: number[],
  ratios: number[],
  angle: number | 'top',
  photons: number,
  seed = 7,
  print?: PrintGeometry,
): RGB {
  const recipe: RecipeRef = { comps, ratios };
  return predictObs(m, recipe, bakeGeometry(m, recipe, angle, print), {
    photons,
    seed,
  }).value;
}
