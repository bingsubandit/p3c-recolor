import type { RGB } from '../color';
import { Rng, reflectSlope } from './mc';

/** Filament order everywhere: 0=C, 1=M, 2=Y, 3=K, 4=W (recipes.json slots are these + 1). */
export interface FilamentOptics {
  mut: RGB;
  alb: RGB;
}
export interface Model {
  filaments: FilamentOptics[];
  rback: number;
  ri: number;
  /** layer height mm */
  layer: number;
  /** wall depth mm */
  depth: number;
  /** measured pure-filament colors (linear, white-normalised); used as default inversion targets */
  measuredBase?: RGB[];
  /** 0-based dark/opaque and white filament roles; metadata for the v2 model and the v3 plate, unused by this model */
  dark?: number[];
  white?: number[];
}

export const ANGLES_DEG = [90, 60, 30, 10];

export interface ModelJson {
  mut: number[][];
  albedo: number[][];
  rback: number;
  ri: number;
  layer: number;
  depth: number;
  measuredBase?: number[][];
  dark?: number[];
  white?: number[];
}

export function modelFromJson(j: ModelJson): Model {
  return {
    filaments: j.mut.map((m, i) => ({
      mut: [m[0], m[1], m[2]],
      alb: [j.albedo[i][0], j.albedo[i][1], j.albedo[i][2]],
    })),
    rback: j.rback,
    ri: j.ri,
    layer: j.layer,
    depth: j.depth,
    measuredBase: j.measuredBase?.map((b) => [b[0], b[1], b[2]] as RGB),
    ...(j.dark ? { dark: [...j.dark] } : {}),
    ...(j.white ? { white: [...j.white] } : {}),
  };
}

export function cloneModel(m: Model): Model {
  return {
    ...m,
    filaments: m.filaments.map((f) => ({
      mut: [...f.mut] as RGB,
      alb: [...f.alb] as RGB,
    })),
    measuredBase: m.measuredBase?.map((b) => [...b] as RGB),
    ...(m.dark ? { dark: [...m.dark] } : {}),
    ...(m.white ? { white: [...m.white] } : {}),
  };
}

/** stack() of reference/mc/photofit_cone.py (commit 68a8b26e): ascending slot at the bottom, zend = cumulative ratio * layer. */
export function stack(
  comps: readonly number[],
  ratios: readonly number[],
  layer: number,
) {
  const o = comps.map((_, i) => i).sort((a, b) => comps[a] - comps[b]);
  const fil = o.map((i) => comps[i]);
  const zend: number[] = [];
  let acc = 0;
  for (const i of o) {
    acc += ratios[i] * layer;
    zend.push(acc);
  }
  return { fil, zend };
}

export function channelArrays(model: Model, ch: number) {
  const n = model.filaments.length;
  const mut = new Float64Array(n);
  const alb = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    mut[i] = model.filaments[i].mut[ch];
    alb[i] = model.filaments[i].alb[ch];
  }
  return { mut, alb };
}

/** Predict linear RGB for one recipe at one angle. Seed is per call; channel c uses seed+c. */
export function predict(
  model: Model,
  slots: readonly number[],
  ratios: readonly number[],
  angle: number,
  photons: number,
  seed = 7,
): RGB {
  const { fil, zend } = stack(slots, ratios, model.layer);
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const { mut, alb } = channelArrays(model, c);
    out[c] = predictChannel(
      model,
      fil,
      zend,
      c,
      mut,
      alb,
      angle,
      photons,
      seed + c,
    );
  }
  return out;
}

/** One channel of a stacked recipe (used by fitting with cached arrays). */
export function predictChannel(
  model: Model,
  fil: number[],
  zend: number[],
  _ch: number,
  mut: Float64Array,
  alb: Float64Array,
  angle: number,
  photons: number,
  seed: number,
): number {
  return reflectSlope(
    fil,
    zend,
    model.layer,
    model.depth,
    -1,
    mut,
    alb,
    model.rback,
    photons,
    new Rng(seed),
    model.ri,
    angle,
  );
}

/**
 * Per-channel bisection on albedo (invert() of the same photofit_cone.py) so a pure-filament wall at 90 deg
 * matches measuredLin. Uses that filament's mut from the model; returns the new albedo.
 */
export function invertAlbedo(
  model: Model,
  filamentIndex: number,
  measuredLin: readonly number[],
  photons: number,
  seed = 5,
  iters = 22,
): RGB {
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++)
    out[c] = invertChannel(
      model,
      filamentIndex,
      c,
      measuredLin[c],
      photons,
      seed + c,
      iters,
    );
  return out;
}

/** Upper end of the albedo bisection bracket of `invertChannel`. */
export const ALBEDO_BRACKET_HI = 0.99999;

export function invertChannel(
  model: Model,
  fi: number,
  ch: number,
  target: number,
  photons: number,
  seed: number,
  iters = 22,
  /** optional warm start: albedo near the answer; narrows the bisection bracket (verified, falls back if wrong) */
  guess?: number,
): number {
  const mut = new Float64Array(model.filaments.length);
  const alb = new Float64Array(model.filaments.length);
  mut[fi] = model.filaments[fi].mut[ch];
  const fil = [fi];
  const zend = [model.layer];
  const rng = new Rng(0);
  const sim = (a: number) => {
    alb[fi] = a;
    rng.reseed(seed);
    return reflectSlope(
      fil,
      zend,
      model.layer,
      model.depth,
      -1,
      mut,
      alb,
      model.rback,
      photons,
      rng,
      model.ri,
      90,
    );
  };
  let lo = 0;
  let hi = ALBEDO_BRACKET_HI;
  let n = iters;
  if (guess !== undefined && guess > 0 && guess < 0.99999) {
    const u = 1 - guess;
    const a = Math.max(0, 1 - 3 * u);
    const b = Math.min(0.99999, 1 - u / 3);
    if (sim(a) < target && sim(b) >= target) {
      lo = a;
      hi = b;
      n = Math.min(iters, 9);
    }
  }
  for (let it = 0; it < n; it++) {
    const mid = lo > 0 ? 1 - Math.sqrt((1 - lo) * (1 - hi)) : (lo + hi) / 2;
    if (sim(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface Recipe {
  /** 1-based slots, as in recipes.json */
  c: number[];
  r: number[];
  lin: number[][];
  /** flat top (linear RGB), v2 bake only */
  top_lin?: number[];
  /** a mix with a see-through filament: its hollow wall over the checker's dark tone (the 90 degree column is it over white) */
  dark?: number[];
}

/** Recipe enumeration identical to reference/mc/bake_cone.py (commit 68a8b26e; 0-based component indices). */
export function enumerateRecipes(
  nFil = 5,
  step = 20,
): { comps: number[]; ratios: number[] }[] {
  const out: { comps: number[]; ratios: number[] }[] = [];
  for (let i = 0; i < nFil; i++) out.push({ comps: [i], ratios: [1.0] });
  for (let a = 0; a < nFil; a++)
    for (let b = a + 1; b < nFil; b++)
      for (let p = 1; p < step; p++)
        out.push({ comps: [a, b], ratios: [p / step, 1 - p / step] });
  for (let a = 0; a < nFil; a++)
    for (let b = a + 1; b < nFil; b++)
      for (let c = b + 1; c < nFil; c++)
        for (let p = 1; p < step - 1; p++)
          for (let q = 1; q < step - p; q++)
            out.push({
              comps: [a, b, c],
              ratios: [p / step, q / step, (step - p - q) / step],
            });
  return out;
}

export const DEFAULT_RECIPE_CAP = 4000;
export interface RecipePlan {
  specs: { comps: number[]; ratios: number[] }[];
  /** grid denominators (20 = 5% steps, 10 = 10%, 5 = 20%); triples 0 when none */
  pairStep: number;
  tripleStep: number;
  count: number;
  /** true when the grid had to be coarsened to stay under the cap */
  coarsened: boolean;
}

const choose2 = (n: number) => (n * (n - 1)) / 2;
const choose3 = (n: number) => (n * (n - 1) * (n - 2)) / 6;
const pairCount = (n: number, step: number) => choose2(n) * (step - 1);
const tripleCount = (n: number, step: number) =>
  step < 3 ? 0 : choose3(n) * (((step - 2) * (step - 1)) / 2);

/**
 * Recipe set for n filaments: singles, pairs and (when maxComponents >= 3) triples. n <= 5 uses the
 * 5% grid for both (1905 recipes at n = 5, identical to enumerateRecipes); larger n starts triples at
 * 10% and coarsens the grids until the count is at most `cap`.
 */
export function planRecipes(
  n: number,
  maxComponents = 3,
  cap = DEFAULT_RECIPE_CAP,
): RecipePlan {
  const triples = maxComponents >= 3 && n >= 3;
  const pairs = maxComponents >= 2 && n >= 2;
  // [pairStep, tripleStep] ladder, finest first
  const ladder: [number, number][] =
    n <= 5
      ? [[20, 20]]
      : [
          [20, 10],
          [10, 10],
          [10, 5],
          [10, 0],
          [5, 0],
          [4, 0],
          [2, 0],
        ];
  let pick = ladder[0];
  let coarsened = false;
  for (const l of ladder) {
    pick = l;
    const count =
      n +
      (pairs ? pairCount(n, l[0]) : 0) +
      (triples ? tripleCount(n, l[1]) : 0);
    if (count <= cap) break;
    coarsened = true;
  }
  const ps = pairs ? pick[0] : 0;
  const ts = triples ? pick[1] : 0;
  const specs: RecipePlan['specs'] = [];
  for (let i = 0; i < n; i++) specs.push({ comps: [i], ratios: [1.0] });
  if (ps)
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let p = 1; p < ps; p++)
          specs.push({ comps: [a, b], ratios: [p / ps, 1 - p / ps] });
  if (ts)
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++)
        for (let c = b + 1; c < n; c++)
          for (let p = 1; p < ts - 1; p++)
            for (let q = 1; q < ts - p; q++)
              specs.push({
                comps: [a, b, c],
                ratios: [p / ts, q / ts, (ts - p - q) / ts],
              });
  return {
    specs,
    pairStep: ps,
    tripleStep: ts,
    count: specs.length,
    coarsened,
  };
}
