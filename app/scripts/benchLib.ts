// Light-model side of the accuracy benchmark (see tools/bench.py). Vite-free on purpose so it runs under
// tsx: it re-implements the few lines of src/lib/filaments.ts (modelSteps, filamentRoles) that cannot be
// imported without the bake worker; src/lib/benchParity.test.ts keeps the two in step.
import tableJson from '../tests/fixtures/historical/recipes.json' with { type: 'json' };
import { genericShared } from '../src/lib/genericOptics.ts';
import modelJson from '../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import { BUILTIN_PUBLISHED } from '../src/lib/publishedFilaments.ts';
import {
  deltaE00,
  hexToLab,
  hexToLin,
  linToLab,
  type Lab,
  type RGB,
} from '../src/lib/color.ts';
import {
  invertChannel,
  modelFromJson,
  predict,
  type Model,
  type ModelJson,
} from '../src/lib/lightmodel/model.ts';

/** Same constants as src/lib/filaments.ts. */
export const DEFAULT_TD = 2.5;
const MU_A = 3.06;
const MU_TD_POW = 0.4;
const MU_TMAX_POW = 0.375;
const MU_TMAX_OFF = 1.02;
const MU_MAX = 250;
const DARK_FLOOR_TD = 2.15;
/** The pre-prior rule (grey mu_t = 14 / TD, 2.15 mm when missing): the Prusa calibrated rows keep it. */
const LEGACY_TD_K = 14;
const LEGACY_DEFAULT_TD = 2.15;
export const WHITE_LEVEL = 0.85;
const DARK_L_MAX = 25;
const WHITE_L_MIN = 70;
const WHITE_C_MAX = 25;

export const ANGLES = [90, 60, 30, 10];

export const shippedModel = (): Model =>
  modelFromJson(modelJson as unknown as ModelJson);

interface TableRecipe {
  c: number[];
  r: number[];
  lin: number[][];
}
const shippedTable = (tableJson as unknown as { recipes: TableRecipe[] })
  .recipes;

/** Hex colors of the shipped CMYKW table (the app's built-in set). */
export const BUILTIN_HEXES = (
  tableJson as unknown as { filaments: { hex: string }[] }
).filaments.map((f, i) => BUILTIN_PUBLISHED[i].hex ?? f.hex);
/** Published TDs of the built-in set (undefined = none published). */
export const BUILTIN_TDS = BUILTIN_PUBLISHED.map((p) => p.td);

export interface RecipeQuery {
  comps: number[]; // 0-based filament indices
  ratios: number[];
  angle: number;
}

/**
 * Ours, calibrated: the shipped fitted optics. A recipe on the shipped 5% grid is read from the baked
 * table (tests/fixtures/historical/recipes.json, exactly what the app shows); anything else (1/3 splits) is simulated
 * from model_cone.json with the same bake settings (seed 7).
 */
export function calibratedLin(
  model: Model,
  q: RecipeQuery,
  photons: number,
): RGB {
  const ai = ANGLES.indexOf(q.angle);
  if (ai >= 0) {
    const hit = shippedTable.find(
      (t) =>
        t.c.length === q.comps.length &&
        t.c.every((c, i) => c === q.comps[i] + 1) &&
        t.r.every((r, i) => Math.abs(r - q.ratios[i]) < 1e-3),
    );
    if (hit) return hit.lin[ai] as RGB;
  }
  return predict(model, q.comps, q.ratios, q.angle, photons, 7);
}

interface Role {
  dark: boolean;
  white: boolean;
}
/** filaments.ts filamentRoles (dark = darkest and L* < 25; white = lightest, L* >= 70, chroma <= 25). */
function roles(hexes: string[]): Role[] {
  const labs = hexes.map((h) => hexToLab(h));
  const Ls = labs.map((l) => l[0]);
  const maxL = Math.max(...Ls);
  const minL = Math.min(...Ls);
  const lightest = Ls.indexOf(maxL);
  const darkest = Ls.indexOf(minL);
  return hexes.map((_, i) => ({
    dark: hexes.length > 1 && i === darkest && Ls[i] < DARK_L_MAX,
    white:
      i === lightest &&
      Ls[i] >= WHITE_L_MIN &&
      Math.hypot(labs[i][1], labs[i][2]) <= WHITE_C_MAX,
  }));
}

/** filaments.ts muPrior (extinction prior from hex + TD). */
export function muPrior(hex: string, td: number | undefined): number {
  const tdOk = td !== undefined && td > 0;
  const tmax = Math.max(...hexToLin(hex));
  let mu =
    MU_A *
    Math.pow((tdOk ? td : DEFAULT_TD) / DEFAULT_TD, -MU_TD_POW) *
    Math.pow(MU_TMAX_OFF - tmax, -MU_TMAX_POW);
  if (hexToLab(hex)[0] < DARK_L_MAX)
    mu = Math.max(mu, 14 / (tdOk ? td : DARK_FLOOR_TD));
  if (tdOk && td > 10) mu = Math.min(mu, 14 / td);
  return Math.min(MU_MAX, mu);
}

export interface UncalOptions {
  /** 'prior' = filaments.ts muPrior (default); 'legacy' = the old grey 14/TD rule */
  rule?: 'prior' | 'legacy';
  /** hex is scaled to this linear level (the app uses 0.85, white-normalised photos) */
  level?: number;
  /** cap on the target (the albedo inversion cannot reach 1) */
  cap?: number;
  photons?: number;
  iters?: number;
  seed?: number;
  /** TD per filament in mm (undefined = the rule's default) */
  td?: (number | undefined)[];
  /** shared terms: 'generic' (default, as filaments.ts) or the historical owner fit (model_cone.json) */
  shared?: 'generic' | 'owner';
}

/** Albedo of one filament channel, inverted from its hex target at the default grey extinction. */
export function invertHexChannel(
  base: Model,
  hexes: string[],
  i: number,
  c: number,
  o: UncalOptions,
): number {
  const level = o.level ?? WHITE_LEVEL;
  const cap = o.cap ?? 1;
  const target = Math.min(cap, Math.max(0.02, hexToLin(hexes[i])[c] * level));
  return invertChannel(
    base,
    i,
    c,
    target,
    o.photons ?? 3000,
    (o.seed ?? 7) + c,
    o.iters ?? 14,
  );
}

/** Skeleton model (grey mu_t from muPrior, roles from colors) whose albedos are filled by invertHexChannel. */
export function skeletonModel(hexes: string[], o: UncalOptions = {}): Model {
  const base = o.shared === 'owner' ? shippedModel() : genericShared();
  const r = roles(hexes);
  return {
    filaments: hexes.map((_, i) => {
      const mu =
        o.rule === 'legacy'
          ? LEGACY_TD_K / (o.td?.[i] ?? LEGACY_DEFAULT_TD)
          : muPrior(hexes[i], o.td?.[i]);
      return { mut: [mu, mu, mu] as RGB, alb: [0.9, 0.9, 0.9] as RGB };
    }),
    rback: base.rback,
    ri: base.ri,
    layer: base.layer,
    depth: base.depth,
    dark: r.flatMap((x, i) => (x.dark ? [i] : [])),
    white: r.flatMap((x, i) => (x.white ? [i] : [])),
  };
}

/** Ours, uncalibrated: published data only (hex + TD), as filaments.ts modelFromSet builds it. */
export function uncalibratedModel(
  hexes: string[],
  o: UncalOptions = {},
): Model {
  const m = skeletonModel(hexes, o);
  const level = o.level ?? WHITE_LEVEL;
  const base: RGB[] = [];
  hexes.forEach((h, i) => {
    base.push(
      hexToLin(h).map((v) => Math.max(0.02, v * level)) as unknown as RGB,
    );
    for (let c = 0; c < 3; c++)
      m.filaments[i].alb[c] = invertHexChannel(m, hexes, i, c, o);
  });
  m.measuredBase = base;
  return m;
}

export const labOfLin = (lin: RGB): Lab => linToLab(lin);
export { deltaE00 };
