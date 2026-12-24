// The scorer of the production scorecard (project/research/stage1-plan-2026-12-15.md, sections 3.4 and 3.6, D1, D5).
// A pure function of frozen files: the target table and mask (targets.ts), a prediction set (arms.ts) and one frozen
// display convention. It imports no model, filament, set or optimizer code.
//
// Per region: the candidate's own predictions of the cell and of the cell's assigned K and W strips give
//   rel_pred = (P_cell - P_K) / (P_W - P_K)      per channel
// the measured target is rel_meas (photos already combined per physical region by targets.ts). Both go through ONE
// convention, lin* = max(1e-5, rel * (bW* - bK*) + bK*), then `linToLab`; the error is dE00 and the signed Lab
// residual is predicted minus measured. Strata come from recipe metadata only (D5), never from a measurement or a
// prediction. A region that is not scored is listed with its reason; nothing is dropped silently.
import { deltaE00, hexToLin, linToLab, type Lab, type RGB } from '../color';
import type { Region } from './registry';
import { assertNotSealed } from './registry';
import { sha256Hex } from './registrationCache';
import type { MaskTable, TargetRegion, TargetTable } from './targets';

// ---- conventions (D1) ---------------------------------------------------------------------------------------

export interface Convention {
  id: string;
  /** black and white of the display scale, linear RGB */
  bK: RGB;
  bW: RGB;
  note: string;
}
/** Floor of the model scale (measure.ts `toModelScale`): a linear value never goes below it. */
export const LIN_FLOOR = 1e-5;
/**
 * Lead decision (Dec 18): bK = 0.02 stays the registered scoring convention (continuity with the registered scores).
 * The model's BACK_K = 0.022 (`lightmodel/v2/opacity.ts`) is a separate physical value; the two differ on purpose, and
 * unifying them would change frozen scores (`project/decisions.md`, Dec 18).
 */
/** D1 primary: bW* = 0.85, bK* = 0.02. Chosen for continuity with the registered E2c scores; NOT derived. */
export const CONVENTION_PRIMARY: Convention = {
  id: 'd1-primary-0.85-0.02',
  bK: [0.02, 0.02, 0.02],
  bW: [0.85, 0.85, 0.85],
  note: 'bW* 0.85, bK* 0.02 (continuity with the registered scores; not derived)',
};
/** D1 declared sensitivity: the assigned references' published colours, W #FFFFFF and K #0d110e. */
export const CONVENTION_SENSITIVITY: Convention = {
  id: 'd1-published-refs',
  bK: hexToLin('#0d110e'),
  bW: hexToLin('#FFFFFF'),
  note: 'published colours of the assigned references: W #FFFFFF, K #0d110e',
};

const toLin = (rel: RGB, c: Convention): RGB =>
  [0, 1, 2].map((i) =>
    Math.max(LIN_FLOOR, rel[i] * (c.bW[i] - c.bK[i]) + c.bK[i]),
  ) as unknown as RGB;

/** (cell - K) / (W - K) per channel; null when a reference pair has no contrast. */
export function relativeTo(cell: RGB, k: RGB, w: RGB): RGB | null {
  const out: number[] = [];
  for (let i = 0; i < 3; i++) {
    const d = w[i] - k[i];
    if (!(Math.abs(d) > 1e-9)) return null;
    out.push((cell[i] - k[i]) / d);
  }
  return out as unknown as RGB;
}

// ---- frozen files --------------------------------------------------------------------------------------------

export class FrozenHashError extends Error {}

/** Read a frozen JSON file and check its sha256 first; throws on a sealed path or a hash mismatch. */
export function readFrozen<T>(
  read: (path: string) => string,
  path: string,
  sha256: string,
): T {
  assertNotSealed(path);
  const text = read(path);
  const got = sha256Hex(text);
  if (got !== sha256)
    throw new FrozenHashError(
      `${path}: sha256 ${got} is not the frozen ${sha256}`,
    );
  return JSON.parse(text) as T;
}

export const PREDICTIONS_SCHEMA = 'predictions-v1';
export interface PredictionHeader {
  arm: string;
  label: string;
  family: 'estimate' | 'comparator' | 'calibrated';
  pieceId: string;
  /** how the numbers were produced (module path of the route) */
  route: string;
  photons: number | null;
  /** worker count the photon budget refers to (the reference box: 3) */
  workers: number | null;
  seed: number | null;
  tableVersion: string | null;
  /** where it ran: main-thread | worker-pool | other */
  executedOn: string;
  notes: string[];
}
export interface PredictionEntry {
  regionId: string;
  /** linear RGB of the candidate's own prediction of the cell and of its assigned K and W strips */
  cell?: RGB;
  refK?: RGB;
  refW?: RGB;
  /** a prediction the route cannot make (top, slope, transparent...): the reason */
  unsupported?: string;
}
export interface PredictionSet {
  schema: typeof PREDICTIONS_SCHEMA;
  header: PredictionHeader;
  regions: PredictionEntry[];
}

// ---- strata (D5) ---------------------------------------------------------------------------------------------

/** Metadata the strata need; supplied by the caller from the set and the process, never measured. */
export interface StrataContext {
  /** 1-based slots of the set's opaque-dark filament (table roles.dark) */
  darkSlots: number[];
  /** smallest allowed per-layer fraction, minFractionAt(layer) */
  minFraction: number;
  /** material family per 1-based slot (PLA, PETG...) */
  familyOfSlot: Record<number, string>;
}
export class StratumAmbiguousError extends Error {}

export const STRATA_FIXED = [
  'all',
  'ordinary-wall',
  'dark',
  'low-dose',
  'slope',
  'top',
  'transparent',
] as const;

export const STRATUM_DEFINITIONS: Record<string, string> = {
  all: 'every scored cell region',
  'ordinary-wall':
    'surface wall (faces 30 degrees and steeper count as walls) with no dark component and no low dose',
  dark: "the recipe contains the set's opaque-dark filament (by slot metadata; D5)",
  'low-dose':
    'any component below minFractionAt(layer) = 0.024 mm / layer height (D5)',
  slope: 'surface slope in the registry',
  top: 'surface top: faces flatter than 30 degrees (D5)',
  transparent: 'surface transparent in the registry',
};

/** Stratum names of a region, from its registry metadata only. */
export function strataOf(region: Region, ctx: StrataContext): string[] {
  const { surface, angleDeg } = region;
  if (surface === 'wall' && !(angleDeg >= 30))
    throw new StratumAmbiguousError(
      `${region.regionId}: surface wall at ${angleDeg} degrees, below the 30 degree wall limit`,
    );
  if (surface === 'top' && !(angleDeg < 30))
    throw new StratumAmbiguousError(
      `${region.regionId}: surface top at ${angleDeg} degrees, not flatter than 30`,
    );
  const { comps, ratios } = region.recipeIntended;
  const dark = comps.some((c) => ctx.darkSlots.includes(c));
  const low = ratios.some((r) => r < ctx.minFraction - 1e-9);
  const out = ['all'];
  if (surface === 'wall' && !dark && !low) out.push('ordinary-wall');
  if (dark) out.push('dark');
  if (low) out.push('low-dose');
  if (surface === 'slope' || surface === 'top' || surface === 'transparent')
    out.push(surface);
  const fams = [...new Set(comps.map((c) => ctx.familyOfSlot[c] ?? 'unknown'))];
  out.push(`family:${fams.length === 1 ? fams[0] : 'mixed'}`);
  return out;
}

export const recipeKeyOf = (r: Region['recipeIntended']): string =>
  `${r.comps.join('+')}@${r.ratios.map((x) => x.toFixed(4)).join('/')}`;

// ---- statistics ----------------------------------------------------------------------------------------------

/** Linear interpolation between order statistics (numpy default), as the registered scorer. */
export function quantile(xs: readonly number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b);
  const h = (s.length - 1) * p;
  const lo = Math.floor(h);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (h - lo);
}
/**
 * Below ten regions a stratum's p90 is shown as descriptive. This is a descriptive cut-off, not a derived one.
 * `quantile` interpolates linearly (numpy default), and for that method no n makes the p90 "separate from the
 * largest value" at a sharp threshold: with n <= 11 it lies between the two largest values, and the largest carries
 * the weight 1.1 - 0.1 n (n = 5: 0.6, n = 9: 0.2, n = 10: 0.1) and none from n = 11 on. Ten is where that weight
 * first drops to a tenth, and where the nearest-rank p90 (ceil(0.9 n)) first differs from the maximum; it is kept
 * so that no reported flag changes. The registered reports print the word "descriptive", never a confidence claim.
 */
export const P90_MIN_N = 10;

export interface RegionScore {
  pieceId: string;
  regionId: string;
  recipe: string;
  strata: string[];
  /** the target's own status: ok | single | disagree */
  targetStatus: string;
  photos: string[];
  dE00: number;
  /** predicted minus measured, Lab */
  dLab: Lab;
}
export interface Exclusion {
  pieceId: string;
  regionId: string;
  kind:
    | 'reference'
    | 'role'
    | 'no-target'
    | 'no-prediction'
    | 'unsupported'
    | 'degenerate-references';
  reason: string;
  strata: string[];
}
export type Unknown = { status: 'unknown'; reason: string };
export interface StratumStats {
  stratum: string;
  definition: string;
  status: 'scored' | 'unknown';
  reason?: string;
  n: number;
  /** regions of the stratum that were not scored, with the reasons */
  excluded: number;
  distinctRecipes: number;
  independentPrints: number;
  photos: number;
  disagreeingTargets: number;
  median: number | null;
  p90: number | null;
  p90Descriptive: boolean | null;
  worst: { regionId: string; pieceId: string; dE00: number } | null;
  meanResidual: Lab | null;
  /** every individual error and signed residual */
  errors: {
    pieceId: string;
    regionId: string;
    dE00: number;
    dLab: Lab;
  }[];
}
export interface ConventionScore {
  convention: Convention;
  rows: RegionScore[];
  strata: StratumStats[];
}
export interface ArmScore {
  arm: string;
  header: PredictionHeader;
  purpose: Purpose;
  /** sha256 of each frozen input, when known */
  hashes: {
    predictions: string | null;
    targets: string | null;
    mask: string | null;
  };
  /** roles of the scored regions (development, validation, confirmation) */
  roles: string[];
  conventions: { primary: ConventionScore; sensitivity: ConventionScore };
  exclusions: Exclusion[];
}
export type Purpose = 'estimate' | 'calibrated';

export interface PieceInput {
  piece: { pieceId: string; regions: Region[] | null };
  targets: TargetTable;
  mask: MaskTable;
  predictions: PredictionSet;
  strata: StrataContext;
  hashes?: { predictions?: string; targets?: string; mask?: string };
}

function scoreOne(
  t: TargetRegion,
  pred: PredictionEntry,
  conv: Convention,
): { dE00: number; dLab: Lab } | null {
  if (!pred.cell || !pred.refK || !pred.refW || !t.combined) return null;
  const relP = relativeTo(pred.cell, pred.refK, pred.refW);
  if (!relP) return null;
  const predictedLab = linToLab(toLin(relP, conv));
  const measuredLab = linToLab(toLin(t.combined.rel, conv));
  return {
    dE00: deltaE00(predictedLab, measuredLab),
    dLab: [
      predictedLab[0] - measuredLab[0],
      predictedLab[1] - measuredLab[1],
      predictedLab[2] - measuredLab[2],
    ],
  };
}

function statsFor(
  name: string,
  rows: RegionScore[],
  exclusions: Exclusion[],
): StratumStats {
  const mine = rows.filter((r) => r.strata.includes(name));
  const excl = exclusions.filter(
    (e) => e.strata.includes(name) && e.kind !== 'reference',
  );
  const definition =
    STRATUM_DEFINITIONS[name] ?? `material family ${name.slice(7)}`;
  if (!mine.length)
    return {
      stratum: name,
      definition,
      status: 'unknown',
      reason: excl.length
        ? `no region of this stratum was scored; ${excl.length} excluded (${[...new Set(excl.map((e) => e.reason))].join('; ')})`
        : `no region of this stratum exists in the scored pieces (${definition})`,
      n: 0,
      excluded: excl.length,
      distinctRecipes: 0,
      independentPrints: 0,
      photos: 0,
      disagreeingTargets: 0,
      median: null,
      p90: null,
      p90Descriptive: null,
      worst: null,
      meanResidual: null,
      errors: [],
    };
  const de = mine.map((r) => r.dE00);
  const worst = mine.reduce((a, b) => (b.dE00 > a.dE00 ? b : a));
  const mean = (k: 0 | 1 | 2) =>
    mine.reduce((a, r) => a + r.dLab[k], 0) / mine.length;
  return {
    stratum: name,
    definition,
    status: 'scored',
    n: mine.length,
    excluded: excl.length,
    distinctRecipes: new Set(mine.map((r) => r.recipe)).size,
    independentPrints: new Set(mine.map((r) => r.pieceId)).size,
    photos: new Set(
      mine.flatMap((r) => r.photos.map((p) => `${r.pieceId}/${p}`)),
    ).size,
    disagreeingTargets: mine.filter(
      (r) => r.targetStatus === 'disagree',
    ).length,
    median: quantile(de, 0.5),
    p90: quantile(de, 0.9),
    p90Descriptive: mine.length < P90_MIN_N,
    worst: {
      regionId: worst.regionId,
      pieceId: worst.pieceId,
      dE00: worst.dE00,
    },
    meanResidual: [mean(0), mean(1), mean(2)],
    errors: mine.map((r) => ({
      pieceId: r.pieceId,
      regionId: r.regionId,
      dE00: r.dE00,
      dLab: r.dLab,
    })),
  };
}

/** Score one arm's prediction sets (one per piece) against the frozen targets, on one route. */
export function scoreArm(
  inputs: readonly PieceInput[],
  purpose: Purpose,
): ArmScore {
  if (!inputs.length) throw new Error('scoreArm: no piece');
  const header = inputs[0].predictions.header;
  const exclusions: Exclusion[] = [];
  const picked: {
    input: PieceInput;
    region: Region;
    target: TargetRegion;
    pred: PredictionEntry;
    strata: string[];
    role: string;
  }[] = [];
  for (const input of inputs) {
    const { piece, targets, mask, predictions, strata } = input;
    for (const region of piece.regions ?? []) {
      const base = { pieceId: piece.pieceId, regionId: region.regionId };
      if (region.kind !== 'cell') {
        exclusions.push({
          ...base,
          kind: 'reference',
          reason: 'reference strip, not a target',
          strata: [],
        });
        continue;
      }
      const sts = strataOf(region, strata);
      const m = mask.regions.find((x) => x.regionId === region.regionId);
      const pm = m?.[purpose];
      if (!pm || !pm.inScore) {
        exclusions.push({
          ...base,
          kind: pm && !pm.valid ? 'no-target' : 'role',
          reason: pm ? pm.reason : 'region not in the mask',
          strata: sts,
        });
        continue;
      }
      const target = targets.regions.find(
        (x) => x.regionId === region.regionId,
      );
      if (!target?.combined) {
        exclusions.push({
          ...base,
          kind: 'no-target',
          reason: 'no combined target for a region the mask accepts',
          strata: sts,
        });
        continue;
      }
      const pred = predictions.regions.find(
        (x) => x.regionId === region.regionId,
      );
      if (!pred) {
        exclusions.push({
          ...base,
          kind: 'no-prediction',
          reason: 'the prediction set has no entry for this region',
          strata: sts,
        });
        continue;
      }
      if (pred.unsupported) {
        exclusions.push({
          ...base,
          kind: 'unsupported',
          reason: pred.unsupported,
          strata: sts,
        });
        continue;
      }
      picked.push({ input, region, target, pred, strata: sts, role: pm.role });
    }
  }
  const run = (conv: Convention): ConventionScore => {
    const rows: RegionScore[] = [];
    for (const p of picked) {
      const s = scoreOne(p.target, p.pred, conv);
      if (!s) {
        if (
          !exclusions.some(
            (e) =>
              e.regionId === p.region.regionId &&
              e.pieceId === p.input.piece.pieceId,
          )
        )
          exclusions.push({
            pieceId: p.input.piece.pieceId,
            regionId: p.region.regionId,
            kind: 'degenerate-references',
            reason:
              'the prediction of the assigned K and W strips gives no contrast, or the prediction is incomplete',
            strata: p.strata,
          });
        continue;
      }
      rows.push({
        pieceId: p.input.piece.pieceId,
        regionId: p.region.regionId,
        recipe: recipeKeyOf(p.region.recipeIntended),
        strata: p.strata,
        targetStatus: p.target.status,
        photos: p.target.combined!.photos,
        ...s,
      });
    }
    return { convention: conv, rows, strata: [] };
  };
  const primary = run(CONVENTION_PRIMARY);
  const sensitivity = run(CONVENTION_SENSITIVITY);
  const families = new Set<string>();
  for (const p of picked)
    for (const s of p.strata) if (s.startsWith('family:')) families.add(s);
  for (const e of exclusions)
    for (const s of e.strata) if (s.startsWith('family:')) families.add(s);
  const names = [...STRATA_FIXED, ...[...families].sort()];
  for (const c of [primary, sensitivity])
    c.strata = names.map((n) => statsFor(n, c.rows, exclusions));
  const roles = [...new Set(picked.map((p) => p.role))].sort();
  const h = inputs[0].hashes ?? {};
  return {
    arm: header.arm,
    header,
    purpose,
    hashes: {
      predictions: h.predictions ?? null,
      targets: h.targets ?? null,
      mask: h.mask ?? null,
    },
    roles,
    conventions: { primary, sensitivity },
    exclusions,
  };
}

/** One piece from frozen files: reads targets, mask and predictions by their hashes (a mismatch throws). */
export function scoreFromFiles(
  read: (path: string) => string,
  piece: PieceInput['piece'],
  files: {
    targets: { path: string; sha256: string };
    mask: { path: string; sha256: string };
    predictions: { path: string; sha256: string };
  },
  strata: StrataContext,
  purpose: Purpose,
): ArmScore {
  return scoreArm(
    [
      {
        piece,
        targets: readFrozen<TargetTable>(
          read,
          files.targets.path,
          files.targets.sha256,
        ),
        mask: readFrozen<MaskTable>(read, files.mask.path, files.mask.sha256),
        predictions: readFrozen<PredictionSet>(
          read,
          files.predictions.path,
          files.predictions.sha256,
        ),
        strata,
        hashes: {
          predictions: files.predictions.sha256,
          targets: files.targets.sha256,
          mask: files.mask.sha256,
        },
      },
    ],
    purpose,
  );
}

/**
 * Arms ranked by the median of the 'all' stratum, under both conventions: the ranking is convention-sensitive
 * when the two orders differ (D1).
 */
export function conventionSensitivity(arms: readonly ArmScore[]): {
  primary: string[];
  sensitivity: string[];
  sensitive: boolean | 'unknown';
  reason?: string;
} {
  const rank = (k: 'primary' | 'sensitivity') =>
    arms
      .map((a) => ({
        arm: a.arm,
        m:
          a.conventions[k].strata.find((s) => s.stratum === 'all')?.median ??
          null,
      }))
      .filter((x) => x.m !== null)
      .sort((a, b) => a.m! - b.m!)
      .map((x) => x.arm);
  const primary = rank('primary');
  const sensitivity = rank('sensitivity');
  if (primary.length < 2)
    return {
      primary,
      sensitivity,
      sensitive: 'unknown',
      reason: 'fewer than two arms have a scored median',
    };
  return {
    primary,
    sensitivity,
    sensitive: primary.join('>') !== sensitivity.join('>'),
  };
}

/**
 * Capture repeatability (needs no prediction): per region read in two or more photos, the largest dE00 between
 * the photos' own reference-relative colours on a convention. Descriptive.
 */
export function captureRepeatability(
  targets: TargetTable,
  conv: Convention = CONVENTION_PRIMARY,
): { regionId: string; photos: number; maxDE00: number }[] {
  const out: { regionId: string; photos: number; maxDE00: number }[] = [];
  for (const r of targets.regions) {
    if (r.perPhoto.length < 2) continue;
    const labs = r.perPhoto.map((o) => linToLab(toLin(o.rel, conv)));
    let max = 0;
    for (let i = 0; i < labs.length; i++)
      for (let j = i + 1; j < labs.length; j++)
        max = Math.max(max, deltaE00(labs[i], labs[j]));
    out.push({ regionId: r.regionId, photos: r.perPhoto.length, maxDE00: max });
  }
  return out;
}
