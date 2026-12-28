import { describe, expect, it } from 'vitest';
import type { RGB } from './color';
import {
  SLAB_NODES,
  slabIndex,
  slabThickness,
  type SlabTable,
} from './lightmodel/v2/slabTable';
import {
  composeRay,
  insideCos,
  partner,
  type PeelLayer,
  type PeelPart,
  type PeelRow,
} from './peelCompose';

/** A made-up wall: reflects `r` whatever its depth, passes exp(-mu mm). */
function row(r: number, mu: number, mua = 0): PeelRow {
  const table: SlabTable = {
    r: new Float32Array(SLAB_NODES * 3).fill(r),
    t: new Float32Array(SLAB_NODES * 3),
  };
  for (let k = 0; k < SLAB_NODES; k++)
    table.t.fill(Math.exp(-mu * slabThickness(k)), k * 3, k * 3 + 3);
  return { table, mua: [mua, mua, mua] as RGB, n: 1 };
}
const print = { wall: 1, infill: 0.5 };
const walled: PeelPart = { solid: false, closed: true };
const at = (
  dist: number,
  part: number,
  front: boolean,
  r: PeelRow,
): PeelLayer => ({ dist, part, front, cos: 1, row: r });
/** the table is linear between nodes: what it holds at `mm` */
const t = (r: PeelRow, mm: number) => {
  const x = slabIndex(mm);
  const k = Math.floor(x);
  return (
    r.table.t[k * 3] * (1 - (x - k)) +
    (x > k ? r.table.t[(k + 1) * 3] * (x - k) : 0)
  );
};

describe('peel composition', () => {
  const a = row(0.2, 0.3, 0.1);
  const b = row(0.5, 0.1, 0.02);

  it('a walled part is wall, infill, wall, front to back', () => {
    const got = composeRay(
      [at(10, 0, true, a), at(30, 0, false, a)],
      [walled],
      print,
    );
    const w = t(a, 1);
    const inner = Math.exp(-0.1 * 18 * 0.5);
    expect(got.color[0]).toBeCloseTo(0.2 + w * inner * 0.2, 6);
    expect(got.through[0]).toBeCloseTo(w * w * inner, 6);
  });

  it('two walls never take more than the path between them', () => {
    const got = composeRay(
      [at(10, 0, true, a), at(11, 0, false, a)],
      [walled],
      print,
    );
    expect(got.through[0]).toBeCloseTo(t(a, 0.5) ** 2, 6);
  });

  it('a solid part is one slab of the whole path', () => {
    const got = composeRay(
      [at(10, 0, true, a), at(17, 0, false, a)],
      [{ solid: true, closed: true }],
      print,
    );
    expect(got.color[0]).toBeCloseTo(0.2, 6);
    expect(got.through[0]).toBeCloseTo(t(a, 7), 6);
  });

  it('an unpaired or open crossing is a wall without infill', () => {
    const open = composeRay(
      [at(10, 0, true, a), at(30, 0, false, a)],
      [{ solid: true, closed: false }],
      print,
    );
    expect(open.through[0]).toBeCloseTo(t(a, 1) ** 2, 6);
    const lone = composeRay([at(5, 0, false, a)], [walled], print);
    expect(lone.through[0]).toBeCloseTo(t(a, 1), 6);
  });

  it('pairs by part through an overlap, and fills with the last part entered', () => {
    const layers = [
      at(0, 0, true, a),
      at(10, 1, true, b),
      at(20, 0, false, a),
      at(30, 1, false, b),
    ];
    expect([0, 1, 2, 3].map((i) => partner(layers, i, true))).toEqual([
      2, 3, 0, 1,
    ]);
    const got = composeRay(layers, [walled, walled], print);
    // a's infill up to b's face, b's from its wall on (also past a's exit)
    const infill =
      Math.exp(-0.1 * (10 - 1) * 0.5) * Math.exp(-0.02 * (29 - 11) * 0.5);
    expect(got.through[0]).toBeCloseTo(t(a, 1) ** 2 * t(b, 1) ** 2 * infill, 6);
  });

  it('a slanted crossing takes the longer refracted path', () => {
    expect(insideCos(0.5, 1.459)).toBeCloseTo(
      Math.sqrt(1 - 0.75 / 1.459 ** 2),
      12,
    );
    const got = composeRay(
      [{ ...at(0, 0, true, a), cos: 0.5 }],
      [walled],
      print,
    );
    expect(got.through[0]).toBeCloseTo(t(a, 2), 6);
  });
});
