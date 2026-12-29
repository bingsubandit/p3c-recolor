// The finite-tile tracer and the second analysis of the see-through test
// (project/research/s3c-finite-tile-registration-2026-12-28.md).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  atScreen,
  floorOf,
  GAP_MM,
  pieceTable,
  READ_MM,
  type Scene,
  values,
  type Table,
} from '../../src/lib/benchmark/s3cFinite';
import {
  BGS,
  materialsOf,
  valueAt,
  type Bg,
  type Reading,
} from '../../src/lib/benchmark/s3cModel';
import { PIECES } from '../../src/lib/benchmark/s3cPlate';
import { BACK_K, BACK_W } from '../../src/lib/lightmodel/v2/opacity';
import { estimate } from '../../sims/lib/s3cPlateSteps';
import {
  fitFinite,
  FOLLOWS,
  outcome,
  predictPure,
  tracePiece,
} from '../../sims/lib/s3cFiniteSteps';

const DIR = '../project/research/s3c-finite-tile/';
const table = JSON.parse(readFileSync(DIR + 'table.json', 'utf8')) as Table;
const cases = JSON.parse(readFileSync(DIR + 'cases.json', 'utf8')) as {
  w: number;
  t: number;
  mua: number;
  mus: number;
  bg: Bg;
  rd: number;
  value: number;
}[];
const e = estimate();
const RD: [number, number, number] = [0.72, 0.7, 0.66];
const opaque = { cyan: e.today.cyan, white: e.today.white };

const tile = (change: Partial<Scene> = {}, mua = 0.01, mus = 0.14): Scene => ({
  w: 20,
  h: 20,
  layers: { top: [2], mua: [mua], mus: [mus] },
  floor: floorOf('K', BACK_W, BACK_K),
  gap: GAP_MM,
  read: READ_MM,
  ...change,
});

describe('finite tile', () => {
  it('matches the numba tracer on rough faces of an endless sheet', () => {
    // card_cell.py, 1,000,000 paths: roughness of both faces, value
    for (const [alpha, want] of [
      [0.2, 0.13294],
      [0.5, 0.1545],
    ]) {
      const wide = { w: 1e4, h: 1e4, gap: 0.001, read: 4 };
      const rough = { top: alpha, bottom: alpha };
      const [v] = values(tile({ ...wide, rough }), 300_000, 7);
      expect(Math.abs(v - want)).toBeLessThan(0.004);
    }
  }, 60_000);

  it('loses no light: with white all round a clear tile shows full white', () => {
    // no absorption, white board of reflectance 1, white walls: all light but the mirror image comes back
    const white = { floor: { kind: 'board' as const, r: 1 } };
    const r0 = ((1.459 - 1) / (1.459 + 1)) ** 2;
    for (const change of [{}, { wall: 1 }, { rough: { side: 0.5 } }]) {
      const [v] = values(tile({ ...white, ...change }, 0, 0.5), 20_000, 3);
      expect(v).toBeCloseTo(1 - r0, 3);
    }
  });

  it('gets darker with black walls, brighter with white ones', () => {
    const v = (wall: number) => values(tile({ wall }), 100_000, 4)[0];
    expect(v(0)).toBeLessThan(v(0.9));
  });

  it('builds a table that falls with absorption', () => {
    const t = pieceTable([20, 20], 2, BACK_W, BACK_K, 2000, 1);
    expect(t.W).toHaveLength(15);
    for (const rows of [t.W, t.K, t.T])
      for (const row of rows)
        for (let i = 1; i < row.length; i++)
          expect(row[i][0]).toBeLessThanOrEqual(row[i - 1][0]);
  }, 60_000);

  it('gives the values that Blender Cycles confirmed', () => {
    for (const c of cases) {
      const v = values(
        {
          w: c.w,
          h: c.w,
          layers: { top: [c.t], mua: [c.mua], mus: [c.mus] },
          floor: floorOf(c.bg, BACK_W, BACK_K),
          gap: GAP_MM,
          read: READ_MM,
        },
        200_000,
        5,
      );
      expect(Math.abs(atScreen(v, c.rd) - c.value)).toBeLessThan(0.005);
    }
  }, 60_000);

  it('reads the same from the table as from a direct trace', () => {
    const p = { muaClear: 0.03, musClear: 0.3, tint: 1.2 };
    const m = materialsOf(p, e.hex, opaque);
    const piece = PIECES.find((x) => x.id === 'blue-2')!;
    const a = predictPure(table, m, piece, p.musClear, RD);
    const b = tracePiece(m, piece, RD, 200_000, 3);
    for (const bg of BGS)
      for (let c = 0; c < 3; c++)
        expect(
          Math.abs(valueAt(a, bg, RD)[c] - valueAt(b, bg, RD)[c]),
        ).toBeLessThan(0.006);
  }, 60_000);

  it('recovers planted strengths from clean readings and refuses held-out ones', () => {
    const p = { muaClear: 0.03, musClear: 0.3, tint: 1.2 };
    const m = materialsOf(p, e.hex, opaque);
    const readings = (role: string): Reading[] =>
      PIECES.filter((x) => x.role === role && x.family === 'pure').flatMap(
        (piece) => {
          const v = predictPure(table, m, piece, p.musClear, RD);
          return BGS.map((bg) => ({ piece, bg, value: valueAt(v, bg, RD) }));
        },
      );
    const f = fitFinite(table, readings('fit'), e.hex, RD);
    expect(f.outside).toBe(false);
    expect(f.params.musClear / p.musClear).toBeCloseTo(1, 1);
    expect(f.params.muaClear / p.muaClear).toBeCloseTo(1, 1);
    expect(f.params.tint / p.tint).toBeCloseTo(1, 1);
    expect(() => fitFinite(table, readings('held-out'), e.hex, RD)).toThrow(
      /only fit/,
    );
  }, 60_000);

  it('names what follows for each pair of verdicts', () => {
    const f = (verdict: string) => ({ families: { pure: { verdict } } });
    for (const [pair, text] of Object.entries(FOLLOWS)) {
      const [a, b] = pair.split('/');
      expect(outcome(f(a), f(b)).pure).toBe(text);
    }
    expect(outcome(f('incomplete'), f('incomplete')).pure).toMatch(
      /^no decision/,
    );
  });
});
