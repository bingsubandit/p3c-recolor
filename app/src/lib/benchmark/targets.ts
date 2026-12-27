// Frozen evaluation targets and mask of a registered piece (project/research/stage1-plan-2026-12-15.md, section 3).
// Predictor-free by construction: this file imports no light-model, filament, set, optimizer or store code
// (importGraph.test.ts walks the graph) and `buildTargets` has no model or base parameter. A target is the
// reference-relative reading `rel` = (raw - K) / (W - K) per channel (unfloored), aggregated over the accepted
// photos of a physical region. Invalid observations are kept with their reasons, outside the score.
// Output: canonical JSON (sorted keys), each file with its own sha256.
import type { RGB } from '../color';
import {
  DECODER_VERSION,
  MEASURE_VERSION,
  type CellReading,
  type PhotoReading,
} from './intake';
import type { Piece, Region } from './registry';
import { sha256Hex } from './registrationCache';

export const TARGETS_SCHEMA = 'targets-v1';
export const MASK_SCHEMA = 'mask-v1';
/**
 * The photo-combination rule of the Dec 13 pre-registration (app/sims/lib/combineRegistered2026-12-13.ts: the
 * median of the accepted photos of a cell, a Huber centre from four photos on) applied to `rel` instead of `lin`.
 * Copied here so the targets never import the app's evolving combine.ts.
 */
export const COMBINE_RULE_ID = 'registered-2026-12-13-on-rel';
export const REL_DEFINITION =
  'per channel (raw - K) / (W - K), K and W the cell own assigned strips (W after the bleed factor), unfloored';

const HUBER_K = 1.345;
const MAD_TO_SIGMA = 1 / 0.6745;
const GUARD_CHI2_P = 0.01;

function median(a: readonly number[]): number {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
}

function normalUpper(p: number): number {
  const t = Math.sqrt(-2 * Math.log(p));
  return (
    t -
    (2.515517 + 0.802853 * t + 0.010328 * t * t) /
      (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t)
  );
}

function chi2Upper(k: number, p: number): number {
  if (k <= 1) return normalUpper(p / 2) ** 2;
  if (k === 2) return -2 * Math.log(p);
  const z = normalUpper(p);
  const c = 2 / (9 * k);
  return k * (1 - c + z * Math.sqrt(c)) ** 3;
}

/** Centre of the photos' values: the median, a Huber M-estimate from four values on. */
export function centre(values: readonly number[]): number {
  const n = values.length;
  if (n < 4) return median(values);
  const m = median(values);
  const s = MAD_TO_SIGMA * median(values.map((v) => Math.abs(v - m)));
  if (!(s > 0)) return m;
  let mu = m;
  for (let it = 0; it < 50; it++) {
    const next =
      mu +
      values.reduce((a, v) => {
        const r = (v - mu) / s;
        return a + s * Math.max(-HUBER_K, Math.min(HUBER_K, r));
      }, 0) /
        n;
    if (Math.abs(next - mu) < 1e-12 * Math.max(1, Math.abs(mu))) return next;
    mu = next;
  }
  return mu;
}

/** Do the photos' values of one cell disagree beyond their own standard errors (chi-square at p = 0.01)? */
function disagree(values: readonly number[], ses: readonly number[]): boolean {
  const n = values.length;
  if (n < 2) return false;
  const w = ses.map((s) => 1 / Math.max(1e-12, s) ** 2);
  const ws = w.reduce((a, b) => a + b, 0);
  const mu = values.reduce((s, v, i) => s + w[i] * v, 0) / ws;
  const chi2 = values.reduce((s, v, i) => s + w[i] * (v - mu) ** 2, 0);
  return chi2 > chi2Upper(n - 1, GUARD_CHI2_P);
}

export interface Observation {
  photo: string;
  rel: RGB;
  relSe: RGB;
  refK: RGB;
  refW: RGB;
  stripK: number | null;
  stripW: number | null;
  norm: string;
}
export interface TargetRegion {
  regionId: string;
  perPhoto: Observation[];
  combined: {
    rel: RGB;
    /** inverse-variance combination of the photos' standard errors, per channel */
    se: RGB;
    /** largest minus smallest photo value, per channel */
    spread: RGB;
    n: number;
    photos: string[];
  } | null;
  /** ok | single (one photo) | disagree (photos differ beyond their errors) | none (no valid observation) */
  status: 'ok' | 'single' | 'disagree' | 'none';
}
export interface Rejected {
  photo: string;
  /** null: the whole photo */
  regionId: string | null;
  reason: string;
}
export interface TargetTable {
  /** targets-v1 here; targets-v2 (targetsV2.ts) is structurally a TargetTable with more fields */
  schema: string;
  header: {
    pieceId: string;
    designSha256: string;
    layoutSha256: string | null;
    photos: { name: string; storedSha256: string; status: string }[];
    decoderVersion: string;
    detectorVersion: string;
    measureVersion: string;
    combineRuleId: string;
    relDefinition: string;
  };
  regions: TargetRegion[];
  rejected: Rejected[];
}

export interface PurposeMask {
  /** the registry's role of the region for this route: fit, development, validation, confirmation, reference */
  role: string;
  /** a valid target exists */
  valid: boolean;
  /** the region counts in a score of this route: valid and its role is not fit or reference */
  inScore: boolean;
  reason: string;
}
export interface MaskTable {
  schema: string;
  pieceId: string;
  regions: {
    regionId: string;
    estimate: PurposeMask;
    calibrated: PurposeMask;
  }[];
}

const RELATIVE_NORMS = ['kw', 'white', 'paper'];

function combine(obs: Observation[]): TargetRegion['combined'] {
  if (!obs.length) return null;
  const ch = (f: (o: Observation) => RGB, c: number) => obs.map((o) => f(o)[c]);
  const rel = [0, 1, 2].map((c) =>
    centre(ch((o) => o.rel, c)),
  ) as unknown as RGB;
  const se = [0, 1, 2].map((c) =>
    Math.sqrt(
      1 /
        ch((o) => o.relSe, c).reduce(
          (a, s) => a + 1 / Math.max(1e-12, s) ** 2,
          0,
        ),
    ),
  ) as unknown as RGB;
  const spread = [0, 1, 2].map((c) => {
    const v = ch((o) => o.rel, c);
    return Math.max(...v) - Math.min(...v);
  }) as unknown as RGB;
  return { rel, se, spread, n: obs.length, photos: obs.map((o) => o.photo) };
}

const lumaOf = (v: RGB) => (v[0] + v[1] + v[2]) / 3;
const seOf = (v: RGB) => Math.hypot(v[0], v[1], v[2]) / 3;

const obsOf = (photo: string, c: CellReading): Observation => ({
  photo,
  rel: c.rel,
  relSe: c.relSe,
  refK: c.refK,
  refW: c.refW,
  stripK: c.stripK,
  stripW: c.stripW,
  norm: c.norm,
});

/** The readings of a piece's photos (intake output) to the target table; no model, no bases. */
export function buildTargetTable(
  piece: Pick<Piece, 'pieceId' | 'design' | 'regions'>,
  readings: readonly PhotoReading[],
): TargetTable {
  if (!piece.design || !piece.regions)
    throw new Error(`${piece.pieceId}: no design or regions`);
  const rejected: Rejected[] = [];
  for (const r of readings) {
    if (r.status === 'refused')
      rejected.push({
        photo: r.photo,
        regionId: null,
        reason: r.reasons.join('; '),
      });
    for (const u of r.status === 'accepted' ? r.unreadable : [])
      rejected.push({ photo: r.photo, regionId: u.regionId, reason: u.reason });
  }
  const regions: TargetRegion[] = [];
  for (const reg of piece.regions.filter((x) => x.kind === 'cell')) {
    const perPhoto: Observation[] = [];
    for (const r of readings) {
      if (r.status !== 'accepted') continue;
      const c = r.cells.find((x) => x.regionId === reg.regionId);
      if (!c) continue;
      if (!RELATIVE_NORMS.includes(c.norm)) {
        rejected.push({
          photo: r.photo,
          regionId: reg.regionId,
          reason: `normalisation ${c.norm} has no reference-relative scale`,
        });
        continue;
      }
      perPhoto.push(obsOf(r.photo, c));
    }
    const combined = combine(perPhoto);
    const dis =
      perPhoto.length > 1 &&
      disagree(
        perPhoto.map((o) => lumaOf(o.rel)),
        perPhoto.map((o) => seOf(o.relSe)),
      );
    regions.push({
      regionId: reg.regionId,
      perPhoto,
      combined,
      status: !combined
        ? 'none'
        : dis
          ? 'disagree'
          : perPhoto.length === 1
            ? 'single'
            : 'ok',
    });
  }
  return {
    schema: TARGETS_SCHEMA,
    header: {
      pieceId: piece.pieceId,
      designSha256: piece.design.sha256,
      layoutSha256: piece.design.layoutSha256 ?? null,
      photos: readings.map((r) => ({
        name: r.photo,
        storedSha256: r.storedSha256,
        status: r.status,
      })),
      decoderVersion: DECODER_VERSION,
      detectorVersion: [
        ...new Set(readings.map((r) => r.detectorVersion)),
      ].join('+'),
      measureVersion: readings[0]?.measureVersion ?? MEASURE_VERSION,
      combineRuleId: COMBINE_RULE_ID,
      relDefinition: REL_DEFINITION,
    },
    regions,
    rejected,
  };
}

function purpose(
  role: string,
  reg: Region,
  t: TargetRegion | undefined,
): PurposeMask {
  if (reg.kind !== 'cell')
    return {
      role,
      valid: false,
      inScore: false,
      reason: 'reference strip, not a target',
    };
  if (!t?.combined)
    return {
      role,
      valid: false,
      inScore: false,
      reason: 'no valid observation in any photo',
    };
  const scored = role !== 'fit' && role !== 'reference';
  return {
    role,
    valid: true,
    inScore: scored,
    reason: scored
      ? t.status === 'disagree'
        ? 'valid; photos disagree beyond their errors'
        : 'valid'
      : `valid but ${role} data, not scored on this route`,
  };
}

/** The mask: per region and route, whether a valid target exists and whether it counts in a score. */
export function buildMaskTable(
  piece: Pick<Piece, 'pieceId' | 'regions'>,
  table: TargetTable,
): MaskTable {
  return {
    schema: MASK_SCHEMA,
    pieceId: piece.pieceId,
    regions: (piece.regions ?? []).map((reg) => {
      const t = table.regions.find((x) => x.regionId === reg.regionId);
      return {
        regionId: reg.regionId,
        estimate: purpose(reg.eligibility.estimate, reg, t),
        calibrated: purpose(reg.eligibility.calibrated, reg, t),
      };
    }),
  };
}

/** JSON with sorted keys and no insignificant whitespace but a final newline: the bytes that are hashed. */
export function canonicalJson(v: unknown): string {
  const sort = (x: unknown): unknown =>
    Array.isArray(x)
      ? x.map(sort)
      : x && typeof x === 'object'
        ? Object.fromEntries(
            Object.keys(x)
              .sort()
              .map((k) => [k, sort((x as Record<string, unknown>)[k])]),
          )
        : x;
  return `${JSON.stringify(sort(v))}\n`;
}

export interface BuiltTargets {
  targets: TargetTable;
  mask: MaskTable;
  targetsJson: string;
  maskJson: string;
  targetsSha256: string;
  maskSha256: string;
}

/**
 * Targets and mask of a piece from its photo readings, each as canonical JSON with its own hash. The signature
 * has no model and no bases; the readings' `fitInput` is never touched.
 */
export function buildTargets(
  piece: Pick<Piece, 'pieceId' | 'design' | 'regions'>,
  readings: readonly PhotoReading[],
): BuiltTargets {
  const targets = buildTargetTable(piece, readings);
  const mask = buildMaskTable(piece, targets);
  const targetsJson = canonicalJson(targets);
  const maskJson = canonicalJson(mask);
  return {
    targets,
    mask,
    targetsJson,
    maskJson,
    targetsSha256: sha256Hex(targetsJson),
    maskSha256: sha256Hex(maskJson),
  };
}
