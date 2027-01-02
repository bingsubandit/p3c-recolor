// One split of part P: arm D fitted on the training mixes and scored on the test mixes. T's fits are the stored ones of
// the first check; a rehearsal can fit T too (`seeds`).
import { uncalibratedModel } from '../../scripts/benchLib';
import { deltaE00, labToLin, type RGB } from '../../src/lib/color';
import { fitAll, type Observation } from '../../src/lib/lightmodel/calibrate';
import {
  DET_FINE,
  fitAllDet,
  type DetFitResult,
} from '../../src/lib/lightmodel/detfit/detFit';
import type { Model } from '../../src/lib/lightmodel/model';
import {
  commitId,
  inventedPrusa,
  meshName,
  predictLab,
  readPrusaSet,
  recording,
  type PrusaJob,
  type PrusaSet,
  type Spec,
  type Split,
  writeRecord,
} from './fitdet';
import { rowPool } from './fitdetPool';

/** The fitting set, or invented rows of its shape in a rehearsal: a rehearsal never fits Prusa's rows. */
export const prusaSetOf = (env: Record<string, string | undefined>) =>
  env.REHEARSE === '1' ? inventedPrusa() : readPrusaSet('prusa-fitting');

/** Whether a rehearsal fits T as well as D. The registered run never does. */
export const fitsT = (env: Record<string, string | undefined>) =>
  env.REHEARSE === '1' && env.FIT_T === '1';

/** The start of the Dec 16 runs: the legacy rule. */
function startModel(set: PrusaSet): Model {
  return uncalibratedModel(set.hexes, {
    rule: 'legacy',
    td: set.tds,
    level: 1,
    cap: 0.97,
    photons: 30000,
    iters: 14,
    seed: 7,
  });
}

/** Runs the splits of one job and writes its record after every fit. */
export async function runPrusaJob(
  kind: 'prusa' | 'lofo',
  number: number,
  splits: { index: number; testIds: number[]; trainIds: number[] }[],
  set: PrusaSet,
  seeds: number[],
  spec: Spec,
): Promise<void> {
  const job: PrusaJob = {
    kind,
    job: number,
    commit: commitId(),
    mesh: meshName(DET_FINE),
    complete: false,
    predictPhotons: spec.prusaPhotons,
    splits: [],
  };
  const name = `${kind}-${number}`;
  const start = startModel(set);
  const pool = rowPool();
  const fitSplits = async () => {
    for (const { index, testIds, trainIds } of splits) {
      const observations: Observation[] = trainIds.map((i) => ({
        slots: set.mixes[i].slots,
        ratios: set.mixes[i].ratios,
        angle: 90,
        measuredLin: labToLin(set.mixes[i].lab) as RGB,
      }));
      const test = testIds.map((i) => set.mixes[i]);
      const split: Split = { index, testIds, fits: [] };
      job.splits.push(split);
      for (const seed of [...seeds, undefined]) {
        const t0 = performance.now();
        const arm = seed === undefined ? 'D' : 'T';
        const fit =
          seed === undefined
            ? await fitAllDet(start, observations, {
                solveRows: pool.solve,
                timeLimitMs: spec.dTimeLimitMs,
                onProgress: (fraction, objective) =>
                  console.log(
                    `  D step, progress ${fraction.toFixed(4)}, summed dE00 ${objective.toFixed(2)}, ${((performance.now() - t0) / 1000).toFixed(0)} s`,
                  ),
              })
            : fitAll(start, observations, { seed });
        const seconds = (performance.now() - t0) / 1000;
        const errors = predictLab(fit.model, test, spec.prusaPhotons).map(
          (lab, j) => deltaE00(test[j].lab, lab),
        );
        const det = seed === undefined ? (fit as DetFitResult) : undefined;
        split.fits.push({
          arm,
          seed,
          seconds,
          stop: det?.stop,
          converged: det?.converged,
          held: det?.heldCreases,
          errors,
        });
        writeRecord(name, job);
        console.log(
          `${kind} ${number} split ${index} (${observations.length} train, ${test.length} test) ${arm} ${seed ?? ''} ${seconds.toFixed(1)} s ${det ? `${det.stop} ${det.coarseSteps}+${det.fineSteps} steps` : ''}`,
        );
      }
    }
  };
  try {
    await recording(name, job, fitSplits);
  } finally {
    await pool.close();
  }
  job.complete = true;
  writeRecord(name, job);
}
