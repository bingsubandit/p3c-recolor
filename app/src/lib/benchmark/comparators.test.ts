import { describe, expect, it } from 'vitest';
import { BUILTIN_SET, quickTable } from '../filaments';
import { hexToLab, linToLab } from '../color';
import {
  COMPARATOR_METHODS,
  comparatorArms,
  comparatorTables,
  pythonRunner,
  type ComparatorRunner,
} from './comparators';

const refit = {
  fittingSet: 'x',
  fittingSetSha256: 'y',
  mixes: 0,
  constants: {},
};

describe('comparator tables', () => {
  it('give every recipe of the set plan one colour, and call the runner once for all arms', () => {
    let calls = 0;
    const fake: ComparatorRunner = (hexes, recipes) => {
      calls++;
      expect(hexes).toHaveLength(BUILTIN_SET.filaments.length);
      const lab = recipes.map(() => [50, 0, 0] as [number, number, number]);
      return {
        methods: { bambu: lab, prusa: lab, prusa_refit: lab },
        refit,
      };
    };
    const arms = comparatorArms(BUILTIN_SET, fake);
    expect(arms.map((a) => a.id)).toEqual(['bambu', 'prusa', 'prusa-refit']);
    for (const a of arms) expect(a.family).toBe('comparator');
    return Promise.all(arms.map((a) => a.build())).then((tables) => {
      expect(calls).toBe(1);
      const plan = quickTable(BUILTIN_SET).recipes;
      for (const t of tables)
        expect(t.recipes.map((r) => r.c)).toEqual(plan.map((r) => r.c));
    });
  });

  it('rejects a runner that returns the wrong number of colours', () => {
    const bad: ComparatorRunner = () => ({
      methods: { bambu: [], prusa: [], prusa_refit: [] },
      refit,
    });
    expect(() => comparatorTables(BUILTIN_SET, bad)).toThrow(/colours for/);
  });

  it('python: a single-filament recipe is the filament colour for every method', () => {
    const { tables } = comparatorTables(BUILTIN_SET, pythonRunner);
    for (const m of COMPARATOR_METHODS) {
      const single = tables[m].recipes.filter((r) => r.c.length === 1);
      expect(single.length).toBeGreaterThan(0);
      for (const r of single) {
        const want = hexToLab(BUILTIN_SET.filaments[r.c[0] - 1].hex);
        const got = linToLab(r.lin[0] as [number, number, number]);
        for (let k = 0; k < 3; k++) expect(got[k]).toBeCloseTo(want[k], 0);
      }
    }
  });
});
