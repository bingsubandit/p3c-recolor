import { it } from 'vitest';
import modelJson from '../../src/assets/model_cone.json' with { type: 'json' };
import tableJson from '../../src/assets/recipes.json' with { type: 'json' };
import { modelFromJson, type ModelJson } from '../../src/lib/lightmodel/model';
import { bake90 } from '../../src/lib/lightmodel/bakeCore';
import { engineModel } from '../../src/lib/lightmodel/engine';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';
it('bakecost', () => {
  const m = engineModel(modelFromJson(modelJson as unknown as ModelJson));
  const every = Number(process.env.EVERY ?? 32),
    tau = Number(process.env.TAU ?? 0.4333);
  const recs = (tableJson as any).recipes.filter(
    (_: any, i: number) => i % every === 0,
  );
  const cost = { steps: 0, photons: 0 };
  const t0 = Date.now();
  const des: number[] = [];
  for (const e of recs) {
    const v = bake90(
      m,
      e.c.map((x: number) => x - 1),
      e.r,
      { mcTarget: tau },
      7,
      cost,
    );
    des.push(deltaE00(linToLab(v as unknown as RGB), linToLab(e.lin[0])));
  }
  des.sort((a, b) => a - b);
  console.log(
    `n ${recs.length} tau ${tau} time ${((Date.now() - t0) / 1000).toFixed(1)} s mean photons ${(cost.photons / recs.length).toFixed(0)} dE00(engine vs shipped 90) median ${des[des.length >> 1].toFixed(2)} p90 ${des[Math.floor(des.length * 0.9)].toFixed(2)}`,
  );
});
