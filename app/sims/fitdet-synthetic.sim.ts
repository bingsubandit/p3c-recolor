// Part S of the deterministic card fit's test (project/research/detfit-registration-2027-01.md): one set per job.
// Not to be dispatched before the registration is committed and reviewed.
//
// Environment: SET (brown | cmy | translucent | dark | matte), SIM_OUT. For rehearsals only, with REHEARSE=1:
// TRUTHS, SEEDS, TRUTH_PHOTONS, PREDICT_PHOTONS (comma-separated numbers).
import { it } from 'vitest';
import { deltaE00, labToLin, linToLab, type RGB } from '../src/lib/color';
import { fitAll, type Observation } from '../src/lib/lightmodel/calibrate';
import {
  DET_COARSE,
  DET_FINE,
  DET_TOLERANCE,
  fitAllDet,
  type DetFitOptions,
} from '../src/lib/lightmodel/detfit/detFit';
import type { Model } from '../src/lib/lightmodel/model';
import type { CellOptions } from '../src/lib/lightmodel/v2/cell2d';
import { drawOptics, FREE, syntheticCard } from '../tests/helpers/detFitSets';
import {
  commitId,
  drawSeed,
  evalMixes,
  NOISE_DE00,
  predictLab,
  READINGS,
  readingNoise,
  specOf,
  truthLin,
  writeRecord,
  type Arm,
  type FitRecord,
  type SynthJob,
} from './lib/fitdet';

const CONE = `${DET_FINE.coneNs}x${DET_FINE.conePh}`;
/** the reference of S3: the next finer camera cone and about sqrt(2) finer mesh and ordinates */
const FINER: CellOptions = {
  ...DET_FINE,
  n: 8,
  nPhi: 14,
  coneNs: (DET_FINE.coneNs as number) + 2,
  conePh: 2 * (DET_FINE.conePh as number),
  tauZ: 0.1,
  hz: 0.02,
  tau0: 0.14,
  hx: 0.14,
  tol: 1e-6,
};
const TIGHTER = DET_TOLERANCE / 100;

/**
 * The reference fit that scales this machine's times: arm D on the brown card, draw 1, readings from the kernel at
 * 20000 photons with fixed seeds, no added noise. Returns its seconds.
 */
async function referenceSeconds(): Promise<number> {
  const { model, cells } = syntheticCard('brown');
  const truth = drawOptics(model, 1);
  const observations = cells.map((cell) => ({
    ...cell,
    angle: 90,
    measuredLin: truthLin(truth, [cell], 20_000, 0)[0],
  }));
  const t0 = performance.now();
  await fitAllDet(model, observations, { free: FREE });
  return (performance.now() - t0) / 1000;
}

async function fitArm(
  arm: Arm,
  model: Model,
  observations: Observation[],
  truth: Model,
  seed?: number,
): Promise<{ model: Model; record: FitRecord }> {
  const t0 = performance.now();
  const done = (r: { model: Model; stop?: string; converged?: boolean }) => ({
    model: r.model,
    record: {
      arm,
      seed,
      seconds: (performance.now() - t0) / 1000,
      stop: r.stop,
      converged: r.converged,
    },
  });
  if (arm === 'T')
    return done(fitAll(model, observations, { free: FREE, seed }));
  const options: Record<string, DetFitOptions> = {
    D: {},
    Dfine: { meshes: [DET_COARSE, FINER], tolerance: TIGHTER },
    Dtruth: { start: truth },
  };
  return done(
    await fitAllDet(model, observations, { free: FREE, ...options[arm] }),
  );
}

it('deterministic card fit, part S', async () => {
  const set = process.env.SET ?? 'brown';
  const spec = specOf(process.env);
  const reference = await referenceSeconds();
  const { model, cells } = syntheticCard(set);
  const mixes = evalMixes(model.filaments.length, cells);
  const job: SynthJob = {
    kind: 'synthetic',
    set,
    commit: commitId(),
    cone: CONE,
    complete: false,
    truthPhotons: spec.truthPhotons,
    predictPhotons: spec.predictPhotons,
    referenceSeconds: reference,
    truthLab: {},
    fits: [],
  };
  const name = `synthetic-${set}`;
  console.log(`${set}: reference fit ${reference.toFixed(1)} s`);
  for (const number of spec.truths) {
    const t0 = performance.now();
    const truth = drawOptics(model, drawSeed(set, number));
    const clean = truthLin(truth, cells, spec.truthPhotons, 0).map(linToLab);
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
        const lab = clean[i].map((v) => v + sd * z()) as (typeof clean)[number];
        const lin = labToLin(lab).map((v) => Math.max(1e-4, v)) as RGB;
        return { ...cell, angle: 90, measuredLin: lin };
      });
      const arms: [Arm, number?][] = [
        ...spec.syntheticSeeds.map((seed): [Arm, number] => ['T', seed]),
        ['D'],
        ['Dfine'],
        ['Dtruth'],
      ];
      for (const [arm, seed] of arms) {
        const fit = await fitArm(arm, model, observations, truth, seed);
        const lab = predictLab(fit.model, mixes, spec.predictPhotons);
        job.fits.push({ ...fit.record, truth: number, reading, lab });
        writeRecord(name, job);
        const errors = lab.map((v, i) => deltaE00(v, job.truthLab[number][i]));
        console.log(
          `${set} truth ${number} reading ${reading} ${arm} ${seed ?? ''} ${fit.record.seconds.toFixed(1)} s ${fit.record.stop ?? ''} mean dE00 to truth ${(errors.reduce((a, b) => a + b, 0) / errors.length).toFixed(3)}`,
        );
      }
    }
  }
  job.complete = true;
  writeRecord(name, job);
});
