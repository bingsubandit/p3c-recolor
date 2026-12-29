import { describe, expect, it } from 'vitest';
import type { RGB } from './color';
import {
  computeContactTable,
  contactAt,
  contactLookup,
} from './lightmodel/v2/contactTable';
import {
  along,
  dot,
  type Peeled,
  type PeelView,
  refractIn,
  rimPath,
  solidPath,
  TRACE_HALVINGS,
  TRACE_PER_CHORD,
  type V3,
} from './peelTrace';

const N = 1.459;
// looking along -y at a box of 20 mm (x and z from -10 to 10, y from 0 to -20), a little from the side
const d: V3 = [Math.sin(0.4), -Math.cos(0.4), 0];
const faces: { n: V3; h: number }[] = [
  { n: [1, 0, 0], h: 10 },
  { n: [-1, 0, 0], h: 10 },
  { n: [0, 1, 0], h: 0 },
  { n: [0, -1, 0], h: 20 },
  { n: [0, 0, 1], h: 10 },
  { n: [0, 0, -1], h: 10 },
];
function box(p: V3): Peeled[] {
  let a = { t: -Infinity, n: faces[0].n };
  let b = { t: Infinity, n: faces[0].n };
  for (const f of faces) {
    const v = dot(d, f.n);
    const g = f.h - dot(p, f.n);
    if (Math.abs(v) < 1e-12) {
      if (g < 0) return [];
    } else if (v < 0) {
      if (g / v > a.t) a = { t: g / v, n: f.n };
    } else if (g / v < b.t) b = { t: g / v, n: f.n };
  }
  const z = dot(p, d);
  return b.t > a.t
    ? [
        { part: 0, dist: z + a.t, front: true, n: a.n },
        { part: 0, dist: z + b.t, front: false, n: b.n },
      ]
    : [];
}
const RED: RGB = [0.8, 0, 0];
const view = (opaque = Infinity): PeelView => ({
  dir: () => d,
  depth: (p) => dot(p, d),
  layers: (p) => box(p).filter((l) => l.dist <= opaque),
  opaque: () => ({ dist: opaque, rgb: RED, printed: true }),
});
const front: V3 = [0, 1, 0];
const t = refractIn(d, front, N);

describe('the way of light in a part', () => {
  it('refracts by Snell', () => {
    expect(Math.hypot(t[0], t[2])).toBeCloseTo(Math.sin(0.4) / N, 9);
    expect(Math.hypot(...t)).toBeCloseTo(1, 9);
  });

  it('crosses a box to its far face, away from the edges', () => {
    const w = solidPath(view(), 0, [-5, 0, 0], t, 40 / 3, N)!;
    expect(w.bounces).toBe(0);
    expect(w.mm).toBeCloseTo(20 / -t[1], 2);
  });

  it('is reflected at the neighbouring face next to an edge, and as long as elsewhere', () => {
    // the straight ray would leave after 0.26 mm
    const w = solidPath(view(), 0, [9.9, 0, 0], t, 40 / 3, N)!;
    expect(w.bounces).toBe(1);
    expect(w.mm).toBeCloseTo(20 / -t[1], 1);
    expect(w.f).toBeLessThan(0.05);
  });

  it('ends on an opaque surface that hides the exit', () => {
    const p: V3 = [0, 0, 0];
    const w = solidPath(view(dot(p, d) + 6), 0, p, t, 40 / 3, N)!;
    expect(w.opaque).toEqual(RED);
    // as fine as the search: a step halved TRACE_HALVINGS times
    const fine = 40 / 3 / TRACE_PER_CHORD / 2 ** TRACE_HALVINGS;
    expect(Math.abs(w.mm - 6 / dot(t, d))).toBeLessThanOrEqual(fine);
  });

  it('is guided by the neighbouring wall within a wall of an edge, and only there', () => {
    const at = (x: number) =>
      rimPath(view(), 0, [x, 0, 0], front, t, 1.2, 40 / 3, N);
    expect(at(0)).toBeNull();
    expect(at(8)).toBeNull();
    expect(at(9.8)!.bounces).toBeGreaterThan(0);
    expect(at(9.8)!.mm).toBeGreaterThan(18);
    // the edge turned towards the camera too
    expect(at(-9.8)).not.toBeNull();
    expect(along(d, d, 0)).toEqual(d);
  });
});

describe('a layer on an opaque ground', () => {
  const o = {
    mut: [0.2, 0.6, 1.2] as RGB,
    alb: [0.7, 0.2, 0.1] as RGB,
    n: N,
    ri: 0.57,
  };
  it('is the ground under a bare surface when it has no thickness (Saunderson)', () => {
    const k = contactAt({ ...o, mut: [1e-6, 1e-6, 1e-6] }, 1e-6, 0);
    const f0 = ((N - 1) / (N + 1)) ** 2;
    expect(k.r0).toBeCloseTo(0, 3);
    // white under a surface gives back all but the gloss that is not counted
    expect(k.a / (1 - k.b)).toBeCloseTo(1 - f0, 2);
  });
  it('gives the same from the table', () => {
    const table = computeContactTable(o);
    for (const mm of [0.7, 4]) {
      const v = contactLookup(table, mm);
      for (let c = 0; c < 3; c++) {
        const k = contactAt(o, mm, c);
        expect(v.r0[c]).toBeCloseTo(k.r0, 2);
        expect(v.a[c]).toBeCloseTo(k.a, 2);
        expect(v.b[c]).toBeCloseTo(k.b, 2);
      }
    }
  });
});
