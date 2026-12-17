// The calibrated arm of the production scorecard (stage 1 plan, step 9): pure helpers, no Node I/O.
// 1. the predeclared recipe list (the card's recipes plus a seeded sample of unprinted ones of the set's own recipe
//    plan), committed before any run;
// 2. the fit input of an independent capture set, built from committed per-photo reference-relative readings (the
//    frozen targets file) and the bases of the dialog's own `calibrationInputs`;
// 3. the descriptive repeatability measure (delta E00 between predictions of independent calibrations).
// The card is fit data here: nothing in this file scores a prediction against a measurement.
import { deltaE00, linToLab, type RGB } from '../color';
import { recipePlanFor, type FilamentSet } from '../filaments';
import type { Observation as FitObservation } from '../lightmodel/calibrate';
import type { RunFitOptions } from '../calibration/fit';
import type { CardPlan } from '../calibration/card';
import type { Bases } from '../calibration/inputs';
import { toModelScale } from '../calibration/measure';
import type { Piece } from './registry';
import type { TargetTable } from './targets';
import { centre } from './targets';

export const RECIPE_LIST_SCHEMA = 'calibrated-recipes-v1';
/** Seed of the sample of unprinted recipes, fixed before any run (Dec 16 2026). */
export const SAMPLE_SEED = 20261216;
export const SAMPLE_SIZE = 64;

export interface ListedRecipe {
  /** 1-based slots, as in the table (`c`) */
  c: number[];
  r: number[];
}
export interface RecipeList {
  schema: typeof RECIPE_LIST_SCHEMA;
  pieceId: string;
  seed: number;
  /** how the sample was drawn; the committed text is the declaration */
  method: string;
  planCount: number;
  card: ListedRecipe[];
  sample: ListedRecipe[];
}

/** mulberry32 (Tommy Ettinger's public-domain 32-bit generator), seeded. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const recipeKey = (c: number[], r: number[]) =>
  `${c.join(',')}|${r.map((x) => x.toFixed(4)).join(',')}`;

/**
 * The list: the piece's cell recipes in the cell order, and `n` recipes drawn uniformly without replacement
 * (partial Fisher-Yates over the plan's own order, mulberry32) from the set's recipe plan (`recipePlanFor`, the
 * recipes the app's table holds) minus the printed ones. No filtering by colour, black content or any property.
 */
export function buildRecipeList(
  set: FilamentSet,
  piece: Pick<Piece, 'pieceId' | 'regions'>,
  seed = SAMPLE_SEED,
  n = SAMPLE_SIZE,
): RecipeList {
  const plan = recipePlanFor(set);
  const card: ListedRecipe[] = (piece.regions ?? [])
    .filter((r) => r.kind === 'cell')
    .map((r) => ({
      c: [...r.recipeIntended.comps],
      r: [...r.recipeIntended.ratios],
    }));
  const printed = new Set(card.map((x) => recipeKey(x.c, x.r)));
  const pool: ListedRecipe[] = plan.specs
    .map((s) => ({ c: s.comps.map((x) => x + 1), r: [...s.ratios] }))
    .filter((x) => !printed.has(recipeKey(x.c, x.r)));
  const rnd = mulberry32(seed);
  for (let i = 0; i < Math.min(n, pool.length); i++) {
    const j = i + Math.floor(rnd() * (pool.length - i));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return {
    schema: RECIPE_LIST_SCHEMA,
    pieceId: piece.pieceId,
    seed,
    method:
      `${n} recipes drawn uniformly without replacement from the ${plan.count} recipes of recipePlanFor(set) ` +
      `that are not a cell of the card, partial Fisher-Yates over the plan order with mulberry32(seed); ` +
      'no filter on colour, black content or any property',
    planCount: plan.count,
    card,
    sample: pool.slice(0, n).map((x) => ({
      c: x.c,
      r: x.r.map((v) => Math.round(v * 1e4) / 1e4),
    })),
  };
}

// ---- the independent capture sets ---------------------------------------------------------------------------

export interface CaptureSet {
  id: string;
  photos: string[];
  /** independent capture group: sets of different groups are independent captures */
  group: 'A' | 'B';
}
/** Plan step 9: two independent pairs and each of the four photos alone. */
export const CAPTURE_SETS: CaptureSet[] = [
  { id: 'pairA', photos: ['APC_0056.dng', 'APC_0060.dng'], group: 'A' },
  { id: 'pairB', photos: ['APC_0057.dng', 'APC_0059.dng'], group: 'B' },
  { id: 's0056', photos: ['APC_0056.dng'], group: 'A' },
  { id: 's0060', photos: ['APC_0060.dng'], group: 'A' },
  { id: 's0057', photos: ['APC_0057.dng'], group: 'B' },
  { id: 's0059', photos: ['APC_0059.dng'], group: 'B' },
];

export interface CardReading {
  /** plan nub index = cell number - 1 */
  index: number;
  /** reference-relative reading of the capture set: the frozen combine centre over its photos' readings */
  rel: RGB;
  /** standard error of rel (inverse-variance over the photos), per channel */
  relSe: RGB;
  photos: string[];
}

/** The cell readings of one capture set from the committed targets (per-photo `rel`, the frozen centre rule). */
export function readingsOf(
  targets: Pick<TargetTable, 'regions'>,
  photos: string[],
): CardReading[] {
  const out: CardReading[] = [];
  for (const reg of targets.regions) {
    const m = /^cell(\d+)$/.exec(reg.regionId);
    if (!m) continue;
    const obs = reg.perPhoto.filter((o) => photos.includes(o.photo));
    if (!obs.length) continue;
    const ch = (f: (o: (typeof obs)[number]) => RGB, c: number) =>
      obs.map((o) => f(o)[c]);
    const rel = [0, 1, 2].map((c) => centre(ch((o) => o.rel, c))) as RGB;
    const relSe = [0, 1, 2].map((c) =>
      Math.sqrt(
        1 /
          ch((o) => o.relSe, c).reduce(
            (a, s) => a + 1 / Math.max(1e-12, s) ** 2,
            0,
          ),
      ),
    ) as RGB;
    out.push({
      index: Number(m[1]) - 1,
      rel,
      relSe,
      photos: obs.map((o) => o.photo),
    });
  }
  return out.sort((a, b) => a.index - b.index);
}

/**
 * The fit observations: `lin` = floor(toModelScale(rel)) with the bases of `calibrationInputs` (the dialog's call),
 * the plan's own recipe per cell at 90 degrees (`buildObservations`' shape). The plan and the piece must agree.
 */
export function fitObservations(
  readings: CardReading[],
  plan: Pick<CardPlan, 'nubs'>,
  bases: Bases,
): FitObservation[] {
  return readings.map((m) => {
    const nub = plan.nubs[m.index];
    return {
      slots: nub.recipe.slots.map((s) => s - 1),
      ratios: [...nub.recipe.ratios],
      angle: 90,
      measuredLin: toModelScale(m.rel, 'kw', bases) as RGB,
    };
  });
}

// ---- repeatability ------------------------------------------------------------------------------------------

export interface PredictionRecipe extends ListedRecipe {
  /** the table prediction at 90 degrees, model scale (white-normalised linear) */
  lin: RGB;
}
export const dE00Lin = (a: RGB, b: RGB): number =>
  deltaE00(linToLab(a), linToLab(b));

export interface Summary {
  n: number;
  mean: number;
  median: number;
  p90: number;
  max: number;
}
/** Plain descriptive statistics (linear-interpolated quantiles, type 7). */
export function summarize(values: number[]): Summary {
  const v = [...values].sort((a, b) => a - b);
  const q = (p: number) => {
    const x = (v.length - 1) * p;
    const i = Math.floor(x);
    return v[i] + (v[Math.min(i + 1, v.length - 1)] - v[i]) * (x - i);
  };
  return {
    n: v.length,
    mean: v.reduce((a, b) => a + b, 0) / v.length,
    median: q(0.5),
    p90: q(0.9),
    max: v[v.length - 1],
  };
}

// ---- the three calibrated arms of job 1 (s9-amend-lmmap-arm-2026-12-17.md, sections 2 and 6) ---------------------

export const JOB1_SEARCHES = ['coord', 'lmeb', 'lmmap'] as const;
export type Job1Search = (typeof JOB1_SEARCHES)[number];

/** The five fit seeds, the same in every capture set and arm (common random numbers): 20261217 + 101 s. */
export const JOB1_FIT_SEEDS: readonly number[] = [0, 1, 2, 3, 4].map(
  (s) => 20261217 + 101 * s,
);
/** lmmap's prior sd on ln mu_t (the pre-declared factor-2 spread), passed explicitly. */
export const JOB1_PRIOR_SIGMA = Math.LN2;
/** sha256 of `project/research/lmeb-runA/runA.json` as committed (`runA.sha256.txt`, second hash). */
export const LMEB_RUN_A_SHA256 =
  'ebdc23822e517181348be34eebec23edf1c133df9ddbd53e14d4841d3888bf13';

export interface CalibratedArmDef {
  /** `cal-coord`, `cal-lmeb`, `cal-lmmap` */
  id: `cal-${Job1Search}`;
  search: Job1Search;
  /** lmeb only: alpha_c per channel from run A, passed explicitly (`LMEB_ALPHA` stays undefined in the code) */
  alpha?: readonly number[];
  /** lmmap only */
  priorSigma?: number;
}

/** alpha_c (per channel) from the text of run A, after checking its committed sha256. */
export function lmebAlphaFromRunA(
  text: string,
  sha256: (t: string) => string,
  expectedSha256: string = LMEB_RUN_A_SHA256,
): number[] {
  const got = sha256(text);
  if (got !== expectedSha256)
    throw new Error(
      `lmeb run A: sha256 ${got} differs from the committed ${expectedSha256}`,
    );
  const a = (JSON.parse(text) as { estimate?: { alpha?: number[] } }).estimate
    ?.alpha;
  if (!a || a.length !== 3 || !a.every((v) => Number.isFinite(v) && v > 0))
    throw new Error('lmeb run A: no valid alpha');
  return [...a];
}

/** The calibrated arm of a search; lmeb needs its alpha (from `lmebAlphaFromRunA`). */
export function calibratedArmDef(
  search: Job1Search,
  lmebAlpha?: readonly number[],
): CalibratedArmDef {
  if (search === 'lmeb') {
    if (!lmebAlpha) throw new Error('cal-lmeb: alpha is required');
    return { id: 'cal-lmeb', search, alpha: lmebAlpha };
  }
  if (search === 'lmmap')
    return { id: 'cal-lmmap', search, priorSigma: JOB1_PRIOR_SIGMA };
  return { id: 'cal-coord', search };
}

/**
 * The fit options of one calibration: ONE function for the three arms, so they differ only in `search`, `alpha` and
 * `priorSigma` (and the seed, which is the same set of seeds for every arm). `base` is the dialog's `fitOptions(free)`.
 * The search is passed explicitly: the library default is never read.
 */
export function calibratedFitOptions(
  def: CalibratedArmDef,
  base: RunFitOptions,
  seed: number,
): RunFitOptions {
  return {
    ...base,
    seed,
    search: def.search,
    ...(def.alpha ? { alpha: def.alpha } : {}),
    ...(def.priorSigma !== undefined ? { priorSigma: def.priorSigma } : {}),
  };
}
