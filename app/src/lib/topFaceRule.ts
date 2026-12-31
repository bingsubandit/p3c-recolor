// The one decision "which mix does this triangle get", shared by the preview (Viewer) and the export
// (threemf/topFaces.ts), so the preview shows what the export prints.
//
// Mixes are designed for the angles of DESIGN_ANGLES: four bands from flat (band 0) up to the wall mix R at 90
// degrees. An upward face takes the mix of the band of the nearest design angle. A triangle is painted when (a) it
// faces up and is nearer to that angle than to 90 (a downward face never is: the export and Bambu paint upward faces
// only), and (b) enough material lies under it: Bambu paints `top_color_penetration_layers` (N) layers from the top
// face down, so the roof needs N layer midplanes between its underside (the next surface straight below, a cavity
// ceiling) and the top face. Fewer keeps the regular recipe (the safe end). Layers are the slicer's: the first one
// `initial_layer_print_height` thick, the rest `layer_height`.
//
// A flat (band 0) triangle is judged at seven points (its corners, its edge midpoints and its centroid), so a
// triangle that is only partly over a too-shallow cavity keeps the regular recipe. A sloped triangle is judged at its
// centroid: the lower corner of a slope sits on a rim where the depth straight below is zero, although the face is
// backed.
import type { RepeatedMesh } from './types';

/** Angles from horizontal the mixes are designed for, in the order of the bands (project/decisions.md Dec 27). */
export const DESIGN_ANGLES = [0, 22.5, 45, 67.5, 90] as const;

/** Where the band changes: half way between neighbouring design angles. */
export const BAND_EDGES_DEG: readonly number[] = DESIGN_ANGLES.slice(1).map(
  (a, i) => (a + DESIGN_ANGLES[i]) / 2,
);

/**
 * Angles this close to an edge count as the edge, so that a face exactly on one never splits. Assumption: vertex
 * coordinates are rounded (float32 in the preview, decimals in a 3MF) to about 1e-4 mm, which turns the normal of a
 * 0.1 mm triangle by up to 0.1 degrees.
 */
export const TOP_ANGLE_TOLERANCE_DEG = 0.1;

export const BAND_TOP = 0; // the flat band
export const BAND_WALL = DESIGN_ANGLES.length - 1; // R
/** bands with a mix of their own: all below the wall */
export const PAINT_BANDS = BAND_WALL;

/**
 * Every band edge lies on a multiple of a quarter of the design step, and so does the point half way between any two
 * design angles. The decision per triangle is this finer slice (flat, then seven of 11.25 degrees, then the wall): when
 * Studio's slot limit drops a band's mix, its faces take the nearest kept design angle, slice by slice.
 */
export const SLICE_DEG = BAND_EDGES_DEG[0];
/** slices below the wall band */
export const PAINT_SLICES = Math.round(BAND_EDGES_DEG.at(-1)! / SLICE_DEG);

/** The slice of an upward face `angleDeg` from horizontal (an edge belongs above); PAINT_SLICES: the wall band. */
export const sliceOf = (angleDeg: number): number =>
  Math.min(
    PAINT_SLICES,
    Math.max(0, Math.floor((angleDeg + TOP_ANGLE_TOLERANCE_DEG) / SLICE_DEG)),
  );
/** The band (index of the nearest design angle) a slice belongs to. */
export const bandOfSlice = (slice: number): number => Math.ceil(slice / 2);
/** The angle rule, in one place: the band of an upward face `angleDeg` from horizontal. */
export const bandOf = (angleDeg: number): number =>
  bandOfSlice(sliceOf(angleDeg));

/** The nearest to a slice among `kept` design angles (never half way: see SLICE_DEG). */
export function nearestKept(slice: number, kept: readonly number[]): number {
  const at = (slice + 0.5) * SLICE_DEG;
  return kept.reduce((a, b) => (Math.abs(b - at) < Math.abs(a - at) ? b : a));
}

/**
 * The slice of a face from its normal's z component and length (of any scale), by its angle to the horizontal:
 * a downward face (nz < 0) reads more than 90 degrees. PAINT_SLICES: not an upward face below the wall band.
 */
export const sliceOfNormal = (nz: number, len: number): number =>
  sliceOf((Math.acos(Math.max(-1, Math.min(1, nz / len))) * 180) / Math.PI);

/** What the rule needs of the print process (printEstimate.Process has these fields). */
export interface TopRuleProcess {
  layerHeight: number;
  firstLayerHeight: number;
  /** `top_color_penetration_layers` */
  topColourLayers: number;
}

/** The decision per triangle: `TOP_NONE`, the code of a slice (`paintCode`) or `TOP_THIN`. */
export const TOP_NONE = 0; // not an upward face below the wall band
export const paintCode = (slice: number): number => slice + 1;
/** a candidate kept in the regular recipe: too little material under it */
export const TOP_THIN = PAINT_SLICES + 1;
/** The slice a painted triangle's code names, undefined for the others. */
export const paintedSlice = (code: number): number | undefined =>
  code > TOP_NONE && code < TOP_THIN ? code - 1 : undefined;

/**
 * `topFaceDecision` as the export applies it to meshes placed more than once (threemf/topFaces.ts): one paint per
 * mesh, so placements turned against each other, or printing in different mixes, are left in the regular recipe, and
 * the others take the first placement's decision.
 */
export function asExported(
  decision: Uint8Array,
  repeats: readonly RepeatedMesh[] | undefined,
  mixOf: (sourceExtruder: number) => string,
): Uint8Array {
  if (!repeats?.length) return decision;
  const out = decision.slice();
  for (const r of repeats) {
    const kept = r.turned || r.exts.some((e) => mixOf(e) !== mixOf(r.exts[0]));
    const [first] = r.ranges[0];
    for (const [from, end] of r.ranges)
      for (let t = from; t < end; t++)
        out[t] = kept ? TOP_NONE : decision[first + t - from];
  }
  return out;
}

/** Number of layer midplanes below height z (`inclusive`: also one exactly at z). */
export function midplanesBelow(
  z: number,
  layerHeight: number,
  firstLayerHeight: number,
  inclusive = false,
): number {
  const first = inclusive
    ? z >= firstLayerHeight / 2
    : z > firstLayerHeight / 2;
  if (!first) return 0;
  // layer j >= 2 has its midplane at first + (j - 1.5) h: j - 1 midplanes below z over the first one
  const x = (z - firstLayerHeight) / layerHeight + 0.5;
  const more = inclusive ? Math.floor(x) : Math.ceil(x) - 1;
  return 1 + Math.max(0, more);
}

/** Layer midplanes strictly between zLow and zHigh. */
export const midplanesBetween = (
  zLow: number,
  zHigh: number,
  layerHeight: number,
  firstLayerHeight: number,
): number =>
  Math.max(
    0,
    midplanesBelow(zHigh, layerHeight, firstLayerHeight) -
      midplanesBelow(zLow, layerHeight, firstLayerHeight, true),
  );

/** Height of the midplane of layer j (1 = first layer). */
export const midplaneOf = (
  j: number,
  layerHeight: number,
  firstLayerHeight: number,
): number =>
  j <= 1 ? firstLayerHeight / 2 : firstLayerHeight + (j - 1.5) * layerHeight;

/**
 * Decision per triangle of a world-space soup (9 numbers per triangle, z up, counter-clockwise from outside):
 * `paintCode(slice)`, TOP_THIN or TOP_NONE.
 */
export function topFaceDecision(
  soup: ArrayLike<number>,
  proc: TopRuleProcess,
): Uint8Array {
  const n = Math.floor(soup.length / 9);
  const out = new Uint8Array(n);
  let scene: Scene | undefined;
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const e1x = soup[o + 3] - soup[o],
      e1y = soup[o + 4] - soup[o + 1],
      e1z = soup[o + 5] - soup[o + 2];
    const e2x = soup[o + 6] - soup[o],
      e2y = soup[o + 7] - soup[o + 1],
      e2z = soup[o + 8] - soup[o + 2];
    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 0)) continue;
    const slice = sliceOfNormal(nz, len);
    if (slice === PAINT_SLICES) continue;
    scene ??= buildScene(soup);
    const flat = slice === 0;
    out[t] = isThin(scene, soup, o, proc, flat ? WEIGHTS : CENTROID)
      ? TOP_THIN
      : paintCode(slice);
  }
  return out;
}

const CENTROID: [number, number, number][] = [[1 / 3, 1 / 3, 1 / 3]];
const WEIGHTS: [number, number, number][] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [0.5, 0.5, 0],
  [0, 0.5, 0.5],
  [0.5, 0, 0.5],
  ...CENTROID,
];

function isThin(
  s: Scene,
  soup: ArrayLike<number>,
  o: number,
  proc: TopRuleProcess,
  weights: [number, number, number][],
): boolean {
  for (const [a, b, c] of weights) {
    const x = a * soup[o] + b * soup[o + 3] + c * soup[o + 6];
    const y = a * soup[o + 1] + b * soup[o + 4] + c * soup[o + 7];
    const z = a * soup[o + 2] + b * soup[o + 5] + c * soup[o + 8];
    const d = depthBelow(s, x, y, z);
    if (
      d !== undefined &&
      midplanesBetween(z - d, z, proc.layerHeight, proc.firstLayerHeight) <
        proc.topColourLayers
    )
      return true;
  }
  return false;
}

// ---- thin-roof ray: distance straight down from a point to the next surface of any printed part ------------------

export interface Scene {
  v: Float64Array; // 9 per triangle
  n: number;
  x0: number;
  y0: number;
  cell: number;
  nx: number;
  ny: number;
  grid: Int32Array[][];
}

/** Acceleration grid over a world-space soup. */
export function buildScene(soup: ArrayLike<number>): Scene {
  const v = Float64Array.from(soup as ArrayLike<number> as number[]);
  const n = Math.floor(v.length / 9);
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (let i = 0; i < n * 3; i++) {
    x0 = Math.min(x0, v[i * 3]);
    x1 = Math.max(x1, v[i * 3]);
    y0 = Math.min(y0, v[i * 3 + 1]);
    y1 = Math.max(y1, v[i * 3 + 1]);
  }
  const span = Math.max(x1 - x0, y1 - y0, 1e-6);
  const cell = span / 64;
  const nx = Math.max(1, Math.ceil((x1 - x0) / cell));
  const ny = Math.max(1, Math.ceil((y1 - y0) / cell));
  const lists: number[][][] = Array.from({ length: nx }, () =>
    Array.from({ length: ny }, () => [] as number[]),
  );
  for (let t = 0; t < n; t++) {
    let a0 = Infinity,
      b0 = Infinity,
      a1 = -Infinity,
      b1 = -Infinity;
    for (let j = 0; j < 3; j++) {
      a0 = Math.min(a0, v[t * 9 + j * 3]);
      a1 = Math.max(a1, v[t * 9 + j * 3]);
      b0 = Math.min(b0, v[t * 9 + j * 3 + 1]);
      b1 = Math.max(b1, v[t * 9 + j * 3 + 1]);
    }
    const i0 = Math.min(nx - 1, Math.floor((a0 - x0) / cell));
    const i1 = Math.min(nx - 1, Math.floor((a1 - x0) / cell));
    const j0 = Math.min(ny - 1, Math.floor((b0 - y0) / cell));
    const j1 = Math.min(ny - 1, Math.floor((b1 - y0) / cell));
    for (let i = i0; i <= i1; i++)
      for (let j = j0; j <= j1; j++) lists[i][j].push(t);
  }
  return {
    v,
    n,
    x0,
    y0,
    cell,
    nx,
    ny,
    grid: lists.map((col) => col.map((l) => Int32Array.from(l))),
  };
}

/** Distance from (x, y, z) straight down to the nearest surface below it; undefined when there is none. */
export function depthBelow(
  s: Scene,
  x: number,
  y: number,
  z: number,
): number | undefined {
  const i = Math.min(s.nx - 1, Math.max(0, Math.floor((x - s.x0) / s.cell)));
  const j = Math.min(s.ny - 1, Math.max(0, Math.floor((y - s.y0) / s.cell)));
  let best: number | undefined;
  for (const t of s.grid[i][j]) {
    const o = t * 9;
    const ax = s.v[o],
      ay = s.v[o + 1],
      az = s.v[o + 2];
    const bx = s.v[o + 3] - ax,
      by = s.v[o + 4] - ay,
      bz = s.v[o + 5] - az;
    const cx = s.v[o + 6] - ax,
      cy = s.v[o + 7] - ay,
      cz = s.v[o + 8] - az;
    const det = bx * cy - by * cx;
    if (Math.abs(det) < 1e-12) continue; // vertical triangle
    const px = x - ax,
      py = y - ay;
    const u = (px * cy - py * cx) / det;
    const w = (bx * py - by * px) / det;
    if (u < -1e-9 || w < -1e-9 || u + w > 1 + 1e-9) continue;
    const zh = az + u * bz + w * cz;
    if (zh >= z - 1e-4) continue; // the face itself and anything above
    if (best === undefined || zh > best) best = zh;
  }
  return best === undefined ? undefined : z - best;
}
