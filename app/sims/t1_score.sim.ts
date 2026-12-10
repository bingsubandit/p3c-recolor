// Test print T1: applies the pre-registered decision rule (t1Lib.ts `scoreT1`, project/test-prints/T1/preregistration.md)
// to the measurements of the photographed print, using the REGISTERED predictions file (not a recomputation).
// Run from app/: MEAS=<measurements.json> OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/t1_score.sim.ts
// MEAS format: see `T1Measured` in t1Lib.ts. Skips when MEAS is not set.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { MODELS, scoreT1, type T1Measured, type T1Predictions } from './t1Lib';

const MEAS = process.env.MEAS;
const PRED = process.env.PRED ?? '../project/test-prints/T1/predictions.json';
const OUT = process.env.OUT ?? '../project/test-prints/T1';

it.skipIf(!MEAS)('t1 score', () => {
  const P = JSON.parse(readFileSync(PRED, 'utf8')) as T1Predictions;
  const m = JSON.parse(readFileSync(MEAS!, 'utf8')) as T1Measured;
  const s = scoreT1(P, m);
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'score.json'), JSON.stringify(s, null, 1) + '\n');
  const f = (v: number) => v.toFixed(4);
  let md = '# T1 score\n\n';
  md += `Primary: median absolute error of the terminal reflectance over ${s.included} counted unit-channel pairs.\n\n| Model | median abs err (counted) | median abs err (all 18, reported) | median dE00 (secondary) |\n| --- | --- | --- | --- |\n`;
  for (const mo of MODELS)
    md += `| ${mo} | ${f(s.medianAbsErr[mo])} | ${f(s.medianAbsErrAll[mo])} | ${s.medianDE00[mo].toFixed(2)} |\n`;
  md += `\nChosen by the rule: **${s.chosen}**.\n\n| Unit | x_eff (r g b) | counted | err planar | err atomic | err enclosure |\n| --- | --- | --- | --- | --- | --- |\n`;
  for (const u of s.units)
    md += `| ${u.label} | ${u.xEff.map(f).join(' ')} | ${u.included.join(',')} | ${u.err.planar.map(f).join(' ')} | ${u.err.atomic.map(f).join(' ')} | ${u.err.enclosure.map(f).join(' ')} |\n`;
  writeFileSync(join(OUT, 'score.md'), md);
  console.log(md);
});
