// these tests are about the old built-in spools: their set and its shipped table
import '../../../tests/helpers/oldTable';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { BUILTIN_SET } from '../filaments';
import { labToHex } from '../color';
import { MAPPED_DE00 } from '../onestep/solve';
import { candidateRecipes, isDefaultTable } from '../optimizer';
import { load } from '../threemf/load';
import {
  ASSIGN_TARGETS_FILE,
  assignArms,
  assignModel,
  assignWithTableInEffect,
  assignmentArms,
  loadAssignTargets,
  shippedEstimateArm,
} from './assign';
import { resetOptimizerState, tableArm } from './arms';
import { CUBE_FILE } from './exportRun';

const ROOT = resolve(__dirname, '../../../..');
afterEach(resetOptimizerState);

describe('the fixed target list', () => {
  it('is the 125-colour grid of the rule, pinned by HASHES.md (a changed file throws)', () => {
    const l = loadAssignTargets(ROOT);
    expect(l.targets).toHaveLength(125);
    expect(new Set(l.targets).size).toBe(125);
    const levels = [0, 64, 128, 192, 255];
    const hex = (v: number) => v.toString(16).padStart(2, '0');
    const expected = levels.flatMap((r) =>
      levels.flatMap((g) => levels.map((b) => `#${hex(r)}${hex(g)}${hex(b)}`)),
    );
    expect(l.targets).toEqual(expected);
    expect(ASSIGN_TARGETS_FILE).toContain('targets-v1');
  });
});

describe('assignment and gamut error', () => {
  const small = ['#ffffff', '#000000', '#808080', '#ff0000', '#0000ff'];
  it('is deterministic, per target, and ordered median <= p90 <= worst', async () => {
    const run = async () =>
      assignArms([shippedEstimateArm()], small).then((r) => r[0]);
    const a = await run();
    const b = await run();
    expect(a.ok && b.ok).toBe(true);
    if (!a.ok || !b.ok) return;
    expect(b.result).toEqual(a.result);
    const s = a.result.summary;
    expect(s.targets).toBe(5);
    expect(a.result.rows).toHaveLength(5);
    for (const e of [s.gamut, s.assignment, s.total]) {
      expect(e.median).toBeLessThanOrEqual(e.p90 + 1e-12);
      expect(e.p90).toBeLessThanOrEqual(e.worst + 1e-12);
    }
    // the gamut step moves a target onto the printable set; the solve then picks among printable colours
    for (const r of a.result.rows) expect(r.totalDE).toBeGreaterThanOrEqual(0);
  });
  it('resets the optimizer after every arm (the shipped table is back), also when an arm fails', async () => {
    const bad = tableArm('bad', 'broken', null as never);
    const r = await assignArms([shippedEstimateArm(), bad], small);
    expect(r.map((x) => x.ok)).toEqual([true, false]);
    expect(isDefaultTable()).toBe(true);
  });
  it('the estimate arm is the shipped table and the comparator is the quick table', async () => {
    const arms = assignmentArms(BUILTIN_SET);
    expect(arms.map((a) => a.id)).toEqual(['estimate', 'E0']);
    const [est, quick] = await Promise.all(arms.map((a) => a.build()));
    expect(est.version).not.toBe(quick.version);
    expect(arms[0].family).toBe('estimate');
  });
  it('an extra arm (the calibrated slot) is appended after the others', () => {
    const extra = tableArm('calibrated', 'x', {} as never);
    expect(assignmentArms(BUILTIN_SET, [extra]).map((a) => a.id)).toEqual([
      'estimate',
      'E0',
      'calibrated',
    ]);
  });
  it('a printable colour (the prediction of a recipe, as a hex) is inside the gamut and is matched closely', () => {
    resetOptimizerState();
    const c = candidateRecipes().find((x) => x.recipe.slots.length === 3)!;
    const r = assignWithTableInEffect(
      { id: 't', family: 'estimate' },
      'shipped',
      [labToHex(c.lab)],
    );
    expect(r.rows[0].gamutDE).toBeLessThan(MAPPED_DE00);
    expect(r.rows[0].totalDE).toBeLessThan(1);
    expect(r.summary.outsideGamut).toBe(0);
  });
});

describe('the painted cube gets the recipes of the app', () => {
  it('assigns every used extruder a recipe on the shipped table', async () => {
    const m = await load(readFileSync(resolve(ROOT, CUBE_FILE)));
    const a = assignModel(m);
    expect(Object.keys(a.recipes).map(Number)).toEqual(m.usedExtruders);
    for (const r of Object.values(a.recipes))
      expect(r.ratios.reduce((s, x) => s + x, 0)).toBeCloseTo(1, 6);
  });
});
