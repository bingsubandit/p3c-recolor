// v1 (the site model as shipped, patch-free) on the Prusa holdout, predictions only: "Ours, uncalibrated" of the bench
// (hex + published TD, scripts/bench_ours.ts, fast config), run on a job whose holdout Labs are zeroed, so no measured
// value can enter. Writes data/benchmark/ours_cal_v2/v1-predictions.json (+ .sha256).
//   SCORE_HOLDOUT=1 npx tsx scripts/v2_takeover_prusa_v1.ts
// (SCORE_HOLDOUT=1 is needed only because loadSet reads the holdout file; its Labs are dropped there.)
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { loadSet, sha256 } from './benchV2Lib.ts';

const dir = '../data/benchmark/ours_cal_v2';
const set = loadSet('holdout-set');
const td: Record<string, number> = {};
for (const f of set.filaments) if (f.td !== undefined) td[f.hex] = f.td;
const cfg = {
  evalPhotons: 20000,
  invPhotons: 30000,
  fitPhotons: 2000,
  sweeps: 2,
  factors: [0.4, 0.7, 1.4, 2.5],
  prusaAngle: 90,
  uncalPhotons: 20000,
  uncalInvPhotons: 30000,
};
const job = {
  cfg,
  ledger: { rows: [] },
  prusa: [
    {
      name: 'prusa-holdout',
      folds: [],
      td,
      rows: set.mixes.map((m) => ({
        hex: m.hex,
        ratios: m.ratios,
        lab: [0, 0, 0],
      })),
    },
  ],
};
const tmp = join(tmpdir(), `v2-takeover-v1-${process.pid}`);
mkdirSync(tmp, { recursive: true });
writeFileSync(join(tmp, 'job.json'), JSON.stringify(job));
execFileSync(
  'npx',
  [
    'tsx',
    'scripts/bench_ours.ts',
    join(tmp, 'job.json'),
    join(tmp, 'out.json'),
  ],
  { stdio: 'inherit' },
);
const out = JSON.parse(readFileSync(join(tmp, 'out.json'), 'utf8')) as {
  prusa: { uncal: number[][] }[];
};
const preds = {
  method:
    'v1 ours_uncal (bench_ours.ts, patch-free), holdout Labs zeroed in the job',
  rows: set.mixes.map((m, i) => ({
    id: m.id,
    lab: out.prusa[0].uncal[i].map((v) => +v.toFixed(4)),
  })),
};
const text = JSON.stringify(preds, null, 2);
writeFileSync(join(dir, 'v1-predictions.json'), text);
writeFileSync(
  join(dir, 'v1-predictions.sha256'),
  `${sha256(text)}  v1-predictions.json\n`,
);
console.log('v1-predictions.json', sha256(text));
