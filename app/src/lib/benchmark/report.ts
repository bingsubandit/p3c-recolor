// Manifest and report of the production scorecard (plan v2 "Reporting contract"; stage 1 plan, steps 5 and 7).
// `buildManifest` turns scored arms and the registry data into one machine-readable manifest in which every metric
// slot of the contract appears with a value or `unknown` plus a reason; `renderReport` writes the concise
// report.md; `validateManifest` checks a manifest against the committed schema (manifest.schema.json).
// No cell colour (predicted, measured or relative) is written: only errors and signed residuals.
import Ajv from 'ajv';
import { noPredict, type PredictRecord } from '../lightmodel/predictApi';
import schema from './manifest.schema.json';
import {
  LOWER_BOUND_PHOTONS,
  CALIBRATED_REFERENCE_PHOTONS,
  REFERENCE_PHOTONS,
  REFERENCE_WORKERS,
} from './photons';
import type { AssignSummary } from './assign';
import type { CalibratedRunInput } from './calibratedRun';
import type { ExportAttempt } from './exportRun';
import type { Piece } from './registry';
import {
  CONVENTION_PRIMARY,
  CONVENTION_SENSITIVITY,
  P90_MIN_N,
  captureRepeatability,
  conventionSensitivity,
  type ArmScore,
  type ConventionScore,
  type StratumStats,
} from './score';
import type { TargetTable } from './targets';

export const MANIFEST_SCHEMA = 'manifest-v1';

export interface Slot {
  id: string;
  title: string;
  status: 'value' | 'unknown';
  value?: unknown;
  reason?: string;
}
/** Every metric slot of the reporting contract, in this order; a manifest without one of them is invalid. */
export const METRIC_SLOT_IDS = [
  'prediction-error',
  'individual-errors',
  'signed-residuals',
  'median',
  'p90',
  'worst',
  'distinct-recipes',
  'independent-prints',
  'photons-and-photos',
  'exclusions',
  'calibrated-prediction-error',
  'gamut-assignment-error',
  'target-to-print-error',
  'repeatability-capture',
  'repeatability-calibration',
  'repeatability-print-to-print',
  'cost-grams',
  'cost-purge',
  'cost-machine-time',
  'cost-fit-time',
  'cost-manual-minutes',
  'reliability-rejected-captures',
  'reliability-unreadable-regions',
  'reliability-failed-exports',
  'sliced-recipe-agreement',
] as const;

export interface ArmInput {
  score: ArmScore;
  predictionsPath: string;
  predictionsSha256: string;
  buildMs?: number;
  /** predict route and snapshot id the arm's numbers came from (1A M5) */
  predict?: PredictRecord;
}
export interface PieceReportInput {
  piece: Piece;
  targets: TargetTable;
  targetsSha256: string;
  maskSha256: string;
}
export interface ManifestInput {
  /** quick (committed targets) or full (decoded photos) */
  mode: string;
  commit: string | null;
  /** where the targets came from, for example "frozen targets-v1 ... sha256 ..."; shown in manifest and report */
  targetsInput?: string;
  pieces: PieceReportInput[];
  arms: ArmInput[];
  /** calibrated arm results, absent until stage 1 step 9 */
  calibratedArms?: ArmInput[];
  /** gamut and assignment error per arm on the fixed target list (stage 1 step 10); absent = not run */
  assignment?: AssignmentInput;
  /** export attempts of the bundled painted cube, one per arm (stage 1 step 10); absent = no export ran */
  exports?: ExportsInput;
  /** the committed calibrated run (stage 1 step 9, Actions) merged into this scorecard; absent = none merged */
  calibratedRun?: CalibratedRunInput;
  /** the fit search the app's calibration uses by default in this build, recorded so a later default is visible */
  fitSearch?: string;
  /** the prediction configuration (stage 2 S0): `predictionConfigRecord()` of predictionConfig.ts */
  predictionConfig?: {
    schema: string;
    file: string;
    sha256: string;
    items: number;
    open: string[];
  };
}
export interface AssignmentInput {
  targetsFile: string;
  targetsSha256: string;
  arms: AssignSummary[];
  /** arms whose table could not be built, with the reason (never dropped) */
  failed: { arm: string; error: string }[];
}
export interface ExportsInput {
  file: string;
  attempts: ExportAttempt[];
}

const value = (id: string, title: string, v: unknown): Slot => ({
  id,
  title,
  status: 'value',
  value: v,
});
const unknown = (id: string, title: string, reason: string): Slot => ({
  id,
  title,
  status: 'unknown',
  reason,
});

/** The role label of an arm's scored regions. Only validation or confirmation data may be called validation. */
export function honestyLabel(roles: readonly string[]): string {
  if (!roles.length) return 'unknown (no scored region)';
  if (roles.every((r) => r === 'development'))
    return 'development (opened data, never validation)';
  if (roles.every((r) => r === 'validation' || r === 'confirmation'))
    return roles.join(' + ');
  return `mixed: ${roles.join(' + ')}`;
}

const allOf = (c: ConventionScore): StratumStats =>
  c.strata.find((s) => s.stratum === 'all')!;

function slots(input: ManifestInput): Slot[] {
  const scored = input.arms.filter(
    (a) => allOf(a.score.conventions.primary).status === 'scored',
  );
  const none = 'no arm scored a region (no scored region on this route)';
  const perArm = (pick: (s: StratumStats) => unknown) =>
    scored.map((a) => ({
      arm: a.score.arm,
      ...Object(pick(allOf(a.score.conventions.primary))),
    }));
  const scoredSlot = (
    id: string,
    title: string,
    pick: (s: StratumStats) => unknown,
  ) =>
    scored.length ? value(id, title, perArm(pick)) : unknown(id, title, none);
  const pieces = input.pieces;
  const sums = (f: (p: Piece) => number | null | undefined) => {
    const v = pieces.map((p) => f(p.piece));
    return v.some((x) => x == null)
      ? null
      : v.reduce((a: number, b) => a + (b as number), 0);
  };
  const costOf = (p: Piece) =>
    (p.cost ?? {}) as Record<string, number | null | undefined>;
  const grams = sums((p) => costOf(p).gramsTotal);
  const main = sums((p) => costOf(p).gramsMain);
  const printS = sums((p) => costOf(p).printS);
  const flushS = sums((p) => costOf(p).flushS);
  const manual = sums((p) => costOf(p).manualMin);
  const rejected = pieces.flatMap((p) =>
    p.targets.rejected.map((r) => ({ pieceId: p.piece.pieceId, ...r })),
  );
  const photoLevel = rejected.filter((r) => r.regionId === null);
  const regionLevel = rejected.filter((r) => r.regionId !== null);
  const noTarget = pieces.flatMap((p) =>
    p.targets.regions
      .filter((r) => r.status === 'none')
      .map((r) => `${p.piece.pieceId}/${r.regionId}`),
  );
  const rep = pieces.flatMap((p) => captureRepeatability(p.targets));
  const exclusions = [
    ...new Map(
      input.arms
        .flatMap((a) => a.score.exclusions)
        .map((e) => [`${e.pieceId}/${e.regionId}/${e.kind}`, e]),
    ).values(),
  ];
  const byDesign = new Map<string, Set<string>>();
  for (const p of pieces) {
    const k = p.piece.design?.sha256 ?? p.piece.pieceId;
    byDesign.set(k, (byDesign.get(k) ?? new Set()).add(p.piece.pieceId));
  }
  const maxPrints = Math.max(0, ...[...byDesign.values()].map((s) => s.size));
  return [
    scoredSlot(
      'prediction-error',
      'Prediction error of the estimate route (all scored regions, primary convention)',
      (s) => ({
        n: s.n,
        median: s.median,
        p90: s.p90,
        worst: s.worst?.dE00 ?? null,
      }),
    ),
    scoredSlot(
      'individual-errors',
      'Individual errors (dE00 per region)',
      (s) => ({
        errors: s.errors.map((e) => ({
          region: `${e.pieceId}/${e.regionId}`,
          dE00: e.dE00,
        })),
      }),
    ),
    scoredSlot(
      'signed-residuals',
      'Signed Lab residuals, predicted minus measured',
      (s) => ({
        mean: s.meanResidual,
        regions: s.errors.map((e) => ({
          region: `${e.pieceId}/${e.regionId}`,
          dLab: e.dLab,
        })),
      }),
    ),
    scoredSlot('median', 'Median error', (s) => ({ median: s.median })),
    scoredSlot('p90', `p90 (descriptive below ${P90_MIN_N} regions)`, (s) => ({
      p90: s.p90,
      descriptive: s.p90Descriptive,
    })),
    scoredSlot('worst', 'Worst result', (s) => ({ worst: s.worst })),
    scoredSlot('distinct-recipes', 'Distinct recipes', (s) => ({
      distinctRecipes: s.distinctRecipes,
    })),
    scoredSlot('independent-prints', 'Independent prints', (s) => ({
      independentPrints: s.independentPrints,
    })),
    scoredSlot(
      'photons-and-photos',
      'Photos behind the scored regions',
      (s) => ({ photos: s.photos }),
    ),
    value('exclusions', 'Exclusions (every unscored region, with its reason)', {
      count: exclusions.filter((e) => e.kind !== 'reference').length,
      references: exclusions.filter((e) => e.kind === 'reference').length,
      byKind: exclusions.reduce<Record<string, number>>(
        (m, e) => ({ ...m, [e.kind]: (m[e.kind] ?? 0) + 1 }),
        {},
      ),
    }),
    input.calibratedArms?.length
      ? value(
          'calibrated-prediction-error',
          'Calibrated route, prediction error on unseen recipes',
          input.calibratedArms.map((a) => a.score.arm),
        )
      : unknown(
          'calibrated-prediction-error',
          'Calibrated route, prediction error on unseen recipes',
          input.calibratedRun
            ? `the calibrated run ${input.calibratedRun.dir} is merged (repeatability and fit time only): the card cells are fit data for it, so no card figure can be a prediction error, and no piece with unseen recipes exists yet`
            : 'no calibrated run is merged; the card cells are fit data for it, so no card figure can be a prediction error',
        ),
    input.assignment
      ? value('gamut-assignment-error', 'Gamut and assignment error (dE00)', {
          note: 'errors of the arm tables own predictions for a fixed target list; nothing was printed',
          targetsFile: input.assignment.targetsFile,
          targetsSha256: input.assignment.targetsSha256,
          arms: input.assignment.arms,
          failed: input.assignment.failed,
        })
      : unknown(
          'gamut-assignment-error',
          'Gamut and assignment error',
          'the assignment run (assign.ts) was not part of this run',
        ),
    unknown(
      'target-to-print-error',
      'Target-to-print error of optimizer-chosen recipes',
      'no optimizer-chosen recipe was printed',
    ),
    rep.length
      ? value(
          'repeatability-capture',
          'Capture repeatability: largest dE00 between the photos of one region (primary convention)',
          {
            regions: rep.length,
            median: [...rep.map((r) => r.maxDE00)].sort((a, b) => a - b)[
              Math.floor((rep.length - 1) / 2)
            ],
            worst: Math.max(...rep.map((r) => r.maxDE00)),
          },
        )
      : unknown(
          'repeatability-capture',
          'Capture repeatability',
          'no region was read in two or more photos',
        ),
    input.calibratedRun
      ? value(
          'repeatability-calibration',
          'Repeatability of independent calibrations (dE00 between predictions per recipe, descriptive)',
          {
            run: input.calibratedRun.dir,
            note: 'n = 2 independent capture sets; the card is fit data, so this is repeatability, not accuracy',
            groups: input.calibratedRun.repeatability,
          },
        )
      : unknown(
          'repeatability-calibration',
          'Repeatability of independent calibrations',
          'no calibrated run is merged into this scorecard (see docs/workflows/benchmark-replay.md, production scorecard)',
        ),
    maxPrints >= 2
      ? value('repeatability-print-to-print', 'Print-to-print repeatability', {
          printsOfOneDesign: maxPrints,
        })
      : unknown(
          'repeatability-print-to-print',
          'Print-to-print repeatability',
          'one print of each design',
        ),
    grams != null && main != null
      ? value('cost-grams', 'Filament used (g)', { main, total: grams })
      : unknown(
          'cost-grams',
          'Filament used (g)',
          'no slice record for a piece',
        ),
    grams != null && main != null
      ? value('cost-purge', 'Purge (g): total minus main', {
          purge: grams - main,
        })
      : unknown('cost-purge', 'Purge (g)', 'no slice record for a piece'),
    printS != null
      ? value('cost-machine-time', 'Machine time (s)', {
          print: printS,
          flush: flushS,
        })
      : unknown(
          'cost-machine-time',
          'Machine time (s)',
          'no slice record for a piece',
        ),
    input.calibratedRun
      ? value('cost-fit-time', 'Calibration fit and bake time (ms per run)', {
          run: input.calibratedRun.dir,
          runs: input.calibratedRun.fitMs.n,
          median: input.calibratedRun.fitMs.median,
          max: input.calibratedRun.fitMs.max,
          note: 'wall time on a GitHub Actions runner, fit plus bake',
        })
      : unknown(
          'cost-fit-time',
          'Calibration fit time',
          'no calibrated run is merged into this scorecard',
        ),
    manual != null
      ? value('cost-manual-minutes', 'Manual minutes', { minutes: manual })
      : unknown('cost-manual-minutes', 'Manual minutes', 'never recorded'),
    value('reliability-rejected-captures', 'Rejected captures (whole photos)', {
      count: photoLevel.length,
      photos: photoLevel.map((r) => ({
        piece: r.pieceId,
        photo: r.photo,
        reason: r.reason,
      })),
    }),
    value('reliability-unreadable-regions', 'Unreadable regions', {
      count: regionLevel.length + noTarget.length,
      readings: regionLevel.map((r) => ({
        piece: r.pieceId,
        photo: r.photo,
        region: r.regionId,
        reason: r.reason,
      })),
      regionsWithNoValidReading: noTarget,
    }),
    input.exports
      ? value('reliability-failed-exports', 'Failed exports', {
          exported: input.exports.file,
          attempts: input.exports.attempts.length,
          failed: input.exports.attempts.filter((a) => !a.ok).length,
          failures: input.exports.attempts
            .filter((a) => !a.ok)
            .map((a) => ({ arm: a.arm, reason: a.failure })),
          attemptsDetail: input.exports.attempts,
        })
      : unknown(
          'reliability-failed-exports',
          'Failed exports',
          'no export ran in this run (exportRun.ts was not part of it)',
        ),
    unknown(
      'sliced-recipe-agreement',
      'Sliced recipe agreement',
      'no headless Bambu slice of an exported file was parsed; check_3mf.py checks the structure only, not what the slicer prints',
    ),
  ];
}

function armEntry(a: ArmInput) {
  const s = a.score;
  const strip = (c: ConventionScore) => ({
    convention: {
      id: c.convention.id,
      bK: c.convention.bK,
      bW: c.convention.bW,
      note: c.convention.note,
    },
    strata: c.strata,
  });
  return {
    arm: s.arm,
    family: s.header.family,
    label: s.header.label,
    route: s.header.route,
    photons: s.header.photons,
    workers: s.header.workers,
    seed: s.header.seed,
    executedOn: s.header.executedOn,
    tableVersion: s.header.tableVersion,
    referencePhotons:
      s.header.photons === null
        ? null
        : s.header.photons ===
            (s.header.family === 'calibrated'
              ? CALIBRATED_REFERENCE_PHOTONS
              : REFERENCE_PHOTONS) && s.header.workers === REFERENCE_WORKERS,
    notes: s.header.notes,
    purpose: s.purpose,
    predictionsPath: a.predictionsPath,
    predictionsSha256: a.predictionsSha256,
    targetsSha256: s.hashes.targets,
    maskSha256: s.hashes.mask,
    roles: s.roles,
    honesty: honestyLabel(s.roles),
    buildMs: a.buildMs ?? null,
    predict: a.predict ?? noPredict('arm gave no predict record'),
    conventions: {
      primary: strip(s.conventions.primary),
      sensitivity: strip(s.conventions.sensitivity),
    },
    exclusions: s.exclusions,
  };
}

/** Status of the scorecard for tools/release_status.py: derived from the arms and slots, never typed by hand. */
function statusOf(input: ManifestInput, allSlots: Slot[]) {
  const arms = input.arms.map((a) => {
    const c = a.score.conventions.primary.strata;
    const get = (id: string) => c.find((x) => x.stratum === id);
    const stat = (x: StratumStats | undefined) =>
      x && x.status !== 'unknown'
        ? { n: x.n, median: x.median, p90: x.p90, worst: x.worst?.dE00 ?? null }
        : null;
    const asg = input.assignment?.arms.find((x) => x.arm === a.score.arm);
    return {
      arm: a.score.arm,
      family: a.score.header.family,
      honesty: honestyLabel(a.score.roles),
      all: stat(get('all')),
      dark: stat(get('dark')),
      assignment: asg
        ? {
            targets: asg.targets,
            outsideGamut: asg.outsideGamut,
            gamutMedian: asg.gamut.median,
            assignmentMedian: asg.assignment.median,
            totalMedian: asg.total.median,
          }
        : null,
    };
  });
  const unknowns = allSlots
    .filter((x) => x.status === 'unknown')
    .map((x) => ({ slot: x.id, reason: x.reason ?? '' }));
  const strataUnknown = input.arms[0]
    ? input.arms[0].score.conventions.primary.strata
        .filter((x) => x.status === 'unknown')
        .map((x) => ({ slot: `stratum:${x.stratum}`, reason: x.reason ?? '' }))
    : [];
  return {
    cardRole:
      'The Dec 13 card is opened development data, not a held-out score',
    arms,
    unknowns: [...unknowns, ...strataUnknown],
    counts: {
      arms: arms.length,
      slots: allSlots.length,
      values: allSlots.length - unknowns.length,
      unknown: unknowns.length,
    },
    calibratedRunMerged: input.calibratedRun?.dir ?? null,
  };
}

export function buildManifest(input: ManifestInput) {
  const allSlots = slots(input);
  const sens = conventionSensitivity(input.arms.map((a) => a.score));
  return {
    schema: MANIFEST_SCHEMA,
    mode: input.mode,
    commit: input.commit,
    targetsInput: input.targetsInput ?? null,
    photons: {
      workers: REFERENCE_WORKERS,
      reference: REFERENCE_PHOTONS,
      lowerBound: LOWER_BOUND_PHOTONS,
    },
    conventions: {
      primary: { id: CONVENTION_PRIMARY.id, note: CONVENTION_PRIMARY.note },
      sensitivity: {
        id: CONVENTION_SENSITIVITY.id,
        note: CONVENTION_SENSITIVITY.note,
      },
    },
    conventionSensitivity: sens,
    pieces: input.pieces.map((p) => ({
      pieceId: p.piece.pieceId,
      route: p.piece.route,
      honesty: p.piece.honesty.status,
      targetsSha256: p.targetsSha256,
      maskSha256: p.maskSha256,
      missing: p.piece.missing.map((m) => m.path),
    })),
    fitSearch: input.fitSearch ?? null,
    predictionConfig: input.predictionConfig ?? null,
    calibratedRun: input.calibratedRun ?? null,
    arms: input.arms.map(armEntry),
    slots: allSlots,
    status: statusOf(input, allSlots),
  };
}
export type Manifest = ReturnType<typeof buildManifest>;

const ajv = new Ajv({ allErrors: true, strict: false });
const validate = ajv.compile(schema);
/** Problems of a manifest against manifest.schema.json plus the slot list (empty: valid). */
export function validateManifest(m: unknown): string[] {
  const errs = validate(m)
    ? []
    : (validate.errors ?? []).map(
        (e) => `${e.instancePath || '/'} ${e.message}`,
      );
  const ids = new Set(
    ((m as { slots?: Slot[] })?.slots ?? []).map((s) => s.id),
  );
  for (const id of METRIC_SLOT_IDS)
    if (!ids.has(id)) errs.push(`slot ${id} is missing`);
  return errs;
}

const f2 = (x: number | null | undefined) =>
  typeof x === 'number' ? x.toFixed(2) : '-';

/** One line for the metric slot table: the value itself when it is short, else what it holds. */
function slotDetail(s: Slot): string {
  if (s.id === 'prediction-error') {
    const v = s.value as {
      arm: string;
      n: number;
      median: number;
      p90: number;
      worst: number;
    }[];
    return v
      .map(
        (a) =>
          `${a.arm}: n ${a.n}, median ${f2(a.median)}, p90 ${f2(a.p90)}, worst ${f2(a.worst)}`,
      )
      .join('; ');
  }
  const text = JSON.stringify(s.value);
  if (text.length <= 160) return text;
  const v = s.value as unknown;
  const n = Array.isArray(v)
    ? `${v.length} entries`
    : `${Object.keys(v as object).length} fields`;
  return `${n}, in manifest.json`;
}

/** The concise report.md of a manifest. */
export function renderReport(m: Manifest): string {
  const lines: string[] = [];
  lines.push('# Production scorecard', '');
  lines.push(
    `Mode ${m.mode}, commit ${m.commit ?? 'unknown'}. Photons: reference ${m.photons.reference} (the shipped slope photons of the estimate; calibrated arms: defaultPhotons of ${m.photons.workers} workers), lower bound ${m.photons.lowerBound}.`,
    `Targets input: ${m.targetsInput ?? 'not stated'}.`,
    `Primary convention ${m.conventions.primary.note}; sensitivity ${m.conventions.sensitivity.note}.`,
    `Fit search of the app's calibration (library default in this build): ${m.fitSearch ?? 'not recorded'}.`,
    `Prediction configuration: ${m.predictionConfig ? `${m.predictionConfig.schema}, sha256 ${m.predictionConfig.sha256} (${m.predictionConfig.items} items, ${m.predictionConfig.open.length} open)` : 'not recorded'}.`,
    '',
    `**${m.status.cardRole}.** ${m.pieces.map((p) => `${p.pieceId}: ${p.honesty}`).join('; ')}. ${m.arms.every((a) => a.honesty.startsWith('development')) ? 'Every score below is development data: the card influenced the design of the estimate route and is fit data for the calibrated one, so none of it is a validation or held-out result.' : ''}`,
    "Comparators (Bambu FilamentMixer, Prusa ColorMix as published and refit) are hex-only formulas scored on the same frozen targets and mask; the Prusa refit constants come from Prusa's own fitting set only.",
    '',
  );
  for (const a of m.arms) {
    lines.push(`## ${a.arm}: ${a.label}`, '');
    lines.push(
      `Route ${a.route}. Photons ${a.photons ?? 'n/a'}, workers ${a.workers ?? 'n/a'}, seed ${a.seed ?? 'n/a'}, run on ${a.executedOn}. Predictions sha256 ${a.predictionsSha256}.`,
      `Status of the scored regions: ${a.honesty}.`,
      '',
      '| stratum | n | median | p90 | worst | recipes | prints | photos | excluded | sensitivity median |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const s of a.conventions.primary.strata) {
      const t = a.conventions.sensitivity.strata.find(
        (x) => x.stratum === s.stratum,
      )!;
      lines.push(
        s.status === 'unknown'
          ? `| ${s.stratum} | unknown | - | - | - | - | - | - | ${s.excluded} | - |`
          : `| ${s.stratum} | ${s.n} | ${f2(s.median)} | ${f2(s.p90)}${s.p90Descriptive ? ' (descriptive)' : ''} | ${f2(s.worst?.dE00)} | ${s.distinctRecipes} | ${s.independentPrints} | ${s.photos} | ${s.excluded} | ${f2(t.median)} |`,
      );
    }
    const unk = a.conventions.primary.strata.filter(
      (s) => s.status === 'unknown',
    );
    if (unk.length)
      lines.push('', ...unk.map((s) => `- ${s.stratum}: unknown. ${s.reason}`));
    lines.push('');
  }
  const cs = m.conventionSensitivity;
  lines.push(
    `Ranking by median of all scored regions: primary ${cs.primary.join(' < ') || 'none'}; sensitivity ${cs.sensitivity.join(' < ') || 'none'}; convention-sensitive: ${cs.sensitive}${cs.reason ? ` (${cs.reason})` : ''}.`,
    '',
    '## Metric slots',
    '',
    '| slot | status | detail |',
    '| --- | --- | --- |',
  );
  for (const s of m.slots)
    lines.push(
      `| ${s.id} | ${s.status} | ${(s.status === 'unknown' ? s.reason! : slotDetail(s)).replace(/\|/g, '/')} |`,
    );
  lines.push('');
  const cr = m.calibratedRun;
  if (cr)
    lines.push(
      '## Calibrated run (merged, descriptive)',
      '',
      `Run ${cr.dir} (commit ${cr.commit ?? 'unknown'}, manifest sha256 ${cr.manifestSha256}): ${cr.runs.ok} of ${cr.runs.total} fits ok, photon levels ${cr.photonLevels.join(', ')}, fit search ${cr.fitSearch ?? 'not recorded in that run'}, predict route ${cr.predictApi ?? 'not recorded in that run'}. ${cr.status}.`,
      '',
      '| comparison group | pair | n | median | p90 | max |',
      '| --- | --- | --- | --- | --- | --- |',
      ...cr.repeatability.map(
        (r) =>
          `| ${r.group} | ${r.comparison} | ${r.n} | ${f2(r.median)} | ${f2(r.p90)} | ${f2(r.max)} |`,
      ),
      '',
    );
  const ga = m.slots.find((s) => s.id === 'gamut-assignment-error');
  if (ga?.status === 'value') {
    const v = ga.value as {
      targetsFile: string;
      targetsSha256: string;
      arms: AssignSummary[];
      failed: { arm: string; error: string }[];
    };
    lines.push(
      '## Gamut and assignment error (dE00)',
      '',
      `Fixed target list ${v.targetsFile} (sha256 ${v.targetsSha256}); the production one-step solve per arm table. Errors of the tables' own predictions: nothing was printed, so this is not a target-to-print error.`,
      '',
      '| arm | targets | outside gamut | recipes | gamut median / p90 / worst | assignment median / p90 / worst | total median / p90 / worst |',
      '| --- | --- | --- | --- | --- | --- | --- |',
    );
    const t = (e: AssignSummary['gamut']) =>
      `${f2(e.median)} / ${f2(e.p90)} / ${f2(e.worst)}`;
    for (const a of v.arms)
      lines.push(
        `| ${a.arm} | ${a.targets} | ${a.outsideGamut} (> ${a.outsideGamutThresholdDE00}) | ${a.distinctRecipes} | ${t(a.gamut)} | ${t(a.assignment)} | ${t(a.total)} |`,
      );
    for (const f of v.failed)
      lines.push('', `- ${f.arm}: not assigned. ${f.error}`);
    lines.push('');
  }
  const fe = m.slots.find((s) => s.id === 'reliability-failed-exports');
  if (fe?.status === 'value') {
    const v = fe.value as {
      exported: string;
      attempts: number;
      failed: number;
      attemptsDetail: ExportAttempt[];
    };
    lines.push(
      '## Exports',
      '',
      `Bundled painted cube ${v.exported}: ${v.attempts} exports (one per arm table), ${v.failed} failed. A failure is a thrown export, a check_3mf.py that does not print OK, or an export guard that sees a changed colour.`,
      '',
      '| arm | result | check_3mf | warnings | guard: colours changed | recipes hash | sha256 |',
      '| --- | --- | --- | --- | --- | --- | --- |',
    );
    for (const a of v.attemptsDetail)
      lines.push(
        `| ${a.arm} | ${a.ok ? 'ok' : `FAILED: ${a.failure}`} | ${a.check ?? '-'} | ${a.checkWarnings.length} | ${a.guardChanged ?? '-'} | ${a.recipesHash ?? '-'} | ${a.sha256 ?? '-'} |`,
      );
    lines.push('');
  }
  return lines.join('\n');
}
