// Writes (WRITE=1) or checks the frozen 2B evaluation recipe list (stage 2, S9 part 1):
//   WRITE=1 npx vitest run -c benchmark/vitest.benchmark.config.ts benchmark/s9_list.bench.ts
// The committed file is the declaration; it is committed before any prediction or cost exists for it.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { BUILTIN_SET, recipePlanFor } from '../src/lib/filaments';
import { buildEvalList } from '../src/lib/benchmark/evalCardList';
import { canonicalJson } from '../src/lib/benchmark/targets';
import { loadPiece } from '../src/lib/benchmark/frozen';
import { loadAssignTargets } from '../src/lib/benchmark/assign';

const ROOT = resolve(__dirname, '../..');
const DIR = resolve(ROOT, 'data/benchmark/production/eval-2b');
const FILE = resolve(DIR, 'recipes-v1.json');

it('2B evaluation recipe list', () => {
  const piece = loadPiece(ROOT);
  const card = (piece.regions ?? [])
    .filter((r) => r.kind === 'cell')
    .map((r) => ({
      c: [...r.recipeIntended.comps],
      r: [...r.recipeIntended.ratios],
    }));
  const cal = JSON.parse(
    readFileSync(
      resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
      'utf8',
    ),
  ) as { sample: { c: number[]; r: number[] }[] };
  const plan = recipePlanFor(BUILTIN_SET).specs.map((s) => ({
    c: s.comps.map((x) => x + 1),
    r: [...s.ratios],
  }));
  const list = buildEvalList({
    plan,
    card,
    calibratedSample: cal.sample,
    targetGrid: loadAssignTargets(ROOT).targets,
  });
  const text = `${canonicalJson(list)}\n`;
  if (process.env.WRITE === '1') {
    writeFileSync(FILE, text);
    console.log(JSON.stringify(list, null, 1));
  }
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(JSON.parse(text));
});
