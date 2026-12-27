// Smoothed per-corner normals for a triangle soup: coincident positions are welded, the normals of the
// faces around a vertex are averaged (area-weighted, which is what the un-normalised cross product gives)
// and a face only contributes when it lies within `creaseDeg` of the corner's own face, so real sharp
// edges stay sharp while curved surfaces shade and colour smoothly.

export interface SmoothResult {
  /** Unit normal per corner (3 floats per corner, same layout as `positions`). */
  normals: Float32Array;
  /** The face's own unit normal per corner: 4 shorts, -32767..32767 for -1..1, the last unused (alignment). */
  faces: Int16Array;
  /** Angle between the corner normal and the z axis folded to 0..90 degrees (0 = facing up or down). */
  tilt: Float32Array;
}

export const DEFAULT_CREASE_DEG = 40;
const BIG_FAN = 64;

/** Vertex id per corner after welding positions that agree to within `tol`. */
export function weldCorners(
  positions: Float32Array,
  tol: number,
): { ids: Int32Array; count: number } {
  const n = positions.length / 3;
  const ids = new Int32Array(n);
  let cap = 1;
  while (cap < n * 2) cap <<= 1;
  const mask = cap - 1;
  const table = new Int32Array(cap).fill(-1); // slot -> corner that first claimed it
  const qs = new Float64Array(n * 3);
  const inv = 1 / tol;
  let count = 0;
  for (let c = 0; c < n; c++) {
    const qx = Math.round(positions[c * 3] * inv);
    const qy = Math.round(positions[c * 3 + 1] * inv);
    const qz = Math.round(positions[c * 3 + 2] * inv);
    qs[c * 3] = qx;
    qs[c * 3 + 1] = qy;
    qs[c * 3 + 2] = qz;
    let h =
      (Math.imul(qx | 0, 73856093) ^
        Math.imul(qy | 0, 19349663) ^
        Math.imul(qz | 0, 83492791)) &
      mask;
    for (;;) {
      const t = table[h];
      if (t < 0) {
        table[h] = c;
        ids[c] = count++;
        break;
      }
      if (qs[t * 3] === qx && qs[t * 3 + 1] === qy && qs[t * 3 + 2] === qz) {
        ids[c] = ids[t];
        break;
      }
      h = (h + 1) & mask;
    }
  }
  return { ids, count };
}

export function smoothNormals(
  positions: Float32Array,
  creaseDeg = DEFAULT_CREASE_DEG,
): SmoothResult {
  const tris = positions.length / 9;
  const corners = tris * 3;
  // face normals, un-normalised (length = 2 x area) and unit
  const fn = new Float32Array(tris * 3);
  const fu = new Float32Array(tris * 3);
  let min = Infinity;
  let max = -Infinity;
  for (let i = 0; i < positions.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      const v = positions[i + k];
      if (v < min) min = v;
      if (v > max) max = v;
    }
  }
  for (let t = 0; t < tris; t++) {
    const o = t * 9;
    const ux = positions[o + 3] - positions[o],
      uy = positions[o + 4] - positions[o + 1],
      uz = positions[o + 5] - positions[o + 2];
    const vx = positions[o + 6] - positions[o],
      vy = positions[o + 7] - positions[o + 1],
      vz = positions[o + 8] - positions[o + 2];
    const x = uy * vz - uz * vy,
      y = uz * vx - ux * vz,
      z = ux * vy - uy * vx;
    const len = Math.hypot(x, y, z);
    fn[t * 3] = x;
    fn[t * 3 + 1] = y;
    fn[t * 3 + 2] = z;
    const il = len > 0 ? 1 / len : 0;
    fu[t * 3] = x * il;
    fu[t * 3 + 1] = y * il;
    fu[t * 3 + 2] = z * il;
  }
  const { ids, count } = weldCorners(
    positions,
    Math.max((max - min) * 1e-6, 1e-9),
  );
  // corners grouped by welded vertex (CSR)
  const start = new Int32Array(count + 1);
  for (let c = 0; c < corners; c++) start[ids[c] + 1]++;
  for (let v = 0; v < count; v++) start[v + 1] += start[v];
  const fill = start.slice(0, count);
  const order = new Int32Array(corners);
  for (let c = 0; c < corners; c++) order[fill[ids[c]]++] = c;

  const cosCrease = Math.cos((creaseDeg * Math.PI) / 180);
  const faces = new Int16Array(corners * 4);
  for (let c = 0; c < corners; c++) {
    const t = (c / 3) | 0;
    for (let k = 0; k < 3; k++)
      faces[c * 4 + k] = Math.round(fu[t * 3 + k] * 32767);
  }
  const normals = new Float32Array(corners * 3);
  const tilt = new Float32Array(corners);
  for (let v = 0; v < count; v++) {
    const big = start[v + 1] - start[v] > BIG_FAN;
    let ax = 0,
      ay = 0,
      az = 0;
    if (big) {
      // very large fans (cone apexes, poles): O(n^2) is too slow, so compare against the fan's mean normal
      for (let b = start[v]; b < start[v + 1]; b++) {
        const u = (order[b] / 3) | 0;
        ax += fn[u * 3];
        ay += fn[u * 3 + 1];
        az += fn[u * 3 + 2];
      }
      const l = Math.hypot(ax, ay, az) || 1;
      ax /= l;
      ay /= l;
      az /= l;
    }
    for (let a = start[v]; a < start[v + 1]; a++) {
      const c = order[a];
      const t = (c / 3) | 0;
      let sx = 0,
        sy = 0,
        sz = 0;
      if (
        big &&
        fu[t * 3] * ax + fu[t * 3 + 1] * ay + fu[t * 3 + 2] * az < cosCrease
      ) {
        sx = fn[t * 3];
        sy = fn[t * 3 + 1];
        sz = fn[t * 3 + 2];
      } else if (big) {
        sx = ax;
        sy = ay;
        sz = az;
      } else
        for (let b = start[v]; b < start[v + 1]; b++) {
          const u = (order[b] / 3) | 0;
          const d =
            fu[t * 3] * fu[u * 3] +
            fu[t * 3 + 1] * fu[u * 3 + 1] +
            fu[t * 3 + 2] * fu[u * 3 + 2];
          if (u === t || d >= cosCrease) {
            sx += fn[u * 3];
            sy += fn[u * 3 + 1];
            sz += fn[u * 3 + 2];
          }
        }
      const len = Math.hypot(sx, sy, sz);
      // degenerate sum (opposing faces cancel): fall back to the face's own normal
      const [x, y, z] =
        len > 1e-20
          ? [sx / len, sy / len, sz / len]
          : [fu[t * 3], fu[t * 3 + 1], fu[t * 3 + 2]];
      normals[c * 3] = x;
      normals[c * 3 + 1] = y;
      normals[c * 3 + 2] = z;
      tilt[c] = (Math.acos(Math.min(1, Math.abs(z))) * 180) / Math.PI;
    }
  }
  return { normals, faces, tilt };
}
