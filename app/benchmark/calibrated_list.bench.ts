// Writes (WRITE=1) or checks the predeclared recipe list of the calibrated arm (stage 1 step 9):
//   WRITE=1 npx vitest run -c benchmark/vitest.benchmark.config.ts benchmark/calibrated_list.bench.ts
// The committed file is the declaration; it is committed before any calibrated run.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { BUILTIN_SET } from '../src/lib/filaments';
import { buildRecipeList } from '../src/lib/benchmark/calibratedArm';
import { canonicalJson } from '../src/lib/benchmark/targets';
import { loadPiece } from '../src/lib/benchmark/frozen';

const ROOT = resolve(__dirname, '../..');
const FILE = resolve(
  ROOT,
  'data/benchmark/production/calibrated/recipes-v1.json',
);

it('recipe list of the calibrated arm', () => {
  const text = `${canonicalJson(buildRecipeList(BUILTIN_SET, loadPiece(ROOT)))}\n`;
  if (process.env.WRITE === '1') writeFileSync(FILE, text);
  expect(JSON.parse(readFileSync(FILE, 'utf8'))).toEqual(JSON.parse(text));
});
