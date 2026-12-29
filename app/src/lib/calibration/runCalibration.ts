// One calibration run, from the accepted card readings to the applied table: coverage, clean start, fit, bake,
// record in the filament library, apply. The dialog only shows its progress and its outcome.
import * as Sets from '../sets';
import {
  modelFromSetAsync,
  seeThroughBake,
  type FilamentSet,
} from '../filaments';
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
import { bakeFitted, fitAndBake, type FitSummary } from './fit';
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
  // A fit from the estimate (lmmap) has estimates for what it does not determine; a filament with a saved calibration
  // keeps that one, so the table then comes from what is stored after the run.
  const saved = lmmapFit()
    ? Sets.calibrationStatus().flatMap((s, i) => (s.calibrated ? [i] : []))
    : [];
  const keepsSaved = (free: readonly number[]) =>
    saved.some((i) => !free.includes(i));
  const run = await fitCard({
    // no table of the fit's own model then: it is baked from the store after the fit is recorded
    unwanted: (_model, free) => keepsSaved(free),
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
  let applies = { model: res.fit.model, table: res.table };
  if (keepsSaved(free)) {
    const model = Sets.composeModel(Sets.activeSet());
    onProgress?.('bake', 0);
    // no signal: the fit is recorded already, so there is nothing left to cancel
    const table = await bakeFitted(model, currentTable(), {
      photons: photons ?? CALIBRATED_PHOTONS,
      engine90: photons ? { photons } : {},
      seeThrough: seeThroughBake(Sets.activeSet()),
      workers,
      onBake: (d, t) => onProgress?.('bake', d / t),
    });
    applies = { model, table };
  }
  const applied = await applyCalibration(
    {
      ...applies,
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
  /**
   * The calibration being done again fitted black or white: `lmmap` then takes every reading, as today's fit does, so
   * that they are fitted again and not replaced by references.
   */
  everyReading?: boolean;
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
 * The form in which job 1 scored lmmap (project/research/job1-results-2026-12-27.md): colour cells only, black and
 * white held at their estimate. Used when the card has both reference strips and its accepted colour cells determine
 * every other filament on the card; else lmmap takes today's readings, the strips among them, so that no set or
 * partial card calibrates fewer filaments (that form was not scored). Chosen from card and accepted cells, before
 * any fit. Undefined: today's readings.
 */
async function scoredForm(
  plan: CardPlan,
  estimate: Model,
  set: FilamentSet,
  photos: CalibrationInput['cardPhotos']['photos'],
  accepted: ReadonlySet<number>,
  signal: AbortSignal,
) {
  const slot = (i: number) => plan.nubs[i].recipe.slots[0] - 1;
  const { black, white } = plan.refs;
  if (black === undefined || white === undefined) return undefined;
  const references = [slot(black), slot(white)];
  const free = [
    ...new Set(plan.nubs.flatMap((n) => n.recipe.slots.map((s) => s - 1))),
  ]
    .filter((f) => !references.includes(f))
    .sort((a, b) => a - b);
  const fitted = armInputs(
    plan,
    photos,
    accepted,
    calibrationInputs(estimate, set).bases,
  );
  const cov = (
    await runCoverage(
      estimate,
      plan,
      new Set(fitted.map((n) => n.index)),
      ['limited', 'accepted'],
      signal,
      { relSe: readingSes(fitted) },
    )
  ).accepted!;
  return free.length && free.every((f) => cov.calibrated.includes(f))
    ? { fitted, cov, free, references }
    : undefined;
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
  everyReading,
}: CardFitInput) {
  // With `lmmap` the fit starts from the estimate: no optics carried over (not the set's, not an earlier fit's, not
  // shared terms). Its readings are the scored ones where the card allows (`scoredForm`), else today's.
  const lmmap = lmmapFit();
  const set = lmmap
    ? {
        ...given,
        filaments: given.filaments.map((f) => ({ ...f, optics: undefined })),
      }
    : given;
  const clean = lmmap
    ? await cleanEstimate(set, signal, (f) => onEstimate?.(0, f))
    : undefined;
  const estimate =
    clean && photons
      ? await modelFromSetAsync(set, {
          seed: ESTIMATE_SEED,
          photons,
          signal,
          onProgress: (done, total) => onEstimate?.(1, done / total),
        })
      : clean;
  onProgress?.('coverage', 0);
  const scored =
    clean && !everyReading
      ? await scoredForm(
          plan,
          clean,
          set,
          photographed.photos,
          accepted,
          signal,
        )
      : undefined;
  const fitted = scored?.fitted ?? read;
  const cardPhotos = scored ? { ...photographed, dropped: [] } : photographed;
  const obs = buildObservations(plan, fitted);
  // coverage first (cardCoverage.ts): only the filaments whose optics the accepted cells determine are fitted
  // and marked calibrated; the others keep their estimate. The same for both searches in today's form.
  const cov =
    scored?.cov ??
    (
      await runCoverage(
        await cleanEstimate(
          given,
          signal,
          lmmap ? undefined : (f) => onEstimate?.(0, f),
        ),
        plan,
        accepted,
        ['limited', 'accepted'],
        signal,
        { relSe: readingSes(fitted) },
      )
    ).accepted!;
  // rule 's5' (research, off by default) frees pair by pair; the legacy rule whole filaments
  const pairs = cov.rule === 's5' ? cov.free : undefined;
  const free =
    scored?.free ??
    (pairs ? [...new Set(pairs.map(([f]) => f))] : cov.calibrated);
  const references = scored?.references ?? [];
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
    seeThrough: seeThroughBake(set),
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
