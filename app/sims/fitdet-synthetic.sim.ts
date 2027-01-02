// The synthetic cards of the repaired card fit's check (project/research/detfit2-registration-2027-01.md): one job of
// `Spec.cardJobs` each. Not to be dispatched before the registration is committed and reviewed.
//
// Environment: JOB (a name of the registered card jobs, e.g. brown-301), SIM_OUT. For rehearsals only, with
// REHEARSE=1: JOB is a set, and TRUTHS, ACCURACY_CARDS, SEEDS, TRUTH_PHOTONS, PREDICT_PHOTONS (comma-separated
// numbers; no truth number from 301 on).
import { it } from 'vitest';
import { deltaE00, labToLin, linToLab, type RGB } from '../src/lib/color';
import { fitAll, type Observation } from '../src/lib/lightmodel/calibrate';
import {
  DET_COARSE,
  DET_FINE,
  DET_TOLERANCE,
  fitAllDet,
  type DetFitOptions,
  type DetFitResult,
} from '../src/lib/lightmodel/detfit/detFit';
import type { RowSolver } from '../src/lib/lightmodel/detfit/rows';
import type { Model } from '../src/lib/lightmodel/model';
import { drawOptics, FREE, syntheticCard } from '../tests/helpers/detFitSets';
import {
  commitId,
  DEV_REFERENCE_SECONDS,
  drawSeed,
  evalMixes,
  FINER_CELL,
  meshName,
  NOISE_DE00,
  predictLab,
  recording,
  READINGS,
  readingNoise,
  REFERENCE_FINE,
  specOf,
  truthLin,
  writeRecord,
  type Arm,
  type FitRecord,
  type SynthJob,
} from './lib/fitdet';
import { rowPool } from './lib/fitdetPool';

const TIGHTER = DET_TOLERANCE / 100;

/**
 * The reference fit that scales this machine's times: arm D on the brown card, draw 1, readings from the kernel at
 * 20000 photons with fixed seeds, no added noise, on one thread and `REFERENCE_FINE`. Returns its seconds.
 */
async function referenceSeconds(timeLimitMs: number): Promise<number> {
  const { model, cells } = syntheticCard('brown');
  const truth = drawOptics(model, 1);
  const observations = cells.map((cell) => ({
    ...cell,
    angle: 90,
    measuredLin: truthLin(truth, [cell], 20_000, 0)[0],
  }));
  const t0 = performance.now();
  const fit = await fitAllDet(model, observations, {
    free: FREE,
    meshes: [DET_COARSE, REFERENCE_FINE],
    timeLimitMs,
  });
  // a fit cut short would shrink every scaled time
  if (!fit.converged)
    throw new Error(`detfit check: the reference fit ended by ${fit.stop}`);
  return (performance.now() - t0) / 1000;
}

async function fitArm(
  arm: Arm,
  model: Model,
  observations: Observation[],
  truth: Model,
  /** D's time limits and the workers of the fits whose time is not scored */
  det: { cardLimitMs: number; referenceLimitMs: number; solveRows: RowSolver },
  seed?: number,
): Promise<{ model: Model; record: FitRecord }> {
  const t0 = performance.now();
  const done = (
    fitted: Model,
    det?: Pick<DetFitResult, 'stop' | 'converged' | 'heldCreases'>,
  ) => ({
    model: fitted,
    record: {
      arm,
      seed,
      seconds: (performance.now() - t0) / 1000,
      stop: det?.stop,
      converged: det?.converged,
      held: det?.heldCreases,
    },
  });
  if (arm === 'T')
    return done(fitAll(model, observations, { free: FREE, seed }).model);
  const options: Record<string, DetFitOptions> = {
    // E3 times arm D: one thread
    D: { timeLimitMs: det.cardLimitMs },
    Dfine: {
      meshes: [DET_COARSE, FINER_CELL],
      tolerance: TIGHTER,
      solveRows: det.solveRows,
      timeLimitMs: det.referenceLimitMs,
    },
    Dtruth: {
      start: truth,
      solveRows: det.solveRows,
      timeLimitMs: det.referenceLimitMs,
    },
  };
  const fit = await fitAllDet(model, observations, {
    free: FREE,
    ...options[arm],
  });
  return done(fit.model, fit);
}

it('repaired card fit, cards', async () => {
  const spec = specOf(process.env);
  const name = process.env.JOB ?? '';
  const cardJob = spec.cardJobs[name];
  if (!cardJob) throw new Error(`detfit check: no card job '${name}'`);
  const { set, truths } = cardJob;
  // every arm for the first cards of the set
  const first = Object.values(spec.cardJobs)
    .filter((j) => j.set === set)
    .flatMap((j) => j.truths)
    .sort((a, b) => a - b)
    .slice(0, spec.accuracyCards);
  const started = performance.now();
  /** stops the job, its record marked incomplete, while there is still time to upload it */
  const withinBudget = () => {
    if (performance.now() - started > spec.jobBudgetMs)
      throw new Error('detfit check: the job budget is used up');
  };
  const referenceLimitMs = 1000 * spec.referenceLimitSeconds;
  const { model, cells } = syntheticCard(set);
  const mixes = evalMixes(model.filaments.length, cells);
  const job: SynthJob = {
    kind: 'synthetic',
    name,
    set,
    commit: commitId(),
    mesh: meshName(DET_FINE),
    complete: false,
    truthPhotons: spec.truthPhotons,
    predictPhotons: spec.predictPhotons,
    referenceSeconds: 0,
    truthLab: {},
    fits: [],
  };
  const file = `synthetic-${name}`;
  await recording(file, job, async () => {
    const reference = await referenceSeconds(referenceLimitMs);
    job.referenceSeconds = reference;
    // the reference leaves its own set active
    syntheticCard(set);
    console.log(`${set}: reference fit ${reference.toFixed(1)} s`);
    const pool = rowPool();
    const det = {
      // the dev-box limit on this runner's clock
      cardLimitMs:
        (1000 * spec.cardLimitSeconds * reference) / DEV_REFERENCE_SECONDS,
      referenceLimitMs,
      solveRows: pool.solve,
    };
    try {
      for (const number of truths) {
        withinBudget();
        const t0 = performance.now();
        const truth = drawOptics(model, drawSeed(set, number));
        const clean = truthLin(truth, cells, spec.truthPhotons, 0).map(
          linToLab,
        );
        job.truthLab[number] = truthLin(truth, mixes, spec.truthPhotons, 1).map(
          linToLab,
        );
        console.log(
          `${set} truth ${number}: kernel colours ${((performance.now() - t0) / 1000).toFixed(0)} s`,
        );
        for (const reading of READINGS) {
          const z = readingNoise(set, number, reading);
          const sd = NOISE_DE00 / Math.sqrt(3);
          const observations: Observation[] = cells.map((cell, i) => {
            const lab = clean[i].map(
              (v) => v + sd * z(),
            ) as (typeof clean)[number];
            const lin = labToLin(lab).map((v) => Math.max(1e-4, v)) as RGB;
            return { ...cell, angle: 90, measuredLin: lin };
          });
          const arms: [Arm, number?][] = first.includes(number)
            ? [
                ...spec.syntheticSeeds.map((seed): [Arm, number] => [
                  'T',
                  seed,
                ]),
                ['D'],
                ['Dfine'],
                ['Dtruth'],
              ]
            : [['D']];
          for (const [arm, seed] of arms) {
            withinBudget();
            const fit = await fitArm(
              arm,
              model,
              observations,
              truth,
              det,
              seed,
            );
            const lab = predictLab(fit.model, mixes, spec.predictPhotons);
            job.fits.push({ ...fit.record, truth: number, reading, lab });
            writeRecord(file, job);
            const errors = lab.map((v, i) =>
              deltaE00(v, job.truthLab[number][i]),
            );
            console.log(
              `${set} truth ${number} reading ${reading} ${arm} ${seed ?? ''} ${fit.record.seconds.toFixed(1)} s ${fit.record.stop ?? ''} ${fit.record.held === undefined ? '' : `held ${fit.record.held}`} mean dE00 to truth ${(errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(3)}`,
            );
          }
        }
      }
    } finally {
      await pool.close();
    }
  });
  job.complete = true;
  writeRecord(file, job);
});
