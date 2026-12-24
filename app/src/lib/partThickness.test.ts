import { describe, expect, it } from 'vitest';
import { localThickness } from './partThickness';

/** Closed box [0,x]x[0,y]x[0,z] as 12 outward-facing triangles (non-indexed). */
function box(
  x: number,
  y: number,
  z: number,
  dx = 0,
): { pos: number[]; n: number } {
  const v = [
    [0, 0, 0],
    [x, 0, 0],
    [x, y, 0],
    [0, y, 0],
    [0, 0, z],
    [x, 0, z],
    [x, y, z],
    [0, y, z],
  ].map((p) => [p[0] + dx, p[1], p[2]]);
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
  return { pos: t.flatMap((tri) => tri.flatMap((i) => v[i])), n: t.length };
}

describe('localThickness (mesh helper for the see-through "auto" thickness)', () => {
  it('a cube is as thick as its side', () => {
    const b = box(20, 20, 20);
    const r = localThickness(
      Float32Array.from(b.pos),
      new Uint16Array(b.n).fill(1),
      undefined,
      [1],
    )!;
    expect(r.method).toBe('raycast');
    expect(r.mm).toBeCloseTo(20, 4);
  });

  it('a thin slab reads as thin: broad faces dominate by area', () => {
    const b = box(30, 30, 2);
    const r = localThickness(
      Float32Array.from(b.pos),
      new Uint16Array(b.n).fill(1),
      undefined,
      [1],
    )!;
    expect(r.mm).toBeCloseTo(2, 4);
  });

  it('only the parts of the asked extruders count, each ray stays in its own part', () => {
    const a = box(10, 10, 4);
    const c = box(10, 10, 4, 10); // touches the first one, other extruder
    const pos = Float32Array.from([...a.pos, ...c.pos]);
    const st = new Uint16Array(24);
    st.fill(1, 0, 12);
    st.fill(2, 12, 24);
    const pid = new Uint32Array(24);
    pid.fill(1, 12, 24);
    const r = localThickness(pos, st, pid, [1])!;
    // the 10 mm sides would be reached through the neighbour if parts were mixed
    expect(r.mm).toBeCloseTo(4, 4);
    expect(localThickness(pos, st, pid, [3])).toBeNull();
  });

  it('an open mesh falls back to the bounding box and says so', () => {
    const b = box(20, 12, 6);
    const pos = Float32Array.from(b.pos.slice(0, 9 * 2)); // two triangles of the bottom face only
    const r = localThickness(pos, new Uint16Array(2).fill(1), undefined, [1])!;
    expect(r.method).toBe('bbox');
    expect(r.hits).toBe(0);
    expect(r.mm).toBeCloseTo(0, 6); // flat sheet: smallest side 0
  });
});
