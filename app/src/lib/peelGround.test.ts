import { describe, expect, it } from 'vitest';
import type { RGB } from './color';
import { shellGrounds } from './peelGround';
import { shellsOf } from './peelParts';
import type { LoadedModel } from './types';

type V = [number, number, number];
/** The 12 triangles of a box, wound outwards. */
function box([cx, cy, cz]: V, [w, d, h]: V): number[] {
  const at = (i: number): V => [
    cx + (i & 1 ? w : -w) / 2,
    cy + (i & 2 ? d : -d) / 2,
    cz + (i & 4 ? h : -h) / 2,
  ];
  const faces = [
    [0, 2, 3, 1],
    [4, 5, 7, 6],
    [0, 1, 5, 4],
    [2, 6, 7, 3],
    [0, 4, 6, 2],
    [1, 3, 7, 5],
  ];
  return faces.flatMap(([a, b, c, e]) =>
    [a, b, c, a, c, e].flatMap((i) => at(i)),
  );
}

/** A model of boxes: one extruder per box, 1 see-through, 2 opaque. */
function model(boxes: { at: V; size: V; e: number }[]) {
  const positions = Float32Array.from(boxes.flatMap((b) => box(b.at, b.size)));
  const states = Uint16Array.from(
    boxes.flatMap((b) => Array<number>(12).fill(b.e)),
  );
  const partIds = Uint32Array.from(
    boxes.flatMap((_, i) => Array<number>(12).fill(i)),
  );
  return { positions, states, partIds, usedExtruders: [1, 2] } as LoadedModel;
}

const grey: RGB = [0.25, 0.5, 1];
const of = (m: LoadedModel) =>
  shellGrounds(m, shellsOf(m), [true, false], (t) =>
    m.states[t] === 2 ? grey : null,
  );

const shell = { at: [0, 0, 0] as V, size: [20, 20, 20] as V, e: 1 };

describe('shellGrounds', () => {
  it('is the plain mean chord without opaque surfaces', () => {
    const [s] = of(model([shell]));
    expect(s.chord).toBeCloseTo((4 * 8000) / 2400, 4);
    expect(s.ground).toEqual([0, 0, 0]);
  });

  it('counts a core: its area takes light, its volume is not the body', () => {
    const [s] = of(model([shell, { at: [0, 0, 0], size: [8, 8, 8], e: 2 }]));
    expect(s.chord).toBeCloseTo((4 * (8000 - 512)) / 2400, 4);
    const area = 6 * 64;
    grey.forEach((r, c) =>
      expect(s.ground[c]).toBeCloseTo(((1 - r) * area) / 2400, 4),
    );
  });

  it('counts a base under the part only where they touch, and takes that off the free surface', () => {
    const [s] = of(
      model([shell, { at: [0, 0, -12], size: [20, 20, 4], e: 2 }]),
    );
    // the base's top lies on the part's bottom; its sides reach no point of the part but its bottom edge
    const free = (4 * 8000) / s.chord;
    expect(free).toBeGreaterThan(1950);
    expect(free).toBeLessThan(2010);
    expect(s.ground[0]).toBeCloseTo((0.75 * (2400 - free)) / free, 4);
    expect(s.ground[2]).toBe(0);
  });

  it('counts painted faces of the part itself', () => {
    const m = model([shell]);
    // the two triangles of the bottom face
    m.states.set([2, 2], 0);
    const [s] = shellGrounds(m, shellsOf(m), [true], (t) =>
      m.states[t] === 2 ? grey : null,
    );
    expect(s.chord).toBeCloseTo((4 * 8000) / 2000, 4);
    expect(s.ground[0]).toBeCloseTo((0.75 * 400) / 2000, 4);
  });
});
