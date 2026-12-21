import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import { type CellId } from './s3cCancel';
import { decide, golden, type CellParams, type DObs } from './s3cDecision';

// a toy predictor: every cell predicts a grey level 0.1 + 0.05 * ln-ish function of s, plus a cell offset; the planted truth
// is cell AF at s_clear 1.5, s_teal 0.7
const offset: Record<CellId, number> = { B0: 0.06, BF: 0.04, A0: 0.03, AF: 0 };
const truthS = { clear: 1.5, teal: 0.7 };
const level = (
  cell: CellId,
  _m: 'clear' | 'teal',
  p: CellParams,
  mm: number,
) => {
  const s = p.s;
  return Math.min(0.9, 0.2 + 0.15 * Math.exp(-0.1 * s * mm) + offset[cell]);
};
const grey = (v: number): RGB => [v, v, v];
const mk = (
  id: string,
  material: DObs['material'],
  mm: number,
  role: DObs['role'],
): DObs => ({
  id,
  material,
  thicknessMm: mm,
  bg: 'W',
  role,
  value: grey(level('AF', material, { n: 1.5, s: truthS[material] }, mm)),
});
const obs: DObs[] = [
  mk('c1', 'clear', 1, 'fit'),
  mk('c2', 'clear', 2, 'fit'),
  mk('c4', 'clear', 4, 'fit'),
  mk('c6', 'clear', 6, 'reserved'),
  mk('t1', 'teal', 1, 'fit'),
  mk('t2', 'teal', 2, 'fit'),
  mk('t4', 'teal', 4, 'fit'),
  mk('t3', 'teal', 3, 'reserved'),
];
const predict = (cell: CellId, p: CellParams, o: DObs): RGB =>
  grey(level(cell, o.material, p, o.thicknessMm));

describe('s3c 2 x 2 decision rule (toy predictor)', () => {
  it('golden section finds a parabola minimum', () => {
    const g = golden((x) => (x - 0.3) ** 2, -2, 2, 1e-4);
    expect(g.x).toBeCloseTo(0.3, 3);
    expect(g.atBound).toBe(false);
    expect(golden((x) => x, 0, 1, 1e-3).atBound).toBe(true);
  });

  it('picks the planted cell and recovers its parameters', () => {
    const d = decide(obs, { n: 1.5, s: 1.5 }, predict);
    expect(d.chosen).toBe('AF');
    expect(d.cells.AF.E).toBeLessThan(0.5);
    expect(d.cells.AF.params.teal.s).toBeCloseTo(0.7, 1);
    expect(d.cells.B0.E).toBeGreaterThan(d.cells.AF.E);
    expect(d.second.gap).toBeGreaterThan(0);
    // a non-F cell fits its own clear absorption
    expect(d.cells.A0.params.clear.n).toBeNull();
  });

  it('breaks an exact tie in the order B0, BF, A0, AF', () => {
    const flat = (_cell: CellId, _p: CellParams, o: DObs): RGB =>
      grey(
        level(
          'AF',
          o.material,
          { n: 1.5, s: truthS[o.material] },
          o.thicknessMm,
        ),
      );
    const d = decide(obs, { n: 1.5, s: 1.5 }, (_c, p, o) => flat('B0', p, o));
    expect(d.chosen).toBe('B0');
  });

  it('drops an unreadable (below floor) observation for every cell and says so', () => {
    const bad: DObs = { ...mk('t6', 'teal', 6, 'fit'), value: [NaN, NaN, NaN] };
    const d = decide([...obs, bad], { n: 1.5, s: 1.5 }, predict);
    expect(d.dropped).toEqual(['t6']);
    expect(d.chosen).toBe('AF');
  });

  it('refuses a missing split', () => {
    expect(() =>
      decide(
        obs.filter((o) => o.role === 'fit'),
        { n: 1.5, s: 1 },
        predict,
      ),
    ).toThrow(/reserved/);
  });
});
