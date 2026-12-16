// The 2B evaluation-card recipe list (stage 2, step S9 part 1): pure helpers, no Node I/O.
// Seeded and stratified by recipe metadata only. Nothing here reads a measurement or computes a prediction.
// Strata, allocation and the low-dose rule are lead design decisions of Dec 16 2026, quoted in
// project/research/s9-design-2026-12-16.md.
import { minFractionAt, DEFAULT_LAYER_HEIGHT_MM } from '../optimizer';
import { mulberry32, recipeKey, type ListedRecipe } from './calibratedArm';

export const EVAL_LIST_SCHEMA = 'eval-card-2b-recipes-v1';
export const EVAL_SEED = 20261216;
/** 1-based slots of the set used on the Dec 13 card: Snapmaker C, M, Y; Overture black; Bambu white. */
export const SLOT_BLACK = 4;
export const SLOT_WHITE = 5;
export const SLOTS_CMY = [1, 2, 3];
export const PER_STRATUM = 4;
export const N_REPEATS = 4;
export const N_RESERVED = 4;
/** Priority order, first match wins: the strata are a disjoint partition. */
export const STRATA = [
  'dark',
  'low-dose',
  'pastel',
  'neutral',
  'ordinary-triple',
  'ordinary-pair',
] as const;
export type Stratum = (typeof STRATA)[number];

const EPS = 1e-9;

/** Stratum of a recipe by metadata; null for a single filament (excluded from the draw). */
export function stratumOf(
  r: ListedRecipe,
  floor = minFractionAt(DEFAULT_LAYER_HEIGHT_MM),
): Stratum | null {
  if (r.c.length < 2) return null;
  if (r.c.includes(SLOT_BLACK)) return 'dark';
  const m = Math.min(...r.r);
  if (m >= floor - EPS && m < 2 * floor - EPS) return 'low-dose';
  const w = r.c.indexOf(SLOT_WHITE);
  if (w >= 0 && r.r[w] >= 0.5 - EPS) return 'pastel';
  if (SLOTS_CMY.every((s) => r.c.includes(s))) return 'neutral';
  return r.c.length >= 3 ? 'ordinary-triple' : 'ordinary-pair';
}

/** Partial Fisher-Yates: the first n of a seeded shuffle of xs (xs is copied). */
export function draw<T>(xs: readonly T[], n: number, rnd: () => number): T[] {
  const a = xs.slice();
  for (let i = 0; i < Math.min(n, a.length); i++) {
    const j = i + Math.floor(rnd() * (a.length - i));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, n);
}

export class StratumTooSmallError extends Error {}

export interface EvalList {
  schema: typeof EVAL_LIST_SCHEMA;
  seed: number;
  method: string;
  floor: number;
  planCount: number;
  belowFloorExcluded: number;
  singlesExcluded: number;
  excludedAsSeen: number;
  eligibleByStratum: Record<Stratum, number>;
  unseen: (ListedRecipe & { stratum: Stratum })[];
  repeats: (ListedRecipe & { stratum: Stratum | null })[];
  /** four target colours, drawn now; their recipes are produced by the shipped optimizer after S8 */
  reservedTargets: string[];
  reservedTargetsPool: number;
}

export function buildEvalList(input: {
  /** recipePlanFor(set) as 1-based listed recipes, plan order */
  plan: ListedRecipe[];
  card: ListedRecipe[];
  calibratedSample: ListedRecipe[];
  /** the 125-colour grid, excluding nothing yet */
  targetGrid: string[];
  seed?: number;
  layerHeightMm?: number;
}): EvalList {
  const seed = input.seed ?? EVAL_SEED;
  const floor = minFractionAt(input.layerHeightMm ?? DEFAULT_LAYER_HEIGHT_MM);
  const seen = new Set(
    [...input.card, ...input.calibratedSample].map((x) => recipeKey(x.c, x.r)),
  );
  let below = 0;
  let singles = 0;
  let asSeen = 0;
  const pools = Object.fromEntries(
    STRATA.map((s) => [s, [] as ListedRecipe[]]),
  );
  for (const x of input.plan) {
    if (x.r.some((v) => v < floor - EPS)) {
      below++;
      continue;
    }
    if (x.c.length < 2) {
      singles++;
      continue;
    }
    if (seen.has(recipeKey(x.c, x.r))) {
      asSeen++;
      continue;
    }
    pools[stratumOf(x, floor)!].push(x);
  }
  const eligible = Object.fromEntries(
    STRATA.map((s) => [s, pools[s].length]),
  ) as Record<Stratum, number>;
  const short = STRATA.filter((s) => eligible[s] < PER_STRATUM);
  if (short.length)
    throw new StratumTooSmallError(
      `fewer than ${PER_STRATUM} eligible recipes: ${short.map((s) => `${s}=${eligible[s]}`).join(', ')}`,
    );
  const rnd = mulberry32(seed);
  const unseen = STRATA.flatMap((s) =>
    draw(pools[s], PER_STRATUM, rnd).map((x) => ({
      c: x.c,
      r: x.r.map((v) => Math.round(v * 1e4) / 1e4),
      stratum: s,
    })),
  );
  // repeats: strata with a card recipe in a seeded order, one seeded card recipe each; leftovers fill the rest
  const cardBy = new Map<Stratum | null, ListedRecipe[]>();
  for (const x of input.card) {
    const s = stratumOf(x, floor);
    cardBy.set(s, [...(cardBy.get(s) ?? []), x]);
  }
  const strataOrder = draw(
    STRATA.filter((s) => cardBy.has(s)),
    N_REPEATS,
    rnd,
  );
  const repeats: EvalList['repeats'] = strataOrder.map((s) => {
    const x = draw(cardBy.get(s)!, 1, rnd)[0];
    return { c: x.c, r: x.r, stratum: s };
  });
  if (repeats.length < N_REPEATS) {
    const used = new Set(repeats.map((x) => recipeKey(x.c, x.r)));
    const rest = input.card.filter((x) => !used.has(recipeKey(x.c, x.r)));
    for (const x of draw(rest, N_REPEATS - repeats.length, rnd))
      repeats.push({ c: x.c, r: x.r, stratum: stratumOf(x, floor) });
  }
  const tPool = input.targetGrid.filter(
    (h) => h.toLowerCase() !== '#000000' && h.toLowerCase() !== '#ffffff',
  );
  const reservedTargets = draw(tPool, N_RESERVED, rnd);
  return {
    schema: EVAL_LIST_SCHEMA,
    seed,
    method:
      'unseen: 4 recipes per stratum drawn uniformly without replacement (partial Fisher-Yates over plan order, mulberry32(seed), one stream, strata in priority order dark, low-dose, pastel, neutral, ordinary-triple, ordinary-pair, first match wins); pool = recipePlanFor(set) minus recipes with a component below the sub-layer floor, minus single filaments, minus the 16 cells of the Dec 13 card and the 64 recipes of calibrated/recipes-v1.json. repeats: the strata that hold a Dec 13 card recipe in a seeded order, first 4, one seeded card recipe each (leftover card recipes fill any shortfall). reservedTargets: 4 colours drawn from the 125-colour grid of assign/targets-v1.json without pure black and pure white, same stream after the repeats. No filter on colour or any measurement.',
    floor,
    planCount: input.plan.length,
    belowFloorExcluded: below,
    singlesExcluded: singles,
    excludedAsSeen: asSeen,
    eligibleByStratum: eligible,
    unseen,
    repeats,
    reservedTargets,
    reservedTargetsPool: tPool.length,
  };
}
