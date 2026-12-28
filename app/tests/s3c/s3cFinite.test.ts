// The finite-tile tracer and the second analysis of the see-through test
// (project/research/s3c-finite-tile-registration-2026-12-28.md).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  atScreen,
  floorOf,
  GAP_MM,
  READ_MM,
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

describe('finite tile', () => {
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
