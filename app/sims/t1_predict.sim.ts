// Test print T1: pre-registered predictions of every unit under the three interior models (planar cavity, atomic mix,
// enclosure), written BEFORE the print exists. Also checks the decision rule on synthetic readings (each model's own
// predictions must be chosen with error 0).
// VARIANT=printed writes predictions_amended.* (Amendment 1: recipes as printed).
// Run from app/: OUT=../project/test-prints/T1 APP_COMMIT=<sha> npx vitest run -c sims/vitest.sims.config.ts sims/t1_predict.sim.ts
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import {
  MODELS,
  predictT1,
  distortedMeasured,
  scoreT1,
  syntheticMeasured,
  type T1Predictions,
} from './t1Lib';

const VARIANT = process.env.VARIANT === 'printed' ? 'printed' : 'design';
const SUFFIX = VARIANT === 'printed' ? '_amended' : '';
const OUT = process.env.OUT ?? '../project/test-prints/T1';
const sha = (b: Buffer | string) =>
  createHash('sha256').update(b).digest('hex');

it('t1 predictions', () => {
  mkdirSync(OUT, { recursive: true });
  const P = predictT1(undefined, VARIANT);
  const body = {
    ...P,
    appCommit: process.env.APP_COMMIT ?? 'unknown',
    modelConeSha256: sha(
      readFileSync('tests/fixtures/historical/model_cone.json'),
    ),
  };
  // two-space indent with arrays of numbers on one line: the layout `sudsy format` gives, so formatting never changes
  // the bytes (and so the sha256) of the registered file
  const json =
    JSON.stringify(
      body,
      (_k, v) => (typeof v === 'number' ? +v.toFixed(6) : v),
      2,
    ).replace(
      /\[\s*(-?[\d.e+-]+(?:,\s*-?[\d.e+-]+)*)\s*\]/g,
      (_m, g: string) => `[${g.split(/,\s*/).join(', ')}]`,
    ) + '\n';
  writeFileSync(join(OUT, `predictions${SUFFIX}.json`), json);
  writeFileSync(join(OUT, `predictions${SUFFIX}.md`), markdown(body));
  console.log(`predictions${SUFFIX}.json sha256`, sha(json));
  console.log('enclosure consistency', P.enclosureConsistency);
  // rule self-test: a model's own predictions are chosen, with (numerically) zero error
  for (const mo of MODELS) {
    const s = scoreT1(P, syntheticMeasured(P, mo));
    console.log('self-test', mo, s.chosen, s.medianAbsErr);
    expect(s.chosen).toBe(mo);
    expect(s.medianAbsErr[mo]).toBeLessThan(1e-3);
  }
  // a shell error of the kind the tile pair absorbs (transmission product x0.85, top offset +0.01) changes nothing
  for (const mo of MODELS) {
    const s = scoreT1(P, distortedMeasured(P, mo, 0.85, 0.01));
    console.log(
      'distorted shell',
      mo,
      s.chosen,
      s.medianAbsErr,
      'counted',
      s.included,
    );
    expect(s.chosen).toBe(mo);
    expect(s.medianAbsErr[mo]).toBeLessThan(1e-6);
  }
  expect(P.enclosureConsistency.maxAbsDiff).toBeLessThan(1e-3);
});

function markdown(P: T1Predictions & { appCommit: string }): string {
  const f = (v: number[], d = 4) => v.map((x) => x.toFixed(d)).join(' ');
  let s =
    P.variant === 'printed'
      ? `# T1 predictions, amended for the recipes as printed (Amendment 1; written before any photo value is read)\n\n`
      : `# T1 predictions (written before the print exists)\n\n`;
  s += `${P.note}\n\nApp commit \`${P.appCommit}\`; deposit ${P.model.deposit}; ri ${P.model.ri}. Numbers: linear RGB (r g b) on the model footing; terminal = Lambert-equivalent reflectance of everything under the shell, per channel; q = (v - RK) / (RW - RK). Units, models and the decision rule: \`preregistration.md\`.\n\n`;
  s += `References: K pad v = ${f(P.pads.K)}; W pad v = ${f(P.pads.W)}; Lambert equivalents of the blocks per shell: see the last table.\n\n`;
  s += `## Tiles (1 mm over a 4 mm K or W block; plain 1D stack)\n\n| Tile | over K v | over W v | q over K | q over W |\n| --- | --- | --- | --- | --- |\n`;
  for (const [k, t] of Object.entries(P.tiles))
    s += `| ${k} | ${f(t.overK)} | ${f(t.overW)} | ${f(t.qK)} | ${f(t.qW)} |\n`;
  s += `\n## Cap units, three interior models\n\n| Unit | Model | v (r g b) | hex | Lab | q (r g b) | terminal (r g b) |\n| --- | --- | --- | --- | --- | --- | --- |\n`;
  for (const u of P.units)
    for (const mo of MODELS) {
      const m = u.models[mo];
      s += `| ${u.label} | ${mo} | ${f(m.value)} | ${m.hex} | ${m.lab.join(' ')} | ${f(m.q)} | ${f(m.terminal)} |\n`;
    }
  s += `\n## Shell operators per shell recipe: f(x) = A + B x / (1 - C x) (r g b), contact and through the air interface; Lambert equivalents of the blocks\n\n| Shell | Family | A | B | C |\n| --- | --- | --- | --- | --- |\n`;
  for (const [k, r] of Object.entries(P.shells))
    for (const fam of ['contact', 'gap'] as const)
      s += `| ${k} | ${fam} | ${f(r[fam].map((p) => p.A))} | ${f(r[fam].map((p) => p.B))} | ${f(r[fam].map((p) => p.C))} |\n`;
  s += `\n| Shell | xK (r g b) | xW (r g b) |\n| --- | --- | --- |\n`;
  for (const [k, r] of Object.entries(P.shells))
    s += `| ${k} | ${f(r.xK)} | ${f(r.xW)} |\n`;
  return s;
}
