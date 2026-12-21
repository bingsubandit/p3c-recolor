// Print orientation: a rotation of the loaded model on the bed, chosen in the app and written into the export.
//
// One source of truth. `rot` (3x3, row-vector convention like 3MF: p' = p . R) is the only state. It is applied on top
// of the loaded world geometry (the build and component transforms already applied), then the model is dropped onto
// the bed (min z = 0) and kept centred on its old footprint. `orientTransform` turns `rot` and the loaded
// positions into the 12-number 3MF transform T; the preview geometry (`orientModel`) and the exported build items
// (threemf/orient.ts: item transform = item . T) use that same T, so what the preview classifies as wall or top
// (the 30 degree rule, the roof prediction, the `?toprecipe` top faces) is what Bambu Studio opens.
//
// Rotating about the vertical axis changes no face's angle to the bed, so it changes no colour.
import type { LoadedModel } from './types';

/** Row-major 3x3, 9 numbers: a point p (row vector) turns into p . R. */
export type Rot = number[];

export const ROT_IDENT: Rot = [1, 0, 0, 0, 1, 0, 0, 0, 1];
export const T_IDENT = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];

export const isIdentityRot = (r: readonly number[]): boolean =>
  r.length === 9 && r.every((v, i) => v === ROT_IDENT[i]);

/** Rotation applying `a` first, then `b` (row vectors: p . a . b). */
export function mulRot(a: readonly number[], b: readonly number[]): Rot {
  const r = new Array<number>(9).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
}

/** Values within 1e-9 of 0 or +-1 are set to them, so quarter turns stay exact and Reset is exactly the identity. */
function snap(r: Rot): Rot {
  return r.map((v) => {
    for (const t of [0, 1, -1]) if (Math.abs(v - t) < 1e-9) return t;
    return v;
  });
}

/** Rotation by `deg` degrees (counter-clockwise looking down the axis toward the origin) about a bed axis. */
export function axisRot(axis: 'x' | 'y' | 'z', deg: number): Rot {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a),
    s = Math.sin(a);
  // column convention v' = M v, stored transposed for row vectors
  const m =
    axis === 'x'
      ? [1, 0, 0, 0, c, -s, 0, s, c]
      : axis === 'y'
        ? [c, 0, s, 0, 1, 0, -s, 0, c]
        : [c, -s, 0, s, c, 0, 0, 0, 1];
  const t = [m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]];
  return snap(t);
}

/** Turn the current orientation by a step about a bed axis (applied after the current one). */
export const rotated = (
  rot: readonly number[],
  axis: 'x' | 'y' | 'z',
  deg: number,
): Rot => snap(mulRot(rot, axisRot(axis, deg)));

/**
 * The shortest rotation that takes the unit vector `n` (a face normal, in the current oriented world) to straight
 * down, so that face lies on the bed.
 */
export function layOnFaceRot(n: readonly [number, number, number]): Rot {
  const len = Math.hypot(n[0], n[1], n[2]);
  if (!(len > 0)) return ROT_IDENT;
  const u = [n[0] / len, n[1] / len, n[2] / len];
  // rotate u onto d = (0,0,-1): axis = u x d, cos = u . d (Rodrigues, column form, then transposed)
  const d = [0, 0, -1];
  const cos = u[2] * d[2];
  if (cos > 1 - 1e-12) return ROT_IDENT;
  // pointing straight up: half turn about x
  if (cos < -1 + 1e-12) return axisRot('x', 180);
  const k = [
    u[1] * d[2] - u[2] * d[1],
    u[2] * d[0] - u[0] * d[2],
    u[0] * d[1] - u[1] * d[0],
  ];
  const f = 1 / (1 + cos);
  const [x, y, z] = k;
  const m = [
    1 - f * (y * y + z * z),
    -z + f * x * y,
    y + f * x * z,
    z + f * x * y,
    1 - f * (x * x + z * z),
    -x + f * y * z,
    -y + f * x * z,
    x + f * y * z,
    1 - f * (x * x + y * y),
  ];
  return snap([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
}

/**
 * The 3MF transform (12 numbers, row-vector convention) of the orientation `rot` for a model with these world
 * positions: rotate about the bounding box centre, keep the footprint centred where it was, put the lowest point
 * on the bed. The identity rotation gives the identity transform (the model is not moved, as loaded).
 */
export function orientTransform(
  positions: ArrayLike<number>,
  rot: readonly number[],
): number[] {
  if (isIdentityRot(rot)) return [...T_IDENT];
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const v = positions[i + j];
      if (v < lo[j]) lo[j] = v;
      if (v > hi[j]) hi[j] = v;
    }
  if (!Number.isFinite(lo[0])) return [...T_IDENT];
  const c = [0, 1, 2].map((j) => (lo[j] + hi[j]) / 2);
  const qlo = [Infinity, Infinity, Infinity];
  const qhi = [-Infinity, -Infinity, -Infinity];
  const rowOf = (p: number[]) =>
    [0, 1, 2].map((j) => p[0] * rot[j] + p[1] * rot[3 + j] + p[2] * rot[6 + j]);
  for (let i = 0; i < positions.length; i += 3) {
    const q = rowOf([
      positions[i] - c[0],
      positions[i + 1] - c[1],
      positions[i + 2] - c[2],
    ]);
    for (let j = 0; j < 3; j++) {
      if (q[j] < qlo[j]) qlo[j] = q[j];
      if (q[j] > qhi[j]) qhi[j] = q[j];
    }
  }
  // p' = (p - c) . R + shift, with shift putting the footprint centre over (c.x, c.y) and the lowest point at z = 0
  const shift = [
    c[0] - (qlo[0] + qhi[0]) / 2,
    c[1] - (qlo[1] + qhi[1]) / 2,
    -qlo[2],
  ];
  const cr = rowOf(c);
  return [...rot, shift[0] - cr[0], shift[1] - cr[1], shift[2] - cr[2]];
}

/** Apply a 12-number transform to flat xyz positions (row-vector convention). */
export function transformPositions(
  positions: Float32Array,
  t: readonly number[],
): Float32Array {
  const out = new Float32Array(positions.length);
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i],
      y = positions[i + 1],
      z = positions[i + 2];
    out[i] = x * t[0] + y * t[3] + z * t[6] + t[9];
    out[i + 1] = x * t[1] + y * t[4] + z * t[7] + t[10];
    out[i + 2] = x * t[2] + y * t[5] + z * t[8] + t[11];
  }
  return out;
}

/**
 * The model as it prints in orientation `rot`: positions transformed, `orient` set to the transform the exporter
 * writes into the build items. A proper rotation keeps the winding, so no triangle is flipped. The identity
 * returns the model itself.
 */
export function orientModel(
  base: LoadedModel,
  rot: readonly number[],
): LoadedModel {
  if (isIdentityRot(rot)) return base;
  const t = orientTransform(base.positions, rot);
  return {
    ...base,
    positions: transformPositions(base.positions, t),
    orient: t,
  };
}

/** Angle of a triangle's face to the bed in degrees (0 = lying flat, 90 = a wall); facing up or down alike. */
export function faceAngleDeg(p: ArrayLike<number>, o: number): number {
  const ux = p[o + 3] - p[o],
    uy = p[o + 4] - p[o + 1],
    uz = p[o + 5] - p[o + 2];
  const vx = p[o + 6] - p[o],
    vy = p[o + 7] - p[o + 1],
    vz = p[o + 8] - p[o + 2];
  const nx = uy * vz - uz * vy,
    ny = uz * vx - ux * vz,
    nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz);
  if (!(len > 0)) return 90;
  return (Math.acos(Math.min(1, Math.abs(nz) / len)) * 180) / Math.PI;
}

/** Unit normal of triangle `tri` of flat positions. */
export function faceNormal(
  p: ArrayLike<number>,
  tri: number,
): [number, number, number] {
  const o = tri * 9;
  const ux = p[o + 3] - p[o],
    uy = p[o + 4] - p[o + 1],
    uz = p[o + 5] - p[o + 2];
  const vx = p[o + 6] - p[o],
    vy = p[o + 7] - p[o + 1],
    vz = p[o + 8] - p[o + 2];
  const nx = uy * vz - uz * vy,
    ny = uz * vx - ux * vz,
    nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}
