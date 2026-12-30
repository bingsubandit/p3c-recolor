import { describe, expect, it } from 'vitest';
import type { RGB } from './color';
import { genericShared } from './genericOptics';
import { adDiffuseTransmittance, adValue } from './lightmodel/v2/ad';
import {
  computeSlabTable,
  type SlabOptics,
  slabAt,
  slabInput,
} from './lightmodel/v2/slabTable';
import {
  composeLit,
  orderContacts,
  type LightCrossing,
  type LightPart,
  type LightRow,
} from './peelLight';

const ri = genericShared().ri;
const WALL = 1.2;
function rowOf(mua: number, mus: number): LightRow {
  const mut = mua + mus;
  const o: SlabOptics = {
    mut: [mut, mut, mut],
    alb: [mus / mut, mus / mut, mus / mut],
    n: 1.459,
    ri,
  };
  const wall = slabInput(o, WALL, 0, 't');
  const td = adDiffuseTransmittance({
    ...wall,
    geometry: { ...wall.geometry, backing: { kind: 'escape' } },
  });
  const rd = adValue(wall).diffuser!.rs;
  return {
    ...o,
    table: computeSlabTable(o),
    td: [td, td, td],
    rd: [rd, rd, rd],
  };
}
const one: RGB = [1, 1, 1];
const clear = rowOf(0, 0.14);
const dark = rowOf(0.5, 0.14);
const part = (row: LightRow, solid: boolean, chord = 10): LightPart => ({
  row,
  solid,
  closed: true,
  chord,
});
const cross = (
  p: number,
  dist: number,
  front: boolean,
  cos = 1,
  light = one,
): LightCrossing => ({ part: p, dist, front, cos, light });
const print = { wall: WALL, infill: 0.05, around: one };
const seen = (
  ls: LightCrossing[],
  parts: LightPart[],
  behind: number,
  pr = print,
) => {
  const g = composeLit(ls, parts, pr);
  return g.color[0] + g.through[0] * behind;
};

describe('composeLit', () => {
  it('gives even light back unchanged when nothing absorbs, but for the gloss left out', () => {
    // first surface: its gloss f0 = 0.0348 is not drawn
    const f0 = ((1.459 - 1) / (1.459 + 1)) ** 2;
    const solid = [cross(0, 0, true), cross(0, 10, false)];
    expect(seen(solid, [part(clear, true)], 1)).toBeCloseTo(1 - f0, 2);
    expect(seen(solid, [part(clear, false)], 1)).toBeCloseTo(1 - f0, 1);
    const nested = [
      cross(0, 0, true),
      cross(1, 5, true),
      cross(1, 15, false),
      cross(0, 20, false),
    ];
    const v = seen(nested, [part(clear, false), part(clear, true)], 1);
    expect(Math.abs(v - (1 - f0))).toBeLessThan(0.03);
  });

  it('is the slab table for a wide solid sheet seen straight on', () => {
    const t = 3;
    const s = slabAt(dark, t);
    const v = seen(
      [cross(0, 0, true), cross(0, t, false, 1, [0.4, 0.4, 0.4])],
      [part(dark, true, 2 * t)],
      0.4,
    );
    expect(v).toBeCloseTo(s.r[0] + 0.4 * s.t[0], 3);
  });

  it('lets light into a small body through its sides', () => {
    const ls = [cross(0, 0, true), cross(0, 10, false)];
    const cube = seen(ls, [part(dark, true, 20 / 3)], 1);
    const sheet = seen(ls, [part(dark, true, 20)], 1);
    expect(cube).toBeGreaterThan(sheet);
  });

  it('lights a part in a clear shell by the light inside the shell, not by the ray behind it', () => {
    const ls = [
      cross(0, 0, true),
      cross(1, 5, true),
      cross(1, 15, false),
      cross(0, 20, false),
    ];
    const parts = [part(clear, false, 13), part(dark, true, 20 / 3)];
    const free = seen([ls[1], ls[2]], [parts[0], parts[1]], 1);
    const inShell = seen(ls, parts, 1);
    expect(inShell).toBeGreaterThan(free);
  });

  it('draws no surface of a part where a later part replaces it', () => {
    const parts = [part(clear, false), part(dark, true, 7)];
    const a = [cross(0, 0, true), cross(1, 5, true), cross(1, 15, false)];
    const b = [a[0], a[1], cross(0, 10, false), a[2]];
    // the back wall of part 0 at 10 is inside part 1
    const gb = composeLit(b, parts, print);
    const first = composeLit(a.slice(0, 1), parts, print);
    expect(gb.through[0]).toBeLessThan(first.through[0]);
    expect(composeLit(b, parts, print).color[0]).toBeGreaterThan(0);
  });

  it('keeps an open sheet a wall', () => {
    const p = { ...part(dark, false), closed: false };
    const s = slabAt(dark, WALL);
    expect(seen([cross(0, 0, true)], [p], 1)).toBeCloseTo(s.r[0] + s.t[0], 2);
  });
});

describe('orderContacts', () => {
  const solid = { solid: true, closed: true };
  const at = (part: number, front: boolean) => ({ dist: 5, part, front });
  const order = (a: ReturnType<typeof at>, b: ReturnType<typeof at>) =>
    orderContacts([a, b], [solid, solid]).map((l) => [l.part, l.front]);

  it('gives one order however two touching faces were peeled', () => {
    for (const [x, y] of [
      [at(0, true), at(1, true)],
      [at(0, false), at(1, false)],
      [at(0, false), at(1, true)],
      [at(1, false), at(0, true)],
    ])
      expect(order(x, y)).toEqual(order(y, x));
    expect(order(at(0, false), at(1, true))[0]).toEqual([1, true]);
    expect(order(at(1, false), at(0, true))[0]).toEqual([1, false]);
  });
});
