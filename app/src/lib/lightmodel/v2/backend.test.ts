// The batch seam: driving predictions through a backend gives exactly the results of the run-by-run CPU path.
import { describe, expect, it } from 'vitest';
import {
  evalRequest,
  evalRequestBatch,
  type EvalRequest,
} from '../../calibration/fitv2/evalcore';
import { plateSurfaces } from '../../../../tests/helpers/gpuEquiv';
import { priorModel } from '../../../../tests/helpers/simObsV3';
import { cpuBackend, driveBatched } from './backend';
import { predictObs, predictObsGen } from './predict';

const surfaces = plateSurfaces();
const pick = (re: RegExp) => surfaces.find((s) => re.test(s.id))!;

describe('kernel backend seam', () => {
  const model = priorModel();

  it('driveBatched on the CPU backend equals predictObs, with gradients and the tail', async () => {
    for (const [re, tail] of [
      [/^F:wall mix/, false],
      [/^F:skinK/, true],
      [/^T:top/, true],
    ] as const) {
      const s = pick(re);
      const opts = { photons: 3000, seed: 11, grad: true, tail };
      const direct = predictObs(model, s.recipe, s.geometry, opts);
      const [batched] = await driveBatched(
        [predictObsGen(model, s.recipe, s.geometry, opts)],
        cpuBackend,
      );
      expect(batched).toEqual(direct);
    }
  }, 120_000);

  it('evalRequestBatch equals evalRequest for every kind with a kernel', async () => {
    const items = [/^F:wall mix/, /^F:skinK/, /^T:top/].map((re, i) => ({
      recipe: pick(re).recipe,
      geometry: pick(re).geometry,
      seed: 100 + i,
    }));
    for (const kind of ['mc', 'tail'] as const) {
      const req: EvalRequest = {
        model,
        items,
        photons: 3000,
        grad: true,
        kind,
      };
      expect(await evalRequestBatch(req, cpuBackend)).toEqual(evalRequest(req));
    }
  }, 120_000);
});
