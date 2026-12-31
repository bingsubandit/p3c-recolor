import { describe, expect, it } from 'vitest';
import {
  defaultTable,
  resetTable,
  setTable,
  type Table,
} from '../../optimizer';
import { planCalibrationV3 } from './plate';

describe('plate v3: the CMYKW plan', () => {
  const plan = planCalibrationV3();
  it('writes the units in piece order with generator slots', () => {
    // geometry A': 16 recipes, 8 per piece: the references are the pins, so there are no bare W and K units
    expect(plan.units.length).toBe(16);
    expect(plan.units.map((u) => u.piece)).toEqual([
      ...Array(8).fill(0),
      ...Array(8).fill(1),
    ]);
    expect(plan.units[0].label).toBe('C');
    expect(plan.units[0].slot).toBe(1);
    expect(plan.units[1].label).toBe('C95K5');
    expect(plan.units[1].slot).toBe(6);
    expect(plan.units[15].slot).toBe(18);
    expect(plan.wedge.map((w) => w.slot)).toEqual([1, 2, 3, 5]);
    expect(plan.refTranslucent).toBe(false);
    expect([plan.wipeTower.x, plan.wipeTower.y]).toEqual([98, 120]);
  });
});
describe('plate v3: generic sets', () => {
  it('CMY+W: no K mixes, K reference falls back to the darkest filament, translucent', () => {
    const plan = planCalibrationV3([1, 2, 3, 5]);
    expect(plan.refTranslucent).toBe(true);
    expect([1, 2, 3]).toContain(plan.refK);
    expect(plan.wedge.map((w) => w.slot)).not.toContain(plan.refK);
    for (const u of plan.units) expect(u.recipe.slots).not.toContain(4);
    expect(plan.units.length).toBeGreaterThan(5);
  });

  it('a 7-filament set truncates to the bed and the mixed-slot capacity', () => {
    const plan = planCalibrationV3([1, 2, 3, 4, 5, 6, 7], {
      roles: { dark: [4], white: 5 },
    });
    expect(plan.units.length).toBe(16);
    expect(plan.mixedCount).toBeLessThanOrEqual(24);
    expect(plan.wedge.length).toBe(6);
    expect(plan.wedge.some((w) => w.row === 1)).toBe(true);
    const narrow = planCalibrationV3([1, 2, 3, 4, 5, 6, 7], {
      roles: { dark: [4], white: 5 },
      bedX: 100,
    });
    // a narrow bed shortens the pieces: 5 units between 6 and 3 mm pins (80.7 mm) fit 92 mm, 6 (97.2 mm) do not
    expect(narrow.units.length).toBe(10);
    expect(
      narrow.pieces.filter((p) => p.kind === 'row').map((p) => p.units.length),
    ).toEqual([5, 5]);
  });

  it('a smaller table uses its own roles', () => {
    const t = JSON.parse(JSON.stringify(defaultTable)) as Table;
    setTable(t);
    try {
      expect(planCalibrationV3([1, 2, 3, 4, 5]).units.length).toBe(16);
    } finally {
      resetTable();
    }
  });

  it('only: [6] keeps only units containing slot 6 (the reference solos are the pins now)', () => {
    const plan = planCalibrationV3([1, 2, 3, 4, 5, 6], {
      only: [6],
      roles: { dark: [4], white: 5 },
    });
    for (const u of plan.units) {
      const ok =
        u.recipe.slots.includes(6) ||
        (u.recipe.slots.length === 1 && [4, 5].includes(u.recipe.slots[0]));
      expect(ok, u.label).toBe(true);
    }
    expect(plan.units.some((u) => u.recipe.slots.includes(6))).toBe(true);
    expect(plan.only).toEqual([6]);
  });
});
describe('plate v3: separate pieces', () => {
  const plan = planCalibrationV3();
  it('has no bare W or K unit (the pins are the references) and keeps the other 16 recipes in order', () => {
    for (const p of plan.pieces.filter((q) => q.kind === 'row')) {
      expect(p.units.length).toBe(8);
      for (const i of p.units) {
        const r = plan.units[i].recipe;
        expect(
          r.slots.length === 1 && [plan.refW, plan.refK].includes(r.slots[0]),
        ).toBe(false);
      }
    }
    const labels = plan.units.map((u) => u.label);
    // geometry A': design f (C80K20 replaced by Y30W70) without M95K5 and Y95K5
    expect(labels).toEqual([
      'C',
      'C95K5',
      'M',
      'M80K20',
      'Y',
      'Y80K20',
      'K10W90',
      'K40W60',
      'C40K10W50',
      'M40Y10W50',
      'C25Y25W50',
      'Y30W70',
      'M5W95',
      'C25M25Y50',
      'C20M60Y20',
      'C25M75',
    ]);
    expect(new Set(labels).size).toBe(16);
  });

  it('has 6 mm white and 3 mm black pins and each piece is at most 130 mm', () => {
    expect(plan.geometry.pinwW).toBe(6);
    expect(plan.geometry.pinwK).toBe(3);
    for (const p of plan.pieces.filter((q) => q.kind === 'row')) {
      expect(p.pinCount).toBe(9);
      // 8 units, 5 white and 4 black pins, 2 x 0.6 mm margin
      expect(p.base.x1 - p.base.x0).toBeCloseTo(
        8 * 10.5 + 5 * 6 + 4 * 3 + 1.2,
        6,
      );
      expect(p.base.x1 - p.base.x0).toBeCloseTo(127.2, 6);
    }
  });

  it('the pairs layout puts a K and a W pin in every gap', () => {
    // a 3 mm K and a 6 mm W pin per gap (9 mm): 8 units would be 156 mm, so the planner fits 6 units per piece
    const pairs = planCalibrationV3(undefined, { pinLayout: 'pairs' });
    expect(pairs.pieces[0].units.length).toBe(6);
    expect(pairs.pieces[0].pinCount).toBe(14);
    expect(pairs.geometry.pitch).toBeCloseTo(10.5 + 9, 9);
    const rowL = 6 * pairs.geometry.pitch + 9;
    expect(rowL).toBeCloseTo(126, 6);
    expect(
      pairs.pieces[0].base.x1 - pairs.pieces[0].base.x0,
    ).toBeLessThanOrEqual(130);
  });
});
