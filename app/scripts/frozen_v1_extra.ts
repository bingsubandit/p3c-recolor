// Exploratory check of the frozen v1 on values that were already in the ledger (project/research/frozen-v1-extra-checks.md).
// Same prediction path as bench_ours.ts (calibratedLin on shippedModel: baked table first, else simulated, seed 7).
//   npx tsx scripts/frozen_v1_extra.ts
import { calibratedLin, deltaE00, labOfLin, shippedModel } from './benchLib.ts';
import type { Lab, RGB } from '../src/lib/color.ts';

const model = shippedModel();
const C = 0;
const M = 1;
const W = 4;

// W+M quick low-dose ramp, default print: measured Lab per photo (ledger "P3C quick low-dose test", README section B/C).
const photos: Record<string, Lab[]> = {
  'lamp c872e4bc': [
    [83.5, 14.3, -8.9],
    [82.0, 13.9, -8.0],
    [75.4, 20.3, -10.5],
    [69.5, 24.8, -12.2],
  ],
  'lamp ef9bcd10': [
    [80.9, 14.4, -8.2],
    [80.3, 14.8, -7.9],
    [75.0, 19.7, -10.2],
    [70.8, 24.1, -11.4],
  ],
  'top-down fd522a55': [
    [83.9, 14.2, -8.2],
    [83.8, 13.8, -8.1],
    [78.0, 20.1, -10.3],
    [72.9, 24.9, -10.8],
  ],
  'top-down e97deed5': [
    [87.2, 12.7, -8.5],
    [87.1, 12.3, -8.7],
    [80.7, 17.3, -10.2],
    [76.8, 22.0, -11.4],
  ],
};
const doses = [0.02, 0.05, 0.1, 0.2];
const fmt = (l: Lab) => l.map((x) => x.toFixed(1)).join(' ');
const out: string[] = [];
const pred = doses.map((d) =>
  labOfLin(
    calibratedLin(
      model,
      { comps: [M, W], ratios: [d, 1 - d], angle: 90 },
      4000,
    ),
  ),
);
out.push(
  'W+M ramp: predicted Lab ' +
    pred.map((p, i) => `M${doses[i] * 100}% ${fmt(p)}`).join(' | '),
);
const all: number[] = [];
for (const [name, labs] of Object.entries(photos)) {
  const es = labs.map((l, i) => deltaE00(pred[i], l));
  all.push(...es);
  out.push(`${name}: ${es.map((e) => e.toFixed(2)).join(' / ')}`);
}
out.push(
  `W+M all 16: median ${((a) => { const s = [...a].sort((x, y) => x - y); return (s[7] + s[8]) / 2; })(all).toFixed(2)} mean ${(all.reduce((x, y) => x + y, 0) / all.length).toFixed(2)} max ${Math.max(...all).toFixed(2)}`,
);

// sublayer C10 W90 at 0.20 mm (IMG_2784): normalised linear RGB and raw Lab, README "Sub-layer thickness test"
const pc = labOfLin(
  calibratedLin(model, { comps: [C, W], ratios: [0.1, 0.9], angle: 90 }, 4000),
);
const meas: Lab = labOfLin([0.428, 0.6, 0.654] as RGB);
const raw: Lab = [75.5, -8.5, -4.6];
out.push(
  `C10W90 predicted ${fmt(pc)}; measured (normalised lin) ${fmt(meas)} dE00 ${deltaE00(pc, meas).toFixed(2)}; measured raw Lab ${fmt(raw)} dE00 ${deltaE00(pc, raw).toFixed(2)}`,
);
console.log(out.join('\n'));
