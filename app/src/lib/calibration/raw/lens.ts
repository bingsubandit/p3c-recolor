// Lens distortion from a DNG WarpRectilinear opcode (DNG 1.6, chapter 7, OpcodeList3, id 1), kept as a point
// mapping instead of resampling the image: the clicks are made on the uncorrected pixels and the camera model
// (v3/camera.ts) applies this mapping after the pinhole projection.
//
// Spec: for each plane, with (cx, cy) the optical centre and m the distance from it to the farthest corner of
// the image area, a point of the CORRECTED image (x, y) reads the UNCORRECTED image at
//   dx = (x - cx) / m, dy = (y - cy) / m, r2 = dx^2 + dy^2
//   f  = kr0 + kr1 r2 + kr2 r2^2 + kr3 r2^3
//   x' = cx + m (f dx + 2 kt0 dx dy + kt1 (r2 + 2 dx^2))
//   y' = cy + m (f dy + kt0 (r2 + 2 dy^2) + 2 kt1 dx dy)
// so the pinhole point (corrected image) maps forward to the raw pixel by this formula, with no inversion.

export interface LensPlane {
  /** radial: kr0..kr3 */
  kr: [number, number, number, number];
  /** tangential: kt0, kt1 */
  kt: [number, number];
}

/** Where the oriented (upright) image came from: the warp is defined in the sensor frame. */
export interface LensOrientation {
  orientation: number;
  /** size of the image before orientation (the decode grid) */
  width: number;
  height: number;
}

export interface LensWarp {
  kind: 'rectilinear';
  /** one entry per plane of the opcode (1 or 3) */
  planes: LensPlane[];
  /** optical centre and normalising radius, in px of the (decode) image grid */
  cx: number;
  cy: number;
  m: number;
  /** set when the image was rotated or flipped after decoding */
  oriented?: LensOrientation;
}

/** The plane used for a point mapping: green of three planes, else the only one. */
export const lensPlane = (l: LensWarp): LensPlane =>
  l.planes[l.planes.length === 3 ? 1 : 0];

/** Map a point (continuous pixel coordinates, pixel centre at +0.5) from a w x h image to its oriented position. */
function orientPt(
  o: number,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number] {
  switch (o) {
    case 2:
      return [w - x, y];
    case 3:
      return [w - x, h - y];
    case 4:
      return [x, h - y];
    case 5:
      return [y, x];
    case 6:
      return [h - y, x];
    case 7:
      return [h - y, w - x];
    case 8:
      return [y, w - x];
    default:
      return [x, y];
  }
}
const INVERSE = [0, 1, 2, 3, 4, 5, 8, 7, 6];

/** Forward warp: corrected-image point to uncorrected-image point, in the grid the lens is given in. */
export function warpPoint(
  lens: LensWarp,
  x: number,
  y: number,
): { x: number; y: number } {
  let px = x,
    py = y;
  const ori = lens.oriented;
  const swap = !!ori && ori.orientation >= 5 && ori.orientation <= 8;
  if (ori && ori.orientation >= 2 && ori.orientation <= 8) {
    // oriented image -> decode grid
    const ow = swap ? ori.height : ori.width;
    const oh = swap ? ori.width : ori.height;
    [px, py] = orientPt(INVERSE[ori.orientation], px, py, ow, oh);
  }
  const { kr, kt } = lensPlane(lens);
  const dx = (px - lens.cx) / lens.m;
  const dy = (py - lens.cy) / lens.m;
  const r2 = dx * dx + dy * dy;
  const f = kr[0] + r2 * (kr[1] + r2 * (kr[2] + r2 * kr[3]));
  let qx =
    lens.cx +
    lens.m * (f * dx + 2 * kt[0] * dx * dy + kt[1] * (r2 + 2 * dx * dx));
  let qy =
    lens.cy +
    lens.m * (f * dy + kt[0] * (r2 + 2 * dy * dy) + 2 * kt[1] * dx * dy);
  if (ori && ori.orientation >= 2 && ori.orientation <= 8)
    [qx, qy] = orientPt(ori.orientation, qx, qy, ori.width, ori.height);
  return { x: qx, y: qy };
}

/** Inverse of `warpPoint` (uncorrected point to corrected point) by Newton iteration with a numeric Jacobian. */
export function unwarpPoint(
  lens: LensWarp,
  x: number,
  y: number,
): { x: number; y: number } {
  let px = x,
    py = y;
  for (let it = 0; it < 30; it++) {
    const w = warpPoint(lens, px, py);
    const ex = w.x - x,
      ey = w.y - y;
    if (Math.abs(ex) + Math.abs(ey) < 1e-10) break;
    const h = 1e-3;
    const a = warpPoint(lens, px + h, py);
    const b = warpPoint(lens, px, py + h);
    const j00 = (a.x - w.x) / h,
      j10 = (a.y - w.y) / h,
      j01 = (b.x - w.x) / h,
      j11 = (b.y - w.y) / h;
    const det = j00 * j11 - j01 * j10;
    if (!det) break;
    px -= (j11 * ex - j01 * ey) / det;
    py -= (-j10 * ex + j00 * ey) / det;
  }
  return { x: px, y: py };
}

/** Parse the parameters of a WarpRectilinear opcode (big-endian): N, N x (kr0..kr3, kt0, kt1), cx, cy (normalised). */
export function parseWarpRectilinear(p: DataView): {
  planes: LensPlane[];
  cx: number;
  cy: number;
} {
  const n = p.byteLength >= 4 ? p.getUint32(0, false) : 0;
  if (!(n === 1 || n === 3) || p.byteLength < 4 + n * 48 + 16) return fail();
  const planes: LensPlane[] = [];
  for (let i = 0; i < n; i++) {
    const k = [0, 1, 2, 3, 4, 5].map((j) =>
      p.getFloat64(4 + i * 48 + j * 8, false),
    );
    if (!k.every(Number.isFinite)) return fail();
    planes.push({ kr: [k[0], k[1], k[2], k[3]], kt: [k[4], k[5]] });
  }
  const cx = p.getFloat64(4 + n * 48, false);
  const cy = p.getFloat64(12 + n * 48, false);
  if (!Number.isFinite(cx) || !Number.isFinite(cy)) return fail();
  return { planes, cx, cy };
}
function fail(): never {
  throw new Error('corrupt WarpRectilinear');
}

/**
 * The warp in the grid of a decode: the opcode works on the active area (aw x ah px, centre at normalised
 * (cx, cy)); the decode shows the crop starting at (cropX, cropY) of it, divided by `f`.
 */
export function lensForDecode(
  parsed: { planes: LensPlane[]; cx: number; cy: number },
  aw: number,
  ah: number,
  cropX: number,
  cropY: number,
  f: number,
): LensWarp {
  const cx = parsed.cx * aw;
  const cy = parsed.cy * ah;
  const m = Math.max(
    Math.hypot(cx, cy),
    Math.hypot(aw - cx, cy),
    Math.hypot(cx, ah - cy),
    Math.hypot(aw - cx, ah - cy),
  );
  return {
    kind: 'rectilinear',
    planes: parsed.planes,
    cx: (cx - cropX) / f,
    cy: (cy - cropY) / f,
    m: m / f,
  };
}

/** The same warp for the image after `applyOrientation` (a decode of width x height px). */
export function orientLens(
  lens: LensWarp,
  orientation: number,
  width: number,
  height: number,
): LensWarp {
  if (!(orientation >= 2 && orientation <= 8)) return lens;
  return { ...lens, oriented: { orientation, width, height } };
}
