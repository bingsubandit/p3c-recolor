// Diagnostic of the multi-fidelity surrogate: at theta_s = the plate truth (seed TRUTH), the gap and G of every gap row,
// then the surrogate AD_lo(theta) + gap + G (theta - theta_s) against the kernel at theta = theta_s with every mu_t scaled
// by (1 + s) and every logit albedo shifted by 3 s, for s in {0.05, 0.1, 0.2}. Tail rows: tail kernel + offset.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToLab } from '../src/lib/color';
import {
  adPredictGrad,
  naturalValue,
  routeOf,
} from '../src/lib/lightmodel/v2/hybrid';
import { cloneModelV2 } from '../src/lib/lightmodel/v2/model';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const TRUTH = Number(process.env.TRUTH ?? 91);
const PHOTONS = Number(process.env.PHOTONS ?? 40000);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
const step = (m: ModelV2, s: number): ModelV2 => {
  const c = cloneModelV2(m);
  for (const f of c.filaments)
    for (let k = 0; k < 3; k++) {
      f.mut[k] *= 1 + s;
      const a = Math.min(Math.max(f.alb[k], 1e-4), 1 - 1e-4);
      const u = Math.log(a / (1 - a)) + 3 * s;
      f.alb[k] = 1 / (1 + Math.exp(-u));
    }
  return c;
};
it('surrogate check', { timeout: 21_600_000 }, () => {
  mkdirSync(OUT, { recursive: true });
  const truth = anchorWhite(drawTruth(priorModel(), TRUTH));
  const sim = simulateObs({ truth, photons: 2000, noise: 0.004 });
  const seen = new Set<string>();
  const preds: {
    recipe: (typeof sim.obs)[0]['recipe'];
    geometry: (typeof sim.obs)[0]['geometry'];
    id: string;
  }[] = [];
  for (const o of sim.obs)
    for (const p of [
      { recipe: o.recipe, geometry: o.geometry, id: o.id },
      ...(o.ref
        ? [
            {
              recipe: o.ref.k.recipe,
              geometry: o.ref.k.geometry,
              id: o.id + ':K',
            },
            {
              recipe: o.ref.w.recipe,
              geometry: o.ref.w.geometry,
              id: o.id + ':W',
            },
          ]
        : []),
    ]) {
      const key = JSON.stringify([p.recipe, p.geometry]);
      if (!seen.has(key)) {
        seen.add(key);
        preds.push(p);
      }
    }
  const res: Record<string, unknown>[] = [];
  for (const p of preds) {
    const route = routeOf(truth, p.recipe, p.geometry);
    if (route === 'ad') continue;
    const mc0 = predictObs(truth, p.recipe, p.geometry, {
      photons: PHOTONS,
      seed: 5,
      grad: true,
      ...(route === 'tail' ? {} : {}),
    });
    const ad0 = adPredictGrad(truth, p.recipe, p.geometry, { grad: true });
    let tl0: ReturnType<typeof predictObs> | undefined;
    if (route === 'tail')
      tl0 = predictObs(truth, p.recipe, p.geometry, {
        photons: PHOTONS,
        seed: 5,
        grad: true,
        tail: true,
      });
    const row: Record<string, unknown> = {
      id: p.id,
      route,
      gap: [0, 1, 2].map((c) => mc0.value[c] - ad0.value[c]),
    };
    for (const s of [0.05, 0.1, 0.2]) {
      const m1 = step(truth, s);
      const mc1 = predictObs(m1, p.recipe, p.geometry, {
        photons: PHOTONS,
        seed: 9,
      });
      let pred: number[];
      if (route === 'gap') {
        const ad1 = adPredictGrad(m1, p.recipe, p.geometry, { grad: false });
        pred = [0, 1, 2].map((c) => {
          let v = ad1.value[c] + (mc0.value[c] - ad0.value[c]);
          for (const key of Object.keys(mc0.grad![c])) {
            const G = (mc0.grad![c][key] ?? 0) - (ad0.grad![c][key] ?? 0);
            v +=
              G *
              (naturalValue(m1, p.geometry, key, c) -
                naturalValue(truth, p.geometry, key, c));
          }
          return v;
        });
      } else {
        const t1 = predictObs(m1, p.recipe, p.geometry, {
          photons: PHOTONS,
          seed: 9,
          tail: true,
        });
        pred = [0, 1, 2].map(
          (c) => t1.value[c] + (mc0.value[c] - tl0!.value[c]),
        );
      }
      const e = [0, 1, 2].map((c) => pred[c] - mc1.value[c]);
      row[`err${s}`] = e;
      row[`de${s}`] = deltaE00(
        linToLab(pred as [number, number, number]),
        linToLab(mc1.value),
      );
      row[`sd${s}`] = [0, 1, 2].map((c) =>
        Math.sqrt(mc1.variance![c] + mc0.variance![c]),
      );
    }
    res.push(row);
  }
  writeFileSync(
    `${OUT}/ad_surrogate_${TRUTH}.json`,
    JSON.stringify(res, null, 1),
  );
  for (const rt of ['gap', 'tail'])
    for (const s of [0.05, 0.1, 0.2]) {
      const v = res
        .filter((r) => r.route === rt)
        .map((r) => r[`de${s}`] as number)
        .sort((a, b) => a - b);
      console.log(
        `SURR ${rt} s=${s} n=${v.length} dE00 median ${v[v.length >> 1]?.toFixed(2)} p90 ${v[Math.floor(0.9 * v.length)]?.toFixed(2)} max ${v[v.length - 1]?.toFixed(2)}`,
      );
    }
});
