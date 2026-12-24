// Diagnostic: AD against the kernel on every unique prediction of the synthetic plate v3 (truth seed TRUTH), by route.
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { adPredict, routeOf } from '../src/lib/lightmodel/v2/hybrid';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const TRUTH = Number(process.env.TRUTH ?? 91);
const PHOTONS = Number(process.env.PHOTONS ?? 40000);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
it('ad plate check', { timeout: 21_600_000 }, () => {
  mkdirSync(OUT, { recursive: true });
  const truth = anchorWhite(drawTruth(priorModel(), TRUTH));
  const sim = simulateObs({ truth, photons: 2000, noise: 0.004 });
  const seen = new Set<string>();
  const rows: unknown[] = [];
  const preds: {
    recipe: (typeof sim.obs)[0]['recipe'];
    geometry: (typeof sim.obs)[0]['geometry'];
    id: string;
  }[] = [];
  for (const o of sim.obs) {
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
      if (seen.has(key)) continue;
      seen.add(key);
      preds.push(p);
    }
  }
  for (const p of preds) {
    const route = routeOf(truth, p.recipe, p.geometry);
    const ad = adPredict(truth, p.recipe, p.geometry);
    const mc = predictObs(truth, p.recipe, p.geometry, {
      photons: PHOTONS,
      seed: 5,
    });
    const z = [0, 1, 2].map(
      (c) => (ad.value[c] - mc.value[c]) / Math.sqrt(mc.variance![c] + 1e-12),
    );
    rows.push({
      id: p.id,
      route,
      mode: p.geometry.mode,
      theta: p.geometry.theta,
      comps: p.recipe.comps,
      backing: JSON.stringify(p.geometry.backing).slice(0, 90),
      win: p.geometry.window ? 'win' : '',
      ad: ad.value,
      mc: mc.value,
      z,
      notes: ad.notes,
    });
  }
  writeFileSync(`${OUT}/ad_plate_${TRUTH}.json`, JSON.stringify(rows, null, 1));
  const bad = (rows as { route: string; z: number[]; id: string }[]).filter(
    (r) => r.route === 'ad' && Math.max(...r.z.map(Math.abs)) > 4,
  );
  console.log(
    `unique ${rows.length}; ad-route ${(rows as { route: string }[]).filter((r) => r.route === 'ad').length}; ad-route |z|>4: ${bad.length}`,
  );
});
