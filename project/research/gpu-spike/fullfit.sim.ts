import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
it('full fit', async () => {
  const bm = (process.env.BM ?? 'patch') as 'patch' | 'physical';
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 5));
  const sim = simulateObs({ truth, photons: 4000, noise: 0.004 });
  const stages: string[] = [];
  const t0 = performance.now();
  const res = await runFitV2(prior, sim.obs, {
    blackModel: bm,
    workers: 4,
    free: [0, 1, 2, 3, 4],
    onProgress: (p) =>
      stages.push(
        `${((performance.now() - t0) / 1000).toFixed(1)} ${p.stage} ${p.iter} ${p.cost.toFixed(1)} ${p.lambda.toExponential(1)}`,
      ),
  });
  const wall = (performance.now() - t0) / 1000;
  const out = {
    bm,
    wall_s: wall,
    iterations: res.iterations,
    converged: res.converged,
    work: res.work,
    fitWork: res.fitWork,
    mcFloor: res.mcFloor,
    cost: res.cost,
    nObs: sim.obs.length,
    stages,
  };
  writeFileSync(
    `${process.env.SIM_OUT ?? '.'}/fullfit_${bm}.json`,
    JSON.stringify(out, null, 1),
  );
});
