import { describe, expect, it } from 'vitest';
import { smoothNormals, weldCorners } from './smoothNormals';

/** UV sphere as a triangle soup (non-indexed), radius r. */
function sphere(r: number, seg: number): Float32Array {
  const out: number[] = [];
  const p = (i: number, j: number) => {
    const th = (i / seg) * Math.PI;
    const ph = (j / (2 * seg)) * 2 * Math.PI;
    return [
      r * Math.sin(th) * Math.cos(ph),
      r * Math.sin(th) * Math.sin(ph),
      r * Math.cos(th),
    ];
  };
  for (let i = 0; i < seg; i++)
    for (let j = 0; j < 2 * seg; j++) {
      const a = p(i, j),
        b = p(i + 1, j),
        c = p(i + 1, j + 1),
        d = p(i, j + 1);
      if (i > 0) out.push(...a, ...b, ...d);
      if (i < seg - 1) out.push(...d, ...b, ...c);
    }
  return new Float32Array(out);
}

const tiltOf = (x: number, y: number, z: number) =>
  (Math.acos(Math.abs(z) / Math.hypot(x, y, z)) * 180) / Math.PI;

describe('smoothNormals', () => {
  it('welds coincident positions', () => {
    const pos = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0,
    ]);
    const { ids, count } = weldCorners(pos, 1e-6);
    expect(count).toBe(4);
    expect(ids[1]).toBe(ids[3]);
    expect(ids[2]).toBe(ids[5]);
  });

  it('gives a sphere per-vertex normals that match the analytic ones, and smoothly varying tilt', () => {
    const pos = sphere(10, 24);
    const { normals, tilt } = smoothNormals(pos);
    let worst = 0;
    for (let c = 0; c < pos.length / 3; c++) {
      const x = pos[c * 3],
        y = pos[c * 3 + 1],
        z = pos[c * 3 + 2];
      const d =
        (normals[c * 3] * x + normals[c * 3 + 1] * y + normals[c * 3 + 2] * z) /
        Math.hypot(x, y, z);
      worst = Math.max(worst, (Math.acos(Math.min(1, d)) * 180) / Math.PI);
      expect(Math.abs(tilt[c] - tiltOf(x, y, z))).toBeLessThan(8);
    }
    expect(worst).toBeLessThan(8);
  });

  it('keeps a cube edge sharp', () => {
    // two triangles of the top face and two of a side face sharing the edge x=1,z=1
    const pos = new Float32Array([
      0,
      0,
      1,
      1,
      0,
      1,
      1,
      1,
      1, //  top
      0,
      0,
      1,
      1,
      1,
      1,
      0,
      1,
      1,
      1,
      0,
      1,
      1,
      0,
      0,
      1,
      1,
      0, // side +x
      1,
      0,
      1,
      1,
      1,
      0,
      1,
      1,
      1,
    ]);
    const { normals, tilt } = smoothNormals(pos, 40);
    expect(normals[2]).toBeCloseTo(1, 5); // top corner stays +z
    expect(tilt[0]).toBeCloseTo(0, 3);
    expect(normals[6 * 3]).toBeCloseTo(1, 5); // side corner stays +x
    expect(tilt[6]).toBeCloseTo(90, 3);
  });

  it('blends them when the crease angle allows it', () => {
    const pos = new Float32Array([
      0, 0, 1, 1, 0, 1, 1, 1, 1, 1, 0, 1, 1, 0, 0, 1, 1, 0,
    ]);
    const { tilt } = smoothNormals(pos, 100);
    expect(tilt[1]).toBeGreaterThan(20);
  });

  it('survives degenerate triangles and a huge fan', () => {
    const fan: number[] = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    const N = 2000;
    for (let i = 0; i < N; i++) {
      const a = (i / N) * 2 * Math.PI,
        b = ((i + 1) / N) * 2 * Math.PI;
      fan.push(
        0,
        0,
        1,
        Math.cos(a),
        Math.sin(a),
        0,
        Math.cos(b),
        Math.sin(b),
        0,
      );
    }
    const { normals } = smoothNormals(new Float32Array(fan));
    expect(normals.every(Number.isFinite)).toBe(true);
  });
});

describe('normals for meshes that arrive without normals', () => {
  it('computes unit normals from the winding, flat faces keep their own normal', () => {
    // two coplanar triangles in z = 0 (counter-clockwise seen from +z) and one inverted copy
    const up = new Float32Array([
      0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0,
    ]);
    const { normals } = smoothNormals(up);
    for (let c = 0; c < 6; c++) {
      expect(
        Math.hypot(normals[c * 3], normals[c * 3 + 1], normals[c * 3 + 2]),
      ).toBeCloseTo(1, 6);
      expect(normals[c * 3 + 2]).toBeCloseTo(1, 6);
    }
    const down = smoothNormals(new Float32Array([0, 0, 0, 0, 1, 0, 1, 0, 0]));
    expect(down.normals[2]).toBeCloseTo(-1, 6);
  });

  it('a degenerate triangle gives a finite normal, never NaN', () => {
    const { normals } = smoothNormals(
      new Float32Array([0, 0, 0, 1, 0, 0, 2, 0, 0]),
    );
    expect([...normals].every(Number.isFinite)).toBe(true);
  });
});
