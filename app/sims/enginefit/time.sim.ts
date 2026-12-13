import { it } from 'vitest';
import modelJson from '../../src/assets/model_cone.json' with { type: 'json' };
import {
  modelFromJson,
  cloneModel,
  type ModelJson,
} from '../../src/lib/lightmodel/model';
import { fitAll, type Observation } from '../../src/lib/lightmodel/calibrate';
import { planCard } from '../../src/lib/calibration/card';
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../../src/lib/lightmodel/engine';
import type { RGB } from '../../src/lib/color';
it('time', () => {
  const truth = modelFromJson(modelJson as unknown as ModelJson);
  const mt = engineModel(truth);
  const plan = planCard([1, 2, 3, 4, 5]);
  const obs: Observation[] = plan.nubs.map((n: any) => {
    const slots = n.recipe.slots.map((s: number) => s - 1);
    return {
      slots,
      ratios: [...n.recipe.ratios],
      angle: 90,
      measuredLin: engineRgb(
        mt,
        engineObs(mt, slots, n.recipe.ratios),
        100000,
        3,
      ).value as RGB,
    };
  });
  const start = cloneModel(truth);
  for (const f of start.filaments) f.mut = f.mut.map((x) => x * 1.25) as RGB;
  const t0 = Date.now();
  const r = fitAll(start, obs, {
    rounds: Number(process.env.ROUNDS ?? 2),
    mcTarget: Number(process.env.TAU ?? 0.433),
    seed: 11,
  });
  console.log('fit', ((Date.now() - t0) / 1000).toFixed(1), 's steps', r.steps);
});
