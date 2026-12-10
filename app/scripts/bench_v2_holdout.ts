// ours_cal_v2 on the Prusa holdout: ONE command, run once per the registration (v2-takeover-registration.md).
//   SCORE_HOLDOUT=1 npx tsx scripts/bench_v2_holdout.ts [fit.json] [outDir]
//   (npm: SCORE_HOLDOUT=1 npm --prefix app run bench:v2-holdout)
// Order: (1) read the final fit theta (data/benchmark/ours_cal_v2/fit.json, fitted on the fitting set only);
// (2) predict every holdout mix from hex, ratios and published TD alone (the holdout Labs are not read yet);
// (3) write predictions.json and its sha256, and print the hash; (4) only then read the measured Labs and score.
// Refuses to run without SCORE_HOLDOUT=1 and refuses to overwrite an existing predictions.json (scored once).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  de00,
  holdoutAllowed,
  labOf,
  loadHoldoutLabs,
  loadSet,
  predictMixes,
  priorOptics,
  sha256,
} from './benchV2Lib.ts';
import { stats } from './benchV2Cv.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const dir = process.argv[3] ?? join(HERE, '../../data/benchmark/ours_cal_v2');
const fitPath = process.argv[2] ?? join(dir, 'fit.json');

if (!holdoutAllowed()) {
  console.error('Refusing: set SCORE_HOLDOUT=1 to read the Prusa holdout.');
  process.exit(2);
}
if (existsSync(join(dir, 'predictions.json'))) {
  console.error(
    `Refusing: ${dir}/predictions.json exists (each set is scored once).`,
  );
  process.exit(3);
}
const fit = JSON.parse(readFileSync(fitPath, 'utf8')) as {
  variant: string;
  s: number;
  d: number;
};
const set = loadSet('holdout-set'); // inputs only: no measured Lab
const optics = priorOptics(set.filaments, fit.s);
const lin = predictMixes(set, optics, fit.d);
const preds = {
  method: 'ours_cal_v2',
  fit,
  rows: set.mixes.map((m, i) => ({
    id: m.id,
    lab: labOf(lin[i]).map((v) => +v.toFixed(4)),
  })),
};
const text = JSON.stringify(preds, null, 2);
const hash = sha256(text);
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, 'predictions.json'), text);
writeFileSync(join(dir, 'predictions.sha256'), `${hash}  predictions.json\n`);
console.log(
  `predictions.json sha256 ${hash} (written before the holdout Labs are read)`,
);

const labs = loadHoldoutLabs();
const e = labs.map((l, i) =>
  de00(preds.rows[i].lab as [number, number, number], l),
);
const score = {
  sha256: hash,
  fit,
  ...stats(e),
  perRow: e.map((v, i) => ({ id: preds.rows[i].id, dE00: +v.toFixed(3) })),
};
writeFileSync(join(dir, 'holdout-score.json'), JSON.stringify(score, null, 2));
console.log(
  `holdout dE00: n ${score.n} median ${score.median.toFixed(2)} p90 ${score.p90.toFixed(2)} mean ${score.mean.toFixed(2)}`,
);
