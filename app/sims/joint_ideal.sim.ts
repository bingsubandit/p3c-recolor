import { it } from 'vitest';
import { buildJointWindows } from '../src/lib/calibration/v3/jointWindows';
import {
  anchorWhite,
  cmykwPlan,
  drawTruth,
  priorModel,
} from '../tests/helpers/simObsV3';
import { simulateJoint } from '../tests/helpers/simJointV3';
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import { heldOut, quantile, paramErrors } from './jointFitLib';
it('ideal', async () => {
  const plan = cmykwPlan();
  const prior = priorModel();
  const truth = anchorWhite(
    drawTruth(prior, Number(process.env.SEED ?? 3)),
    4,
    6000,
  );
  const units = (process.env.UNITS ?? '1,7,0,10,3,12').split(',').map(Number);
  const sim = simulateJoint({
    plan,
    truth,
    units,
    groups: [0, 3],
    seed: 1,
    noise: Number(process.env.NOISE ?? 0.004),
  });
  const jw = buildJointWindows(plan, sim.frames);
  const ho0 = heldOut(prior, truth, 8, 8000);
  console.log(
    'prior held med',
    quantile(ho0, 0.5),
    'windows',
    jw.windows.length,
  );
  for (const loss of (process.env.LOSS ?? 'student,none').split(',')) {
    const t0 = performance.now();
    const res = await runFitV2(prior, [], {
      blackModel: 'patch',
      free: [0, 1, 2, 3, 4],
      photons: Number(process.env.PHOTONS ?? 3000),
      maxIter: 12,
      workers: 4,
      joint: {
        windows: jw.windows,
        loss: loss === 'none' ? { kind: 'none' } : { kind: 'student', nu: 4 },
        rounds: Number(process.env.ROUNDS ?? 1),
      },
    });
    const ho = heldOut(res.model, truth, 8, 8000);
    const pe = paramErrors(res, truth);
    console.log(
      loss,
      'wall',
      ((performance.now() - t0) / 1000).toFixed(0),
      'iter',
      res.iterations,
      'conv',
      res.converged,
      'cost',
      res.cost?.toFixed(1),
      'held med',
      quantile(ho, 0.5).toFixed(2),
      'p90',
      quantile(ho, 0.9).toFixed(2),
      'mut med|err|',
      quantile(
        pe.filter((p) => p.cls === 'mut').map((p) => Math.abs(p.err)),
        0.5,
      ).toFixed(3),
      'z q68',
      quantile(
        pe.map((p) => Math.abs(p.z)),
        0.68,
      ).toFixed(2),
    );
    console.log(JSON.stringify(res.joint?.tau), res.warnings.join('|'));
  }
}, 3_000_000);
