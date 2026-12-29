// The live calibration of one capture set, for the freeze of plan step 3A.3: `fitCard`, the function behind the app's
// dialog, called with the dialog's arguments. Nothing of the method is restated here.
import type { CardPlan } from '../calibration/card';
import { combineMeasurements } from '../calibration/combine';
import { JOB1_FIT_SEEDS } from '../calibration/fitSearch';
import { fitCard } from '../calibration/runCalibration';
import { currentModel } from '../calibration/store';
import type { FilamentSet } from '../filaments';
import type { Model } from '../lightmodel/model';
import type { Table } from '../optimizer';
import type { EvalCalibration } from './evalFreeze';
import type { CardCapture } from './evalSet';

/** The seed the app's fit uses (fitSearch.ts `liveSearch`). */
export const LIVE_SEED = JOB1_FIT_SEEDS[0];

export async function liveCalibration(o: {
  set: FilamentSet;
  /** the set's estimate table: what the app holds before the calibration */
  estimate: Table;
  plan: CardPlan;
  capture: CardCapture;
  /** smoke runs only; absent: the app's photon counts */
  photons?: number;
  signal?: AbortSignal;
  /** simulations: the fitted model only, no table is baked (`table` is then the estimate) */
  fitOnly?: boolean;
}): Promise<{
  calibration: EvalCalibration;
  free: number[];
  references: number[];
  /** the fitted model; undefined: nothing was determined */
  model?: Model;
}> {
  const { plan, capture } = o;
  const combined = combineMeasurements(
    capture.perPhoto,
    plan.nubs.filter((n) => n.kind === 'recipe').map((n) => n.index),
  );
  const accepted = new Set(capture.accepted);
  const run = await fitCard({
    set: o.set,
    inUse: currentModel,
    base: () => o.estimate,
    plan,
    fitted: combined.nubs.filter((n) => accepted.has(n.index)),
    accepted,
    cardPhotos: { photos: capture.perPhoto, dropped: combined.dropped },
    photons: o.photons,
    workers: 0,
    ...(o.fitOnly ? { unwanted: () => true } : {}),
    signal: o.signal ?? new AbortController().signal,
  });
  return {
    calibration: {
      method: 'lmmap',
      set: capture.id,
      seed: LIVE_SEED,
      table: run ? (run.res.table as unknown as Table) : null,
      free: run?.free ?? [],
      references: run?.references ?? [],
    },
    free: run?.free ?? [],
    references: run?.references ?? [],
    model: run?.res.fit.model,
  };
}
