// Test print T1: applies the pre-registered decision rule (t1Lib.ts `scoreT1`, project/test-prints/T1/preregistration.md)
// to the measurements of the photographed print, using the REGISTERED amended predictions (Amendment 1, the recipes as
// printed), not a recomputation.
// Two inputs (skips when neither is set):
//   CLICKS=<T1_APC_00xx.clicks.json from the ?dev page> IMAGE=<photo.dng | photo.jpg>   measure the registered windows
//   MEAS=<measurements.json>                                                             readings made elsewhere (T1Measured)
// IMAGE: a DNG is decoded with the app's reader (readDngFile, linear sRGB); otherwise the Display P3 JPEG is decoded to
// linear sRGB. The decode used is written into the score ("input"). The clicks must have been made on this very file
// (sha256) and grid. Shadow flags of the clicks (`shadowed`) exclude windows and rows as Amendment 1 says.
// Env: PRED (default ../project/test-prints/T1/predictions_amended.json), OUT (default ../project/test-prints/T1),
// TAG (file name suffix, e.g. APC_0050, so that several photos do not overwrite each other).
// Also (R7, frozen v1): score_v1<TAG>.md/.json = per cap unit measured hex, predicted hex (shipped v1 model, as-printed
// recipe, no black patch), dE00 and the median (t1V1.ts); the shadow rule applies. LEDGER=1 appends the window readings
// to data/measurements (measurements.json, README.md) as the ledger rule asks; LEDGER_FILE / LEDGER_README override the
// paths (a dry run must not set LEDGER=1 on the repo's ledger).
// Run from app/: CLICKS=.. IMAGE=.. TAG=APC_0050 npx vitest run -c sims/vitest.sims.config.ts sims/t1_score.sim.ts
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeLin } from '../src/lib/calibration/measure';
import type { RGB } from '../src/lib/color';
import { T1_UNITS } from '../src/lib/devT1';
import { scoreT1V1, v1Markdown } from './t1V1';
import { ledgerT1 } from './t1Ledger';
import { it } from 'vitest';
import { parseClicksFile } from '../src/lib/calibration/v3/clicks';
import {
  MODELS,
  scoreT1,
  type T1Excluded,
  type T1Measured,
  type T1Predictions,
} from './t1Lib';
import { loadT1Photo, measureT1, type T1Reading } from './t1Measure';

const MEAS = process.env.MEAS;
const CLICKS = process.env.CLICKS;
const IMAGE = process.env.IMAGE;
const PRED =
  process.env.PRED ?? '../project/test-prints/T1/predictions_amended.json';
const OUT = process.env.OUT ?? '../project/test-prints/T1';
const TAG = process.env.TAG ? `_${process.env.TAG}` : '';

it.skipIf(!MEAS && !(CLICKS && IMAGE))('t1 score', async () => {
  const P = JSON.parse(readFileSync(PRED, 'utf8')) as T1Predictions;
  let m: T1Measured;
  let excluded: T1Excluded | undefined;
  let reading: T1Reading | undefined;
  if (CLICKS && IMAGE) {
    const clicks = parseClicksFile(readFileSync(CLICKS, 'utf8'));
    if (!clicks.shadowed)
      throw new Error(
        'the clicks file has no `shadowed` answer: the last step of the task was not answered',
      );
    reading = measureT1(clicks, await loadT1Photo(IMAGE));
    m = reading.measured;
    excluded = reading.excluded;
  } else {
    m = JSON.parse(readFileSync(MEAS!, 'utf8')) as T1Measured;
  }
  const s = scoreT1(P, m, excluded);
  mkdirSync(OUT, { recursive: true });
  const input = reading
    ? {
        source: reading.source,
        predictions: PRED,
        tiltDeg: reading.registration.tiltDeg,
        fitRmsPx: reading.registration.fitRmsPx,
        checkErrPx: reading.registration.checkErrPx,
        shadowed: reading.registration.shadowed,
        excluded,
      }
    : { measurements: MEAS, predictions: PRED };
  writeFileSync(
    join(OUT, `score${TAG}.json`),
    JSON.stringify({ input, ...s }, null, 1) + '\n',
  );
  if (reading)
    writeFileSync(
      join(OUT, `windows${TAG}.json`),
      JSON.stringify(
        reading.windows.map((w) => ({
          id: w.id,
          n: w.n,
          nEff: w.nEff,
          rho: w.rho,
          mean: w.mean,
          se: w.se,
          quad: w.quad,
        })),
        null,
        1,
      ) + '\n',
    );
  const f = (v: number) => v.toFixed(4);
  let md = '# T1 score\n\n';
  if (reading)
    md += `Photo ${reading.source.file} (${reading.source.kind}; ${reading.source.decode}); camera tilt ${reading.registration.tiltDeg.toFixed(2)} deg, fit rms ${reading.registration.fitRmsPx.toFixed(2)} px. Flagged as shadowed: ${reading.registration.shadowed?.join(', ') || 'none'}. Not scored because of the flags: ${s.skippedUnits.join(', ') || 'none'}.\n\n`;
  md += `Primary: median absolute error of the terminal reflectance over ${s.included} counted unit-channel pairs.\n\n| Model | median abs err (counted) | median abs err (all pairs, reported) | median dE00 (secondary) |\n| --- | --- | --- | --- |\n`;
  for (const mo of MODELS)
    md += `| ${mo} | ${f(s.medianAbsErr[mo])} | ${f(s.medianAbsErrAll[mo])} | ${s.medianDE00[mo].toFixed(2)} |\n`;
  md += `\nChosen by the rule: **${s.chosen}**.\n\n| Unit | x_eff (r g b) | counted | err planar | err atomic | err enclosure |\n| --- | --- | --- | --- | --- | --- |\n`;
  for (const u of s.units)
    md += `| ${u.label} | ${u.xEff.map(f).join(' ')} | ${u.included.join(',')} | ${u.err.planar.map(f).join(' ')} | ${u.err.atomic.map(f).join(' ')} | ${u.err.enclosure.map(f).join(' ')} |\n`;
  writeFileSync(join(OUT, `score${TAG}.md`), md);
  console.log(md);
  const v1 = scoreT1V1(m, excluded);
  const head = reading
    ? `Photo ${reading.source.file} (${reading.source.kind}; sha256 ${reading.source.sha256}); camera tilt ${reading.registration.tiltDeg.toFixed(2)} deg, fit rms ${reading.registration.fitRmsPx.toFixed(2)} px.`
    : `Readings ${MEAS}.`;
  const v1md = v1Markdown(v1, head);
  writeFileSync(join(OUT, `score_v1${TAG}.md`), v1md);
  writeFileSync(
    join(OUT, `score_v1${TAG}.json`),
    JSON.stringify({ input, ...v1 }, null, 1) + '\n',
  );
  console.log(v1md);
  if (reading && process.env.LEDGER === '1')
    ledgerT1({
      reading,
      v1,
      tag: process.env.TAG ?? reading.source.file,
      ledgerFile:
        process.env.LEDGER_FILE ?? '../data/measurements/measurements.json',
      readmeFile: process.env.LEDGER_README ?? '../data/measurements/README.md',
      normalise: (id) => {
        const u =
          T1_UNITS.find((x) => id === x.id) ??
          T1_UNITS.find((x) => x.kind === 'tile' && id.startsWith(x.id + ' '));
        const row = reading!.measured.rows[String(u!.row)];
        const w = reading!.windows.find((x) => x.id === id)!;
        return [
          ...normalizeLin(w.mean as RGB, 'kw', {
            white: row.W as RGB,
            black: row.K as RGB,
          }),
        ];
      },
    });
});
