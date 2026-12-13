import { it } from 'vitest';
import modelJson from '../../src/assets/model_cone.json' with { type: 'json' };
import { modelFromJson, type ModelJson } from '../../src/lib/lightmodel/model';
import { planCard } from '../../src/lib/calibration/card';
import { v1ToV2 } from '../../src/lib/lightmodel/v2/model';
import { NO_BLACK } from '../../src/lib/lightmodel/v2/materials';
import { predictObs } from '../../src/lib/lightmodel/v2/predict';
import { bakeGeometry } from '../../src/lib/lightmodel/v2/backing';
import { deltaE00, linToLab, type RGB } from '../../src/lib/color';
it('probe', () => {
  const m = {
    ...v1ToV2(modelFromJson(modelJson as unknown as ModelJson)),
    blackModel: 'physical',
    black: NO_BLACK,
    deposit: 0,
  } as any;
  const plan = planCard([1, 2, 3, 4, 5]);
  const N = Number(process.env.N ?? 1000);
  for (const n of plan.nubs as any[]) {
    const comps = n.recipe.slots.map((s: number) => s - 1);
    const recipe = { comps, ratios: [...n.recipe.ratios] };
    const geom = bakeGeometry(m, recipe, 90);
    const t0 = performance.now();
    const p = predictObs(m, recipe, geom, { photons: N, seed: 5 });
    const dt = performance.now() - t0;
    const v = p.value as RGB,
      se = (p.variance as RGB).map(Math.sqrt);
    const lab0 = linToLab(v);
    // dE00 sd: perturb each channel by se in all-plus and per-channel quadrature
    let q = 0;
    for (let c = 0; c < 3; c++) {
      const w = [...v] as RGB;
      w[c] += se[c];
      q += deltaE00(linToLab(w), lab0) ** 2;
    }
    console.log(
      comps.join('') + ':' + recipe.ratios.join('/'),
      'ms',
      dt.toFixed(0),
      'val',
      v.map((x) => x.toFixed(3)).join(','),
      'se',
      se.map((x) => x.toFixed(4)).join(','),
      'sdE00',
      Math.sqrt(q).toFixed(2),
    );
  }
});
