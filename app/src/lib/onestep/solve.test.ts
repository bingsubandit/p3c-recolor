import { describe, expect, it } from 'vitest';
import { deltaE00, hexToLab, type Lab } from '../color';
import { candidateRecipes, recipeLab } from '../optimizer';
import {
  MAPPED_DE00,
  coarsen,
  mapLab,
  mappingDe,
  oneStepSolve,
  type Client,
} from './solve';

const hex = (h: string): Client => ({ lab: hexToLab(h), w: 1 });
const colours = [
  '#D8402A',
  '#3A7BC8',
  '#E8C23A',
  '#7A3E9D',
  '#2E8B57',
  '#9A9A9A',
  '#F4F4F4',
  '#202020',
].map(hex);
const floor = (l: Lab) =>
  Math.min(...candidateRecipes().map((c) => deltaE00(l, c.lab)));

describe('one-step solve', () => {
  it('without a limit every colour gets a recipe as close as any printable one to its mapped colour', () => {
    const r = oneStepSolve(colours, { N: null, lambda: 0 });
    colours.forEach((c, i) => {
      const t = mapLab(c.lab);
      const best = Math.min(
        ...candidateRecipes().map((x) => deltaE00(t, x.lab)),
      );
      expect(deltaE00(t, recipeLab(r.recipes[i]))).toBeLessThanOrEqual(
        best + 1e-4,
      );
    });
  });
  it('a printable colour is not moved; a vivid blue is, keeping its hue direction', () => {
    const printable = candidateRecipes()[100].lab;
    expect(deltaE00(printable, mapLab(printable))).toBeLessThan(1e-6);
    expect(mappingDe('#0033FF')).toBeGreaterThan(MAPPED_DE00);
    const v = hexToLab('#0033FF'),
      m = mapLab(v);
    expect(floor(m)).toBeLessThan(floor(v));
  });
  it('the mapping is idempotent', () => {
    for (const c of colours) {
      const m = mapLab(c.lab);
      expect(deltaE00(m, mapLab(m))).toBeLessThan(0.1);
    }
  });
  it('N limits the free mixed recipes; the error curve falls and ends where the unlimited solve ends', () => {
    const mixed = (rs: { slots: number[] }[]) =>
      new Set(
        rs.filter((x) => x.slots.length > 1).map((x) => JSON.stringify(x)),
      ).size;
    const r2 = oneStepSolve(colours, { N: 2, lambda: 0 });
    expect(mixed(r2.recipes)).toBeLessThanOrEqual(2);
    const all = oneStepSolve(colours, { N: null, lambda: 0 });
    for (let k = 1; k < all.curve.length; k++)
      expect(all.curve[k]).toBeLessThanOrEqual(all.curve[k - 1] + 1e-9);
    expect(all.cost).toBeLessThanOrEqual(r2.cost + 1e-9);
    expect(r2.cost).toBeGreaterThanOrEqual(
      all.curve[all.curve.length - 1] - 1e-9,
    );
  });
  it('lambda trades colour for simpler mixes', () => {
    const comps = (rs: { slots: number[] }[]) =>
      rs.reduce((s, x) => s + x.slots.length, 0);
    const a = oneStepSolve(colours, { N: null, lambda: 0 });
    const b = oneStepSolve(colours, { N: null, lambda: 2 });
    expect(comps(b.recipes)).toBeLessThan(comps(a.recipes));
    expect(b.cost).toBeGreaterThanOrEqual(a.cost - 1e-9);
  });
  it('a pinned recipe is open for free, even if it is not in the table', () => {
    const odd = { slots: [1, 2, 3], ratios: [0.3, 0.3, 0.4] };
    const r = oneStepSolve([hex('#808080')], {
      N: 0,
      lambda: 0,
      pinned: [odd],
    });
    const lab = recipeLab(odd);
    expect(r.facilities.some((f) => deltaE00(f.lab, lab) < 1e-9)).toBe(true);
    expect(r.free).toBe(0);
  });
  it('coarsening keeps the total weight and reports its error; a small set is untouched', () => {
    const many: Client[] = Array.from({ length: 400 }, (_, i) => ({
      lab: [20 + (i % 20) * 3, -30 + Math.floor(i / 20) * 3, 10] as Lab,
      w: 1 + (i % 3),
    }));
    const same = coarsen(many, 10);
    expect(same.meanDe).toBe(0);
    expect(same.clients).toHaveLength(400);
    const c = coarsen(many, 935, 2000);
    expect(c.clients.length).toBeLessThanOrEqual(2);
    const tw = (x: Client[]) => x.reduce((s, y) => s + y.w, 0);
    expect(tw(c.clients)).toBeCloseTo(tw(many), 9);
    expect(c.meanDe).toBeGreaterThan(0);
  });
});

describe('a gamut without a usable hull map', () => {
  it('falls back to no map instead of throwing (a set with no neutral in reach)', async () => {
    const { setTable, defaultTable } = await import('../optimizer');
    const only = {
      ...defaultTable,
      recipes: defaultTable.recipes.filter((e) =>
        e.c.every((s) => s === 1 || s === 2),
      ),
    };
    try {
      setTable(only);
      const r = oneStepSolve([hex('#3A7BC8'), hex('#D8402A')], {
        N: 2,
        lambda: 0,
      });
      expect(r.recipes).toHaveLength(2);
      expect(Number.isFinite(r.cost)).toBe(true);
    } finally {
      setTable(defaultTable);
    }
  });
});
