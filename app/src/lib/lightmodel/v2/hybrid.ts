// Routing of predictions between the Monte Carlo kernel and adding-doubling (multi-fidelity fit, plan steps 2-3).
//   'cell' (opt-in) exact deterministic rows: the 2D cell solver (cell2d.ts) for mixed walls, skins and roofs, with
//          adjoint gradients. Everything the cell and AD cannot do (windows, z-split cores) keeps 'gap' or 'tail'.
//   'mc'   (with the cell route on) what is left of 'gap': the plain kernel at every pass, no surrogate (a stage anchor
//          extrapolated to the LM's trial points was the cause of the E2 pilot's gap, see fit-methods-literature.md).
//   'ad'   exact 1D rows (a stack of parallel layers): adding-doubling alone, gradients by central differences.
//   'gap'  not 1D, no white core: AD_lo + gap + G (theta - theta_s), gap and G measured by Monte Carlo at theta_s.
//   'tail' not 1D with a white core: Monte Carlo whose path ends at the core (AD reflection operator), plus the value
//          offset (full MC - tail MC) at theta_s.
import type { RGB } from '../../color';
import { adIsExact, adTail, adValue, tailMaterial, type ADOptions } from './ad';
import { cellSolve, type CellOptions } from './cell2d';
import { chainToBase, NO_BLACK } from './materials';
import { cloneModelV2 } from './model';
import {
  buildKernelInput,
  DEPOSIT_MAX,
  FD_DEPOSIT,
  FD_STEP,
  FD_UPPER,
  lambertOf,
  usedMaterials,
  withLambert,
} from './predict';
import type {
  Backing,
  GeneralGrad,
  GradTally,
  KernelInput,
  KernelMaterials,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from './types';

export type Route = 'ad' | 'cell' | 'mc' | 'gap' | 'tail';

const DEFAULT_WHITE = [4];

/**
 * Cell settings of a fit pass (plan: progressive fidelity). Measured against the default settings on the plate rows of
 * prior draw 91 (`app/sims/cell_fast_probe.sim.ts`): FAST 168 ms against 486 ms per row-channel, worst difference 0.135 %;
 * COARSE 79 ms, worst 0.57 %. Early stages (fewer than COARSE_BELOW photons per row, where the Monte Carlo rows carry
 * 3-5 % noise) use COARSE, the last stage and the re-score FAST.
 */
export const CELL_FAST: CellOptions = {
  n: 6,
  nPhi: 10,
  coneNs: 4,
  conePh: 8,
  tauZ: 0.15,
  tau0: 0.2,
  hx: 0.2,
};
export const CELL_COARSE: CellOptions = {
  n: 6,
  nPhi: 6,
  coneNs: 3,
  conePh: 6,
  tauZ: 0.15,
  tau0: 0.2,
  hx: 0.2,
  tol: 1e-4,
};
export const COARSE_BELOW = 40000;
export const cellFidelity = (photons: number): CellOptions =>
  photons < COARSE_BELOW ? CELL_COARSE : CELL_FAST;

/** Options of the 'cell' route. */
export interface RouteOpts {
  /** Route what the cell solver can do to 'cell' (default false: the routes of the first multi-fidelity fit). */
  cell?: boolean;
  /**
   * Diagnostics (v2 fair test): send every mirror-interior row to adding-doubling, the mixed ones through the
   * homogenised laminate, as `FORCE_AD` of sims/likeForLikeLib.ts does (default false: mixed mirror walls have no exact solver).
   */
  forceAd?: boolean;
  /** With `cell`: roofs too (default false until the roof cell passes its Monte Carlo gate G3b; roofs then take the AD_lo + MC gap route). */
  cellRoofs?: boolean;
  /** Cell settings for every pass (default: `cellFidelity` of the request's photon count). */
  cellOptions?: CellOptions;
}

/** Whether a chain of backings is one the cell solver meshes: solids then escape, or a cavity with a far wall then escape. */
function cellBacking(b: Backing): boolean {
  let solids = 0;
  for (let guard = 0; guard < 32; guard++) {
    if (b.kind === 'escape') return true;
    if (b.kind === 'solid') {
      solids++;
      b = b.then;
    } else if (b.kind === 'cavity')
      return solids === 0 && b.then.kind === 'escape';
    else return false;
  }
  return false;
}

/**
 * Whether the cell solver solves this input (mirrors its `parse` checks): a face row without window or z-split core, g = 0
 * in every used material, a backing of solids or a cavity with far wall, and for roofs not both a cavity and a solid.
 * Solids need a homogeneous tail operator.
 */
export function cellSupports(inp: KernelInput, roofs = true): boolean {
  const geo = inp.geometry;
  if (geo.mode !== 'face' || geo.window || 'zSplit' in geo.backing)
    return false;
  if (geo.theta < 89.999 && !roofs) return false;
  const b = geo.backing as Backing;
  if (!cellBacking(b)) return false;
  const stacks = inp.farStack ? [inp.stack, inp.farStack] : [inp.stack];
  for (const k of usedMaterials(geo, stacks))
    if (inp.materials.g[k] !== 0) return false;
  let hasSolid = false;
  for (let x: Backing = b; x.kind === 'solid'; x = x.then) hasSolid = true;
  if (hasSolid && !adTail(inp, {})) return false;
  return true;
}

/** The route of a prediction (fixed per stage: depends on the geometry and the model's white role only). */
export function routeOf(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: ADOptions = {},
  ro: RouteOpts = {},
): Route {
  const inp = buildKernelInput(m, recipe, geom, 0, 1, 0).input;
  if (ro.forceAd && 'kind' in geom.backing && geom.backing.kind === 'mirror')
    return 'ad';
  if (adIsExact(inp)) return 'ad';
  if (ro.cell && cellSupports(inp, ro.cellRoofs ?? false)) return 'cell';
  if (ro.cell) return 'mc';
  const tm = tailMaterial(inp.geometry);
  if (tm >= 0 && (m.white ?? DEFAULT_WHITE).includes(tm) && adTail(inp, opts))
    return 'tail';
  return 'gap';
}

/** The AD prediction of one observation, per channel (what `predictObs` estimates, without noise). */
export function adPredict(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: ADOptions = {},
): { value: RGB; exact: boolean; notes: string[] } {
  const value: RGB = [0, 0, 0];
  let exact = true;
  const notes = new Set<string>();
  for (let ch = 0; ch < 3; ch++) {
    const r = adValue(buildKernelInput(m, recipe, geom, ch, 1, 0).input, opts);
    value[ch] = r.value;
    exact = exact && r.exact;
    for (const n of r.notes) notes.add(n);
  }
  return { value, exact, notes: [...notes] };
}

const withMat = (
  mat: KernelMaterials,
  a: 'mut' | 'alb' | 'g',
  k: number,
  v: number,
): KernelMaterials => {
  const out = {
    mut: Float64Array.from(mat.mut),
    alb: Float64Array.from(mat.alb),
    g: Float64Array.from(mat.g),
  };
  out[a][k] = v;
  return out;
};

/**
 * Model-level terms of a gradient (general terms, physical black): central differences of `f` on inputs rebuilt from a
 * perturbed model. Shared by the AD and the cell routes (the adjoint does not see these parameters).
 */
function modelTermsGrad(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  ch: number,
  f: (i: KernelInput) => number,
  gen: GeneralGrad | undefined,
  t: GradTally,
): void {
  // model-level terms: rebuild the input from a perturbed model
  const viaModel = (
    mod: (mm: ModelV2, p: number) => void,
    lo: number,
    hi: number,
    p0: number,
  ) => {
    const at = (p: number) => {
      const mm = cloneModelV2(m);
      mod(mm, p);
      return f(buildKernelInput(mm, recipe, geom, ch, 1, 0).input);
    };
    return hi > lo ? (at(hi) - at(lo)) / (hi - lo) : (void p0, 0);
  };
  if (gen?.rLayer) {
    const p0 = m.rLayer ?? 0;
    const h = 0.005;
    t.rLayer = viaModel(
      (mm, p) => (mm.rLayer = p),
      Math.max(0, p0 - h),
      p0 + h,
      p0,
    );
  }
  if (gen?.rLoop) {
    const p0 = m.rLoop ?? 0;
    const h = 0.005;
    t.rLoop = viaModel(
      (mm, p) => (mm.rLoop = p),
      Math.max(0, p0 - h),
      p0 + h,
      p0,
    );
  }
  if (gen?.deposit) {
    t.deposit = 0;
    for (const fi of gen.depositFilaments ?? []) t[`deposit:${fi}`] = 0;
    const dep0 = m.deposit;
    const depOf = (fil: number) =>
      typeof dep0 === 'number' ? dep0 : (dep0?.[fil] ?? 0);
    if (recipe.comps.length > 1) {
      const keys =
        gen.deposit === 'shared'
          ? [{ key: 'deposit', fil: -1 }]
          : (gen.depositFilaments ?? []).map((fi) => ({
              key: `deposit:${fi}`,
              fil: fi,
            }));
      for (const dk of keys) {
        const cur = dk.fil < 0 ? depOf(0) : depOf(dk.fil);
        t[dk.key] = viaModel(
          (mm, p) => {
            if (dk.fil < 0) mm.deposit = p;
            else {
              const arr = m.filaments.map((_, i) => depOf(i));
              arr[dk.fil] = p;
              mm.deposit = arr;
            }
          },
          Math.max(0, cur - FD_DEPOSIT),
          Math.min(DEPOSIT_MAX, cur + FD_DEPOSIT),
          cur,
        );
      }
    }
  }
  if (m.blackModel === 'physical' && recipe.comps.length > 1)
    for (const k of ['dK', 'dC', 'hW', 'hC'] as const) {
      const p0 = (m.black ?? NO_BLACK)[k];
      t[k] = viaModel(
        (mm, p) => (mm.black = { ...(m.black ?? NO_BLACK), [k]: p }),
        Math.max(0, p0 - FD_STEP[k]),
        Math.min(FD_UPPER[k], p0 + FD_STEP[k]),
        p0,
      );
    }
}

/**
 * AD value of every channel and, with `grad`, the derivatives in the key layout of `predictObs` (mut, alb, g per
 * filament chain-ruled through virtual materials, ri, rback, lambert, and the general and black terms), by central
 * differences of the deterministic solver at a fixed stack (the same semantics as the kernel's score gradients).
 */
export function adPredictGrad(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: {
    grad: boolean;
    general?: GeneralGrad;
    ad?: ADOptions;
    /** Diagnostics: leave out the derivatives a fit does not use (their keys are then 0); default: all computed. */
    skip?: { g?: boolean; ri?: boolean; lambert?: boolean };
  },
): { value: RGB; grad?: [GradTally, GradTally, GradTally] } {
  const ao = opts.ad ?? {};
  const value: RGB = [0, 0, 0];
  const grads: [GradTally, GradTally, GradTally] = [{}, {}, {}];
  const nb = m.filaments.length;
  for (let ch = 0; ch < 3; ch++) {
    const b = buildKernelInput(m, recipe, geom, ch, 1, 0);
    const inp = b.input;
    const f = (i: KernelInput) => adValue(i, ao).value;
    value[ch] = f(inp);
    if (!opts.grad) continue;
    const mats = inp.materials;
    const nm = mats.mut.length;
    const dMut = new Float64Array(nm);
    const dAlb = new Float64Array(nm);
    const dG = new Float64Array(nm);
    const stacks = inp.farStack ? [inp.stack, inp.farStack] : [inp.stack];
    for (const k of usedMaterials(geom, stacks)) {
      const hm = 1e-3 * Math.max(mats.mut[k], 1e-3);
      dMut[k] =
        (f({ ...inp, materials: withMat(mats, 'mut', k, mats.mut[k] + hm) }) -
          f({
            ...inp,
            materials: withMat(mats, 'mut', k, Math.max(0, mats.mut[k] - hm)),
          })) /
        (mats.mut[k] + hm - Math.max(0, mats.mut[k] - hm));
      const a = mats.alb[k];
      const ha = Math.max(Math.min(1e-3, (1 - a) / 2, a / 2), 1e-7);
      dAlb[k] =
        (f({ ...inp, materials: withMat(mats, 'alb', k, a + ha) }) -
          f({ ...inp, materials: withMat(mats, 'alb', k, a - ha) })) /
        (2 * ha);
      const hg = 0.01;
      dG[k] = opts.skip?.g
        ? 0
        : (f({ ...inp, materials: withMat(mats, 'g', k, mats.g[k] + hg) }) -
            f({ ...inp, materials: withMat(mats, 'g', k, mats.g[k] - hg) })) /
          (2 * hg);
    }
    const base = {
      mut: Float64Array.from(m.filaments, (x) => x.mut[ch]),
      alb: Float64Array.from(m.filaments, (x) => x.alb[ch]),
      g: Float64Array.from(m.filaments, (x) => x.g ?? 0),
    };
    const gr = chainToBase({ dMut, dAlb, dG }, b.derived, base, nb, mats);
    const t = grads[ch];
    for (let k = 0; k < nb; k++) {
      t[`mut:${k}`] = gr.dMut[k];
      t[`alb:${k}`] = gr.dAlb[k];
      t[`g:${k}`] = gr.dG[k];
    }
    const hr = Math.min(1e-3, m.ri / 2, (1 - m.ri) / 2);
    t.ri = opts.skip?.ri
      ? 0
      : (f({ ...inp, ri: m.ri + hr }) - f({ ...inp, ri: m.ri - hr })) /
        (2 * hr);
    if (m.interior.kind === 'mirror') {
      const rb = m.interior.rback;
      const h = Math.min(1e-3, rb / 2, (1 - rb) / 2);
      t.rback =
        (f({ ...inp, rback: rb + h }) - f({ ...inp, rback: rb - h })) / (2 * h);
    }
    const r0 = opts.skip?.lambert ? undefined : lambertOf(geom);
    if (r0 !== undefined) {
      const h = Math.min(1e-3, r0 / 2, (1 - r0) / 2);
      t.lambert =
        (f({ ...inp, geometry: withLambert(geom, r0 + h) }) -
          f({ ...inp, geometry: withLambert(geom, r0 - h) })) /
        (2 * h);
    } else t.lambert = 0;
    modelTermsGrad(m, recipe, geom, ch, f, opts.general, t);
  }
  return { value, grad: opts.grad ? grads : undefined };
}

/**
 * The cell solver's value of every channel and, with `grad`, the derivatives in the key layout of `predictObs`: mut, alb
 * per filament by the adjoint (chain-ruled through the virtual materials), ri by the adjoint, g, lambert and rback zero
 * (the cell has none of them), the general and black terms by central differences of the cell value.
 */
export function cellPredictGrad(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: { grad: boolean; general?: GeneralGrad; cell?: CellOptions },
): { value: RGB; grad?: [GradTally, GradTally, GradTally] } {
  const co = opts.cell ?? {};
  const value: RGB = [0, 0, 0];
  const grads: [GradTally, GradTally, GradTally] = [{}, {}, {}];
  const nb = m.filaments.length;
  for (let ch = 0; ch < 3; ch++) {
    const b = buildKernelInput(m, recipe, geom, ch, 1, 0);
    const inp = b.input;
    const r = cellSolve(inp, { ...co, grad: opts.grad });
    value[ch] = r.value;
    if (!opts.grad) continue;
    const nm = inp.materials.mut.length;
    const base = {
      mut: Float64Array.from(m.filaments, (x) => x.mut[ch]),
      alb: Float64Array.from(m.filaments, (x) => x.alb[ch]),
      g: Float64Array.from(m.filaments, (x) => x.g ?? 0),
    };
    const gr = chainToBase(
      {
        dMut: r.dMut ?? new Float64Array(nm),
        dAlb: r.dAlb ?? new Float64Array(nm),
        dG: new Float64Array(nm),
      },
      b.derived,
      base,
      nb,
      inp.materials,
    );
    const t = grads[ch];
    for (let k = 0; k < nb; k++) {
      t[`mut:${k}`] = gr.dMut[k];
      t[`alb:${k}`] = gr.dAlb[k];
      t[`g:${k}`] = 0;
    }
    t.ri = r.dRi ?? 0;
    if (m.interior.kind === 'mirror') t.rback = 0;
    t.lambert = 0;
    modelTermsGrad(
      m,
      recipe,
      geom,
      ch,
      (i) => cellSolve(i, co).value,
      opts.general,
      t,
    );
  }
  return { value, grad: opts.grad ? grads : undefined };
}

/** Value of a gradient key in a model (and geometry) for one channel: what the gap's linear term multiplies. */
export function naturalValue(
  m: ModelV2,
  geom: ObsGeometry,
  key: string,
  ch: number,
): number {
  const [kind, idx] = key.split(':');
  const f = idx === undefined ? -1 : Number(idx);
  switch (kind) {
    case 'mut':
      return m.filaments[f].mut[ch];
    case 'alb':
      return m.filaments[f].alb[ch];
    case 'g':
      return m.filaments[f].g ?? 0;
    case 'ri':
      return m.ri;
    case 'rback':
      return m.interior.kind === 'mirror' ? m.interior.rback : 0;
    case 'lambert':
      return lambertOf(geom) ?? 0;
    case 'deposit': {
      const d = m.deposit;
      return f < 0
        ? typeof d === 'number'
          ? d
          : 0
        : typeof d === 'number'
          ? d
          : (d?.[f] ?? 0);
    }
    case 'rLayer':
      return m.rLayer ?? 0;
    case 'rLoop':
      return m.rLoop ?? 0;
    default:
      return (m.black ?? NO_BLACK)[key as keyof typeof NO_BLACK] ?? 0;
  }
}
