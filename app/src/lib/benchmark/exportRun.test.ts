// these tests are about the old built-in spools: their set and its shipped table
import '../../../tests/helpers/oldTable';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_SET } from '../filaments';
import { isDefaultTable } from '../optimizer';
import { quickArm, resetOptimizerState, tableArm } from './arms';
import { shippedEstimateArm } from './assign';
import { exportCube, exportCubes, runCheck3mf } from './exportRun';

const ROOT = resolve(__dirname, '../../../..');
const out = () => mkdtempSync(resolve(tmpdir(), 'export-run-'));
afterEach(resetOptimizerState);

describe('export of the bundled painted cube', () => {
  it('exports under the shipped estimate table, check_3mf.py prints OK, the export guard sees no change', async () => {
    const a = await exportCube(ROOT, shippedEstimateArm(), out(), BUILTIN_SET);
    expect(a.failure).toBeUndefined();
    expect(a.ok).toBe(true);
    expect(a.check).toBe('OK');
    expect(a.guardChanged).toBe(0);
    expect(a.bytes).toBeGreaterThan(1000);
    expect(a.recipesHash).toMatch(/^1:/);
    expect(Object.keys(a.assignments)).toEqual(['1', '2', '3']);
    // the file on disk passes the checker again
    expect(runCheck3mf(ROOT, a.file!).verdict).toBe('OK');
    expect(isDefaultTable()).toBe(true);
  });
  it('the same cube under the quick table also exports', async () => {
    const r = await exportCubes(
      ROOT,
      [quickArm(BUILTIN_SET)],
      out(),
      BUILTIN_SET,
    );
    expect(r.map((x) => x.ok)).toEqual([true]);
  });
  it('a failing arm is a counted failure with its reason, and the next arm still runs', async () => {
    const bad = tableArm('bad', 'broken table', null as never);
    const r = await exportCubes(
      ROOT,
      [bad, shippedEstimateArm()],
      out(),
      BUILTIN_SET,
    );
    expect(r.map((x) => x.ok)).toEqual([false, true]);
    expect(r[0].failure).toBeTruthy();
    expect(r[0].file).toBeNull();
    expect(isDefaultTable()).toBe(true);
  });
  it('a file check_3mf.py rejects is a failure with its output', () => {
    expect(() => runCheck3mf(ROOT, resolve(out(), 'missing.3mf'))).toThrow(
      /check_3mf\.py (failed|did not print OK)/,
    );
  });
});
