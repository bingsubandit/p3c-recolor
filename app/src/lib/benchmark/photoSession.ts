// Photo-session intake and the leak decision rule (stage 2 step S7;
// project/calibration/photo-session-2026-12/protocol.md and preregistration.md). Predictor-free: reads reference-
// relative `rel` only, no light model, set or filament module (importGraph.test.ts walks this file).
//
// Design. k sessions, each with three conditions of the same card and framing: `normal` (front-lit, the capture set
// of that session), `back` (black occluder behind the card) and `top` (black occluder over the card's top face).
// Per cell and per occluder condition the paired difference of the session's readings, delta_s = rel(occluded, s) -
// rel(normal, s), is tested with the targets-v2 machinery on the differences: pooled between-session tau and its
// degrees of freedom (pooledTau), the weights 1 / (se^2 + tau^2) and the combined se (combinedSe), one z per channel,
// z^2 against F(1, nu) at the Bonferroni level alpha / 3 over the three channels (as agreement() in targetsV2.ts).
// The size of the change is the CIE dE00 between the cell's mean normal reading and the same reading plus the mean
// difference. The rule (preregistration.md) uses the median of that dE00 over the translucent (CMY-only) cells.
import { deltaE00, linToLab, type RGB } from '../color';
import { DISAGREE_ALPHA, combinedSe, fUpper, pooledTau } from './targetsV2';
import type { Observation, TargetTable } from './targets';
import type { Region } from './registry';

export const CONDITIONS = ['normal', 'back', 'top'] as const;
export type Condition = (typeof CONDITIONS)[number];
export const OCCLUDED = ['back', 'top'] as const;
export type Occluded = (typeof OCCLUDED)[number];

/** Sessions asked of the owner (plan section 4: k = 4) and photos per condition and session. */
export const SESSIONS = 4;
export const PHOTOS_PER_CONDITION: Record<Condition, number> = {
  normal: 4,
  back: 2,
  top: 2,
};
/** The release target T (plan v2). */
export const RELEASE_TARGET = 5;
/**
 * m_L = T (sqrt(10) / 3 - 1) = 0.2705 dE00: the S9 margin m. The leak is a one-signed mean shift, so it gets a
 * linear budget (5.4 % of T), not the quadrature budget T / 3 (preregistration amendment Dec 17 2026).
 */
export const LEAK_THRESHOLD = RELEASE_TARGET * (Math.sqrt(10) / 3 - 1);
/** The spread gate (S_a at most 1.5) and its share for between-session variation; reported only, never read by the verdict. */
export const SPREAD_GATE = 1.5;
export const VARIATION_SHARE = SPREAD_GATE / 3;

// ---- file classification ------------------------------------------------------------------------------------------

export interface FileLabel {
  file: string;
  session: number;
  condition: Condition;
  /** 1-based position among the photos of this session and condition */
  shot: number;
}

const NAME = /^s([1-9]\d*)_(normal|back|top)_(\d+)(?:\.[A-Za-z0-9]+)?$/i;

/** `s2_back_1.dng` -> session 2, condition back, shot 1; null when the name does not follow the protocol. */
export function parseName(file: string): FileLabel | null {
  const m = NAME.exec(file.replace(/^.*[\\/]/, ''));
  if (!m) return null;
  return {
    file,
    session: Number(m[1]),
    condition: m[2].toLowerCase() as Condition,
    shot: Number(m[3]),
  };
}

/** The fallback sheet: lines `file,session,condition` (a header line and blank lines are skipped). */
export function parseSheet(csv: string): FileLabel[] {
  const out: FileLabel[] = [];
  const seen = new Map<string, number>();
  csv.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const [file, s, c] = t.split(',').map((x) => x.trim());
    if (i === 0 && /^file$/i.test(file)) return;
    const session = Number(s);
    const condition = c?.toLowerCase() as Condition;
    if (
      !file ||
      !Number.isInteger(session) ||
      session < 1 ||
      !(CONDITIONS as readonly string[]).includes(condition)
    )
      throw new Error(`sheet line ${i + 1}: expected file,session,condition`);
    const key = `${session}/${condition}`;
    const shot = (seen.get(key) ?? 0) + 1;
    seen.set(key, shot);
    out.push({ file, session, condition, shot });
  });
  return out;
}

export interface Coverage {
  problems: string[];
  /** sessions that have a normal capture and at least one occluded capture */
  usableSessions: number[];
}

/** Does the set of labelled files match the protocol? Problems are reported, never silently repaired. */
export function checkCoverage(labels: readonly FileLabel[]): Coverage {
  const problems: string[] = [];
  const count = (s: number, c: Condition) =>
    labels.filter((l) => l.session === s && l.condition === c).length;
  const sessions = [...new Set(labels.map((l) => l.session))].sort(
    (a, b) => a - b,
  );
  if (sessions.length !== SESSIONS)
    problems.push(
      `${sessions.length} sessions found, the protocol asks ${SESSIONS}`,
    );
  const names = labels.map((l) => l.file);
  if (new Set(names).size !== names.length)
    problems.push('a file name is listed twice');
  for (const s of sessions)
    for (const c of CONDITIONS)
      if (count(s, c) !== PHOTOS_PER_CONDITION[c])
        problems.push(
          `session ${s} ${c}: ${count(s, c)} photos, the protocol asks ${PHOTOS_PER_CONDITION[c]}`,
        );
  const usableSessions = sessions.filter(
    (s) => count(s, 'normal') > 0 && OCCLUDED.some((c) => count(s, c) > 0),
  );
  return { problems, usableSessions };
}

// ---- cell types and the pre-registered signs --------------------------------------------------------------------

export type CellType = 'pure' | 'mix' | 'white' | 'black';
export const CELL_TYPES: readonly CellType[] = [
  'pure',
  'mix',
  'white',
  'black',
];
/** Slots of the Dec 13 card (docs: legend.md): 1 Cyan, 2 Magenta, 3 Yellow, 4 Black, 5 White. */
export const BLACK_SLOT = 4;
export const WHITE_SLOT = 5;

/** Black anywhere in the recipe: black; else white anywhere: white; else one filament: pure; else a CMY mix. */
export function cellTypeOf(region: Pick<Region, 'recipeIntended'>): CellType {
  const comps = region.recipeIntended.comps;
  if (comps.includes(BLACK_SLOT)) return 'black';
  if (comps.includes(WHITE_SLOT)) return 'white';
  return comps.length === 1 ? 'pure' : 'mix';
}

/** Cell types that enter the decision: the translucent, CMY-only cells. */
export const TRANSLUCENT_TYPES: readonly CellType[] = ['pure', 'mix'];

/**
 * Predicted sign of the change of rel when the back or top light is blocked, from the physics of
 * preregistration.md (elasticities +0.57 pure, +0.15 mixes, +0.04 white; black is opaque). -1: rel falls (less
 * light leaves the front face). 0: no sign predicted (white cells: the leak share equals that of the white reference
 * strip they are normalised by, so it cancels to first order; black: no leak).
 */
export const PREDICTED_SIGN: Record<CellType, -1 | 0> = {
  pure: -1,
  mix: -1,
  white: 0,
  black: 0,
};
/** Predicted ordering of the size of the change (median dE00), largest first. */
export const PREDICTED_ORDER: readonly CellType[] = [
  'pure',
  'mix',
  'white',
  'black',
];

// ---- per-capture observations -------------------------------------------------------------------------------------

/** One capture's combined cell reading: the frozen centre over its photos (targets.ts), from a TargetTable. */
export interface CaptureCells {
  session: number;
  condition: Condition;
  cells: Map<string, { rel: RGB; se: RGB }>;
  /** photos of this capture: accepted and refused */
  photos: { name: string; status: string }[];
}

export function captureCells(
  session: number,
  condition: Condition,
  table: Pick<TargetTable, 'regions' | 'header'>,
): CaptureCells {
  const cells = new Map<string, { rel: RGB; se: RGB }>();
  for (const r of table.regions)
    if (r.combined)
      cells.set(r.regionId, { rel: r.combined.rel, se: r.combined.se });
  return {
    session,
    condition,
    cells,
    photos: table.header.photos.map((p) => ({
      name: p.name,
      status: p.status,
    })),
  };
}

// ---- statistics ----------------------------------------------------------------------------------------------------

const clamp01 = (v: RGB): RGB =>
  v.map((x) => Math.min(1, Math.max(0, x))) as unknown as RGB;
/** dE00 of two rel readings read as linear-light RGB, each clamped to [0, 1] (rel is unfloored; Lab needs the domain). */
export const dE00Rel = (a: RGB, b: RGB): number =>
  deltaE00(linToLab(clamp01(a)), linToLab(clamp01(b)));

const median = (a: readonly number[]): number => {
  if (!a.length) return NaN;
  const s = [...a].sort((x, y) => x - y);
  const n = s.length;
  return n % 2 ? s[n >> 1] : (s[n / 2 - 1] + s[n / 2]) / 2;
};

/** Median over session pairs of the dE00 between the base reading shifted by each session's raw paired change. */
function pairwise(base: RGB, diffs: readonly Observation[]): number {
  const shifted = diffs.map(
    (o) => base.map((v, c) => v + o.rel[c]) as unknown as RGB,
  );
  const d: number[] = [];
  for (let i = 0; i < shifted.length; i++)
    for (let j = i + 1; j < shifted.length; j++)
      d.push(dE00Rel(shifted[i], shifted[j]));
  return median(d);
}

export interface CellChange {
  regionId: string;
  type: CellType;
  /** paired sessions behind the cell */
  n: number;
  /** weighted mean of the paired differences, occluded minus normal, per channel */
  delta: RGB;
  se: RGB;
  z: RGB;
  /** the mean normal reading and the size of the change in dE00 */
  dE00: number;
  /** any channel beyond its Bonferroni limit */
  significant: boolean;
  /** mean of the three channel differences (the sign statistic) */
  meanDelta: number;
  /** reported only: median over session pairs s < s' of dE00 between base + delta_s and base + delta_s' (NaN with < 2 sessions) */
  pairwiseDE00: number;
}

export interface ConditionResult {
  condition: Occluded;
  cells: CellChange[];
  tau: RGB;
  nu: RGB;
  /** sessions with both the normal and this occluded capture */
  sessions: number[];
}

const obsOf = (photo: string, rel: RGB, relSe: RGB): Observation => ({
  photo,
  rel,
  relSe,
  refK: [0, 0, 0],
  refW: [0, 0, 0],
  stripK: null,
  stripW: null,
  norm: 'kw',
});

/** Paired change of every cell under one occluder, over the sessions that have both captures. */
export function conditionChanges(
  captures: readonly CaptureCells[],
  condition: Occluded,
  regions: readonly Pick<Region, 'regionId' | 'kind' | 'recipeIntended'>[],
  alpha = DISAGREE_ALPHA,
): ConditionResult {
  const get = (s: number, c: Condition) =>
    captures.find((x) => x.session === s && x.condition === c);
  const sessions = [
    ...new Set(
      captures.filter((x) => x.condition === condition).map((x) => x.session),
    ),
  ]
    .filter((s) => get(s, 'normal'))
    .sort((a, b) => a - b);
  const cellRegions = regions.filter((r) => r.kind === 'cell');
  // per cell: the paired differences as observations (se of a difference: the two captures' se in quadrature)
  const series = cellRegions.map((reg) => {
    const diffs: Observation[] = [];
    const normals: RGB[] = [];
    for (const s of sessions) {
      const n = get(s, 'normal')!.cells.get(reg.regionId);
      const o = get(s, condition)!.cells.get(reg.regionId);
      if (!n || !o) continue;
      diffs.push(
        obsOf(
          `s${s}`,
          [0, 1, 2].map((c) => o.rel[c] - n.rel[c]) as unknown as RGB,
          [0, 1, 2].map((c) => Math.hypot(o.se[c], n.se[c])) as unknown as RGB,
        ),
      );
      normals.push(n.rel);
    }
    return { reg, diffs, normals };
  });
  const pooled = pooledTau(series.map((x) => x.diffs));
  const cells: CellChange[] = [];
  for (const { reg, diffs, normals } of series) {
    if (!diffs.length) continue;
    const se = combinedSe(diffs, pooled.tau);
    const delta = [0, 1, 2].map((c) => {
      const w = diffs.map(
        (o) => 1 / (Math.max(1e-12, o.relSe[c]) ** 2 + pooled.tau[c] ** 2),
      );
      const sw = w.reduce((a, b) => a + b, 0);
      return diffs.reduce((s, o, i) => s + w[i] * o.rel[c], 0) / sw;
    }) as unknown as RGB;
    const z = [0, 1, 2].map((c) => delta[c] / se[c]) as unknown as RGB;
    const limit = [0, 1, 2].map((c) => fUpper(1, pooled.nu[c], alpha / 3));
    const base = [0, 1, 2].map(
      (c) => normals.reduce((s, v) => s + v[c], 0) / normals.length,
    ) as unknown as RGB;
    const moved = base.map((v, c) => v + delta[c]) as unknown as RGB;
    cells.push({
      regionId: reg.regionId,
      type: cellTypeOf(reg),
      n: diffs.length,
      delta,
      se,
      z,
      dE00: dE00Rel(base, moved),
      significant: z.some((v, c) => v * v > limit[c]),
      meanDelta: (delta[0] + delta[1] + delta[2]) / 3,
      pairwiseDE00: pairwise(base, diffs),
    });
  }
  return { condition, cells, tau: pooled.tau, nu: pooled.nu, sessions };
}

// ---- the decision rule ---------------------------------------------------------------------------------------------

export interface TypeSummary {
  type: CellType;
  nCells: number;
  medianDE00: number;
  /** reported only: median over the type's cells of pairwiseDE00 */
  medianPairwiseDE00: number;
  /** median over the type's cells of the mean channel difference (negative: rel fell) */
  medianDelta: number;
  nSignificantNegative: number;
  nSignificantPositive: number;
  predictedSign: -1 | 0;
}

export type Verdict =
  | 'leak matters'
  | 'below threshold'
  | 'inconclusive: change not distinguishable from noise'
  | 'inconclusive: sign contradicts the physics'
  | 'inconclusive: fewer than 2 paired sessions or no readable translucent cell';

export interface ConditionDecision {
  condition: Occluded;
  types: TypeSummary[];
  /** median dE00 over the translucent cells */
  medianDE00: number;
  /** share of the translucent cells with a significant change */
  significantShare: number;
  threshold: number;
  /** reported only, not read by the verdict: median pairwiseDE00 over the translucent cells, and its share of the spread gate */
  variationMedian: number;
  variationShare: number;
  verdict: Verdict;
  orderAsPredicted: boolean;
}

export function decideCondition(res: ConditionResult): ConditionDecision {
  const types = CELL_TYPES.map((type): TypeSummary => {
    const cs = res.cells.filter((c) => c.type === type);
    return {
      type,
      nCells: cs.length,
      medianDE00: median(cs.map((c) => c.dE00)),
      medianPairwiseDE00: median(cs.map((c) => c.pairwiseDE00)),
      medianDelta: median(cs.map((c) => c.meanDelta)),
      nSignificantNegative: cs.filter(
        (c) => c.significant && c.meanDelta < 0,
      ).length,
      nSignificantPositive: cs.filter(
        (c) => c.significant && c.meanDelta > 0,
      ).length,
      predictedSign: PREDICTED_SIGN[type],
    };
  });
  const tr = res.cells.filter((c) => TRANSLUCENT_TYPES.includes(c.type));
  const medianDE00 = median(tr.map((c) => c.dE00));
  const significantShare = tr.length
    ? tr.filter((c) => c.significant).length / tr.length
    : NaN;
  const pure = types.find((t) => t.type === 'pure')!;
  const mix = types.find((t) => t.type === 'mix')!;
  let verdict: Verdict;
  if (res.sessions.length < 2 || !tr.length || !Number.isFinite(medianDE00))
    verdict =
      'inconclusive: fewer than 2 paired sessions or no readable translucent cell';
  else if (!(medianDE00 >= LEAK_THRESHOLD)) verdict = 'below threshold';
  else if (pure.medianDelta > 0 || mix.medianDelta > 0)
    verdict = 'inconclusive: sign contradicts the physics';
  else if (!(significantShare > 0.5))
    verdict = 'inconclusive: change not distinguishable from noise';
  else verdict = 'leak matters';
  const sizes = PREDICTED_ORDER.map(
    (t) => types.find((x) => x.type === t)!.medianDE00,
  ).filter((v) => Number.isFinite(v));
  return {
    condition: res.condition,
    types,
    medianDE00,
    significantShare,
    threshold: LEAK_THRESHOLD,
    variationMedian: median(tr.map((c) => c.pairwiseDE00)),
    variationShare: VARIATION_SHARE,
    verdict,
    orderAsPredicted: sizes.every((v, i) => i === 0 || sizes[i - 1] >= v),
  };
}

export type Outcome =
  'back skin and top cap' | 'back skin' | 'top cap' | 'neither' | 'undecided';

export function outcomeOf(decisions: readonly ConditionDecision[]): Outcome {
  const by = (c: Occluded) => decisions.find((d) => d.condition === c);
  const b = by('back');
  const t = by('top');
  if (!b || !t || [b, t].some((d) => d.verdict.startsWith('inconclusive')))
    return 'undecided';
  const back = b.verdict === 'leak matters';
  const top = t.verdict === 'leak matters';
  return back && top
    ? 'back skin and top cap'
    : back
      ? 'back skin'
      : top
        ? 'top cap'
        : 'neither';
}

/** The decision table as Markdown (no colour values: sizes in dE00, signs and counts only). */
export function renderDecision(
  decisions: readonly ConditionDecision[],
  outcome: Outcome,
  info: { sessions: number[]; problems: string[] },
): string {
  const f = (v: number) => (Number.isFinite(v) ? v.toFixed(2) : 'n/a');
  const lines = [
    '# Photo session: leak decision',
    '',
    `Sessions used: ${info.sessions.join(', ') || 'none'}. Threshold m_L = T (sqrt(10)/3 - 1) = ${LEAK_THRESHOLD.toFixed(2)} dE00 (linear budget, amendment Dec 17; T = ${RELEASE_TARGET}).`,
    `**Outcome: ${outcome}.**`,
    '',
  ];
  if (info.problems.length)
    lines.push('Problems:', ...info.problems.map((p) => `- ${p}`), '');
  for (const d of decisions) {
    lines.push(
      `## ${d.condition}`,
      '',
      `Translucent (pure and mix) cells: median dE00 ${f(d.medianDE00)}, significant share ${f(d.significantShare)}, verdict: ${d.verdict}. Size order as predicted: ${d.orderAsPredicted ? 'yes' : 'no'}.`,
      '',
      `Between-session variation (median pairwise dE00 over the translucent cells): ${f(d.variationMedian)} against ${f(d.variationShare)} (share of the spread gate); reported, not part of the rule.`,
      '',
      '| cell type | cells | median dE00 | median pairwise dE00 | median change of rel | significant, fell | significant, rose | predicted sign |',
      '| --- | --- | --- | --- | --- | --- | --- | --- |',
      ...d.types.map(
        (t) =>
          `| ${t.type} | ${t.nCells} | ${f(t.medianDE00)} | ${f(t.medianPairwiseDE00)} | ${f(t.medianDelta)} | ${t.nSignificantNegative} | ${t.nSignificantPositive} | ${t.predictedSign < 0 ? 'falls' : 'none predicted'} |`,
      ),
      '',
    );
  }
  return `${lines.join('\n')}\n`;
}
