// Cap depth of a painted top (lib/threemf/capDepth.ts): the slicer's per-layer inset delta and its opening r_o.
import { describe, expect, it } from 'vitest';
import {
  capDepth,
  capDepthAt,
  capParams,
  ringSegments,
  type Slice,
} from '../../src/lib/threemf/capDepth';

// the "0.20mm CMYK" process: outer wall 0.42, layer 0.2, N = 5
const PROC = {
  layerHeight: 0.2,
  firstLayerHeight: 0.2,
  outerWidth: 0.42,
  topColourLayers: 5,
};
const P = capParams(PROC);
const CELL = P.ro / 8;
const same = (s: Slice): Slice[] => Array.from({ length: P.n - 1 }, () => s);
const rect = (x0: number, y0: number, x1: number, y1: number) =>
  ringSegments([
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
  ]);

describe('capParams', () => {
  it('delta = w_o + s with s = w_o - h (1 - pi/4), r_o = w_o / 4', () => {
    expect(P.n).toBe(5);
    expect(P.delta).toBeCloseTo(0.797, 3);
    expect(P.ro).toBeCloseTo(0.105, 6);
  });
});

describe('capDepth', () => {
  it('half plane: the depth steps at k * delta from the edge', () => {
    const half = rect(0, -50, 100, 50);
    const slices = same(half);
    const at = (d: number) => capDepth(slices, [d, 0], P, CELL)[0];
    // between the edge and delta only the layer under the top reaches nothing: depth 1
    expect(at(0.5 * P.delta)).toBe(1);
    for (let k = 1; k <= P.n - 1; k++) {
      expect(at(k * P.delta - 0.05)).toBe(k);
      expect(at(k * P.delta + 0.05)).toBe(k + 1);
    }
    expect(at(30)).toBe(P.n);
    // outside the slice: the top itself only
    expect(at(-1)).toBe(1);
  });

  it('strips: 6.4 mm gives 3 painted layers below the top, 6.6 gives 4 (full cap at 2 ((N-1) delta + r_o))', () => {
    const full = 2 * ((P.n - 1) * P.delta + P.ro);
    expect(full).toBeCloseTo(6.586, 2);
    const k = (w: number) =>
      capDepth(same(rect(-w / 2, -50, w / 2, 50)), [0, 0], P, CELL)[0];
    expect(k(6.4) - 1).toBe(3);
    expect(k(full - 0.03)).toBe(P.n - 1);
    expect(k(full + 0.03)).toBe(P.n);
    expect(k(6.6) - 1).toBe(4);
    expect(k(7)).toBe(P.n);
    expect(k(1)).toBe(1);
  });

  it('a hole in the slices limits the depth by its distance (hole rings run clockwise)', () => {
    const outer: number[][] = [
      [-50, -50],
      [50, -50],
      [50, 50],
      [-50, 50],
    ];
    const hole = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ];
    const s = ringSegments([outer, hole]);
    // the hole edge is at x = 1: a point at 2.5 delta from it
    expect(capDepth(same(s), [1 + 2.5 * P.delta, 0], P, CELL)[0]).toBe(3);
  });

  it('a ledge next to a taller part has no band: the step up is no outline edge', () => {
    // ledge [0,10] x [0,40], taller part [10,20] x [0,40] in the same layers (z 0..2 and 0..5); solid in layers
    // below the ledge's top (z = 2). Slices are the unions, so x = 10 is no edge.
    const box = (x0: number, x1: number, h: number) => {
      const v = [
        [x0, 0, 0],
        [x1, 0, 0],
        [x1, 40, 0],
        [x0, 40, 0],
        [x0, 0, h],
        [x1, 0, h],
        [x1, 40, h],
        [x0, 40, h],
      ];
      const t = [
        [0, 2, 1],
        [0, 3, 2],
        [4, 5, 6],
        [4, 6, 7],
        [0, 1, 5],
        [0, 5, 4],
        [1, 2, 6],
        [1, 6, 5],
        [2, 3, 7],
        [2, 7, 6],
        [3, 0, 4],
        [3, 4, 7],
      ];
      return t.flatMap((f) => f.flatMap((i) => v[i]));
    };
    const both = [...box(0, 10, 2), ...box(10, 20, 5)];
    const alone = box(0, 10, 2);
    const near = [9.9, 20]; // 0.1 mm from the step, 9.9 from the outer edge
    expect(capDepthAt(both, near, 2, PROC)[0]).toBe(P.n);
    // without the neighbour the same point is at the outline: the first band
    expect(capDepthAt(alone, near, 2, PROC)[0]).toBe(1);
  });

  it('a lid of n layers over a cavity gives k = n', () => {
    // 40 x 40 x 4 mm block with a cavity [5,35]^2 whose ceiling is n layers under the top (inward normals)
    const block = (
      x0: number,
      x1: number,
      z0: number,
      z1: number,
      inward: boolean,
    ) => {
      const v = [
        [x0, x0, z0],
        [x1, x0, z0],
        [x1, x1, z0],
        [x0, x1, z0],
        [x0, x0, z1],
        [x1, x0, z1],
        [x1, x1, z1],
        [x0, x1, z1],
      ];
      const t = [
        [0, 2, 1],
        [0, 3, 2],
        [4, 5, 6],
        [4, 6, 7],
        [0, 1, 5],
        [0, 5, 4],
        [1, 2, 6],
        [1, 6, 5],
        [2, 3, 7],
        [2, 7, 6],
        [3, 0, 4],
        [3, 4, 7],
      ];
      return t.flatMap(([a, b, c]) =>
        (inward ? [a, c, b] : [a, b, c]).flatMap((i) => v[i]),
      );
    };
    for (const n of [1, 2, 3, 4, 5]) {
      const soup = [
        ...block(0, 40, 0, 4, false),
        ...block(5, 35, 0.2, 4 - 0.2 * n, true),
      ];
      expect(capDepthAt(soup, [20, 20], 4, PROC)[0]).toBe(n);
    }
  });
});
