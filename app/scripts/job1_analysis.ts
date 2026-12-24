// The S10 analysis of job 1 (s9-amend-lmmap-arm-2026-12-17.md section 3.1 and Amendment 2: the lowest point E ships,
// the set A, U, the optimism, S_a and the release gate are reported only;  s9-amend-2b-benefit-2026-12-17.md
// section 4.2). Reads one JSON file, writes one JSON file. Pure computation: it opens no photo and no sealed or locked set.
//   freeze  (before any job-1 photo): npx tsx scripts/job1_analysis.ts freeze IN.json OUT.json
//     IN: { predictions: { coord, lmeb, lmmap: RGB[set][seed][recipe] }, seeded24: number[], dark: number[] }
//   analyse (after the photos):       npx tsx scripts/job1_analysis.ts analyse IN.json OUT.json
//     IN: { errors: { coord, lmeb, lmmap: number[recipe][set][seed] }, estimate: number[], seeded24, dark, frozen: <the freeze output; analyse reads R> }
// Tested on synthetic inputs only (src/lib/benchmark/job1Analysis.test.ts).
import { readFileSync, writeFileSync } from 'node:fs';
import {
  analyse,
  freeze,
  type AnalyseInput,
  type FreezeInput,
} from '../src/lib/benchmark/job1Analysis';

const [mode, inFile, outFile] = process.argv.slice(2);
if (!['freeze', 'analyse'].includes(mode) || !inFile || !outFile) {
  console.error('usage: job1_analysis.ts freeze|analyse IN.json OUT.json');
  process.exit(2);
}
const input = JSON.parse(readFileSync(inFile, 'utf8'));
const out =
  mode === 'freeze'
    ? freeze(input as FreezeInput)
    : analyse(input as AnalyseInput);
writeFileSync(outFile, `${JSON.stringify(out, null, 2)}\n`);
