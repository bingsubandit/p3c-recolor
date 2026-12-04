import { appendFileSync } from 'node:fs';
import { it } from 'vitest';
import { plate, median } from './common';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import { linToLab, deltaE00 } from '../src/lib/color';
const log = (...a: unknown[]) =>
  appendFileSync(process.env.OUT ?? 'scratch_tmp/prof.log', a.join(' ') + '\n');
it('prof', () => {
  const P = plate('mini');
  const seen = new Map<string, { recipe: any; geometry: any; id: string }>();
  for (const o of P.fitObs) {
    seen.set(JSON.stringify([o.recipe, o.geometry]), {
      recipe: o.recipe,
      geometry: o.geometry,
      id: o.id,
    });
    if (o.ref)
      for (const [k, r] of [
        ['K', o.ref.k],
        ['W', o.ref.w],
      ] as const)
        seen.set(JSON.stringify([r.recipe, r.geometry]), {
          recipe: r.recipe,
          geometry: r.geometry,
          id: o.id + '/ref' + k,
        });
  }
  for (const s of seen.values()) {
    const N = 2000;
    const t = Date.now();
    const a = predictObs(P.prior, s.recipe, s.geometry, {
      photons: N,
      seed: 1,
    });
    const ms = Date.now() - t;
    const relsd = a.variance!.map((v, c) => Math.sqrt(v) / a.value[c]);
    // Lab noise from the variance: perturb
    const lab = linToLab(a.value);
    const dl = Math.sqrt(
      [0, 1, 2].reduce((acc, c) => {
        const v = [...a.value] as any;
        v[c] += Math.sqrt(a.variance![c]);
        return acc + deltaE00(linToLab(v), lab) ** 2;
      }, 0),
    );
    log(
      s.id.padEnd(22),
      JSON.stringify(s.recipe.comps),
      s.geometry.mode,
      s.geometry.theta,
      'steps/ph',
      (a.steps! / N / 3).toFixed(0),
      'ms',
      ms,
      'value',
      a.value.map((v) => v.toFixed(3)).join(','),
      'relsd',
      relsd.map((v) => v.toFixed(3)).join(','),
      'dE00 sd',
      dl.toFixed(2),
    );
  }
});
