// Routing of predictions between the Monte Carlo kernel and adding-doubling (multi-fidelity fit, plan steps 2-3).
//   'ad'   exact 1D rows (a stack of parallel layers): adding-doubling alone, gradients by central differences.
//   'gap'  not 1D, no white core: AD_lo + gap + G (theta - theta_s), gap and G measured by Monte Carlo at theta_s.
//   'tail' not 1D with a white core: Monte Carlo whose path ends at the core (AD reflection operator), plus the value
//          offset (full MC - tail MC) at theta_s.
import type { RGB } from '../../color';
import { adIsExact, adTail, adValue, tailMaterial, type ADOptions } from './ad';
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
  GeneralGrad,
  GradTally,
  KernelInput,
  KernelMaterials,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from './types';

export type Route = 'ad' | 'gap' | 'tail';

const DEFAULT_WHITE = [4];

/** The route of a prediction (fixed per stage: depends on the geometry and the model's white role only). */
export function routeOf(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: ADOptions = {},
): Route {
  const inp = buildKernelInput(m, recipe, geom, 0, 1, 0).input;
  if (adIsExact(inp)) return 'ad';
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
 * AD value of every channel and, with `grad`, the derivatives in the key layout of `predictObs` (mut, alb, g per
 * filament chain-ruled through virtual materials, ri, rback, lambert, and the general and black terms), by central
 * differences of the deterministic solver at a fixed stack (the same semantics as the kernel's score gradients).
 */
export function adPredictGrad(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  opts: { grad: boolean; general?: GeneralGrad; ad?: ADOptions },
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
      dG[k] =
        (f({ ...inp, materials: withMat(mats, 'g', k, mats.g[k] + hg) }) -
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
    t.ri =
      (f({ ...inp, ri: m.ri + hr }) - f({ ...inp, ri: m.ri - hr })) / (2 * hr);
    if (m.interior.kind === 'mirror') {
      const rb = m.interior.rback;
      const h = Math.min(1e-3, rb / 2, (1 - rb) / 2);
      t.rback =
        (f({ ...inp, rback: rb + h }) - f({ ...inp, rback: rb - h })) / (2 * h);
    }
    const r0 = lambertOf(geom);
    if (r0 !== undefined) {
      const h = Math.min(1e-3, r0 / 2, (1 - r0) / 2);
      t.lambert =
        (f({ ...inp, geometry: withLambert(geom, r0 + h) }) -
          f({ ...inp, geometry: withLambert(geom, r0 - h) })) /
        (2 * h);
    } else t.lambert = 0;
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
    const gen = opts.general;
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
