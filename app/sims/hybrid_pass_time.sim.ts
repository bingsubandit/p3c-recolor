// Time per evaluation pass of the hybrid cell routing on the synthetic plate (E3 step 1): one gradient pass and one
// value-only pass, per sub-request kind, on a node worker pool. Env: TRUTH (91), WORKERS (4), PHOTONS (4000), ROOFS (mc|cell).
import { it } from 'vitest';
import {
  hybridEval,
  newHybridState,
} from '../src/lib/calibration/fitv2/hybriddriver';
import { nodeWorkerPool } from '../src/lib/calibration/fitv2/nodepool';
import type { EvalRequest } from '../src/lib/calibration/fitv2/evalcore';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

it('pass time', async () => {
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, Number(process.env.TRUTH ?? 91)));
  const sim = simulateObs({ truth, photons: 2000, noise: 0.004 });
  const seen = new Set<string>();
  const items = sim.obs
    .filter((o) => {
      const k = JSON.stringify([o.recipe, o.geometry]);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .map((o, i) => ({ recipe: o.recipe, geometry: o.geometry, seed: 100 + i }));
  const pool = await nodeWorkerPool(Number(process.env.WORKERS ?? 4));
  const st = newHybridState({
    cell: true,
    cellRoofs: process.env.ROOFS === 'cell',
  });
  const lines: string[] = [];
  for (const grad of [true, true, false]) {
    const req: EvalRequest = {
      model: prior,
      items,
      photons: Number(process.env.PHOTONS ?? 4000),
      grad,
    };
    const t0 = performance.now();
    const g = hybridEval(st, req);
    let s = g.next();
    while (!s.done) {
      const t1 = performance.now();
      const r = await pool.run(s.value, undefined);
      lines.push(
        `  ${s.value.kind ?? 'mc'} ${s.value.items.length} rows grad ${s.value.grad}: ${((performance.now() - t1) / 1000).toFixed(1)} s`,
      );
      s = g.next(r);
    }
    lines.push(
      `pass grad=${grad}: ${((performance.now() - t0) / 1000).toFixed(1)} s, routes ${JSON.stringify(st.routes)}`,
    );
  }
  pool.close();
  console.log(lines.join('\n'));
}, 3_600_000);
