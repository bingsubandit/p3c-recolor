// One calibration run, from the accepted card readings to the applied table: coverage, clean start, fit, bake,
// record in the filament library, apply. The dialog only shows its progress and its outcome.
import * as Sets from '../sets';
import { modelFromSetAsync, type FilamentSet } from '../filaments';
import type { Model } from '../lightmodel/model';
import type { Table } from '../optimizer';
import { ESTIMATE_SEED, genericShared } from '../genericOptics';
import { CALIBRATED_PHOTONS } from '../lightmodel/bake';
import { printerKey } from '../printers';
import type { CardPlan } from './card';
import type { CardCoverage } from './cardCoverage';
import { cleanEstimate, readingSes, runCoverage } from './cardCoverageRun';
import type { DroppedReading } from './combine';
import { armInputs } from './armInputs';
import { fitAndBake, type FitSummary } from './fit';
import { liveSearch } from './fitSearch';
import { calibrationInputs, cleanStartModel } from './inputs';
import type { MeasuredNub } from './measure';
import { buildObservations } from './observations';
import type { Observation } from '../lightmodel/calibrate';
import { shotFacts, type ShotFacts, type ShotInput } from './photos';
import { draftReadings } from './readings';
import {
  applyCalibration,
  currentCalibration,
  currentModel,
  currentTable,
} from './store';
import { lmmapFit, stamps } from './stages';

export type CalibrationStage = 'coverage' | 'fit' | 'bake';

export interface CalibrationInput {
  /** the plan of the card that was photographed */
  plan: CardPlan;
  measured: readonly MeasuredNub[];
  /** nub indices whose readings may be used (cardCells.acceptedSet) */
  accepted: ReadonlySet<number>;
  /** every photo's own readings and those the combination set aside, kept beside the fit */
  cardPhotos: {
    photos: MeasuredNub[][];
    dropped: readonly DroppedReading[];
  };
  /** the photos as their markers hold them, by position (holes allowed): pictures and numbers are kept */
  shots?: readonly (ShotInput | undefined)[];
  fitAnyway?: boolean;
  /** photons of every Monte Carlo step (`?calphotons`, a code-path test); null: planned from the noise target */
  photons?: number;
  workers: number;
  signal: AbortSignal;
  /** the stage that runs and how far it is (0..1; coverage reports no fraction) */
  onProgress?: (stage: CalibrationStage, fraction: number) => void;
  onCoverage?: (coverage: CardCoverage) => void;
  /** the fit's agreement numbers, known before the fit is recorded and applied */
  onSummary?: (summary: FitSummary) => void;
}

/**
 * Calibrate the active set. `undetermined`: the accepted cells determine no filament, nothing was changed.
 * Rejects with an AbortError when `signal` aborts and with `Sets.StaleResultError` when the set or printer changed
 * during the run; the result belongs to the set and printer the run started in.
 */
export async function runCalibration({
  plan,
  measured,
  accepted,
  cardPhotos,
  shots,
  fitAnyway,
  photons,
  workers,
  signal,
  onProgress,
  onCoverage,
  onSummary,
}: CalibrationInput): Promise<'applied' | 'undetermined'> {
  const ticket = Sets.captureTicket();
  // taken now, with the readings: the dialog's photos may change while the fit runs
  const pictures = (shots ?? []).flatMap((input, k) =>
    input ? [{ photo: k + 1, input }] : [],
  );
  const fitted = measured.filter((m) => accepted.has(m.index));
  const run = await fitCard({
    set: Sets.activeSet(),
    // Optics hold only under the shared terms they were fitted with. A partial fit keeps the model's terms, which the
    // held filaments were fitted with; a full one holds no older optics, so it takes the current terms.
    inUse: currentModel,
    base: currentTable,
    plan,
    fitted,
    accepted,
    cardPhotos,
    shots: pictures.map((p) => shotFacts(p.input, p.photo, plan)),
    fitAnyway,
    photons,
    workers,
    signal,
    onProgress,
    onCoverage,
  });
  if (!run) return 'undetermined';
  const { res, readings, obs, free, references } = run;
  onSummary?.(res.summary);
  // the filaments this fit moved become calibrated in the filament library
  const moved = [...new Set(obs.flatMap((o) => o.slots))].filter((f) =>
    free.includes(f),
  );
  const fittedAt = new Date().toISOString();
  await Sets.recordFit(
    res.fit.model,
    moved,
    undefined,
    ticket,
    { fittedAt },
    readings,
    { shots: pictures, plan },
    references,
  );
  const allDone = Sets.calibrationStatus().every((f) => f.calibrated);
  const sharedTerms = Sets.sharedTermsKey();
  const applied = await applyCalibration(
    {
      model: res.fit.model,
      table: res.table,
      meta: {
        identity: Sets.setIdentity(),
        printer: printerKey(Sets.activePrinter()),
        ...(allDone
          ? {}
          : { partial: true, calibratedKeys: Sets.calibratedKeys() }),
        fittedAt,
        before: res.summary.before,
        after: res.summary.after,
        nObservations: obs.length,
        ...(sharedTerms ? { sharedTerms } : {}),
        ...stamps('fit', 'model'),
      },
      roofWeight: currentCalibration()?.roofWeight,
    },
    true,
    ticket.cal,
  );
  if (!applied) throw new Sets.StaleResultError();
  await Sets.keepActiveTable();
  return 'applied';
}

export interface CardFitInput {
  set: FilamentSet;
  /** the model whose shared terms and held filaments the fit starts from, read once the coverage is known */
  inUse: () => Model;
  /** the table the new one replaces (its filaments, roles and most filaments per mix) */
  base: () => Table;
  plan: CardPlan;
  /** the readings the fit may use, and which cells they are */
  fitted: MeasuredNub[];
  accepted: ReadonlySet<number>;
  cardPhotos: CalibrationInput['cardPhotos'];
  shots?: ShotFacts[];
  fitAnyway?: boolean;
  photons?: number;
  workers: number;
  signal: AbortSignal;
  onProgress?: CalibrationInput['onProgress'];
  onCoverage?: CalibrationInput['onCoverage'];
  /** the progress of the two estimates made before the fit */
  onEstimate?: (nth: 0 | 1, fraction: number) => void;
  /** true: a fitted model that will not be used, so no table is baked for it */
  unwanted?: (model: Model, free: number[], obs: Observation[]) => boolean;
}

/**
 * Coverage, clean start, fit and bake of one card's readings; records and applies nothing. Undefined: the accepted
 * cells determine no filament. A new calibration and a recalculation (recalculate.ts) both run this.
 */
export async function fitCard({
  set: given,
  inUse,
  base,
  plan,
  fitted: read,
  accepted,
  cardPhotos: photographed,
  shots,
  fitAnyway,
  photons,
  workers,
  signal,
  onProgress,
  onCoverage,
  onEstimate,
  unwanted,
}: CardFitInput) {
  // With `lmmap` the run is the scored arm's: no optics carried over (not the set's, not an earlier fit's, not shared
  // terms), the start is the estimate, and the readings are the arm's (armInputs.ts).
  const arm = lmmapFit();
  const set = arm
    ? {
        ...given,
        filaments: given.filaments.map((f) => ({ ...f, optics: undefined })),
      }
    : given;
  const estimate = arm
    ? await modelFromSetAsync(set, {
        seed: ESTIMATE_SEED,
        ...(photons ? { photons } : {}),
        signal,
        onProgress: (done, total) => onEstimate?.(1, done / total),
      })
    : undefined;
  const fitted = estimate
    ? armInputs(
        plan,
        photographed.photos,
        accepted,
        calibrationInputs(estimate, set).bases,
      )
    : read;
  const cardPhotos = arm ? { ...photographed, dropped: [] } : photographed;
  const obs = buildObservations(plan, fitted);
  // coverage first (cardCoverage.ts): only the filaments whose optics the accepted cells determine are fitted
  // and marked calibrated; the others keep their estimate
  onProgress?.('coverage', 0);
  const cov = (
    await runCoverage(
      await cleanEstimate(set, signal, (f) => onEstimate?.(0, f)),
      plan,
      arm ? new Set(fitted.map((n) => n.index)) : accepted,
      ['limited', 'accepted'],
      signal,
      { relSe: readingSes(fitted) },
    )
  ).accepted!;
  // rule 's5' (research, off by default) frees pair by pair; the legacy rule whole filaments
  const pairs = cov.rule === 's5' ? cov.free : undefined;
  const free = pairs ? [...new Set(pairs.map(([f]) => f))] : cov.calibrated;
  // the arm fits no black or white it has only the reference strip of: the record keeps them as references
  const references = arm
    ? [plan.refs.black, plan.refs.white].flatMap((i) => {
        const f = i === undefined ? -1 : plan.nubs[i].recipe.slots[0] - 1;
        return f >= 0 && free.length && !free.includes(f) ? [f] : [];
      })
    : [];
  onCoverage?.({
    ...cov,
    materials: cov.materials.map((m) =>
      references.includes(m.slot - 1)
        ? { ...m, asReference: true as const, reshoot: undefined }
        : m,
    ),
  });
  if (!free.length) return undefined;
  // the clean estimate, not the last fit: a second calibration is path independent
  const used = estimate ?? inUse();
  const start =
    estimate ??
    (await cleanStartModel(
      free.length === set.filaments.length
        ? { ...used, ...genericShared() }
        : used,
      set,
      free,
      { photons, signal, onProgress: (f) => onEstimate?.(1, f) },
    ));
  const fit = {
    ...calibrationInputs(start, set).fitOptions(free, photons, pairs),
    ...liveSearch(),
  };
  const readings = draftReadings({
    plan,
    measured: fitted,
    ...cardPhotos,
    start,
    options: fit,
    fullPlan: plan,
    shots,
    fitAnyway,
  });
  let stage: CalibrationStage = 'fit';
  const progress = (fraction: number) => onProgress?.(stage, fraction);
  const res = await fitAndBake(start, obs, base(), {
    fit,
    photons: photons ?? CALIBRATED_PHOTONS,
    engine90: photons ? { photons } : {},
    workers,
    signal,
    ...(unwanted ? { skipBake: (r) => unwanted(r.model, free, obs) } : {}),
    onStage: (s) => {
      stage = s;
      progress(0);
    },
    onFit: progress,
    onBake: (d, t) => progress(d / t),
  });
  return { res, readings, obs, free, start, references };
}
