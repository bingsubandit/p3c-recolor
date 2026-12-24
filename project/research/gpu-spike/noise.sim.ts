import { it } from 'vitest';
import { writeFileSync } from 'node:fs';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import { buildLayout, startVector } from '../src/lib/calibration/fitv2/params';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import { bakeGeometry } from '../src/lib/lightmodel/v2/backing';
import { enumerateRecipes } from '../src/lib/lightmodel/model';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';

// deterministic normal draws
let st = 987654321;
const u01 = () => {
  st = (Math.imul(st, 1664525) + 1013904223) | 0;
  return ((st >>> 8) + 0.5) / 16777216;
};
const gauss = () =>
  Math.sqrt(-2 * Math.log(u01())) * Math.cos(2 * Math.PI * u01());
const q = (v: number[], p: number) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
/** dE00 of one estimate vs the truth (single) and of two independent estimates (pair), at variance scale k. */
function noiseDE(
  items: { value: RGB; variance: RGB }[],
  k: number,
  draws = 20,
) {
  const single: number[] = [],
    pair: number[] = [];
  for (const it of items) {
    const lab0 = linToLab(it.value);
    for (let d = 0; d < draws; d++) {
      const a = it.value.map((v, c) =>
        Math.max(1e-5, v + Math.sqrt(it.variance[c] * k) * gauss()),
      ) as RGB;
      const b = it.value.map((v, c) =>
        Math.max(1e-5, v + Math.sqrt(it.variance[c] * k) * gauss()),
      ) as RGB;
      single.push(deltaE00(linToLab(a), lab0));
      pair.push(deltaE00(linToLab(a), linToLab(b)));
    }
  }
  return {
    single: [q(single, 0.5), q(single, 0.9)],
    pair: [q(pair, 0.5), q(pair, 0.9)],
  };
}
const lines: string[] = [];
const log = (s: string) => {
  lines.push(s);
  writeFileSync(
    `${process.env.SIM_OUT ?? '.'}/noise.txt`,
    lines.join('\n') + '\n',
  );
};
const COUNTS = [250, 500, 3000, 4000, 6000, 12000, 40000, 120000];

it('noise budget', () => {
  const prior = priorModel();
  // plate v3 predictions at the prior
  const truth = anchorWhite(drawTruth(prior, 5));
  const sim = simulateObs({ truth, photons: 2000, noise: 0.004 });
  const layout = buildLayout(prior, sim.obs, { blackModel: 'patch' });
  const eng = new Engine(prior, sim.obs, layout);
  const N0 = 4000;
  const plate = eng.preds.map((p, i) =>
    predictObs(prior, p.recipe, p.geometry, { photons: N0, seed: 1000 + i }),
  );
  log(
    `# plate v3 predictions (${plate.length}, prior model, ${N0} photons): dE00 MC noise, median / p90; single = estimate vs truth, pair = two independent estimates`,
  );
  for (const n of COUNTS) {
    const r = noiseDE(plate as any, N0 / n);
    log(
      `N=${n}: single ${r.single.map((v) => v.toFixed(2)).join(' / ')}, pair ${r.pair.map((v) => v.toFixed(2)).join(' / ')}`,
    );
  }
  // bake predictions: 120 recipes of the 5-filament 5% grid x 4 wall angles + top
  const recs = enumerateRecipes(5, 20);
  const pick = recs
    .filter((_, i) => i % Math.max(1, Math.floor(recs.length / 120)) === 0)
    .slice(0, 120);
  const bake: { value: RGB; variance: RGB }[] = [];
  let i = 0;
  let steps = 0;
  const t0 = performance.now();
  for (const r of pick)
    for (const a of [90, 60, 30, 10, 'top'] as const) {
      const p = predictObs(prior, r, bakeGeometry(prior, r, a), {
        photons: N0,
        seed: 5000 + i++,
      });
      steps += p.steps!;
      bake.push(p as any);
    }
  const dt = (performance.now() - t0) / 1000;
  log(
    `\n# bake predictions (${pick.length} recipes of enumerateRecipes(5,20) [${recs.length} total] x 90/60/30/10/top, prior model, ${N0} photons): ${dt.toFixed(1)} s single-thread, ${(steps / dt / 1e6).toFixed(1)} M steps/s, ${((dt / bake.length) * 1000).toFixed(1)} ms per RGB prediction`,
  );
  for (const n of COUNTS) {
    const r = noiseDE(bake, N0 / n);
    log(
      `N=${n}: single ${r.single.map((v) => v.toFixed(2)).join(' / ')}, pair ${r.pair.map((v) => v.toFixed(2)).join(' / ')}`,
    );
  }
  // check: kernel variance estimate vs seed-to-seed variance (12 plate predictions x 16 seeds)
  const ratios: number[] = [];
  for (let k = 0; k < 12; k++) {
    const p = eng.preds[Math.floor((k * eng.preds.length) / 12)];
    const vals: RGB[] = [];
    let vr = [0, 0, 0];
    for (let s = 0; s < 16; s++) {
      const o = predictObs(prior, p.recipe, p.geometry, {
        photons: N0,
        seed: 20000 + 31 * s,
      });
      vals.push(o.value);
      vr = vr.map((v, c) => v + o.variance![c] / 16);
    }
    for (let c = 0; c < 3; c++) {
      const m = vals.reduce((a, v) => a + v[c], 0) / 16;
      const emp = vals.reduce((a, v) => a + (v[c] - m) ** 2, 0) / 15;
      ratios.push(emp / vr[c]);
    }
  }
  log(
    `\n# empirical seed variance / kernel variance estimate, 12 plate predictions x 3 channels x 16 seeds at ${N0}: median ${q(ratios, 0.5).toFixed(2)}, p10 ${q(ratios, 0.1).toFixed(2)}, p90 ${q(ratios, 0.9).toFixed(2)}`,
  );
});
