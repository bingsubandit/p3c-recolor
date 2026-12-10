import { describe, expect, it } from 'vitest';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../../../../tests/helpers/simObsV3';
import { evalRequest, type EvalRequest } from './evalcore';
import { nodeWorkerPool } from './nodepool';

// The node pool returns the results of `evalRequest` in item order, whatever the thread count and the chunk size
// (every item carries its own seed): the sims rely on this to use all cores without changing a number.
describe('node worker pool', () => {
  it('is bit-identical to the calling thread for 1, 2 and 3 workers', async () => {
    const truth = anchorWhite(drawTruth(priorModel(), 7), 4, 6000);
    const sim = simulateObs({
      truth,
      units: [1, 0, 10],
      groups: [0],
      photons: 500,
    });
    const items = sim.obs.map((o, i) => ({
      recipe: o.recipe,
      geometry: o.geometry,
      seed: 11 + i,
    }));
    const req: EvalRequest = {
      model: truth,
      items,
      photons: 800,
      grad: true,
    };
    const want = evalRequest(req);
    for (const [size, chunk] of [
      [1, 1],
      [2, 1],
      [3, 2],
    ]) {
      const pool = await nodeWorkerPool(size, chunk);
      try {
        expect(await pool.run(req)).toEqual(want);
      } finally {
        pool.close();
      }
    }
  }, 120_000);
});
