// Metric functions of the one-step palette evaluation (project/research/onestep-palette-2026-12.md).
// Pure functions, checked on hand-computed cases in metrics.test.ts.
import { deltaE00, linToXyz, type Lab, type RGB } from '../color';

/** Weighted mean of values. */
export function weightedMean(
  v: ArrayLike<number>,
  w: ArrayLike<number>,
): number {
  let s = 0,
    t = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i] * w[i];
    t += w[i];
  }
  return t > 0 ? s / t : 0;
}

/** Weighted quantile q in [0,1]: the smallest value whose cumulative weight reaches q of the total. */
export function weightedQuantile(
  v: ArrayLike<number>,
  w: ArrayLike<number>,
  q: number,
): number {
  const idx = Array.from({ length: v.length }, (_, i) => i).sort(
    (a, b) => v[a] - v[b],
  );
  let total = 0;
  for (let i = 0; i < v.length; i++) total += w[i];
  let cum = 0;
  for (const i of idx) {
    cum += w[i];
    if (cum >= q * total - 1e-12 * total) return v[i];
  }
  return idx.length ? v[idx[idx.length - 1]] : 0;
}

/** CIEDE2000 hue difference ΔH'00 = 2 sqrt(C1' C2') sin(Δh'/2) (Sharma, Wu and Dalal 2005), signed. */
export function deltaHPrime00(l1: Lab, l2: Lab): number {
  const [, a1, b1] = l1,
    [, a2, b2] = l2;
  const C1 = Math.hypot(a1, b1),
    C2 = Math.hypot(a2, b2);
  const Cb7 = Math.pow((C1 + C2) / 2, 7);
  const G = 0.5 * (1 - Math.sqrt(Cb7 / (Cb7 + Math.pow(25, 7))));
  const x1 = (1 + G) * a1,
    x2 = (1 + G) * a2;
  const C1p = Math.hypot(x1, b1),
    C2p = Math.hypot(x2, b2);
  if (C1p * C2p === 0) return 0;
  let dh = ((Math.atan2(b2, x2) - Math.atan2(b1, x1)) * 180) / Math.PI;
  if (dh > 180) dh -= 360;
  else if (dh < -180) dh += 360;
  return 2 * Math.sqrt(C1p * C2p) * Math.sin((dh * Math.PI) / 360);
}

/** Smallest absolute difference of two angles in degrees (0..180). */
export function hueDiffDeg(a: number, b: number): number {
  const d = Math.abs(((a - b) % 360) + 360) % 360;
  return d > 180 ? 360 - d : d;
}

// ---- CAM16 (CIE 248 sRGB reference conditions) ------------------------------------------------------
// D65 white with Y_w = 100, adapting luminance L_A = 64/pi/5 cd/m2, background Y_b = 20, average surround.
const M16 = [
  [0.401288, 0.650173, -0.051461],
  [-0.250268, 1.204414, 0.045854],
  [-0.002079, 0.048952, 0.953127],
];
const XYZ_W: RGB = [95.047, 100, 108.883];
const LA = 64 / Math.PI / 5;
const YB = 20;
const SURROUND_C = 0.69,
  NC = 1,
  F = 1;
const mul = (m: number[][], v: RGB): RGB => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];
const CAM = (() => {
  const D = Math.min(
    1,
    Math.max(0, F * (1 - (1 / 3.6) * Math.exp((-LA - 42) / 92))),
  );
  const rgbW = mul(M16, XYZ_W);
  const Dc = rgbW.map((x) => (D * XYZ_W[1]) / x + 1 - D);
  const k = 1 / (5 * LA + 1);
  const FL =
    0.2 * Math.pow(k, 4) * 5 * LA +
    0.1 * Math.pow(1 - Math.pow(k, 4), 2) * Math.cbrt(5 * LA);
  const n = YB / XYZ_W[1];
  const Nbb = 0.725 * Math.pow(n, -0.2);
  const z = 1.48 + Math.sqrt(n);
  const adapt = (x: number) => {
    const p = Math.pow((FL * Math.abs(x)) / 100, 0.42);
    return (Math.sign(x) * 400 * p) / (27.13 + p) + 0.1;
  };
  const aw = rgbW.map((x, i) => adapt(Dc[i] * x));
  const Aw = (2 * aw[0] + aw[1] + aw[2] / 20 - 0.305) * Nbb;
  return { Dc, FL, Nbb, z, n, adapt, Aw };
})();

export interface Cam16 {
  /** hue angle in degrees, 0..360 */
  h: number;
  /** lightness J */
  J: number;
  /** colourfulness M */
  M: number;
}
/** CAM16 lightness, colourfulness and hue of a linear sRGB colour (Y = 1 is the reference white). */
export function cam16(lin: RGB): Cam16 {
  return cam16FromXyz(linToXyz(lin).map((x) => x * 100) as RGB);
}
/** CAM16 of a CIE XYZ colour on the Y = 100 scale (not clipped to any gamut). */
export function cam16FromXyz(xyz: RGB): Cam16 {
  const rgb = mul(M16, xyz);
  const [R, G, B] = rgb.map((x, i) => CAM.adapt(CAM.Dc[i] * x));
  const a = R - (12 * G) / 11 + B / 11;
  const b = (R + G - 2 * B) / 9;
  let h = (Math.atan2(b, a) * 180) / Math.PI;
  if (h < 0) h += 360;
  const A = (2 * R + G + B / 20 - 0.305) * CAM.Nbb;
  const J = 100 * Math.pow(Math.max(0, A) / CAM.Aw, SURROUND_C * CAM.z);
  const et = 0.25 * (Math.cos((h * Math.PI) / 180 + 2) + 3.8);
  const t =
    ((50000 / 13) * NC * CAM.Nbb * et * Math.hypot(a, b)) /
    (R + G + (21 / 20) * B);
  const C =
    Math.pow(Math.max(0, t), 0.9) *
    Math.sqrt(J / 100) *
    Math.pow(1.64 - Math.pow(0.29, CAM.n), 0.73);
  return { h, J, M: C * Math.pow(CAM.FL, 0.25) };
}

const M16_INV: number[][] = (() => {
  const [[a, b, c], [d, e, f], [g, h, i]] = M16;
  const det = a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g);
  return [
    [(e * i - f * h) / det, (c * h - b * i) / det, (b * f - c * e) / det],
    [(f * g - d * i) / det, (a * i - c * g) / det, (c * d - a * f) / det],
    [(d * h - e * g) / det, (b * g - a * h) / det, (a * e - b * d) / det],
  ];
})();
/**
 * Inverse of cam16FromXyz: CIE XYZ (Y = 100 scale) of the colour with CAM16 lightness J, colourfulness M and
 * hue h (degrees). The standard CAM16 inverse model (Li et al. 2017, Color Res. Appl. 42, 703), with the
 * same viewing conditions as the forward model above.
 */
export function xyzFromCam16(J: number, M: number, h: number): RGB {
  const hr = (h * Math.PI) / 180;
  const A = CAM.Aw * Math.pow(Math.max(0, J) / 100, 1 / (SURROUND_C * CAM.z));
  const p2 = A / CAM.Nbb + 0.305;
  const C = M / Math.pow(CAM.FL, 0.25);
  const t = Math.pow(
    C /
      (Math.sqrt(Math.max(0, J) / 100) *
        Math.pow(1.64 - Math.pow(0.29, CAM.n), 0.73)),
    1 / 0.9,
  );
  let a = 0,
    b = 0;
  if (t > 0 && Number.isFinite(t)) {
    const et = 0.25 * (Math.cos(hr + 2) + 3.8);
    const p1 = ((50000 / 13) * NC * CAM.Nbb * et) / t;
    const sh = Math.sin(hr),
      ch = Math.cos(hr);
    const p3 = 21 / 20;
    if (Math.abs(sh) >= Math.abs(ch)) {
      const p4 = p1 / sh;
      b =
        (p2 * (2 + p3) * (460 / 1403)) /
        (p4 +
          (2 + p3) * (220 / 1403) * (ch / sh) -
          27 / 1403 +
          p3 * (6300 / 1403));
      a = b * (ch / sh);
    } else {
      const p5 = p1 / ch;
      a =
        (p2 * (2 + p3) * (460 / 1403)) /
        (p5 +
          (2 + p3) * (220 / 1403) -
          (27 / 1403 - p3 * (6300 / 1403)) * (sh / ch));
      b = a * (sh / ch);
    }
  }
  const Ra = (460 * p2 + 451 * a + 288 * b) / 1403;
  const Ga = (460 * p2 - 891 * a - 261 * b) / 1403;
  const Ba = (460 * p2 - 220 * a - 6300 * b) / 1403;
  const unadapt = (x: number) => {
    const v = Math.abs(x - 0.1);
    return (
      ((Math.sign(x - 0.1) * 100) / CAM.FL) *
      Math.pow((27.13 * v) / Math.max(1e-12, 400 - v), 1 / 0.42)
    );
  };
  const rgb: RGB = [
    unadapt(Ra) / CAM.Dc[0],
    unadapt(Ga) / CAM.Dc[1],
    unadapt(Ba) / CAM.Dc[2],
  ];
  return mul(M16_INV, rgb);
}

/**
 * Chroma-weighted CAM16 hue error in degrees: sum w_i M_i |Δh_i| / sum w_i M_i, with M_i the
 * colourfulness of the original colour and Δh the hue difference to the reproduced colour.
 */
export function chromaWeightedHueError(
  orig: readonly RGB[],
  out: readonly RGB[],
  w: ArrayLike<number>,
): number {
  let s = 0,
    t = 0;
  for (let i = 0; i < orig.length; i++) {
    const a = cam16(orig[i]),
      b = cam16(out[i]);
    s += w[i] * a.M * hueDiffDeg(a.h, b.h);
    t += w[i] * a.M;
  }
  return t > 0 ? s / t : 0;
}

/** Largest ΔE00 between consecutive entries of an ordered colour list (ramp continuity). */
export function maxConsecutiveJump(labs: readonly Lab[]): number {
  let m = 0;
  for (let i = 1; i < labs.length; i++)
    m = Math.max(m, deltaE00(labs[i - 1], labs[i]));
  return m;
}

/** Palette entries that do not get a recipe of their own: N minus the number of distinct recipe keys. */
export function wastedSlots(n: number, recipeKeys: readonly string[]): number {
  return Math.max(0, n - new Set(recipeKeys).size);
}
