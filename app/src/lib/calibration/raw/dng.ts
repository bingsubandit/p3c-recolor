// In-browser DNG reader for the calibration photo step (WS13a).
//
// Reads TIFF/DNG (both byte orders, IFDs and SubIFDs, tiles and strips) with uncompressed or
// lossless-JPEG (SOF3) data, in two layouts:
//   - LinearRaw (PhotometricInterpretation 34892, 3 samples per pixel): Apple ProRAW and other
//     demosaiced DNGs;
//   - Bayer CFA (32803, 2x2 pattern): reduced by 2x2 binning (R, mean of the two G, B per cell),
//     so no demosaic is needed. The calibration reads patch medians over many pixels, which the
//     half-resolution binned image serves as well as a demosaiced one.
// The image is box-downsampled WHILE decoding (tile by tile) to at most `maxDim` px on the long
// side, so a 48 MP file never exists as full-size floats.
//
// Colour: BlackLevel and WhiteLevel scale the samples to 0..1; AsShotNeutral gives the white
// balance; ColorMatrix1/2 (interpolated by the as-shot colour temperature, with CameraCalibration1/2
// and AnalogBalance when present) take camera RGB to XYZ, Bradford-adapted from the as-shot white to
// D65, then to LINEAR sRGB. Without a ColorMatrix only the white balance is applied.
//
// DELIBERATELY IGNORED (the point of RAW is linear light): BaselineExposure, BaselineExposureOffset,
// tone curves (ProfileToneCurve, ToneCurve), ProfileGainTableMap / Smart-HDR gain maps,
// ForwardMatrix, ProfileHueSatMap and NoiseProfile. Orientation is returned, not applied
// (raw/orient.ts, raw/file.ts). The result carries the list of tags used.
//
// GEOMETRY AND LENS CORRECTION (these are measurement, not look): the image is cropped to ActiveArea, then to
// DefaultCrop (origin relative to ActiveArea), so the principal point is the image centre and the zero padding
// some phones write at the sensor edge is gone. OpcodeList1/2/3 are read; FixVignetteRadial (3) and GainMap (9)
// are applied per sample (DNG 1.6, chapter 7): list 1 coordinates are those of the full raw image, lists 2 and 3
// are relative to the ActiveArea origin and normalised to the ActiveArea size. Phone DNGs carry the lens
// vignetting only in this opcode (about 4x light falloff at the corners, 1.66x at r = 0.5); skipping it was a
// bug (docs/bambu-studio-notes.md, "Our own mistakes"). WarpRectilinear (1, OpcodeList3) is not resampled: its
// coefficients are returned in `lens`, in the pixel grid of the decode, for the camera model (raw/lens.ts).
// Any other opcode with the "required" flag (bit 0 clear) is not applied and puts a warning in `warnings`.
import { DngError } from './errors';
import { decodeLosslessJpeg } from './losslessJpeg';
import { lensForDecode, parseWarpRectilinear, type LensWarp } from './lens';
import { Tiff, type Ifd } from './tiff';
import { linearToSrgb } from '../../color';
import type { ImageLike } from '../measure';

export { DngError, DNG_USER_MESSAGE, type DngErrorCode } from './errors';

export interface DngResult {
  /** `data` is the sRGB-encoded 8-bit display copy; `dataF32` the linear sRGB RGBA floats (0..1, alpha 1) */
  image: ImageLike & { linear: true; dataF32: Float32Array };
  linear: true;
  /** AsShotNeutral (camera RGB of a neutral patch), [1,1,1] when absent */
  whiteBalance: [number, number, number];
  layout: 'linear' | 'bayer';
  /** TIFF Orientation (1-8, 1 when absent): `image` is as the sensor wrote it; see `applyOrientation` */
  orientation: number;
  /** size of the full sensor image before downsampling */
  sourceSize: { width: number; height: number };
  /** DNG tags that fed the numbers */
  tagsUsed: string[];
  /** colour and tone tags present but deliberately not applied */
  tagsIgnored: string[];
  /** the rectangle of the sensor image that `image` shows (ActiveArea, then DefaultCrop), in raw px */
  crop: { x: number; y: number; width: number; height: number };
  /** WarpRectilinear lens distortion in the pixel grid of `image` (as decoded, before orientation); absent without the opcode */
  lens?: LensWarp;
  /** camera RGB (before white balance) to linear sRGB, row-major 3 x 3 */
  colourMatrix: number[];
  /** with `keepBelow`: `by[i]` is the value `image.dataF32[at[i]]` held before the cut at zero */
  below?: { at: Uint32Array; by: Float32Array };
  /** opcodes applied, e.g. 'OpcodeList3:FixVignetteRadial' */
  opcodesApplied: string[];
  /** problems the user must see: a required opcode this decoder cannot apply (the light would be uneven) */
  warnings: string[];
}
export interface DngOptions {
  /** longest side of the output in px (default 2400) */
  maxDim?: number;
  /** also return the values below zero that the cut at zero removes (`DngResult.below`) */
  keepBelow?: boolean;
}

const T = {
  newSubfile: 254,
  width: 256,
  height: 257,
  bits: 258,
  compression: 259,
  photometric: 262,
  stripOffsets: 273,
  spp: 277,
  rowsPerStrip: 278,
  stripCounts: 279,
  planar: 284,
  tileW: 322,
  tileH: 323,
  tileOffsets: 324,
  tileCounts: 325,
  sampleFormat: 339,
  cfaDim: 33421,
  cfaPattern: 33422,
  blackDim: 50713,
  blackLevel: 50714,
  whiteLevel: 50717,
  colorMatrix1: 50721,
  colorMatrix2: 50722,
  camCal1: 50723,
  camCal2: 50724,
  analogBalance: 50727,
  asShotNeutral: 50728,
  asShotWhiteXY: 50729,
  linTable: 50712,
  illum1: 50778,
  illum2: 50779,
} as const;
const IGNORABLE: Record<string, number> = {
  BaselineExposure: 50730,
  BaselineExposureOffset: 51109,
  ProfileToneCurve: 50940,
  ProfileGainTableMap: 52525,
  ProfileGainTableMap2: 52544,
  ForwardMatrix1: 50964,
  ForwardMatrix2: 50965,
  ProfileHueSatMapData1: 50938,
};
const ACTIVE_AREA = 50829;
const CROP_ORIGIN = 50719;
const CROP_SIZE = 50720;
const OPCODE_LISTS = [51008, 51009, 51022] as const;

type M3 = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
];
const mul = (a: M3, b: M3): M3 => {
  const r = new Array(9).fill(0) as M3;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++)
      for (let k = 0; k < 3; k++) r[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return r;
};
const apply = (m: M3, v: number[]): [number, number, number] => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
function inv(m: M3): M3 {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h,
    B = f * g - d * i,
    C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!det || !isFinite(det)) throw new DngError('corrupt', 'singular matrix');
  return [
    A / det,
    (c * h - b * i) / det,
    (b * f - c * e) / det,
    B / det,
    (a * i - c * g) / det,
    (c * d - a * f) / det,
    C / det,
    (b * g - a * h) / det,
    (a * e - b * d) / det,
  ];
}

const XYZ_TO_SRGB: M3 = [
  3.2404542, -1.5371385, -0.4985314, -0.969266, 1.8760108, 0.041556, 0.0556434,
  -0.2040259, 1.0572252,
];
const D65: [number, number, number] = [0.95047, 1, 1.08883];
const BRADFORD: M3 = [
  0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296,
];
function adaptation(src: number[], dst: number[]): M3 {
  const s = apply(BRADFORD, src);
  const d = apply(BRADFORD, dst);
  const scale: M3 = [d[0] / s[0], 0, 0, 0, d[1] / s[1], 0, 0, 0, d[2] / s[2]];
  return mul(inv(BRADFORD), mul(scale, BRADFORD));
}

/** EXIF LightSource code to correlated colour temperature (K) */
const ILLUMINANT_K: Record<number, number> = {
  1: 5500,
  2: 4200,
  3: 2850,
  4: 5500,
  9: 5500,
  10: 6500,
  11: 7500,
  12: 6400,
  13: 5000,
  14: 4200,
  15: 3500,
  17: 2856,
  18: 4874,
  19: 6774,
  20: 5500,
  21: 6504,
  22: 7500,
  23: 5003,
  24: 3200,
};
const kelvin = (code: number) => ILLUMINANT_K[code] ?? 6504;

function xyToCct(x: number, y: number): number {
  const n = (x - 0.332) / (0.1858 - y);
  return 449 * n ** 3 + 3525 * n ** 2 + 6823.3 * n + 5520.33;
}

/** Camera RGB (raw, before white balance) to linear sRGB, plus the tags that went into it. */
function colourMatrix(
  meta: (tag: number) => number[],
  neutral: [number, number, number],
  used: Set<string>,
  whiteXY: number[],
): { mat: M3; neutral: [number, number, number] } {
  const cm1 = meta(T.colorMatrix1);
  const cm2 = meta(T.colorMatrix2);
  const diag = (v: number[]): M3 => [v[0], 0, 0, 0, v[1], 0, 0, 0, v[2]];
  if (cm1.length !== 9 && cm2.length !== 9) {
    // no colour matrix: white balance only, camera RGB taken as sRGB primaries
    const g = neutral[1];
    return { mat: diag(neutral.map((n) => g / n)), neutral };
  }
  const m1 = (cm1.length === 9 ? cm1 : cm2) as M3;
  const m2 = (cm2.length === 9 ? cm2 : cm1) as M3;
  used.add('ColorMatrix1');
  if (cm2.length === 9) used.add('ColorMatrix2');
  const cc1 = meta(T.camCal1);
  const cc2 = meta(T.camCal2);
  const ab = meta(T.analogBalance);
  const abM: M3 = ab.length === 3 ? diag(ab) : [1, 0, 0, 0, 1, 0, 0, 0, 1];
  if (ab.length === 3) used.add('AnalogBalance');
  if (cc1.length === 9) used.add('CameraCalibration1');
  if (cc2.length === 9) used.add('CameraCalibration2');
  // the illuminants live next to the matrices: in the raw IFD or IFD0, like every other DNG tag
  let t1 = kelvin(meta(T.illum1)[0] ?? 21);
  let t2 = kelvin(meta(T.illum2)[0] ?? 21);
  let a = m1,
    b = m2,
    ca = cc1.length === 9 ? (cc1 as M3) : undefined,
    cb = cc2.length === 9 ? (cc2 as M3) : undefined;
  if (t1 > t2) {
    [t1, t2] = [t2, t1];
    [a, b] = [b, a];
    [ca, cb] = [cb, ca];
  }
  const blend = (w: number, x: M3, y: M3): M3 =>
    x.map((v, i) => w * v + (1 - w) * y[i]) as M3;
  const forT = (T: number): M3 => {
    const w =
      t1 === t2
        ? 1
        : Math.min(1, Math.max(0, (1 / T - 1 / t2) / (1 / t1 - 1 / t2)));
    const cm = blend(w, a, b);
    const cc =
      ca && cb ? blend(w, ca, cb) : (ca ?? cb ?? [1, 0, 0, 0, 1, 0, 0, 0, 1]);
    return mul(abM, mul(cc as M3, cm));
  };
  if (whiteXY.length === 2) {
    // AsShotWhiteXY instead of AsShotNeutral (Pixel 8 Pro): the camera neutral follows from the matrix at that temperature
    const [x, y] = whiteXY;
    const nc = apply(forT(xyToCct(x, y)), [x / y, 1, (1 - x - y) / y]);
    neutral = [nc[0] / nc[1], 1, nc[2] / nc[1]];
    used.add('AsShotWhiteXY');
  }
  // iterate the as-shot white: camera neutral -> XYZ -> xy -> temperature -> matrix
  let T_ = t2;
  let xyz2cam = forT(T_);
  for (let k = 0; k < 12; k++) {
    xyz2cam = forT(T_);
    const w = apply(inv(xyz2cam), neutral);
    const s = w[0] + w[1] + w[2];
    if (!(s > 0)) break;
    const nT = xyToCct(w[0] / s, w[1] / s);
    if (!isFinite(nT) || Math.abs(nT - T_) < 1) break;
    T_ = Math.min(Math.max(nT, t1 * 0.8), t2 * 1.2);
  }
  const cam2xyz = inv(xyz2cam);
  const white = apply(cam2xyz, neutral);
  const wn = white.map((v) => v / white[1]);
  return {
    mat: mul(XYZ_TO_SRGB, mul(adaptation(wn, D65), cam2xyz)),
    neutral,
  };
}

// ---------------------------------------------------------------- opcode lists (DNG 1.6, chapter 7)

/** per-sample multiplicative correction at active-area pixel (x, y), plane c; 1 outside its area */
type GainFn = (x: number, y: number, c: number) => number;
interface Opcode {
  id: number;
  flags: number;
  params: DataView;
}
const OPCODE_NAMES: Record<number, string> = {
  1: 'WarpRectilinear',
  2: 'WarpFisheye',
  3: 'FixVignetteRadial',
  4: 'FixBadPixelsConstant',
  5: 'FixBadPixelsList',
  6: 'TrimBounds',
  7: 'MapTable',
  8: 'MapPolynomial',
  9: 'GainMap',
  10: 'DeltaPerRow',
  11: 'DeltaPerColumn',
  12: 'ScalePerRow',
  13: 'ScalePerColumn',
};

/** Opcode lists are big-endian whatever the TIFF byte order: count, then id, version, flags, byte count, params. */
function parseOpcodes(bytes: number[]): Opcode[] {
  if (bytes.length < 4) return [];
  const u8 = Uint8Array.from(bytes);
  const dv = new DataView(u8.buffer);
  const n = dv.getUint32(0, false);
  const out: Opcode[] = [];
  let o = 4;
  for (let i = 0; i < n; i++) {
    if (o + 16 > u8.length) throw new DngError('corrupt', 'opcode list');
    const len = dv.getUint32(o + 12, false);
    if (o + 16 + len > u8.length) throw new DngError('corrupt', 'opcode list');
    out.push({
      id: dv.getUint32(o, false),
      flags: dv.getUint32(o + 8, false),
      params: new DataView(u8.buffer, o + 16, len),
    });
    o += 16 + len;
  }
  return out;
}

/** FixVignetteRadial: g = 1 + k0 r^2 + k1 r^4 + ... + k4 r^10, r = distance from the centre over the distance from the centre to the farthest corner. */
function vignetteGain(p: DataView, w: number, h: number): GainFn {
  if (p.byteLength < 56) throw new DngError('corrupt', 'FixVignetteRadial');
  const k = [0, 1, 2, 3, 4].map((i) => p.getFloat64(i * 8, false));
  const cx = p.getFloat64(40, false) * w;
  const cy = p.getFloat64(48, false) * h;
  const dx = Math.max(cx, w - cx);
  const dy = Math.max(cy, h - cy);
  const m2 = dx * dx + dy * dy;
  return (x, y) => {
    const ex = x + 0.5 - cx;
    const ey = y + 0.5 - cy;
    const r2 = (ex * ex + ey * ey) / m2;
    // Horner in r2
    return (
      1 + r2 * (k[0] + r2 * (k[1] + r2 * (k[2] + r2 * (k[3] + r2 * k[4]))))
    );
  };
}

/** GainMap: a coarse gain grid, bilinear, clamped outside, over an area with row and column pitch (one Bayer site). */
function gainMapGain(p: DataView, w: number, h: number): GainFn {
  if (p.byteLength < 76) throw new DngError('corrupt', 'GainMap');
  const u = (i: number) => p.getUint32(i, false);
  const top = u(0),
    left = u(4),
    bottom = u(8),
    right = u(12);
  const plane = u(16),
    planes = u(20),
    rp = Math.max(1, u(24)),
    cp = Math.max(1, u(28));
  const pv = u(32),
    ph = u(36);
  const sv = p.getFloat64(40, false),
    sh = p.getFloat64(48, false);
  const ov = p.getFloat64(56, false),
    oh = p.getFloat64(64, false);
  const mp = u(72);
  if (!pv || !ph || !mp || p.byteLength < 76 + pv * ph * mp * 4)
    throw new DngError('corrupt', 'GainMap');
  const map = new Float32Array(pv * ph * mp);
  for (let i = 0; i < map.length; i++) map[i] = p.getFloat32(76 + i * 4, false);
  const at = (r: number, c: number, q: number) => map[(r * ph + c) * mp + q];
  return (x, y, c) => {
    if (
      y < top ||
      y >= bottom ||
      x < left ||
      x >= right ||
      (y - top) % rp ||
      (x - left) % cp ||
      c < plane ||
      c >= plane + planes
    )
      return 1;
    const q = mp === 1 ? 0 : Math.min(mp - 1, c - plane);
    // position in map units; pixel index / (size - 1) so the first and last pixel sit on the image edges
    let fy = pv > 1 ? ((h > 1 ? y / (h - 1) : 0) - ov) / sv : 0;
    let fx = ph > 1 ? ((w > 1 ? x / (w - 1) : 0) - oh) / sh : 0;
    fy = Math.min(pv - 1, Math.max(0, fy));
    fx = Math.min(ph - 1, Math.max(0, fx));
    const r0 = Math.min(pv - 1, Math.floor(fy));
    const c0 = Math.min(ph - 1, Math.floor(fx));
    const r1 = Math.min(pv - 1, r0 + 1);
    const c1 = Math.min(ph - 1, c0 + 1);
    const ty = fy - r0;
    const tx = fx - c0;
    return (
      (1 - ty) * ((1 - tx) * at(r0, c0, q) + tx * at(r0, c1, q)) +
      ty * ((1 - tx) * at(r1, c0, q) + tx * at(r1, c1, q))
    );
  };
}

/** Pick the full-resolution raw IFD (ProRAW and most phones keep a JPEG preview in IFD0). */
function findRaw(t: Tiff): Ifd {
  let best: Ifd | undefined;
  let bestPx = 0;
  for (const ifd of t.ifds) {
    const ph = t.first(ifd, T.photometric, -1);
    if (ph !== 32803 && ph !== 34892) continue;
    if (t.first(ifd, T.newSubfile, 0) & 1) continue;
    const px = t.first(ifd, T.width, 0) * t.first(ifd, T.height, 0);
    if (px > bestPx) {
      best = ifd;
      bestPx = px;
    }
  }
  if (!best)
    throw new DngError(
      'unsupported-format',
      'no CFA or LinearRaw image in the file',
    );
  return best;
}

export function decodeDng(buf: ArrayBuffer, opts: DngOptions = {}): DngResult {
  const maxDim = opts.maxDim ?? 2400;
  const t = new Tiff(buf);
  const raw = findRaw(t);
  const ifd0 = t.ifds[0];
  const meta = (tag: number) => {
    const v = t.numbers(raw, tag);
    return v.length ? v : t.numbers(ifd0, tag);
  };
  const used = new Set<string>(['PhotometricInterpretation', 'Compression']);

  const W = t.first(raw, T.width, 0);
  const H = t.first(raw, T.height, 0);
  const spp = t.first(raw, T.spp, 1);
  const photometric = t.first(raw, T.photometric, 0);
  const comp = t.first(raw, T.compression, 1);
  if (!W || !H) throw new DngError('corrupt', 'zero image size');
  if (t.first(raw, T.planar, 1) !== 1)
    throw new DngError('unsupported-format', 'planar layout');
  if (comp !== 1 && comp !== 7)
    throw new DngError('unsupported-compression', `Compression ${comp}`);
  const layout = photometric === 34892 ? 'linear' : 'bayer';
  if (layout === 'linear' && spp !== 3)
    throw new DngError('unsupported-format', `LinearRaw with ${spp} samples`);
  if (layout === 'bayer' && spp !== 1)
    throw new DngError('unsupported-format', `CFA with ${spp} samples`);
  if (t.first(raw, T.sampleFormat, 1) !== 1)
    throw new DngError('unsupported-format', 'float samples');
  const bitsPer = t.first(raw, T.bits, 16);

  // CFA pattern as colour indices 0 R, 1 G, 2 B
  let cfa = [0, 1, 1, 2];
  if (layout === 'bayer') {
    const dim = t.numbers(raw, T.cfaDim);
    const pat = t.numbers(raw, T.cfaPattern);
    if (dim.length !== 2 || dim[0] !== 2 || dim[1] !== 2 || pat.length !== 4)
      throw new DngError('unsupported-format', 'CFA pattern is not 2x2');
    if (pat.some((c) => c > 2))
      throw new DngError('unsupported-format', 'CFA with extra colours');
    cfa = pat;
    used.add('CFARepeatPatternDim').add('CFAPattern');
  }

  // black and white level
  const bdim = meta(T.blackDim);
  const bRows = bdim.length === 2 ? bdim[0] : 1;
  const bCols = bdim.length === 2 ? bdim[1] : 1;
  let blk = meta(T.blackLevel);
  if (blk.length) used.add('BlackLevel');
  if (blk.length !== bRows * bCols * spp)
    blk = new Array(bRows * bCols * spp).fill(blk[0] ?? 0);
  let wl = meta(T.whiteLevel);
  if (wl.length) used.add('WhiteLevel');
  const dfltWhite = bitsPer >= 16 ? 65535 : 2 ** bitsPer - 1;
  if (wl.length !== spp) wl = new Array(spp).fill(wl[0] ?? dfltWhite);

  const nb = meta(T.asShotNeutral);
  const haveNeutral = nb.length === 3 && nb.every((v) => v > 0);
  const neutral0: [number, number, number] = haveNeutral
    ? [nb[0], nb[1], nb[2]]
    : [1, 1, 1];
  if (nb.length === 3) used.add('AsShotNeutral');
  const xy = meta(T.asShotWhiteXY);
  const { mat, neutral } = colourMatrix(
    meta,
    neutral0,
    used,
    haveNeutral || xy.length !== 2 || !(xy[1] > 0) ? [] : xy,
  );

  // LinearizationTable (Apple ProRAW stores 12-bit codes that this table maps to linear 16-bit)
  const lin = meta(T.linTable);
  if (lin.length) used.add('LinearizationTable');

  // ActiveArea (top, left, bottom, right), then DefaultCrop (origin and size relative to ActiveArea, x then y)
  const aa = meta(ACTIVE_AREA);
  let aTop = 0,
    aLeft = 0,
    aBottom = H,
    aRight = W;
  if (aa.length === 4) {
    const t_ = Math.max(0, Math.min(H - 1, Math.round(aa[0])));
    const l_ = Math.max(0, Math.min(W - 1, Math.round(aa[1])));
    const b_ = Math.max(t_ + 1, Math.min(H, Math.round(aa[2])));
    const r_ = Math.max(l_ + 1, Math.min(W, Math.round(aa[3])));
    [aTop, aLeft, aBottom, aRight] = [t_, l_, b_, r_];
    used.add('ActiveArea');
  }
  const AW = aRight - aLeft;
  const AH = aBottom - aTop;
  const dco = meta(CROP_ORIGIN);
  const dcs = meta(CROP_SIZE);
  let cropX = 0,
    cropY = 0,
    cropW = AW,
    cropH = AH;
  if (dco.length === 2 && dcs.length === 2 && dcs[0] > 0 && dcs[1] > 0) {
    // a Bayer image is binned 2x2, so its crop starts on a CFA cell
    const q = layout === 'bayer' ? 2 : 1;
    cropX = Math.max(0, Math.min(AW - 1, Math.floor(dco[0] / q) * q));
    cropY = Math.max(0, Math.min(AH - 1, Math.floor(dco[1] / q) * q));
    cropW = Math.max(1, Math.min(AW - cropX, Math.round(dcs[0])));
    cropH = Math.max(1, Math.min(AH - cropY, Math.round(dcs[1])));
    used.add('DefaultCropOrigin').add('DefaultCropSize');
  }

  // opcode lists: list 1 in full-raw coordinates, lists 2 and 3 relative to ActiveArea
  const gains: GainFn[][] = [[], [], []];
  const opcodesApplied: string[] = [];
  const warnings: string[] = [];
  let warpParsed: ReturnType<typeof parseWarpRectilinear> | undefined;
  OPCODE_LISTS.forEach((tag, li) => {
    const bytes = meta(tag);
    if (!bytes.length) return;
    used.add(`OpcodeList${li + 1}`);
    const w = li === 0 ? W : AW;
    const h = li === 0 ? H : AH;
    const list = `OpcodeList${li + 1}`;
    for (const op of parseOpcodes(bytes)) {
      const name = OPCODE_NAMES[op.id] ?? `opcode ${op.id}`;
      if (op.id === 1 && li === 2 && !warpParsed) {
        try {
          warpParsed = parseWarpRectilinear(op.params);
          opcodesApplied.push(`${list}:${name}`);
          continue;
        } catch {
          throw new DngError('corrupt', 'WarpRectilinear');
        }
      }
      const supported =
        (op.id === 3 || op.id === 9) && !(li === 0 && lin.length > 0);
      if (!supported) {
        if (!(op.flags & 1))
          warnings.push(
            `This DNG carries a required correction (${name} in ${list}) that this page cannot apply, so brightness may be uneven across the photo. Measure with normal photos or shoot with a different camera app.`,
          );
        continue;
      }
      gains[li].push(
        op.id === 3
          ? vignetteGain(op.params, w, h)
          : gainMapGain(op.params, w, h),
      );
      opcodesApplied.push(`${list}:${name}`);
    }
  });
  const g1 = gains[0];
  const g23 = [...gains[1], ...gains[2]];

  // geometry: tiles or strips
  const tiled = t.has(raw, T.tileW);
  const tw = tiled ? t.first(raw, T.tileW, W) : W;
  const th = tiled
    ? t.first(raw, T.tileH, H)
    : Math.min(H, t.first(raw, T.rowsPerStrip, H));
  const offs = t.numbers(raw, tiled ? T.tileOffsets : T.stripOffsets);
  const cnts = t.numbers(raw, tiled ? T.tileCounts : T.stripCounts);
  const across = Math.ceil(W / tw);
  const down = Math.ceil(H / th);
  if (offs.length < across * down || cnts.length < offs.length)
    throw new DngError('corrupt', 'tile or strip table too short');

  // output size
  const long = Math.max(cropW, cropH);
  const f =
    layout === 'bayer'
      ? 2 * Math.max(1, Math.ceil(long / 2 / maxDim))
      : Math.max(1, Math.ceil(long / maxDim));
  const ow = Math.ceil(cropW / f);
  const oh = Math.ceil(cropH / f);
  const lens = warpParsed
    ? lensForDecode(warpParsed, AW, AH, cropX, cropY, f)
    : undefined;
  const sum = new Float32Array(ow * oh * 3);
  const cnt = new Float32Array(ow * oh * 3);
  const bytes = new Uint8Array(buf);

  for (let ci = 0; ci < across * down; ci++) {
    const x0 = (ci % across) * tw;
    const y0 = Math.floor(ci / across) * th;
    const o = offs[ci];
    const n = cnts[ci];
    if (o + n > bytes.length)
      throw new DngError('corrupt', 'chunk past end of file');
    const chunkH = tiled ? th : Math.min(th, H - y0);
    let samples: Uint16Array;
    if (comp === 7) {
      const j = decodeLosslessJpeg(bytes.subarray(o, o + n));
      const expect = tw * chunkH * spp;
      if (j.width * j.height * j.components !== expect)
        throw new DngError('corrupt', 'JPEG size does not match the tile');
      if (j.components === spp && j.width === tw && j.height === chunkH)
        samples = j.data;
      else if (j.components * j.width === tw * spp && j.height === chunkH)
        samples = j.data; // component-interleaved pairs along the row (2-component CFA)
      else throw new DngError('unsupported-format', 'JPEG component layout');
    } else {
      if (bitsPer !== 8 && bitsPer !== 16)
        throw new DngError('unsupported-format', `${bitsPer}-bit uncompressed`);
      const need = tw * chunkH * spp * (bitsPer / 8);
      if (n < need) throw new DngError('corrupt', 'short uncompressed chunk');
      samples = new Uint16Array(tw * chunkH * spp);
      const dv = new DataView(buf, o, n);
      for (let i = 0; i < samples.length; i++)
        samples[i] =
          bitsPer === 8 ? dv.getUint8(i) : dv.getUint16(i * 2, t.little);
    }
    if (lin.length) {
      const top = lin.length - 1;
      for (let i = 0; i < samples.length; i++)
        samples[i] = lin[samples[i] > top ? top : samples[i]];
    }
    const yEnd = Math.min(chunkH, H - y0);
    const xEnd = Math.min(tw, W - x0);
    // this chunk's part of the crop, in active-area coordinates
    const ya = Math.max(0, aTop + cropY - y0);
    const yb = Math.min(yEnd, aTop + cropY + cropH - y0);
    const xa = Math.max(0, aLeft + cropX - x0);
    const xb = Math.min(xEnd, aLeft + cropX + cropW - x0);
    for (let y = ya; y < yb; y++) {
      const gy = y0 + y;
      const ay = gy - aTop;
      const oy = ((ay - cropY) / f) | 0;
      for (let x = xa; x < xb; x++) {
        const gx = x0 + x;
        const ax = gx - aLeft;
        const ox = ((ax - cropX) / f) | 0;
        const dst = (oy * ow + ox) * 3;
        if (layout === 'linear') {
          for (let c = 0; c < 3; c++) {
            const b = blk[((gy % bRows) * bCols + (gx % bCols)) * 3 + c];
            let v = samples[(y * tw + x) * 3 + c];
            for (const g of g1) v *= g(gx, gy, c);
            let n = (v - b) / (wl[c] - b);
            for (const g of g23) n *= g(ax, ay, c);
            sum[dst + c] += n;
            cnt[dst + c] += 1;
          }
        } else {
          const b = blk[(gy % bRows) * bCols + (gx % bCols)];
          const c = cfa[(ay & 1) * 2 + (ax & 1)];
          let v = samples[y * tw + x];
          for (const g of g1) v *= g(gx, gy, 0);
          let n = (v - b) / (wl[0] - b);
          for (const g of g23) n *= g(ax, ay, 0);
          sum[dst + c] += n;
          cnt[dst + c] += 1;
        }
      }
    }
  }

  // camera RGB -> linear sRGB
  const dataF32 = new Float32Array(ow * oh * 4);
  const data = new Uint8ClampedArray(ow * oh * 4);
  const cam = [0, 0, 0];
  const at: number[] = [],
    by: number[] = [];
  for (let p = 0; p < ow * oh; p++) {
    for (let c = 0; c < 3; c++)
      cam[c] = cnt[p * 3 + c] ? sum[p * 3 + c] / cnt[p * 3 + c] : 0;
    const rgb = apply(mat, cam);
    for (let c = 0; c < 3; c++) {
      const v = Math.max(0, rgb[c]);
      if (opts.keepBelow && rgb[c] < 0) {
        at.push(p * 4 + c);
        by.push(rgb[c]);
      }
      dataF32[p * 4 + c] = v;
      data[p * 4 + c] = Math.round(255 * linearToSrgb(Math.min(1, v)));
    }
    dataF32[p * 4 + 3] = 1;
    data[p * 4 + 3] = 255;
  }

  const ori = meta(274)[0] >= 1 && meta(274)[0] <= 8 ? meta(274)[0] : 1;
  if (meta(274).length) used.add('Orientation');
  const ignored = Object.entries(IGNORABLE)
    .filter(([, tag]) => t.has(raw, tag) || t.has(ifd0, tag))
    .map(([name]) => name);
  return {
    image: { width: ow, height: oh, data, dataF32, linear: true },
    linear: true,
    whiteBalance: neutral,
    layout,
    orientation: ori,
    sourceSize: { width: W, height: H },
    tagsUsed: [...used].sort(),
    tagsIgnored: ignored,
    crop: {
      x: aLeft + cropX,
      y: aTop + cropY,
      width: cropW,
      height: cropH,
    },
    opcodesApplied,
    warnings,
    ...(lens ? { lens } : {}),
    colourMatrix: [...mat],
    ...(opts.keepBelow
      ? { below: { at: Uint32Array.from(at), by: Float32Array.from(by) } }
      : {}),
  };
}
