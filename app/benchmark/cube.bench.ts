// The Node half of the browser parity spec (e2e/benchmarkParity.spec.ts): the bundled painted cube, assigned and
// exported under the shipped estimate table, with the recipes written as the palette rows print them.
// Output: OUT/cube-node.json and OUT/painted_cube-estimate.3mf (default OUT app/benchmark/out, gitignored).
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { BUILTIN_SET } from '../src/lib/filaments';
import { shippedEstimateArm } from '../src/lib/benchmark/assign';
import { exportCube } from '../src/lib/benchmark/exportRun';
import { recipeFromKey, recipeText } from '../src/lib/optimizer';

const ROOT = resolve(__dirname, '../..');
const OUT = resolve(process.env.OUT ?? resolve(ROOT, 'app/benchmark/out'));

it('painted cube under the shipped estimate table', async () => {
  mkdirSync(OUT, { recursive: true });
  const a = await exportCube(ROOT, shippedEstimateArm(), OUT, BUILTIN_SET);
  expect(a.failure).toBeUndefined();
  expect(a.ok).toBe(true);
  // exportCube resets the optimizer to the shipped table, which is the table the browser starts with
  const rows = Object.entries(a.assignments).map(([e, k]) => ({
    extruder: Number(e),
    key: k,
    text: recipeText(recipeFromKey(k)!),
  }));
  writeFileSync(
    `${OUT}/cube-node.json`,
    `${JSON.stringify({ attempt: a, rows }, null, 2)}\n`,
  );
});
