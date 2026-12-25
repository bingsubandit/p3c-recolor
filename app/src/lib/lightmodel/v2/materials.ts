// Materials of a recipe for the kernel: sub-layer stacks, the two black models and virtual materials.
//
// Materials table (per channel): indices 0..F-1 are the model's filaments; further indices are virtual
// (dispersed) materials. The kernel sees only this table plus a bottom-to-top stack of material ids.
//
//  - blackModel 'patch': ratios from effectiveRatios below, applied only to dark filaments that are
//    opaque (opacity.ts). With g = 0 the stack is the v1 stack().
//  - blackModel 'physical': port of mdl.py::materials. A dose adds dK/P to the dark filament and dC/P to a
//    colour minority (below 50 %, not white); then a fraction h (hW if every partner is white, else hC) of
//    the dark film is dispersed into the partner sub-layers as virtual materials: absorption and scattering
//    coefficients mixed by volume fraction phi, g weighted by scattering. The recipe is not re-normalised for
//    volume: the layer thickness is fixed, as in mdl.py (the joint fit was validated with exactly this
//    bookkeeping), so the dark volume is conserved only to first order in h.
import { isOpaque } from './opacity';
import type {
  BlackParams,
  DerivedMap,
  KernelMaterials,
  KernelStack,
  ModelV2,
  RecipeRef,
} from './types';

const DEFAULT_DARK = [3];
const DEFAULT_WHITE = [4];
export const NO_BLACK: BlackParams = { dK: 0, dC: 0, hW: 0, hC: 0 };

/** Dark filaments the patch applies to: the model's dark role, restricted to opaque filaments. */
export function patchDark(m: ModelV2): number[] {
  return (m.dark ?? DEFAULT_DARK).filter(
    (f) => f < m.filaments.length && isOpaque(m, f),
  );
}

/**
 * General per-visit deposit (opt-in via ModelV2.deposit): every component of a multi-component recipe gets d extra
 * thickness, then the stack is renormalised to the layer height: r_i' = (r_i P + d_i) / (P + sum_j d_j). The same d
 * for every component (or a per-filament array), no roles, no colour or ratio conditions. Single-filament recipes
 * and d = 0 are returned unchanged (same array, bit for bit).
 */
export function depositRatios(
  m: ModelV2,
  comps: readonly number[],
  r: number[],
  layer: number,
): number[] {
  const dep = m.deposit;
  if (dep === undefined || comps.length < 2) return r;
  const d = comps.map((c) => (typeof dep === 'number' ? dep : (dep[c] ?? 0)));
  if (d.every((x) => x === 0)) return r;
  const tot = layer + d.reduce((a, x) => a + x, 0);
  return r.map((x, i) => (x * layer + d[i]) / tot);
}

export interface Composed {
  /** one stack per requested recipe, all indexing the shared materials table */
  stacks: KernelStack[];
  materials: KernelMaterials;
  derived: DerivedMap;
}

/**
 * Stacks for several recipes sharing one materials table (the near wall and its far wall / infill recipe
 * must share material ids so the kernel can resolve them).
 */
export function composeMaterials(
  m: ModelV2,
  recipes: readonly RecipeRef[],
  ch: number,
  layer: number,
): Composed {
  const mut: number[] = m.filaments.map((f) => f.mut[ch]);
  const alb: number[] = m.filaments.map((f) => f.alb[ch]);
  const gg: number[] = m.filaments.map((f) => f.g ?? 0);
  const derived: DerivedMap = {};
  const stacks: KernelStack[] = [];
  const dark = m.blackModel === 'physical' ? (m.dark ?? DEFAULT_DARK) : [];
  const white = m.white ?? DEFAULT_WHITE;
  const patchSet = m.blackModel === 'patch' ? patchDark(m) : [];

  for (const recipe of recipes) {
    const comps = recipe.comps;
    let r = [...recipe.ratios];
    let matOf: number[] = [...comps];
    if (m.blackModel === 'patch') {
      if (patchSet.length > 0) r = effectiveRatios(comps, r, patchSet, white);
    } else if (comps.length > 1) {
      const b = m.black ?? NO_BLACK;
      const add = comps.map((c, i) =>
        dark.includes(c)
          ? b.dK / layer
          : !white.includes(c) && r[i] < 0.5
            ? b.dC / layer
            : 0,
      );
      if (add.some((a) => a > 0)) {
        r = r.map((x, i) => x + add[i]);
        const s = r.reduce((a, x) => a + x, 0);
        r = r.map((x) => x / s);
      }
      const iK = comps.findIndex((c) => dark.includes(c));
      if (iK >= 0) {
        const kc = comps[iK];
        const rK = r[iK];
        const partnersWhite = comps.every(
          (c, i) => i === iK || white.includes(c),
        );
        const h = Math.min(1, Math.max(0, partnersWhite ? b.hW : b.hC));
        if (h > 0 && rK < 1) {
          const film = (1 - h) * rK;
          const phi = (h * rK) / (1 - film);
          const muaK = m.filaments[kc].mut[ch] * (1 - m.filaments[kc].alb[ch]);
          const musK = m.filaments[kc].mut[ch] * m.filaments[kc].alb[ch];
          const gK = m.filaments[kc].g ?? 0;
          matOf = comps.map((c, i) => {
            if (i === iK) return kc;
            const fc = m.filaments[c];
            const mua = fc.mut[ch] * (1 - fc.alb[ch]) * (1 - phi) + phi * muaK;
            const musC = fc.mut[ch] * fc.alb[ch] * (1 - phi);
            const mus = musC + phi * musK;
            const id = mut.length;
            mut.push(mua + mus);
            alb.push(mus / (mua + mus));
            gg.push(mus > 0 ? (musC * (fc.g ?? 0) + phi * musK * gK) / mus : 0);
            derived[id] = [
              { base: c, weight: 1 - phi },
              { base: kc, weight: phi },
            ];
            return id;
          });
          r = r.map((x, i) => (i === iK ? film : x));
          const s = r.reduce((a, x) => a + x, 0);
          r = r.map((x) => x / s);
        }
      }
    }
    r = depositRatios(m, comps, r, layer);
    // v1 stack(): ascending slot at the bottom, zend = cumulative ratio * layer
    // the kernel reads the last sub-layer as the outer face, so a face seen from below takes the reverse order
    const up = recipe.fromBelow ? -1 : 1;
    const o = comps.map((_, i) => i).sort((a, b) => up * (comps[a] - comps[b]));
    const zend: number[] = [];
    let acc = 0;
    for (const i of o) {
      acc += r[i] * layer;
      zend.push(acc);
    }
    zend[zend.length - 1] = layer;
    stacks.push({
      mat: Int32Array.from(o.map((i) => matOf[i])),
      zend: Float64Array.from(zend),
    });
  }
  return {
    stacks,
    materials: {
      mut: Float64Array.from(mut),
      alb: Float64Array.from(alb),
      g: Float64Array.from(gg),
    },
    derived,
  };
}

/** Kernel inputs of one recipe at one channel: its stack, the materials table and the derived map. */
export function recipeMaterials(
  m: ModelV2,
  recipe: RecipeRef,
  ch: number,
  layer: number,
): { stack: KernelStack; materials: KernelMaterials; derived: DerivedMap } {
  const c = composeMaterials(m, [recipe], ch, layer);
  return { stack: c.stacks[0], materials: c.materials, derived: c.derived };
}

export interface MaterialGrads {
  dMut: Float64Array;
  dAlb: Float64Array;
  dG: Float64Array;
}

/**
 * Map kernel gradients over the materials table back to the F base filaments (natural parameters mut,
 * albedo, g of one channel). Base materials pass straight through; a virtual material v with
 * mua_v = sum w_b mua_b, mus_v = sum w_b mus_b, g_v = sum w_b mus_b g_b / mus_v contributes through those
 * relations (mua = mut (1 - alb), mus = mut alb). Dose and dispersal parameters are not covered: they are
 * finite-differenced by predictObs.
 */
export function chainToBase(
  g: MaterialGrads,
  derived: DerivedMap,
  base: {
    mut: ArrayLike<number>;
    alb: ArrayLike<number>;
    g: ArrayLike<number>;
  },
  nBase: number,
  /** the whole materials table, base and virtual */
  table: KernelMaterials,
): MaterialGrads {
  const dMut = new Float64Array(nBase);
  const dAlb = new Float64Array(nBase);
  const dG = new Float64Array(nBase);
  for (let b = 0; b < nBase; b++) {
    dMut[b] = g.dMut[b] ?? 0;
    dAlb[b] = g.dAlb[b] ?? 0;
    dG[b] = g.dG[b] ?? 0;
  }
  // accumulate in (mua, mus, S) space of the base materials, then convert
  const dMua = new Float64Array(nBase);
  const dMus = new Float64Array(nBase);
  for (const key of Object.keys(derived)) {
    const v = Number(key);
    const mutV = table.mut[v];
    const albV = table.alb[v];
    const gV = table.g[v];
    const muaV = mutV * (1 - albV);
    const musV = mutV * albV;
    const gm = g.dMut[v] ?? 0;
    const ga = g.dAlb[v] ?? 0;
    const gg = g.dG[v] ?? 0;
    // value derivatives w.r.t. (mua_v, mus_v, S_v) with S_v = g_v mus_v held as its own variable
    const dMuaV = gm + (ga * -musV) / (mutV * mutV);
    const dS = musV > 0 ? gg / musV : 0;
    const dMusV =
      gm + (ga * muaV) / (mutV * mutV) + (musV > 0 ? (gg * -gV) / musV : 0);
    for (const { base: b, weight: w } of derived[v]) {
      const musB = base.mut[b] * base.alb[b];
      dMua[b] += w * dMuaV;
      dMus[b] += w * dMusV + dS * w * base.g[b];
      dG[b] += dS * w * musB;
    }
  }
  for (let b = 0; b < nBase; b++) {
    dMut[b] += dMua[b] * (1 - base.alb[b]) + dMus[b] * base.alb[b];
    dAlb[b] += (dMus[b] - dMua[b]) * base.mut[b];
  }
  return { dMut, dAlb, dG };
}

const PATCH_BOOST = 3.0;
const PATCH_FLOOR = 0.05;

/**
 * The black patch (only the v2
 * blackModel 'patch' variant uses it): dark filaments mixed with any non-white, non-dark filament
 * get a dose of 3 x max(k, 5%).
 */
export function effectiveRatios(
  comps: readonly number[],
  ratios: readonly number[],
  dark: readonly number[] = [3],
  white: readonly number[] = [4],
): number[] {
  let k = 0;
  comps.forEach((c, i) => {
    if (dark.includes(c)) k += ratios[i];
  });
  if (k <= 0) return [...ratios];
  if (comps.every((c) => dark.includes(c) || white.includes(c)))
    return [...ratios];
  const kEff = Math.min(1, Math.max(k, PATCH_FLOOR) * PATCH_BOOST);
  const rest = 1 - k;
  return ratios.map((r, i) =>
    dark.includes(comps[i])
      ? (r / k) * kEff
      : rest > 0
        ? (r * (1 - kEff)) / rest
        : 0,
  );
}
