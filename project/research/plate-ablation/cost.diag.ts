import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import { buildLayout, startVector } from '../src/lib/calibration/fitv2/params';
import { nodeWorkerPool } from '../src/lib/calibration/fitv2/nodepool';
const log = (...a: unknown[]) =>
  appendFileSync('scratch_tmp/cost.log', a.join(' ') + '\n');
const FIT_UNITS = [1, 7, 0, 10, 3, 12],
  HELD_UNITS = [2, 13, 14];
it('cost', async () => {
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 5));
  const NU = {
    gain: { F: [1.05, 1, 0.95], T: [1, 1.02, 0.98] },
    offset: { F: [0.004, 0.003, 0.002] },
  } as any;
  const sim = simulateObs({
    truth,
    photons: 8000,
    noise: 0.004,
    nuisance: NU,
    units: [...FIT_UNITS, ...HELD_UNITS],
    groups: [0, 3],
  });
  const fitObs = sim.obs.filter(
    (o) => o.unit === undefined || FIT_UNITS.includes(o.unit),
  );
  const lay = buildLayout(prior, fitObs, {
    blackModel: 'patch',
    raw: { F: true, T: true },
    free: [0, 2, 3, 4],
  });
  const eng = new Engine(prior, fitObs, lay);
  const x0 = startVector(lay);
  const pool = await nodeWorkerPool(4);
  const run = async (ph: number, split: boolean, grad = true) => {
    const g = eng.evaluate(x0, ph, 0, grad, split);
    let s = g.next();
    while (!s.done) s = g.next(await pool.run(s.value));
    return s.value;
  };
  const cost = (r: Float64Array) => r.reduce((s, v) => s + v * v, 0) / 2;
  const top = (ev: any) =>
    fitObs
      .map((o, i) =>
        [o.id, Math.hypot(ev.r[3 * i], ev.r[3 * i + 1], ev.r[3 * i + 2])] as [
          string,
          number,
        ],
      )
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([a, b]) => `${a}:${b.toFixed(1)}`)
      .join(' ');
  const a = await run(1000, false);
  log(process.env.TAG, '1000 plain', cost(a.r).toFixed(1), top(a));

  pool.close();
});
