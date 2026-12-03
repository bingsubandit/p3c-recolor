// Wall time and work counter of the v2 fit on a synthetic CMYKW plate (WS7).
// Run: npx tsx scripts/bench_fitv2.ts [workers=4] [units=all|mini] [photons=4000]
import { runFitV2 } from '../src/lib/calibration/fitv2/run';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const workers = Number(process.argv[2] ?? 4);
const mini = process.argv[3] === 'mini';
const photons = Number(process.argv[4] ?? 4000);
const prior = priorModel();
const truth = anchorWhite(drawTruth(prior, 5));
const sim = simulateObs({
  truth,
  photons: 8000,
  ...(mini ? { units: [0, 6, 9, 12, 2, 10], groups: [0, 3] } : {}),
});
console.log('observations', sim.obs.length);
const t0 = Date.now();
const res = await runFitV2(prior, sim.obs, {
  blackModel: 'patch',
  raw: { F: true, T: true },
  photons,
  workers,
});
console.log(
  `wall ${((Date.now() - t0) / 1000).toFixed(1)} s, workers ${workers}, passes ${res.work.passes}, photon steps ${res.work.photonSteps}, iterations ${res.iterations}, converged ${res.converged}, cost ${res.cost?.toFixed(1)}`,
);
