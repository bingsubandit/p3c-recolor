// Cap depth of a painted top: how many layers of the top recipe Bambu Studio really lays under a point of a top face.
//
// Slicer mechanics (project/research/s3b-tops-design-2026-12-17.md; docs/bambu-studio-notes.md, "Painted tops"):
// with `top_color_penetration_layers` = N, Bambu paints layer j below the top layer (j = 1 .. N-1) only inside the
// intersection of the slices of the layers from the top layer's neighbour down to layer j, shrunk by j * delta and then
// opened by r_o, where
//     s = w_o - h (1 - pi/4)      (Flow::rounded_rectangle_extrusion_spacing, h = layer height, w_o = outer wall width)
//     delta = w_o + s             (one outer-wall line plus its spacing)
//     r_o = w_o / 4               (the radius of the opening)
// so k(p) = 1 + max{ k <= N-1 : p lies within r_o of the region { q in I_k : dist(q, outside of I_k) >= k delta + r_o } },
// I_k = the intersection of the slices of layers i-1 .. i-k. Only real outline edges count: a slice is the union of
// everything printed in the layer, so a step up into a taller part (the neighbour is solid in the layer below) and a
// paint split between parts are no edges. Half plane: the depth steps at k * delta from the edge. A strip of width W
// gets the full cap when W >= 2 ((N-1) delta + r_o) (6.59 mm at w_o 0.42, h 0.2, N 5).
//
// Computed on a raster of the slices (cell = r_o / 2 by default): union by winding number, distances by an exact
// Euclidean distance transform. Pure and DOM-free.
import { midplaneOf, midplanesBelow } from '../topFaceRule';

export interface CapParams {
  /** `top_color_penetration_layers` */
  n: number;
  /** inset per layer, mm */
  delta: number;
  /** opening radius, mm */
  ro: number;
}

/** delta and r_o from the print settings (`outerWidth` = outer_wall_line_width, `layerHeight`, `topColourLayers`). */
export function capParams(p: {
  layerHeight: number;
  outerWidth: number;
  topColourLayers: number;
}): CapParams {
  const s = p.outerWidth - p.layerHeight * (1 - Math.PI / 4);
  return {
    n: Math.max(1, Math.round(p.topColourLayers)),
    delta: p.outerWidth + s,
    ro: p.outerWidth / 4,
  };
}

/** Directed segments of a slice, 4 numbers each (x0 y0 x1 y1), the solid on the left of the direction. */
export type Slice = ArrayLike<number>;

/** Segments of closed rings (lists of [x, y], counter-clockwise for solid, clockwise for a hole). */
export function ringSegments(rings: readonly (readonly number[][])[]): Slice {
  const out: number[] = [];
  for (const r of rings)
    for (let i = 0; i < r.length; i++) {
      const a = r[i],
        b = r[(i + 1) % r.length];
      out.push(a[0], a[1], b[0], b[1]);
    }
  return Float64Array.from(out);
}

/**
 * Section of a world-space soup (9 numbers per triangle, counter-clockwise from outside) at height z, as directed
 * segments with the solid on the left. A vertex exactly at z counts as below.
 */
export function sliceSoup(soup: ArrayLike<number>, z: number): Slice {
  const out: number[] = [];
  const n = Math.floor(soup.length / 9);
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const up = [soup[o + 2] > z, soup[o + 5] > z, soup[o + 8] > z];
    if (up[0] === up[1] && up[1] === up[2]) continue;
    const pts: number[] = [];
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3;
      if (up[a] === up[b]) continue;
      const za = soup[o + a * 3 + 2],
        zb = soup[o + b * 3 + 2];
      const u = (z - za) / (zb - za);
      pts.push(
        soup[o + a * 3] + u * (soup[o + b * 3] - soup[o + a * 3]),
        soup[o + a * 3 + 1] + u * (soup[o + b * 3 + 1] - soup[o + a * 3 + 1]),
      );
    }
    const e1x = soup[o + 3] - soup[o],
      e1y = soup[o + 4] - soup[o + 1],
      e1z = soup[o + 5] - soup[o + 2];
    const e2x = soup[o + 6] - soup[o],
      e2y = soup[o + 7] - soup[o + 1],
      e2z = soup[o + 8] - soup[o + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const dx = pts[2] - pts[0],
      dy = pts[3] - pts[1];
    // solid on the left of the direction d means d is the outward normal turned 90 degrees counter-clockwise
    if (dx * -ny + dy * nx > 0) out.push(pts[0], pts[1], pts[2], pts[3]);
    else if (dx * -ny + dy * nx < 0) out.push(pts[2], pts[3], pts[0], pts[1]);
  }
  return Float64Array.from(out);
}

const INF = 1e20; // beyond any squared distance in cells (window <= 1024 cells)

/** Squared distance (in cells) from every cell to the nearest source cell (mask 1); INF without a source. */
function edt2(src: Uint8Array, w: number, h: number): Float64Array {
  const f = new Float64Array(w * h);
  for (let i = 0; i < f.length; i++) f[i] = src[i] ? 0 : INF;
  const len = Math.max(w, h);
  const d = new Float64Array(len);
  const v = new Int32Array(len);
  const z = new Float64Array(len + 1);
  // Felzenszwalb and Huttenlocher: lower envelope of parabolas; INF is a large finite number, so no inf - inf
  const pass = (
    get: (i: number) => number,
    set: (i: number, x: number) => void,
    m: number,
  ) => {
    let k = 0;
    v[0] = 0;
    z[0] = -INF;
    z[1] = INF;
    for (let q = 1; q < m; q++) {
      const fq = get(q);
      let s = (fq + q * q - (get(v[k]) + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (k > 0 && s <= z[k]) {
        k--;
        s = (fq + q * q - (get(v[k]) + v[k] * v[k])) / (2 * q - 2 * v[k]);
      }
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = INF;
    }
    k = 0;
    for (let q = 0; q < m; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + get(v[k]);
    }
    for (let q = 0; q < m; q++) set(q, Math.min(d[q], INF));
  };
  for (let x = 0; x < w; x++)
    pass(
      (i) => f[i * w + x],
      (i, val) => (f[i * w + x] = val),
      h,
    );
  for (let y = 0; y < h; y++)
    pass(
      (i) => f[y * w + i],
      (i, val) => (f[y * w + i] = val),
      w,
    );
  return f;
}

/** Cells (centre inside) of a slice over a window: winding number from the directed segments, solid where > 0. */
function raster(
  seg: Slice,
  x0: number,
  y0: number,
  cell: number,
  w: number,
  h: number,
): Uint8Array {
  const diff = new Int32Array(w * h + h);
  const stride = w + 1;
  for (let s = 0; s < seg.length; s += 4) {
    const xa = seg[s],
      ya = seg[s + 1],
      xb = seg[s + 2],
      yb = seg[s + 3];
    if (ya === yb) continue;
    const dir = yb > ya ? 1 : -1;
    const lo = Math.min(ya, yb),
      hi = Math.max(ya, yb);
    const r0 = Math.max(0, Math.ceil((lo - y0) / cell - 0.5));
    const r1 = Math.min(h - 1, Math.ceil((hi - y0) / cell - 0.5) - 1);
    for (let r = r0; r <= r1; r++) {
      const yc = y0 + (r + 0.5) * cell;
      const x = xa + ((yc - ya) / (yb - ya)) * (xb - xa);
      // cells left of the crossing (centre < x) get the direction
      const ci = Math.min(w, Math.ceil((x - x0) / cell - 0.5));
      if (ci <= 0) continue;
      diff[r * stride] += dir;
      diff[r * stride + ci] -= dir;
    }
  }
  const out = new Uint8Array(w * h);
  for (let r = 0; r < h; r++) {
    let acc = 0;
    for (let c = 0; c < w; c++) {
      acc += diff[r * stride + c];
      out[r * w + c] = acc > 0 ? 1 : 0;
    }
  }
  return out;
}

/** Longest side of a raster window in cells (memory bound only: points farther apart are done in separate windows). */
const WINDOW_CELLS = 1024;

/**
 * Cap depth k(p) in 1..N of points `xy` (x, y pairs). `slices[m - 1]` is the section of layer i - m (the m-th layer
 * below the top layer i), for m = 1 .. N-1; a missing entry (no such layer) is empty.
 */
export function capDepth(
  slices: readonly Slice[],
  xy: ArrayLike<number>,
  prm: CapParams,
  cell = prm.ro / 2,
): Uint8Array {
  const np = Math.floor(xy.length / 2);
  const depth = new Uint8Array(np).fill(1);
  const kmax = prm.n - 1;
  if (!np || kmax < 1) return depth;
  // margin: farther than this from a point nothing changes its decision
  const margin = kmax * prm.delta + 2 * prm.ro + 2 * cell;
  const side = WINDOW_CELLS * cell - 2 * margin;
  if (!(side > 0)) throw new Error('capDepth: cell too large for the window');
  let minX = Infinity,
    minY = Infinity;
  for (let i = 0; i < np; i++) {
    minX = Math.min(minX, xy[i * 2]);
    minY = Math.min(minY, xy[i * 2 + 1]);
  }
  const tiles = new Map<string, number[]>();
  for (let i = 0; i < np; i++) {
    const key =
      Math.floor((xy[i * 2] - minX) / side) +
      ',' +
      Math.floor((xy[i * 2 + 1] - minY) / side);
    const l = tiles.get(key);
    if (l) l.push(i);
    else tiles.set(key, [i]);
  }
  for (const idx of tiles.values()) {
    let a0 = Infinity,
      b0 = Infinity,
      a1 = -Infinity,
      b1 = -Infinity;
    for (const i of idx) {
      a0 = Math.min(a0, xy[i * 2]);
      a1 = Math.max(a1, xy[i * 2]);
      b0 = Math.min(b0, xy[i * 2 + 1]);
      b1 = Math.max(b1, xy[i * 2 + 1]);
    }
    const x0 = a0 - margin,
      y0 = b0 - margin;
    const w = Math.ceil((a1 + margin - x0) / cell) + 1;
    const h = Math.ceil((b1 + margin - y0) / cell) + 1;
    const cellOf = idx.map(
      (i) =>
        Math.min(h - 1, Math.max(0, Math.floor((xy[i * 2 + 1] - y0) / cell))) *
          w +
        Math.min(w - 1, Math.max(0, Math.floor((xy[i * 2] - x0) / cell))),
    );
    let inter: Uint8Array | undefined;
    let alive = idx.map(() => true);
    for (let k = 1; k <= kmax && alive.some(Boolean); k++) {
      const sl = slices[k - 1];
      const m = sl ? raster(sl, x0, y0, cell, w, h) : new Uint8Array(w * h);
      if (inter) for (let i = 0; i < m.length; i++) inter[i] &= m[i];
      else inter = m;
      // distance from each cell of I_k to the nearest cell outside it, to the boundary half a cell nearer
      const out = new Uint8Array(w * h);
      for (let i = 0; i < out.length; i++) out[i] = inter[i] ? 0 : 1;
      const d2 = edt2(out, w, h);
      const need = k * prm.delta + prm.ro;
      const e = new Uint8Array(w * h);
      let any = false;
      for (let i = 0; i < e.length; i++) {
        if (!inter[i]) continue;
        const dist = d2[i] >= INF ? Infinity : (Math.sqrt(d2[i]) - 0.5) * cell;
        if (dist >= need) {
          e[i] = 1;
          any = true;
        }
      }
      if (!any) break;
      const near = edt2(e, w, h);
      const r2 = (prm.ro / cell) ** 2;
      alive = alive.map((a, j) => {
        if (!a) return false;
        if (near[cellOf[j]] <= r2) {
          depth[idx[j]] = k + 1;
          return true;
        }
        return false;
      });
    }
  }
  return depth;
}

/** Layer index (1 = first) of the top layer under a top face at height z: the last layer whose midplane lies below it. */
export const topLayerOf = (
  z: number,
  layerHeight: number,
  firstLayerHeight: number,
): number => midplanesBelow(z, layerHeight, firstLayerHeight);

/** Cap depth of points on top faces at height `zTop` over the world soup `soup` (slices cut at the layer midplanes). */
export function capDepthAt(
  soup: ArrayLike<number>,
  xy: ArrayLike<number>,
  zTop: number,
  proc: { layerHeight: number; firstLayerHeight: number } & Parameters<
    typeof capParams
  >[0],
): Uint8Array {
  const prm = capParams(proc);
  const i = topLayerOf(zTop, proc.layerHeight, proc.firstLayerHeight);
  const slices: Slice[] = [];
  for (let m = 1; m <= prm.n - 1; m++) {
    const j = i - m;
    slices.push(
      j >= 1
        ? sliceSoup(
            soup,
            midplaneOf(j, proc.layerHeight, proc.firstLayerHeight),
          )
        : new Float64Array(0),
    );
  }
  return capDepth(slices, xy, prm);
}
