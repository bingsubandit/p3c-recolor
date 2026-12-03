// Prediction API of the v2 model (WS4): kernel inputs from a ModelV2, a recipe and an ObsGeometry, and the
// predictions used by the fit, the bake and the tests.
import type { RGB } from '../../color';
import { bakeGeometry, farRecipe } from './backing';
import { chainToBase, composeMaterials, NO_BLACK } from './materials';
import { runKernel } from './kernel';
import { cloneModelV2 } from './model';
import type {
  GradTally,
  KernelGradFlags,
  KernelInput,
  KernelMaterials,
  DerivedMap,
  ModelV2,
  ObsGeometry,
  Prediction,
  PrintGeometry,
  RecipeRef,
} from './types';

const MUMAX_FLOOR = 60;
/** Finite-difference half steps of the stack-geometry terms (common random numbers, fixed majorant). */
const FD_STEP: Record<keyof typeof NO_BLACK, number> = {
  dK: 0.0007,
  dC: 0.0007,
  hW: 0.04,
  hC: 0.04,
};
const FD_UPPER: Record<keyof typeof NO_BLACK, number> = {
  dK: Infinity,
  dC: Infinity,
  hW: 1,
  hC: 1,
};

export interface BuiltInput {
  input: KernelInput;
  derived: DerivedMap;
  nBase: number;
}

/** Kernel input of one channel. The majorant is fixed over the base optics so finite differences stay CRN. */
export function buildKernelInput(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  ch: number,
  photons: number,
  seed: number,
  grad?: KernelGradFlags,
): BuiltInput {
  const far = farRecipe(geom);
  const c = composeMaterials(m, far ? [recipe, far] : [recipe], ch, geom.layer);
  let mumax = MUMAX_FLOOR;
  for (const f of m.filaments) mumax = Math.max(mumax, f.mut[ch]);
  const input: KernelInput = {
    geometry: geom,
    stack: c.stacks[0],
    ...(far ? { farStack: c.stacks[1] } : {}),
    materials: c.materials,
    ri: m.ri,
    photons,
    seed: seed + ch,
    mumax,
    ...(m.interior.kind === 'mirror' ? { rback: m.interior.rback } : {}),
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

/**
 * Prediction of one observation geometry, per channel (seed + channel). With `grad`, also the derivatives of
 * every channel's value, w.r.t. the natural parameters 'mut:<f>', 'alb:<f>', 'g:<f>', 'ri', 'rback' (mirror
 * interior only) from the same Monte Carlo run (chain-ruled through virtual materials), and 'dK', 'dC', 'hW',
 * 'hC' (physical black model only) by central finite differences with common random numbers.
 */
export function predictObs(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: { photons: number; seed: number; grad?: boolean },
): Prediction {
  const value: RGB = [0, 0, 0];
  let steps = 0;
  const grads: [GradTally, GradTally, GradTally] = [{}, {}, {}];
  const flags: KernelGradFlags | undefined = opts.grad
    ? {
        mut: true,
        alb: true,
        g: true,
        ri: true,
        rback: m.interior.kind === 'mirror',
      }
    : undefined;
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
    );
    const out = runKernel(b.input);
    value[ch] = out.value;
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
    t.ri = out.dRi ?? 0;
    if (flags?.rback) t.rback = out.dRback ?? 0;
    for (const k of fdKeys) {
      const p0 = (m.black ?? NO_BLACK)[k];
      const lo = Math.max(0, p0 - FD_STEP[k]);
      const hi = Math.min(FD_UPPER[k], p0 + FD_STEP[k]);
      const at = (p: number) => {
        const mm = cloneModelV2(m);
        mm.black = { ...(m.black ?? NO_BLACK), [k]: p };
        const o = runKernel(
          buildKernelInput(mm, recipe, geom, ch, opts.photons, opts.seed).input,
        );
        steps += o.steps;
        return o.value;
      };
      t[k] = hi > lo ? (at(hi) - at(lo)) / (hi - lo) : 0;
    }
  }
  return { value, steps, ...(opts.grad ? { grad: grads } : {}) };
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
