// The app's card finder (tracker U.20/T.1). cardDetect.ts, which this file is a copy of, stays as it is: it is pinned
// by the registered evaluation. What differs:
//  0. the fit is the card's pose in space and the lens (cardPose.ts), not a free outline: the lens comes from the
//     photo's EXIF tag, and an outline that takes in the top face or the foot no longer fits;
//  a. coarse search over the strips' vanishing point and yaw (`bundles`, YAWS), ranked by normalised correlation;
//  b. every whole-period move of a fit, and the best outlines turned by half a turn, are hypotheses of their own. One
//     posterior compares them all: the likelihood over strips, rows, foot and top face (`cardEvidence`), the camera
//     above the surface the card stands on (`logCameraAbove`) and the lens's prior. Refused unless the best holds
//     95 % of it against the placements that read other patches (`readWindows`): "which way up the card is cannot be
//     told" when only the turned card stands against it;
//  c. refused: strips that go on beyond the card's end, a second card with plain patches (searched with the first
//     painted over), cells that are not plain down their height;
//  d. the strips' ends are judged by the nearest reference level, not by pixel noise (`stripsUniform`).
//
// Automatic detection of the calibration card (card.ts) in a photo. Pure TypeScript, no DOM, so it runs in a Web
// Worker. Returns the four outer face corners (top left, top right, bottom right, bottom left, in card
// orientation, photo pixels with the origin at the photo's top-left corner and pixel centres at +0.5) and the
// card homography, or no corners when it is not confident (the dialog then asks for the four clicks).
//
// Method (every step is a standard technique; the constants are derived where they appear):
//  1. Coarse: model-free orientation of the strong straight edges (gradient-orientation histogram, as in a
//     Hough orientation vote), then for each candidate direction a matched filter over (scale, translation):
//     the card's 14 strip boundaries are vertical lines of known spacing and known contrast sign, so the score is
//     the signed edge contrast summed along those lines (column integrals by cumulative sums). This is a
//     similarity-transform template match; it needs no knowledge of the cell colours.
//  2. Fine: model-based alignment of the pose and lens (6 + 3 parameters) by iteratively reweighted Gauss-Newton
//     (the classic RAPiD / model-tracking formulation). Features are searched along the model
//     normal at sub-pixel resolution: the strip boundaries as signed edges and the card's ends, with a search
//     window that shrinks as the fit tightens (scale space in card millimetres). Cell
//     colours are unknown, so the alignment uses only the strips (full height) and the card ends; direct
//     intensity alignment (ECC / Lucas-Kanade) would need the cell colours masked, which leaves exactly this.
//     Robust weights are Tukey's biweight (c = 4.685, 95 % efficiency at the normal).
//  3. Confidence: the fraction of expected strip-boundary samples found at the final stage must be a majority
//     (an M-estimator is only meaningful below the 50 % breakdown point), the robust residual must stay inside
//     the margin the strip sample windows have (card.ts CARD: kStripW / 2 - kWindowW / 2 = 0.9 mm), and the strips
//     must read in the right order (every black strip darker than every white strip).
import { CARD } from './cardGeometry';
import { stripWin } from './cardMeasure';
import {
  cameraMargin,
  LENS_AT,
  lensOf,
  logCameraAbove,
  POSE_PARAMS,
  POSE_STEPS,
  poseFromHomography,
  poseHomography,
  posePoint,
  shiftPose,
  turnPose,
  type Lens,
} from './cardPose';
import { GUARD_ALPHA, invert, PIX_CORR } from './guards';
import type { ImageLike } from './measure';

export interface Pt {
  x: number;
  y: number;
}
export type Quad = [Pt, Pt, Pt, Pt];

/** The part of a CardPlan the detector needs (a CardPlan satisfies it). */
export interface CardLayout {
  width: number;
  height: number;
  strips: { kind: 'black' | 'white'; u0: number; u1: number }[];
  /** rows of cells (a CardPlan has it; absent: one row) */
  rows?: number;
}

export interface CardDetection {
  /** top left, top right, bottom right, bottom left of the card face; absent when refused */
  corners?: Quad;
  /** card mm to photo px, same convention as cardMeasure `cardHomography` (h33 = 1); absent when refused */
  homography?: number[];
  /** 0..1; only meaningful with corners */
  confidence: number;
  /** why it was refused; empty when accepted */
  reasons: string[];
  /** the best hypothesis even when refused (for diagnostics and tests) */
  candidate?: Quad;
  /** share of the expected strip boundary samples found, and the robust residual (mm) */
  stats?: { found: number; residualMm: number; ms: number };
  /**
   * Covariance (photo px^2, 8 x 8, in the order of `corners`: x0 y0 x1 y1 ...) of the corner coordinates from the
   * final robust fit: s^2 (J^T W J)^-1 with J the Jacobian of the probe positions at the solution, W the Tukey
   * weights and s^2 the weighted residual variance of the Tukey fit (see `alignStage`). Guard G3 (guards.ts) uses it.
   */
  cov?: number[][];
}

export interface DetectOptions {
  /** smallest card width as a fraction of the longer photo side (default 0.15) */
  minCardFraction?: number;
  /** start the fine alignment from these corners (for example the user's clicks) instead of searching */
  from?: Quad;
  /** the photo's EXIF FocalLengthIn35mmFilm, mm (cardPose.ts `lensOf`) */
  f35?: number;
}

// ---- small image helpers ------------------------------------------------------------------------------

export interface Gray {
  w: number;
  h: number;
  d: Float32Array;
}

/** Area (box) resampling of `nc` channels supplied row by row, exact fractional coverage. */
function areaResize(
  sw: number,
  sh: number,
  nw: number,
  nh: number,
  nc: number,
  row: (y: number, out: Float32Array[]) => void,
): Gray[] {
  const outs = Array.from({ length: nc }, () => new Float32Array(nw * nh));
  const rx = sw / nw,
    ry = sh / nh;
  const bufs = Array.from({ length: nc }, () => new Float32Array(sw));
  const hrow = new Float32Array(nw);
  const x0 = new Int32Array(nw),
    x1 = new Int32Array(nw);
  for (let i = 0; i < nw; i++) {
    x0[i] = Math.floor(i * rx);
    x1[i] = Math.min(sw - 1, Math.ceil((i + 1) * rx) - 1);
  }
  const wo = new Int32Array(nw + 1);
  for (let i = 0; i < nw; i++)
    wo[i + 1] = wo[i] + Math.max(0, x1[i] - x0[i] + 1);
  const wt = new Float64Array(wo[nw]);
  for (let i = 0; i < nw; i++) {
    const a = i * rx,
      b = (i + 1) * rx;
    for (let x = x0[i], k = wo[i]; x <= x1[i]; x++, k++)
      wt[k] = Math.min(x + 1, b) - Math.max(x, a);
  }
  for (let y = 0; y < sh; y++) {
    row(y, bufs);
    const j0 = Math.floor(y / ry),
      j1 = Math.min(nh - 1, Math.ceil((y + 1) / ry) - 1);
    for (let c = 0; c < nc; c++) {
      const buf = bufs[c],
        out = outs[c];
      for (let i = 0; i < nw; i++) {
        let s = 0;
        for (let k = wo[i], x = x0[i], e = wo[i + 1]; k < e; k++, x++)
          s += buf[x] * wt[k];
        hrow[i] = s / rx;
      }
      for (let j = j0; j <= j1; j++) {
        const wgt = Math.min(y + 1, (j + 1) * ry) - Math.max(y, j * ry);
        if (wgt <= 0) continue;
        const o = j * nw;
        for (let i = 0; i < nw; i++) out[o + i] += (hrow[i] * wgt) / ry;
      }
    }
  }
  return outs.map((d) => ({ w: nw, h: nh, d }));
}

function planesFromImage(img: ImageLike, nw: number, nh: number): Gray[] {
  const { width: sw, data } = img;
  return areaResize(sw, img.height, nw, nh, 3, (y, out) => {
    const [r, g, b] = out;
    let p = y * sw * 4;
    for (let x = 0; x < sw; x++, p += 4) {
      r[x] = data[p] as number;
      g[x] = data[p + 1] as number;
      b[x] = data[p + 2] as number;
    }
  });
}

function resizePlanes(g: Gray[], nw: number, nh: number): Gray[] {
  return areaResize(g[0].w, g[0].h, nw, nh, g.length, (y, out) => {
    for (let c = 0; c < g.length; c++)
      for (let x = 0; x < g[0].w; x++) out[c][x] = g[c].d[y * g[0].w + x];
  });
}

function lumaOf(p: Gray[]): Gray {
  const d = new Float32Array(p[0].d.length);
  for (let i = 0; i < d.length; i++)
    d[i] = 0.2126 * p[0].d[i] + 0.7152 * p[1].d[i] + 0.0722 * p[2].d[i];
  return { w: p[0].w, h: p[0].h, d };
}

/** Binomial [1 4 6 4 1] / 16 blur, sigma = 1 px, edges clamped. */
export function blur(g: Gray): Gray {
  const { w, h } = g;
  const t = new Float32Array(w * h),
    o = new Float32Array(w * h);
  const d = g.d;
  for (let y = 0; y < h; y++) {
    const r = y * w;
    for (let x = 0; x < w; x++) {
      const xm2 = r + Math.max(0, x - 2),
        xm1 = r + Math.max(0, x - 1),
        xp1 = r + Math.min(w - 1, x + 1),
        xp2 = r + Math.min(w - 1, x + 2);
      t[r + x] =
        (d[xm2] + 4 * d[xm1] + 6 * d[r + x] + 4 * d[xp1] + d[xp2]) / 16;
    }
  }
  for (let y = 0; y < h; y++) {
    const m2 = Math.max(0, y - 2) * w,
      m1 = Math.max(0, y - 1) * w,
      p1 = Math.min(h - 1, y + 1) * w,
      p2 = Math.min(h - 1, y + 2) * w,
      r = y * w;
    for (let x = 0; x < w; x++)
      o[r + x] =
        (t[m2 + x] + 4 * t[m1 + x] + 6 * t[r + x] + 4 * t[p1 + x] + t[p2 + x]) /
        16;
  }
  return { w, h, d: o };
}

/** Edge-difference baselines, px: a sharp edge shows over one pixel, a defocused one over three. */
export const BASES = [1, 3];

/** Robust sigma (MAD) of the differences at distance `d` over all planes: flat-region noise of an edge filter. */
export function stepNoise(planes: Gray[], d: number): number {
  const v: number[] = [];
  // a regular subsample of about 20 000 differences is enough for a median
  const n = planes.length * planes[0].w * planes[0].h;
  const stride = Math.max(1, Math.floor(n / 20000));
  for (const g of planes)
    for (let i = 0; i + d < g.d.length; i += stride)
      if ((i % g.w) + d < g.w) v.push(Math.abs(g.d[i + d] - g.d[i]));
  // (never below the 8-bit rounding noise of a difference of two rounded values, sqrt(2/12) levels)
  return Math.max(Math.sqrt(2 / 12), 1.4826 * median(v));
}

/** Bilinear sample; pixel centres at +0.5. */
export function sample(g: Gray, x: number, y: number): number {
  const fx = Math.min(g.w - 1, Math.max(0, x - 0.5)),
    fy = Math.min(g.h - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx),
    y0 = Math.floor(fy);
  const x1 = Math.min(g.w - 1, x0 + 1),
    y1 = Math.min(g.h - 1, y0 + 1);
  const ax = fx - x0,
    ay = fy - y0;
  const d = g.d,
    w = g.w;
  return (
    (d[y0 * w + x0] * (1 - ax) + d[y0 * w + x1] * ax) * (1 - ay) +
    (d[y1 * w + x0] * (1 - ax) + d[y1 * w + x1] * ax) * ay
  );
}

// ---- homography ---------------------------------------------------------------------------------------

/** 4-point DLT, card rectangle [0,w] x [0,h] to the corners (same result as cardMeasure `cardHomography`). */
export function quadHomography(w: number, h: number, c: Quad): number[] | null {
  const src: [number, number][] = [
    [0, 0],
    [w, 0],
    [w, h],
    [0, h],
  ];
  const A: number[][] = [];
  src.forEach(([u, v], i) => {
    const { x, y } = c[i];
    A.push([u, v, 1, 0, 0, 0, -u * x, -v * x, x]);
    A.push([0, 0, 0, u, v, 1, -u * y, -v * y, y]);
  });
  const n = 8;
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++)
      if (Math.abs(A[r][i]) > Math.abs(A[p][i])) p = r;
    if (Math.abs(A[p][i]) < 1e-12) return null;
    [A[i], A[p]] = [A[p], A[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = A[r][i] / A[i][i];
      for (let k = i; k <= n; k++) A[r][k] -= f * A[i][k];
    }
  }
  return A.map((row, i) => row[n] / row[i]);
}

function proj(H: number[], u: number, v: number): Pt {
  const d = H[6] * u + H[7] * v + 1;
  return {
    x: (H[0] * u + H[1] * v + H[2]) / d,
    y: (H[3] * u + H[4] * v + H[5]) / d,
  };
}

// ---- layout features ----------------------------------------------------------------------------------

/** Boundaries of the strips: u and the sign of dI/du there (a black strip falls, a white strip rises). */
function boundaries(layout: CardLayout) {
  const out: { u: number; sign: number }[] = [];
  for (const s of layout.strips) {
    const sg = s.kind === 'black' ? -1 : 1;
    out.push({ u: s.u0, sign: sg }, { u: s.u1, sign: -sg });
  }
  return out;
}

/** Width of the narrowest black strip, mm. */
const blackWidth = (layout: CardLayout) =>
  Math.min(
    ...layout.strips.filter((s) => s.kind === 'black').map((s) => s.u1 - s.u0),
  );

// ---- coarse stage -------------------------------------------------------------------------------------

/**
 * Vanishing point of the strips, as a line direction and a convergence. A camera that looks down at a standing card
 * sees its vertical edges converge: a vertical through image point p (px from the picture's centre) points at
 * V = (1 / k) (cos phi, sin phi). `nu` = phi - 90 degrees is the strips' normal at the picture's centre and `k` the
 * convergence (1 / px); k = 0 is the parallel bundle.
 */
export interface Bundle {
  nu: number;
  k: number;
  votes: number;
}

/**
 * Hough vote for the vanishing point (Barnard 1983; the orientation histogram is its k = 0 slice). An edge at p with
 * unit normal n = (cos a, sin a) passes through V when n . V = n . p, so phi = a +- acos(k n . p): each edge pixel votes
 * for two directions phi per convergence. Returns the strongest local maxima per convergence.
 */
export function bundles(
  g: Gray,
  ks: readonly number[],
  count: number,
): Bundle[] {
  const bins = 360;
  const { w, h, d } = g;
  const edges: number[] = [];
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const gx = d[y * w + x + 1] - d[y * w + x - 1],
        gy = d[(y + 1) * w + x] - d[(y - 1) * w + x];
      const m = Math.hypot(gx, gy);
      if (m < 1e-6) continue;
      edges.push(
        m,
        Math.atan2(gy, gx),
        ((x + 0.5 - w / 2) * gx + (y + 0.5 - h / 2) * gy) / m,
      );
    }
  const out: Bundle[] = [];
  for (const k of ks) {
    const hist = new Float64Array(bins);
    for (let i = 0; i < edges.length; i += 3) {
      const c = k * edges[i + 2];
      if (Math.abs(c) >= 1) continue;
      const t = Math.acos(c);
      for (const phi of [edges[i + 1] + t, edges[i + 1] - t]) {
        const a = ((((phi - Math.PI / 2) / (2 * Math.PI)) % 1) + 1) % 1;
        hist[Math.min(bins - 1, Math.floor(a * bins))] += edges[i];
      }
    }
    // circular Gaussian smoothing, sigma 2 bins of 1 degree
    const sm = new Float64Array(bins);
    for (let i = 0; i < bins; i++)
      for (let q = -6; q <= 6; q++)
        sm[i] += hist[(i + q + bins) % bins] * Math.exp(-(q * q) / 8);
    // a parallel bundle has no sense: phi and phi + 180 degrees are the same lines
    const span = k === 0 ? bins / 2 : bins;
    const order = [...sm.keys()]
      .slice(0, span)
      .filter(
        (i) => sm[i] >= sm[(i + bins - 1) % bins] && sm[i] > sm[(i + 1) % bins],
      )
      .sort((a, b) => sm[b] - sm[a]);
    const picked: number[] = [];
    for (const i of order) {
      if (picked.length >= count) break;
      if (
        picked.every(
          (j) => Math.min(Math.abs(i - j), span - Math.abs(i - j)) >= 8,
        )
      )
        picked.push(i);
    }
    for (const i of picked)
      out.push({ nu: ((i + 0.5) / bins) * 2 * Math.PI, k, votes: sm[i] });
  }
  return out;
}

/** Frame in which the strips of bundle `b` run along +y and their normal is +x (a rotation, then the rectification). */
function rotateFrame(g: Gray, b: Bundle): { f: Gray; cx: number; cy: number } {
  const S = Math.ceil(Math.hypot(g.w, g.h));
  const c = Math.cos(b.nu),
    s = Math.sin(b.nu);
  const f = new Float32Array(S * S);
  const cx = g.w / 2,
    cy = g.h / 2,
    m = S / 2;
  const { w, h, d } = g;
  for (let yr = 0; yr < S; yr++) {
    const br = yr + 0.5 - m;
    const z = 1 + b.k * br;
    for (let xr = 0; xr < S; xr++) {
      const a = (xr + 0.5 - m) / z,
        bb = br / z;
      const x = cx + a * c - bb * s,
        y = cy + a * s + bb * c;
      if (!(z > 0) || x < 0.5 || y < 0.5 || x > w - 0.5 || y > h - 0.5) {
        f[yr * S + xr] = 128;
        continue;
      }
      const fx = x - 0.5,
        fy = y - 0.5;
      const x0 = fx | 0,
        y0 = fy | 0;
      const x1 = Math.min(w - 1, x0 + 1),
        y1 = Math.min(h - 1, y0 + 1);
      const ax = fx - x0,
        ay = fy - y0;
      f[yr * S + xr] =
        (d[y0 * w + x0] * (1 - ax) + d[y0 * w + x1] * ax) * (1 - ay) +
        (d[y1 * w + x0] * (1 - ax) + d[y1 * w + x1] * ax) * ay;
    }
  }
  return { f: { w: S, h: S, d: f }, cx, cy };
}

function frameToImage(
  bd: Bundle,
  cand: { f: Gray; cx: number; cy: number },
  x: number,
  y: number,
): Pt {
  const c = Math.cos(bd.nu),
    s = Math.sin(bd.nu),
    m = cand.f.w / 2;
  const z = Math.max(1e-3, 1 + bd.k * (y - m));
  const a = (x - m) / z,
    b = (y - m) / z;
  return { x: cand.cx + a * c - b * s, y: cand.cy + a * s + b * c };
}

/** Column cumulative sums of the x-derivative of a frame: the strip boundaries' signed contrast per row. */
function columnSums(frame: Gray): Float32Array {
  const S = frame.w;
  const cs = new Float32Array((S + 1) * S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const gx =
        x > 0 && x < S - 1
          ? (frame.d[y * S + x + 1] - frame.d[y * S + x - 1]) / 2
          : 0;
      cs[(y + 1) * S + x] = cs[y * S + x] + gx;
    }
  return cs;
}

/**
 * Matched-filter score of the strip pattern: the signed boundary contrast per row, summed over the 14
 * boundaries. The pattern spans `wpx` pixels from `tx`, its vertical centre is `yc`. `q` is a one-parameter
 * perspective along the strips' normal (a card yawed about its vertical axis: the depth is 1 + q u / w, so the
 * columns crowd towards the far end and the strips are shorter there); 0 is the plain similarity.
 */
function patternScore(
  cs: Float32Array,
  S: number,
  bd: { u: number; sign: number }[],
  layout: CardLayout,
  wpx: number,
  q: number,
  tx: number,
  yc: number,
  norm = 0,
): number {
  let ss = 0;
  const w = layout.width;
  const s = wpx / w;
  const c = Math.sqrt(1 + q);
  const at = (x: number, y: number) => {
    const x0 = Math.floor(x),
      y0 = Math.floor(y);
    const ax = x - x0,
      ay = y - y0;
    return (
      (cs[y0 * S + x0] * (1 - ax) + cs[y0 * S + x0 + 1] * ax) * (1 - ay) +
      (cs[(y0 + 1) * S + x0] * (1 - ax) + cs[(y0 + 1) * S + x0 + 1] * ax) * ay
    );
  };
  let sc = 0;
  for (const b of bd) {
    const f = b.u / w;
    const d = 1 + q * f;
    const x = tx + wpx * ((f * (1 + q)) / d);
    const hp = layout.height * s * (c / d);
    const y0 = yc - hp / 2,
      y1 = yc + hp / 2;
    if (x < 0 || x >= S - 1 || y0 < 0 || y1 >= S - 1 || hp < 1)
      return -Infinity;
    const r = (b.sign * (at(x, y1) - at(x, y0))) / hp;
    sc += r;
    ss += r * r;
  }
  if (norm) return sc / Math.sqrt(bd.length * (ss + bd.length * norm * norm));
  return sc;
}

/**
 * Yaws searched: the depth term q = w sin(yaw) / Z. A wrong q moves the strips off a straight-line scale by up to
 * q w / 8, which must stay under half a black strip (1.5 mm of 119 mm): steps of 0.2. The range is a card that spans
 * 0.8 of the picture turned by 33 degrees.
 */
const YAW_STEP = 0.2;
const YAWS = [-0.6, -0.4, -0.2, 0, 0.2, 0.4, 0.6];

interface Seed {
  wpx: number;
  q: number;
  tx: number;
  yc: number;
  score: number;
}

/** One yaw's edge offsets and the best placement found so far in each horizontal bin. */
interface Table {
  rise: Int32Array;
  fall: Int32Array;
  nx: number;
  bs: Float64Array;
  bt: Int32Array;
  by: Int32Array;
}

/**
 * The inner loop of `coarseSearch`, where most of the finder's time goes: for one row window, score every start `tx`
 * and keep each bin's best (the first of equal ones). Nine strips, the card's own count, are written out: it runs
 * about 2.5 times as fast as the loop over the strips, with the same sum in the same order.
 */
function bestInRow(
  d: Float64Array,
  { rise, fall, nx, bs, bt, by }: Table,
  step: number,
  binW: number,
  den: number,
  yc: number,
): void {
  const n = rise.length;
  const nine = n === 9 && fall.length === 9;
  const r0 = rise[0],
    r1 = rise[1],
    r2 = rise[2],
    r3 = rise[3],
    r4 = rise[4],
    r5 = rise[5],
    r6 = rise[6],
    r7 = rise[7],
    r8 = rise[8];
  const f0 = fall[0],
    f1 = fall[1],
    f2 = fall[2],
    f3 = fall[3],
    f4 = fall[4],
    f5 = fall[5],
    f6 = fall[6],
    f7 = fall[7],
    f8 = fall[8];
  for (let key = 0, tx = 0; key < by.length; key++) {
    const end = Math.min(nx, (key + 1) * binW);
    let top = -Infinity,
      at = 0;
    for (; tx < end; tx += step) {
      let sc = 0;
      if (nine)
        sc =
          d[tx + r0] -
          d[tx + f0] +
          (d[tx + r1] - d[tx + f1]) +
          (d[tx + r2] - d[tx + f2]) +
          (d[tx + r3] - d[tx + f3]) +
          (d[tx + r4] - d[tx + f4]) +
          (d[tx + r5] - d[tx + f5]) +
          (d[tx + r6] - d[tx + f6]) +
          (d[tx + r7] - d[tx + f7]) +
          (d[tx + r8] - d[tx + f8]);
      else for (let k = 0; k < n; k++) sc += d[tx + rise[k]] - d[tx + fall[k]];
      if (sc > top) {
        top = sc;
        at = tx;
      }
    }
    top /= den;
    if (by[key] < 0 || top > bs[key]) {
      bs[key] = top;
      bt[key] = at;
      by[key] = yc;
    }
  }
}

/**
 * Best placements of the strip pattern in a frame (strips vertical): a similarity search (scale, x, y) on a
 * coarse grid, the highest scores per scale and horizontal bin, non-maximum suppression (a period-shifted copy
 * of the pattern scores almost as well as the true one, so several maxima are kept and the fine stage decides),
 * then a local search that adds the perspective term `q`.
 */
function coarseSearch(
  cs: Float32Array,
  S: number,
  layout: CardLayout,
  scales: number[],
  step: number,
  keep: number,
): Seed[] {
  const bd = boundaries(layout);
  const all: Seed[] = [];
  for (const s of scales) {
    const wpx = s * layout.width;
    const hp = layout.height * s;
    const binW = Math.max(step, Math.round(18 * s));
    const hh = Math.round(hp / 2);
    const diff = new Float64Array(S);
    const den = Math.max(1, 2 * hh);
    const tables = YAWS.map((q) => {
      const offs = Int32Array.from(bd, (b) => {
        const f = b.u / layout.width;
        return Math.round((wpx * f * (1 + q)) / (1 + q * f));
      });
      const nx = S - offs[offs.length - 1];
      // each strip's two edges have opposite signs: the edge that adds and the edge that subtracts
      const rise = offs.filter((_, k) => bd[k].sign > 0),
        fall = offs.filter((_, k) => bd[k].sign < 0);
      const nBins =
        nx > 0 ? Math.floor(((Math.ceil(nx / step) - 1) * step) / binW) + 1 : 0;
      return {
        q,
        rise,
        fall,
        nx,
        bs: new Float64Array(nBins),
        bt: new Int32Array(nBins),
        by: new Int32Array(nBins).fill(-1),
      };
    });
    for (let yc = hh + 1; yc + hh < S - 1; yc += step) {
      const r0 = (yc - hh) * S,
        r1 = (yc + hh) * S;
      let any = 0;
      for (let x = 0; x < S; x++)
        any += Math.abs((diff[x] = cs[r1 + x] - cs[r0 + x]));
      if (!any) continue;
      // the sum is exact in any order (differences of float32 sums, in double), so pairing changes no score
      for (const t of tables) bestInRow(diff, t, step, binW, den, yc);
    }
    for (const { q, bs, bt, by } of tables)
      for (let k = 0; k < by.length; k++)
        if (by[k] >= 0 && bs[k] > 0)
          all.push({ wpx, q, tx: bt[k], yc: by[k], score: bs[k] });
  }
  all.sort((a, b) => b.score - a.score);
  const out: Seed[] = [];
  for (const m of all) {
    if (out.length >= keep) break;
    const s = m.wpx / layout.width;
    if (
      out.every(
        (o) =>
          Math.abs(o.tx - m.tx) > 9 * s ||
          Math.abs(o.yc - m.yc) > 9 * s ||
          Math.abs(Math.log(o.wpx / m.wpx)) > 0.08 ||
          Math.abs(o.q - m.q) > YAW_STEP / 2,
      )
    )
      out.push(m);
  }
  // pattern search (coordinate steps, halved until they are below a tenth of a pixel) over scale, perspective
  // term and position, from each similarity maximum
  return out.map((m) => {
    let best = m;
    const s0 = m.wpx / layout.width;
    let steps = { w: 0.03, q: 0.15, x: 1.5 * s0, y: 1.5 * s0 };
    for (let level = 0; level < 6; level++) {
      for (let guard = 0; guard < 40; guard++) {
        let improved = false;
        for (const [kw, kq, kx, ky] of [
          [1, 0, 0, 0],
          [-1, 0, 0, 0],
          [0, 1, 0, 0],
          [0, -1, 0, 0],
          [0, 0, 1, 0],
          [0, 0, -1, 0],
          [0, 0, 0, 1],
          [0, 0, 0, -1],
        ]) {
          const wpx = best.wpx * (1 + kw * steps.w);
          const q = Math.max(-0.8, Math.min(0.8, best.q + kq * steps.q));
          const tx = best.tx + kx * steps.x,
            yc = best.yc + ky * steps.y;
          const sc = patternScore(cs, S, bd, layout, wpx, q, tx, yc);
          if (sc > best.score + 1e-9) {
            best = { wpx, q, tx, yc, score: sc };
            improved = true;
          }
        }
        if (!improved) break;
      }
      steps = {
        w: steps.w / 2,
        q: steps.q / 2,
        x: steps.x / 2,
        y: steps.y / 2,
      };
    }
    return best;
  });
}

// ---- fine stage: robust model-based alignment --------------------------------------------------------

interface Level {
  /** colour planes (R, G, B), lightly blurred */
  g: Gray[];
  /**
   * the same planes in linear light, resampled and blurred in linear light (an optical blur and an area average
   * both mix radiances, not the gamma-encoded values), used to localise an edge
   */
  gl: Gray[];
  luma: Gray;
  /** level px per original px */
  k: number;
  /** photo-wide noise sigma of the edge difference at each baseline (levels of 0..255) */
  noise: number[];
}

interface Stage {
  level: number;
  /** search half-window along the strip boundaries, card mm */
  r: number;
  /** search half-window at the card's ends, card mm (the seed's strip length is much less certain) */
  rEnd: number;
  iter: number;
}

interface Probe {
  u: number;
  v: number;
  /** 'u': the model normal is along +u (vertical lines), 'v': along +v (card ends) */
  dir: 'u' | 'v';
  /** expected sign of dI/dn (n: the +u or +v direction); 0 = either (ends) */
  sign: number;
  /**
   * which feature of the card the probe is on: 'b' strip boundaries, 'foot' the white strips' end at the foot, 'far'
   * the other end, 'row' the row boundaries between the strips. Each group has its own robust scale and its own found
   * share.
   */
  group: 'b' | 'foot' | 'far' | 'row';
  /** which of the edges above the gate a card-end probe takes: the one nearest the model, or the strongest */
  pick: 'nearest' | 'strongest';
}

/**
 * Probe points. Along every strip boundary: the signed edge. At the card's two ends, along the strip centres:
 * the strips are the only full-height parts, so nothing but the end is met along them (a cell column would meet
 * the row boundary). The black foot sits in front of the face, beyond v = height. Going out of the face: a white strip always gets darker (the foot, or the surroundings), a black
 * strip gets lighter into the surroundings (no edge into the foot, so no probe there). The signs are of dI/dv.
 */
function buildProbes(layout: CardLayout, fine: boolean): Probe[] {
  const P: Probe[] = [];
  const n = 16;
  const vs = [...Array(n).keys()].map(
    (i) => layout.height * (0.08 + (0.84 * i) / (n - 1)),
  );
  for (const b of boundaries(layout))
    for (const v of vs)
      P.push({
        u: b.u,
        v,
        dir: 'u',
        sign: b.sign,
        group: 'b',
        pick: 'strongest',
      });
  const rows = layout.rows ?? 1;
  // The far end is not a feature of the face: seen from above with light from behind, the face's last edge is
  // followed by the lit top faces, the table and the shade, so no edge there marks the card's end. The coarse
  // levels use it to find the card; the fine stages of a card with rows take the height from the face's own
  // features (the foot, the row boundaries) and leave the far end to the uniformity check. A 1-row card has no row
  // boundary, so it keeps the far probes at every stage.
  const farProbes = rows < 2 || !fine;
  for (const s of layout.strips)
    for (const out of [-1, 1] as const) {
      const v = out === 1 ? layout.height : 0;
      for (const f of [-0.25, 0, 0.25]) {
        const u = (s.u0 + s.u1) / 2 + f * (s.u1 - s.u0);
        if (out === 1) {
          // the foot: where the white strip meets the black foot is the face's own edge, and the strongest darkening
          // along the probe is that edge (the nearest one can be the shell's glow edge inside the face)
          if (s.kind === 'white')
            P.push({
              u,
              v,
              dir: 'v',
              sign: -out,
              group: 'foot',
              pick: fine ? 'strongest' : 'nearest',
            });
        } else if (farProbes) {
          if (s.kind === 'white')
            P.push({
              u,
              v,
              dir: 'v',
              sign: -out,
              group: 'far',
              pick: 'nearest',
            });
          else
            P.push({
              u,
              v,
              dir: 'v',
              sign: out,
              group: 'far',
              pick: 'nearest',
            });
        }
      }
    }
  if (rows >= 2) {
    // The row boundaries, between the strips along the cell columns, at v = k h / rows. A boundary is a step of
    // either sign (the colours of two rows may differ either way), the strongest one in the window is taken.
    const st = layout.strips;
    for (let r = 1; r < rows; r++) {
      const v = (layout.height * r) / rows;
      for (let i = 0; i + 1 < st.length; i++) {
        const a = st[i].u1,
          b = st[i + 1].u0;
        if (b - a < 1) continue;
        for (const f of [-0.25, 0, 0.25])
          P.push({
            u: (a + b) / 2 + f * (b - a),
            v,
            dir: 'v',
            sign: 0,
            group: 'row',
            pick: 'strongest',
          });
      }
    }
  }
  return P;
}

export const TUKEY_C = 4.685;

function cornersToVec(c: Quad): number[] {
  return c.flatMap((p) => [p.x, p.y]);
}
function vecToCorners(v: number[]): Quad {
  return [
    { x: v[0], y: v[1] },
    { x: v[2], y: v[3] },
    { x: v[4], y: v[5] },
    { x: v[6], y: v[7] },
  ];
}

/** Solve the small symmetric system by Gaussian elimination. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++)
      if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    if (Math.abs(M[p][i]) < 1e-12) return null;
    [M[i], M[p]] = [M[p], M[i]];
    for (let r = 0; r < n; r++) {
      if (r === i) continue;
      const f = M[r][i] / M[i][i];
      for (let k = i; k <= n; k++) M[r][k] -= f * M[i][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

function median(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** Index of a card-end probe group in the found-share counters (the strip boundaries have their own counters). */
const END_GROUP = { foot: 0, far: 1, row: 2 } as const;
/**
 * One alignment stage on one pyramid level: iteratively reweighted Gauss-Newton on the card's pose and the lens
 * (cardPose.ts), with the lens's prior as one more observation. Probe positions and residuals are in the level's pixels.
 */
function alignStage(
  lv: Level,
  layout: CardLayout,
  lens: Lens,
  vec0: number[],
  stage: Stage,
  probes: Probe[],
): {
  vec: number[];
  found: number;
  foundEnds: number;
  foundAll: number;
  residualMm: number;
  /** covariance of `vec`, from the last iteration's Jacobian and Tukey weights; undefined when not estimable */
  cov?: number[][];
} {
  const g = lv.g;
  let vec = vec0.slice();
  const dt = 0.5;
  const HS = BASES.map((b) => Math.round(b / 2 / dt));
  const maxH = Math.ceil(Math.max(...BASES) / 2 / dt);
  // Work buffers of this call only (never returned, never shared between calls): `scr` holds, per probe and colour
  // channel, the profile along the normal every half pixel (a baseline of d px is 2d half-pixel steps, so the edge
  // differences at every baseline are index differences of it); `rsp` the per probe response. Both are rewritten over
  // the range read before each use, so they are only grown, never cleared.
  let scr = new Float32Array(0),
    rsp = new Float64Array(0);
  const [g0, g1, g2] = [g[0].d, g[1].d, g[2].d];
  const gw = g[0].w,
    gh = g[0].h,
    gwm = gw - 1,
    ghm = gh - 1;
  let found = 0,
    foundEnds = 0,
    foundAll = 0,
    resMm = Infinity;
  let cov: number[][] | undefined;
  const N = POSE_PARAMS;
  // pixel variance of the last iteration, which weighs the lens's prior against the probes
  let s2 = dt * dt;
  let before2: number[] | undefined;
  for (let it = 0; it < stage.iter; it++) {
    const H = poseHomography(vec, lv.k);
    if (!H) break;
    // px per mm at the card centre fixes the search windows
    const c0 = proj(H, layout.width / 2, layout.height / 2);
    const cu = proj(H, layout.width / 2 + 1, layout.height / 2);
    const cv = proj(H, layout.width / 2, layout.height / 2 + 1);
    const pxmm = Math.sqrt(
      Math.abs((cu.x - c0.x) * (cv.y - c0.y) - (cu.y - c0.y) * (cv.x - c0.x)),
    );
    const R = Math.max(1, stage.r * pxmm);
    const nS = Math.floor(R / dt);
    const nSe = Math.floor(Math.max(1, stage.rEnd * pxmm) / dt);
    // measure
    interface Obs {
      e: number;
      J: number[];
      probe: number;
    }
    const rowHalf = Math.min(
      nSe,
      Math.floor(
        Math.max(1, NEAR_HALF * (layout.height / (layout.rows ?? 1)) * pxmm) /
          dt,
      ),
    );
    const stride = 2 * (Math.max(nS, nSe) + maxH) + 1;
    if (scr.length < 3 * stride * probes.length) {
      scr = new Float32Array(3 * stride * probes.length);
      rsp = new Float64Array(stride * probes.length);
    }
    const nsOf = new Int32Array(probes.length);
    const pos: (Pt & { nx: number; ny: number })[] = [];
    for (const pr of probes) {
      const p = proj(H, pr.u, pr.v);
      const q =
        pr.dir === 'u' ? proj(H, pr.u + 0.5, pr.v) : proj(H, pr.u, pr.v + 0.5);
      const q0 =
        pr.dir === 'u' ? proj(H, pr.u - 0.5, pr.v) : proj(H, pr.u, pr.v - 0.5);
      let nx = q.x - q0.x,
        ny = q.y - q0.y;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      pos.push({ ...p, nx, ny });
      const pi = pos.length - 1;
      const ns = pr.dir === 'u' ? nS : pr.group === 'row' ? rowHalf : nSe;
      nsOf[pi] = ns;
      const reach = ns + maxH,
        len1 = 2 * reach + 1;
      const o0 = 3 * stride * pi,
        o1 = o0 + stride,
        o2 = o1 + stride;
      const px = p.x,
        py = p.y;
      for (let j = -reach, k = 0; k < len1; j++, k++) {
        const fx = Math.min(gwm, Math.max(0, px + nx * j * dt - 0.5)),
          fy = Math.min(ghm, Math.max(0, py + ny * j * dt - 0.5));
        const x0 = Math.floor(fx),
          y0 = Math.floor(fy);
        const x1 = Math.min(gwm, x0 + 1),
          y1 = Math.min(ghm, y0 + 1);
        const ax = fx - x0,
          ay = fy - y0,
          bx = 1 - ax,
          by = 1 - ay;
        const a = y0 * gw + x0,
          b = y0 * gw + x1,
          c = y1 * gw + x0,
          d = y1 * gw + x1;
        scr[o0 + k] =
          (g0[a] * bx + g0[b] * ax) * by + (g0[c] * bx + g0[d] * ax) * ay;
        scr[o1 + k] =
          (g1[a] * bx + g1[b] * ax) * by + (g1[c] * bx + g1[d] * ax) * ay;
        scr[o2 + k] =
          (g2[a] * bx + g2[b] * ax) * by + (g2[c] * bx + g2[d] * ax) * ay;
      }
      const sign = pr.sign,
        ro = stride * pi;
      for (let k = 0, m = maxH; k <= 2 * ns; k++, m++) {
        // a boundary shows in at least one colour channel (a yellow cell beside the white strip only differs in
        // blue), so the response is the best channel's
        let val = -Infinity;
        for (let o = o0, c = 0; c < 3; c++, o += stride)
          for (let bi = 0; bi < HS.length; bi++) {
            const d = scr[o + m + HS[bi]] - scr[o + m - HS[bi]];
            const z = (sign === 0 ? Math.abs(d) : sign * d) / lv.noise[bi];
            if (z > val) val = z;
          }
        rsp[ro + k] = val;
      }
    }
    // responses are in noise sigmas; the gate is 3 sigma
    const gate = 3;
    const obs: Obs[] = [];
    let nEdgeFound = 0,
      nEdgeAll = 0,
      nEndFound = [0, 0, 0],
      nEndAll = [0, 0, 0];
    // numeric Jacobian rows of the probe position w.r.t. the pose parameters
    const posPlus: Pt[][] = [];
    for (let j = 0; j < N; j++) {
      const v2 = vec.slice();
      v2[j] += POSE_STEPS[j];
      const H2 = poseHomography(v2, lv.k);
      posPlus.push(H2 ? probes.map((pr) => proj(H2, pr.u, pr.v)) : []);
    }
    probes.forEach((pr, i) => {
      const nS = nsOf[i];
      const r = rsp.subarray(stride * i, stride * i + 2 * nS + 1);
      const isEdgeLine = pr.dir === 'u';
      if (isEdgeLine) nEdgeAll++;
      else if (pr.group !== 'b') nEndAll[END_GROUP[pr.group]]++;
      let bi = 0;
      if (pr.dir === 'u') {
        for (let k = 1; k < r.length; k++) if (r[k] > r[bi]) bi = k;
      } else {
        // card ends: the edge above the gate nearest the model (the foot's far edge and the table must not win), or
        // for the foot and the row boundaries the strongest (`pick`)
        bi = -1;
        for (let k = 0; k < r.length; k++)
          if (
            r[k] > gate &&
            (k === 0 || r[k] > r[k - 1]) &&
            (k === r.length - 1 || r[k] >= r[k + 1]) &&
            (bi < 0 ||
              (pr.pick === 'strongest'
                ? r[k] > r[bi]
                : Math.abs(k - nS) < Math.abs(bi - nS)))
          )
            bi = k;
        if (bi < 0) return;
      }
      if (!(r[bi] > gate)) return;
      let t = (bi - nS) * dt;
      {
        // Localise in linear light: the edge response above only finds the edge (the gate and the noise model are
        // in the encoded levels, unchanged); where it lies is the maximum of the same difference of means taken in
        // linear light, in the colour channel and at the baseline that responded most. Optical blur and area
        // averaging are linear in radiance, so in encoded values the edge's midpoint is pulled toward the dark
        // side by the curve (a bright rim against a dark band moves by a fraction of a pixel).
        const reach = nS + maxH,
          len1 = 2 * reach + 1;
        const pf = [0, 1, 2].map((c) =>
          scr.subarray((3 * i + c) * stride, (3 * i + c) * stride + len1),
        );
        let bc = 0,
          bb = 0,
          bv = -Infinity;
        for (let c = 0; c < 3; c++)
          for (let q = 0; q < BASES.length; q++) {
            const h = Math.round(BASES[q] / 2 / dt);
            const d = pf[c][bi - nS + h + reach] - pf[c][bi - nS - h + reach];
            const z = (pr.sign === 0 ? Math.abs(d) : pr.sign * d) / lv.noise[q];
            if (z > bv) {
              bv = z;
              bc = c;
              bb = q;
            }
          }
        const h = Math.round(BASES[bb] / 2 / dt);
        // an edge of either sign (sign 0) is followed in the sign it has
        const sgn =
          pr.sign !== 0
            ? pr.sign
            : Math.sign(
                pf[bc][bi - nS + h + reach] - pf[bc][bi - nS - h + reach],
              ) || 1;
        const lin = (k: number) =>
          Math.fround(
            sample(
              lv.gl[bc],
              pos[i].x + pos[i].nx * (k - reach) * dt,
              pos[i].y + pos[i].ny * (k - reach) * dt,
            ),
          );
        const f = (k: number) => {
          const a = k + h + reach,
            b = k - h + reach;
          if (a < 0 || b < 0 || a >= len1 || b >= len1) return -Infinity;
          return sgn * (lin(a) - lin(b));
        };
        // the maximum within one baseline of the encoded maximum, then the parabola through its neighbours
        let k0 = bi - nS;
        for (let k = bi - nS - 2 * h; k <= bi - nS + 2 * h; k++)
          if (f(k) > f(k0)) k0 = k;
        t = k0 * dt;
        const a = f(k0 - 1),
          b = f(k0),
          c = f(k0 + 1);
        const den = a - 2 * b + c;
        if (Number.isFinite(a) && Number.isFinite(c) && den < 0)
          t += (dt * 0.5 * (a - c)) / den;
      }
      if (isEdgeLine) nEdgeFound++;
      else if (pr.group !== 'b') nEndFound[END_GROUP[pr.group]]++;
      const { nx, ny } = pos[i];
      const J: number[] = [];
      for (let j = 0; j < N; j++) {
        const pp = posPlus[j][i];
        J.push(
          pp
            ? ((pp.x - pos[i].x) * nx + (pp.y - pos[i].y) * ny) / POSE_STEPS[j]
            : 0,
        );
      }
      obs.push({ e: t, J, probe: i });
    });
    found = nEdgeAll ? nEdgeFound / nEdgeAll : 0;
    // each end must be supported on its own: the strip boundaries leave the card's length free
    foundEnds = Math.min(
      ...[0, 1, 2]
        .filter((g) => nEndAll[g] > 0)
        .map((g) => nEndFound[g] / nEndAll[g]),
    );
    foundAll =
      (nEdgeFound + nEndFound[0] + nEndFound[1] + nEndFound[2]) /
      (nEdgeAll + nEndAll[0] + nEndAll[1] + nEndAll[2]);
    if (obs.length < 12) {
      resMm = Infinity;
      found = 0;
      foundEnds = 0;
      foundAll = 0;
      break;
    }
    // robust scale and Tukey weights
    // (one scale per kind of probe: a strip boundary is a sharp step, a card end is the edge of a foot or the table,
    // so its residuals are larger; one pooled scale from the many boundary probes made every end an outlier)
    const scaleOf = (grp: Probe['group']) => {
      const e = obs
        .filter((o) => probes[o.probe].group === grp)
        .map((o) => o.e);
      if (e.length < 3) return Infinity;
      // MAD about zero, not about the median: the model is the reference, so a group whose edges all lie off it by the
      // same amount (a far end that is the shade, not the card) must show as outliers, not become its own centre
      const mad = 1.4826 * median(e.map((x) => Math.abs(x)));
      return Math.max(mad, dt / Math.sqrt(12));
    };
    const sigOf = {
      b: scaleOf('b'),
      foot: scaleOf('foot'),
      far: scaleOf('far'),
      row: scaleOf('row'),
    };
    const A = Array.from({ length: N }, () => new Array(N).fill(0));
    const b = new Array(N).fill(0);
    let inl = 0,
      ss = 0,
      sumW = 0,
      ssW = 0;
    for (const o of obs) {
      const sg = sigOf[probes[o.probe].group];
      const z = Number.isFinite(sg) ? o.e / (TUKEY_C * sg) : Infinity;
      const w = Math.abs(z) < 1 ? (1 - z * z) ** 2 : 0;
      if (w > 0) {
        inl++;
        ss += o.e * o.e;
        sumW += w;
        ssW += w * o.e * o.e;
      }
      for (let i = 0; i < N; i++) {
        b[i] += w * o.J[i] * o.e;
        for (let j = 0; j < N; j++) A[i][j] += w * o.J[i] * o.J[j];
      }
    }
    resMm = Math.sqrt(ss / Math.max(1, inl)) / pxmm;
    // s^2 = sum w e^2 / (sum w - parameters): the Tukey-weighted residual variance of the inlier probes
    s2 = Math.max(sumW > N ? ssW / (sumW - N) : s2, (dt * dt) / 12);
    // the lens's prior (MAP): one observation of each lens parameter, on the probes' scale
    for (let i = 0; i < 3; i++) {
      const at = LENS_AT + i;
      const prior = s2 / lens.sigma[i] ** 2;
      A[at][at] += prior;
      b[at] += prior * (lens.mean[i] - vec[at]);
    }
    // covariance of the parameters: the Gauss-Newton covariance of the weighted fit, s^2 (J^T W J)^-1. The probes are
    // treated as independent, which a boundary's many probes are not exactly (they share one edge), so this is a lower
    // bound; the G3 margin of 2 px absorbs the difference.
    const Ai = invert(A.map((r) => r.slice()));
    cov = Ai && sumW > N ? Ai.map((r) => r.map((v) => v * s2)) : undefined;
    for (let i = 0; i < N; i++) A[i][i] += 1e-3 * (A[i][i] + 1e-6) + 1e-9;
    const d = solve(A, b);
    if (!d) break;
    // a step moves no corner by more than the search window
    const before = poseCorners(vec, layout, lv.k);
    const moved = poseCorners(
      vec.map((x, i) => x + d[i]),
      layout,
      lv.k,
    );
    const mx =
      before && moved
        ? Math.max(
            ...moved.map((p, i) =>
              Math.hypot(p.x - before[i].x, p.y - before[i].y),
            ),
          )
        : Infinity;
    const lim = R;
    const f = mx > lim ? (Number.isFinite(mx) ? lim / mx : 0.1) : 1;
    const prev = vec;
    vec = vec.map((x, i) => x + d[i] * f);
    // Converged when the step is statistically insignificant: the Newton decrement d^T (J^T W J) d / s^2 is the
    // chi-square the step removes (the fit's own scale s^2 as in the covariance above), and under 1 % of one
    // degree of freedom is a step of a tenth of a standard error. A clipped step is never converged.
    const decrement = (step: number[]) => {
      let c = 0;
      for (let i = 0; i < N; i++)
        for (let j = 0; j < N; j++) c += step[i] * A[i][j] * step[j];
      return c / s2;
    };
    // (or when a step moves no corner by two thousandths of a pixel: where two parameters of
    // the lens and the pose trade against each other, the parameters still wander and the card stands)
    if (f === 1 && (decrement(d) < 0.01 || mx < 0.002)) break;
    // A limit cycle: the picked edges flip between two sets (a probe on the gate, a quantised sample) and the fit
    // alternates between two states for ever. It is the same test on the displacement over two steps: back where it
    // was two steps ago, to within a tenth of a standard error.
    if (before2 && decrement(vec.map((x, i) => x - before2![i])) < 0.01) break;
    before2 = prev;
  }
  return { vec, found, foundEnds, foundAll, residualMm: resMm, cov };
}

/** The face's corners under a pose, in the pixels of the picture scaled by `k`. */
function poseCorners(vec: number[], layout: CardLayout, k = 1): Quad | null {
  const H = poseHomography(vec, k);
  if (!H) return null;
  const { width: w, height: h } = layout;
  return [proj(H, 0, 0), proj(H, w, 0), proj(H, w, h), proj(H, 0, h)];
}

/** Covariance of the four corners (photo px^2) from the pose's, through the corners' derivatives. */
function cornerCov(
  vec: number[],
  cov: number[][],
  layout: CardLayout,
): number[][] | undefined {
  const at = (v: number[]) => {
    const c = poseCorners(v, layout);
    return c && cornersToVec(c);
  };
  const c0 = at(vec);
  const J = vec.map((_, j) => {
    const v = vec.slice();
    v[j] += POSE_STEPS[j];
    const c = at(v);
    return c && c0 ? c.map((x, i) => (x - c0[i]) / POSE_STEPS[j]) : null;
  });
  if (J.some((x) => !x)) return undefined;
  return Array.from({ length: 8 }, (_, r) =>
    Array.from({ length: 8 }, (_, c) => {
      let s = 0;
      for (let i = 0; i < POSE_PARAMS; i++)
        for (let j = 0; j < POSE_PARAMS; j++)
          s += J[i]![r] * cov[i][j] * J[j]![c];
      return s;
    }),
  );
}

// ---- verification -------------------------------------------------------------------------------------

/** Mean and standard error of the luma over a grid of points in a card rectangle. */
function readRect(
  g: Gray,
  H: number[],
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  nu = 8,
  nv = 4,
): { mean: number; se: number } {
  const xs: number[] = [];
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const p = proj(
        H,
        u0 + ((u1 - u0) * (i + 0.5)) / nu,
        v0 + ((v1 - v0) * (j + 0.5)) / nv,
      );
      if (p.x < 0 || p.y < 0 || p.x >= g.w || p.y >= g.h) continue;
      xs.push(sample(g, p.x, p.y));
    }
  if (!xs.length) return { mean: NaN, se: Infinity };
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  const v =
    xs.reduce((a, b) => a + (b - m) ** 2, 0) / Math.max(1, xs.length - 1);
  return { mean: m, se: Math.sqrt(v / xs.length) };
}

/**
 * Share of the cell interiors that are flat along u (no gated edge): the card's cells are plain colour, so a
 * pattern with edges inside the cell positions (a checkerboard, a barcode, a grid, texture) is not the card.
 * Each cell is scanned along u at four heights, a margin of the fit tolerance away from the strips.
 */
function flatCellShare(
  lv: Level,
  H: number[],
  layout: CardLayout,
  tolMm: number,
): number {
  const st = layout.strips;
  const gate = 3 * lv.noise[0];
  const c0 = proj(H, 0, 0),
    c1 = proj(H, 1, 0);
  const pxmm = Math.hypot(c1.x - c0.x, c1.y - c0.y);
  // the fit tolerance plus the blur footprint of the strip edges (3 sigma of the 1 px level blur)
  const margin = tolMm + 3 / pxmm;
  let flat = 0,
    n = 0;
  for (let i = 0; i + 1 < st.length; i++) {
    const a = st[i].u1 + margin,
      b = st[i + 1].u0 - margin;
    if (b <= a) continue;
    for (const f of [0.12, 0.37, 0.62, 0.87]) {
      const v = layout.height * f;
      const steps = Math.max(2, Math.floor(((b - a) * pxmm) / 0.5));
      let edge = false;
      for (let k = 0; k < steps && !edge; k++) {
        const u = a + ((b - a) * (k + 0.5)) / steps;
        const p = proj(H, u, v),
          q = proj(H, u + 0.25 / pxmm, v);
        for (let c = 0; c < 3; c++)
          if (
            Math.abs(sample(lv.g[c], q.x, q.y) - sample(lv.g[c], p.x, p.y)) *
              2 >
            gate
          )
            edge = true;
      }
      n++;
      if (!edge) flat++;
    }
  }
  return n ? flat / n : 1;
}

/**
 * The same share down the cells' height: a card with one row laid over a card with two finds the row boundary in the
 * middle of its cells.
 */
function flatHeightShare(
  lv: Level,
  H: number[],
  layout: CardLayout,
  tolMm: number,
): number {
  const st = layout.strips;
  const rows = layout.rows ?? 1;
  const rowH = layout.height / rows;
  const gate = 3 * lv.noise[0];
  const c0 = proj(H, layout.width / 2, 0),
    c1 = proj(H, layout.width / 2, 1);
  const pxmm = Math.hypot(c1.x - c0.x, c1.y - c0.y);
  const margin = tolMm + 3 / pxmm;
  let flat = 0,
    n = 0;
  for (let i = 0; i + 1 < st.length; i++)
    for (let r = 0; r < rows; r++) {
      const a = r * rowH + margin,
        b = (r + 1) * rowH - margin;
      if (b <= a) continue;
      for (const f of [0.25, 0.5, 0.75]) {
        const u = st[i].u1 + f * (st[i + 1].u0 - st[i].u1);
        const steps = Math.max(2, Math.floor(((b - a) * pxmm) / 0.5));
        let edge = false;
        for (let k = 0; k < steps && !edge; k++) {
          const v = a + ((b - a) * (k + 0.5)) / steps;
          const p = proj(H, u, v),
            q = proj(H, u, v + 0.25 / pxmm);
          for (let c = 0; c < 3; c++)
            if (
              Math.abs(sample(lv.g[c], q.x, q.y) - sample(lv.g[c], p.x, p.y)) *
                2 >
              gate
            )
              edge = true;
        }
        n++;
        if (!edge) flat++;
      }
    }
  return n ? flat / n : 1;
}

/**
 * Mean of the luma over a grid of points in a card rectangle, with a standard error for correlated pixels: the grid
 * oversamples the photo (the levels are blurred with sigma = 1 px), so the samples count as area / PIX_CORR
 * independent ones (guards.ts), never more than there are; and the 8-bit code steps add one code value / sqrt(12).
 */
function readBand(
  g: Gray,
  H: number[],
  u0: number,
  u1: number,
  v0: number,
  v1: number,
  pxPerMm: number,
): { mean: number; se: number } {
  const nu = 8,
    nv = 4;
  const r = readRect(g, H, u0, u1, v0, v1, nu, nv);
  const n = nu * nv;
  const nEff = Math.max(
    1,
    Math.min(n, ((u1 - u0) * (v1 - v0) * pxPerMm ** 2) / PIX_CORR),
  );
  return {
    mean: r.mean,
    se: Math.hypot(r.se * Math.sqrt(n / nEff), 1 / Math.sqrt(12)),
  };
}

/** Bands read inward from each strip end (stripsUniform): eight of 0.6 mm, 4.8 mm in all. */
const END_BANDS = 8;
const END_BAND_MM = 0.6;

/**
 * The fitted ends lie on the card: every band read inward from a strip's end is nearer that strip's own level (its
 * middle half) than the level of the nearest strip of the other colour. Beyond the foot's end is the black foot, which
 * shows in the white strips; beyond the top is the background, which shows in the white strips when it is dark and in
 * the black ones when it is bright. A step is looked for by its size (nearest reference), not by the pixel noise: the
 * light that enters a translucent strip at its open top makes it glow there (by half its level, fading over a few
 * millimetres), and fuzz on a black strip is many noise sigmas and means nothing. One spoiled strip is a glare spot.
 */
function stripsUniform(
  luma: Gray,
  H: number[],
  layout: CardLayout,
  marginMm: number,
  pxPerMm: number,
): boolean {
  const h = layout.height;
  const mids = layout.strips.map((s) => {
    const m = (s.u1 - s.u0) / 4;
    return {
      s,
      m,
      y: readRect(luma, H, s.u0 + m, s.u1 - m, h / 4, (3 * h) / 4).mean,
    };
  });
  const changed = mids.filter(({ s, m, y }) => {
    const c = (s.u0 + s.u1) / 2;
    const other = mids
      .filter((o) => o.s.kind !== s.kind)
      .sort(
        (a, b) =>
          Math.abs((a.s.u0 + a.s.u1) / 2 - c) -
          Math.abs((b.s.u0 + b.s.u1) / 2 - c),
      )[0];
    if (!other) return false;
    const mid = (y + other.y) / 2;
    return [1, -1].some((dir) =>
      Array.from(
        { length: END_BANDS },
        (_, i) => marginMm + i * END_BAND_MM,
      ).some((a) => {
        const [v0, v1] =
          dir > 0 ? [a, a + END_BAND_MM] : [h - a - END_BAND_MM, h - a];
        const r = readBand(luma, H, s.u0 + m, s.u1 - m, v0, v1, pxPerMm).mean;
        return !(s.kind === 'white' ? r > mid : r < mid);
      }),
    );
  }).length;
  return changed < 2;
}

/**
 * Whether the strips read the same on the card turned by half a turn: then every strip has a partner of its kind at
 * the mirrored position, the strips cannot tell the two orientations apart and only the foot can. Otherwise (a card
 * with an odd number of columns: black at one end, white at the other) the strips set the orientation.
 */
export function halfTurnSymmetric(layout: CardLayout): boolean {
  return layout.strips.every((s) =>
    layout.strips.some(
      (t) =>
        t.kind === s.kind &&
        Math.abs(t.u0 - (layout.width - s.u1)) < 1e-6 &&
        Math.abs(t.u1 - (layout.width - s.u0)) < 1e-6,
    ),
  );
}

/**
 * Smallest share of strip boundaries that must be found. The layout repeats: shifted by one period (black strip
 * to black strip, 29 mm) most boundaries land on another boundary of the same sign, so a copy of the pattern
 * displaced by a period still matches that many and is a fit that looks good on edges alone. Where the layout is
 * not half-turn symmetric the copy turned by half a turn (boundaries at width - u, signs reversed) and moved along
 * the card is a second such look-alike, at any shift including none. A genuine fit must beat the best such
 * self-match; and an M-estimator needs a majority anyway.
 */
export function minBoundaryShare(layout: CardLayout): number {
  const b = boundaries(layout);
  let best = 0;
  const matched = (copy: typeof b, P: number) =>
    copy.filter((x) =>
      b.some((y) => y.sign === x.sign && Math.abs(y.u - (x.u + P)) < 0.5),
    ).length;
  for (const j of b)
    for (const k of b) {
      const P = k.u - j.u;
      if (P <= 0.5 || j.sign !== k.sign) continue;
      best = Math.max(best, matched(b, P));
    }
  if (!halfTurnSymmetric(layout)) {
    const turned = b.map((x) => ({ u: layout.width - x.u, sign: -x.sign }));
    for (const j of turned)
      for (const k of b)
        if (j.sign === k.sign)
          best = Math.max(best, matched(turned, k.u - j.u));
  }
  return Math.max(0.5, (best + 1) / b.length);
}

/** The shift that maps the strips onto themselves (black strip to black strip), mm; undefined: fewer than two blacks. */
function periodOf(layout: CardLayout): number | undefined {
  const k = layout.strips.filter((s) => s.kind === 'black');
  return k.length > 1 ? k[1].u0 - k[0].u0 : undefined;
}

/** Bound on the hypotheses of one photo: a runaway guard, not a decision (a card has at most W / P + 1 shifts a side). */
const MAX_HYPOTHESES = 60;

/**
 * Log likelihood ratio of "the card stands here" against "background", from the strip boundaries. All placements are
 * compared on the same picture: a boundary position a placement does not claim is background under it, and those terms
 * cancel, so the ratios of two placements can be compared directly.
 *
 * Datum: per boundary, f = the share of its probes with an edge of the expected sign above the 3 sigma gate within the
 * window tolerance. Model: f is the share of a Bernoulli event with probability p1 on the card and p0 beside it.
 * p1 is estimated from this placement, p0 from the same probes on the lattice of 1 mm steps beyond both ends of the
 * card (at most one card width each side, inside the picture), both with one pseudo-count each way (Laplace). A
 * boundary counts as ONE observation however many probes it has: they lie on one physical edge.
 */
export function cardEvidence(
  lv: Level,
  layout: CardLayout,
  vec: number[],
  solid?: ReturnType<typeof posePoint>,
): { llr: number; longer: number[] } {
  const H = quadHomography(layout.width, layout.height, vecToCorners(vec));
  if (!H) return { llr: -Infinity, longer: [] };
  const vs = Array.from(
    { length: 12 },
    (_, i) => layout.height * (0.08 + (0.84 * i) / 11),
  );
  const { w, h } = lv.luma;
  const inside = (p: Pt) => p.x >= 0 && p.y >= 0 && p.x <= w && p.y <= h;
  /** strongest edge of `sign` (0: either) near p along r -> q (1 mm apart), in noise sigmas */
  const edge = (p: Pt, q: Pt, r: Pt, sign: number): number => {
    const len = Math.hypot(q.x - r.x, q.y - r.y) || 1;
    const nx = (q.x - r.x) / len,
      ny = (q.y - r.y) / len;
    const reach = Math.max(1, EVIDENCE_HALF_MM * len);
    let best = -Infinity;
    for (let t = -reach; t <= reach; t += 0.5)
      for (let c = 0; c < 3; c++)
        for (let b = 0; b < BASES.length; b++) {
          const e = BASES[b] / 2;
          const d =
            sample(lv.g[c], p.x + nx * (t + e), p.y + ny * (t + e)) -
            sample(lv.g[c], p.x + nx * (t - e), p.y + ny * (t - e));
          best = Math.max(best, (sign ? sign * d : Math.abs(d)) / lv.noise[b]);
        }
    return best;
  };
  /** share of probes at (u, v) that see an edge of `sign`; undefined: not in the picture */
  const share = (u: number, sign: number): number | undefined => {
    if (!(H[6] * u + 1 > 0.05)) return undefined;
    let hit = 0,
      n = 0;
    for (const v of vs) {
      const p = proj(H, u, v);
      if (!inside(p)) continue;
      n++;
      const q = proj(H, u + 0.5, v),
        r = proj(H, u - 0.5, v);
      if (edge(p, q, r, sign) > 3) hit++;
    }
    return n * 2 > vs.length ? hit / n : undefined;
  };
  const bd = boundaries(layout);
  // a boundary outside the picture is not seen: no edge there is what the background says too
  const on = bd.map((b) => share(b.u, b.sign) ?? 0);
  const off: number[] = [];
  // the lattice steps are 1 mm, the window 2 x 0.5 mm: neighbouring steps are separate windows
  for (let k = 2; k <= layout.width; k += 1)
    for (const u of [-k, layout.width + k])
      for (const sign of [-1, 1]) {
        const f = share(u, sign);
        if (f !== undefined) off.push(f);
      }
  // across the strips: the white strips end at the foot, the cells meet at the row boundary. Background: the same
  // probes inside the strips and the cells, where the card is plain, and up to one card height beyond the foot and the
  // top. A placement that takes a slice of the card for the whole of it has no such edges.
  const across = (
    u0: number,
    u1: number,
    v: number,
    sign: number,
  ): number | undefined => {
    let hit = 0,
      n = 0;
    for (const f of [0.25, 0.5, 0.75]) {
      const u = u0 + f * (u1 - u0);
      const p = proj(H, u, v),
        q = proj(H, u, v + 0.5),
        r = proj(H, u, v - 0.5);
      if (!inside(p)) continue;
      n++;
      if (edge(p, q, r, sign) > 3) hit++;
    }
    return n ? hit / n : undefined;
  };
  const vOn: number[] = [],
    vOff: number[] = [];
  const st = layout.strips;
  const rows = layout.rows ?? 1;
  const grid = Array.from(
    { length: Math.floor(3 * layout.height) + 1 },
    (_, i) => i - layout.height,
  );
  const marks = [
    0,
    layout.height,
    ...Array.from(
      { length: rows - 1 },
      (_, i) => (layout.height * (i + 1)) / rows,
    ),
  ];
  const cols: [number, number, number, number[]][] = [
    ...st
      .filter((s) => s.kind === 'white')
      .map((s): [number, number, number, number[]] => [
        s.u0,
        s.u1,
        -1,
        [layout.height],
      ]),
    ...st
      .slice(0, -1)
      .map((s, i): [number, number, number, number[]] => [
        s.u1,
        st[i + 1].u0,
        0,
        marks.slice(2),
      ]),
  ];
  for (const [u0, u1, sign, at] of cols) {
    for (const v of at) vOn.push(across(u0, u1, v, sign) ?? 0);
    for (const v of grid)
      if (marks.every((m) => Math.abs(m - v) >= 2)) {
        const f = across(u0, u1, v, sign);
        if (f !== undefined) vOff.push(f);
      }
  }
  // The next strip beyond either end (the strips alternate, one cell apart): does the picture show it? The two
  // boundaries' log likelihood ratio with the probabilities of this placement: above 0 a longer card explains the
  // picture better than this one.
  const longer = [0, 1].flatMap((end) => {
    const e = end ? st.length - 1 : 0,
      next = st[end ? e - 1 : 1];
    if (!next) return [];
    const gap = end ? st[e].u0 - next.u1 : next.u0 - st[e].u1,
      wide = next.u1 - next.u0;
    const u0 = end ? st[e].u1 + gap : st[e].u0 - gap - wide;
    const sg = next.kind === 'black' ? -1 : 1;
    const f = [share(u0, sg), share(u0 + wide, -sg)];
    if (f.some((x) => x === undefined)) return [];
    const p1 = shareMean(on),
      p0 = shareMean(off);
    if (p1 <= p0) return [];
    return [
      f.reduce<number>(
        (s, x) =>
          s + x! * Math.log(p1 / p0) + (1 - x!) * Math.log((1 - p1) / (1 - p0)),
        0,
      ),
    ];
  });
  // What only the solid has: the black foot, beyond v = height only, wider than the face and in front of it. The same
  // outline turned by half a turn puts it on the other side, so it tells the two ways up apart. Two things are seen of
  // it: it is dark (nearer the black strips' level than the white ones'), and it has a lower edge and two ends
  // that stick out beside the face. (The far edge of the top face is no observation: under either way up it falls near
  // the face's own edge.) Dark beyond a card's end is as likely as not when no foot is there (the cloth of the photo
  // instruction); the edges' background is that of the other crossing edges.
  const sOn: number[] = [],
    dark: number[] = [];
  if (solid) {
    const { footThickness, footFront, footSide } = CARD;
    const under = layout.height + footThickness;
    const level = (kind: 'black' | 'white') => {
      const means = st
        .filter((s) => s.kind === kind)
        .map(
          (s) =>
            readRect(
              lv.luma,
              H,
              s.u0,
              s.u1,
              layout.height * 0.25,
              layout.height * 0.75,
            ).mean,
        );
      return means.reduce((a, b) => a + b, 0) / means.length;
    };
    const mid = (level('black') + level('white')) / 2;
    /**
     * Share of the foot between u0 and u1 that reads dark, just below the face's plane: whatever of the foot (its ledge
     * or its front) the ray to such a point meets, it is black.
     */
    const front = (u0: number, u1: number) => {
      let hit = 0,
        n = 0;
      for (const f of [0.25, 0.5, 0.75])
        for (const t of [0.5, 0.75]) {
          const p = solid(
            u0 + f * (u1 - u0),
            layout.height + t * footThickness,
            0,
          );
          if (!p || !inside(p)) continue;
          n++;
          if (sample(lv.luma, p.x, p.y) < mid) hit++;
        }
      if (n) dark.push(hit / n);
    };
    /** share of three points along a segment with an edge within the window, crossing it towards `toward` */
    const line = (
      at: (f: number) => [number, number, number],
      toward: [number, number, number],
    ) => {
      let hit = 0,
        n = 0;
      for (const f of [0.25, 0.5, 0.75]) {
        const [u, v, d] = at(f);
        const [du, dv, dd] = toward;
        const p = solid(u, v, d),
          q = solid(u + du / 2, v + dv / 2, d + dd / 2),
          r = solid(u - du / 2, v - dv / 2, d - dd / 2);
        if (!p || !q || !r || !inside(p)) continue;
        n++;
        if (edge(p, q, r, 0) > 3) hit++;
      }
      if (n) sOn.push(hit / n);
    };
    const columns = st.flatMap((s, i) => {
      const next = st[i + 1];
      return next
        ? [
            [s.u0, s.u1],
            [s.u1, next.u0],
          ]
        : [[s.u0, s.u1]];
    });
    for (const [u0, u1] of columns) {
      front(u0, u1);
      line((f) => [u0 + f * (u1 - u0), under, -footFront], [0, 1, 0]);
    }
    front(-footSide, 0);
    front(layout.width, layout.width + footSide);
    for (const u of [-footSide, layout.width + footSide])
      line(
        (f) => [u, layout.height + f * footThickness, -footFront],
        [1, 0, 0],
      );
  }
  return {
    llr:
      bernoulliLlr(on, off) +
      bernoulliLlr(vOn, vOff) +
      bernoulliLlr(sOn, vOff) +
      bernoulliLlr(dark, [0.5]),
    longer,
  };
}

/** Mean share with one pseudo-count each way (Laplace). */
const shareMean = (a: number[]) =>
  (a.reduce((s, f) => s + f, 0) + 1) / (a.length + 2);

/** Log likelihood ratio of the shares `on` under their own probability against the background's (`off`). */
export function bernoulliLlr(on: number[], off: number[]): number {
  const p1 = shareMean(on),
    p0 = shareMean(off);
  if (p1 <= p0) return 0;
  const a = Math.log(p1 / p0),
    b = Math.log((1 - p1) / (1 - p0));
  return on.reduce((s, f) => s + f * a + (1 - f) * b, 0);
}
/** Half window of an evidence probe, mm: the last fine stage's search window (stagesFor). */
const EVIDENCE_HALF_MM = 0.5;

// ---- main ---------------------------------------------------------------------------------------------

// Search half-windows. Boundaries of the same sign are one cell apart (the card's 10 mm), boundaries of the
// opposite sign are never taken (the response is signed), so the first window is just under half the smallest
// same-sign gap (0.46 of it, 4.6 mm for the slim card, 6 mm at most); it then narrows with the fit. The end
// windows stay under half a row, so an end is never taken for the row boundary.
const NEAR_HALF = 0.46;
function stagesFor(layout: CardLayout): Stage[] {
  const b = boundaries(layout);
  let gap = Infinity;
  for (const p of b)
    for (const q of b)
      if (p !== q && p.sign === q.sign)
        gap = Math.min(gap, Math.abs(p.u - q.u));
  const r0 = Math.min(6, NEAR_HALF * gap);
  const rEnd0 = Math.min(6, NEAR_HALF * layout.height);
  // Iterations. Gauss-Newton runs to convergence (alignStage stops when the step is insignificant); the count is
  // only the bound on how long a step-limited fit may need. A step is clipped to the search radius r, and a seed
  // that is still a valid placement of the card is off by less than half the card's width (beyond that it is
  // another copy of the strip pattern, which the coarse search keeps as its own hypothesis), so ceil(W / 2 / r)
  // steps always suffice. (A fixed 5 to 8 stopped a yawed card's far end short, 37 px off, when the cell colours
  // gave the strip edges there little help; a period-displaced copy then outranked the true placement.)
  const it = (r: number) => Math.ceil(layout.width / 2 / r);
  return [
    { level: 0, r: r0, rEnd: rEnd0, iter: it(r0) },
    {
      level: 1,
      r: Math.min(3, r0),
      rEnd: Math.min(3, rEnd0),
      iter: it(Math.min(3, r0)),
    },
    { level: 1, r: 1.5, rEnd: 2, iter: it(1.5) },
    { level: 2, r: 0.8, rEnd: 1.5, iter: it(0.8) },
    { level: 2, r: 0.5, rEnd: 1, iter: it(0.5) },
  ];
}

/** The fine stages: the finest level. Only there is the height taken from the face's own features (buildProbes). */
const FINE_LEVEL = 2;

/** Margin of the narrowest sample window (card.ts CARD.kStripW / 2 - CARD.kWindowW / 2), mm. */
export const DETECT_TOLERANCE_MM = 0.9;

/**
 * Coarse hypotheses carried into the cheap first fine stage, and into the full fine stages. The slim card has
 * 9 strips (18 boundaries, 4 periods of 29 mm): a copy displaced by a period matches 14 of them, so with the old
 * 4 / 12 / 3 a yawed card (25 degrees) or a busy background kept the displaced copy among the survivors.
 */
const COARSE_KEEP = 8;
const CARRY_FIRST = 24;
const CARRY_FULL = 6;
/** Outlines fitted both ways up: the best by evidence and its two nearest whole-period copies. */
const TURNED = 3;

/**
 * Find the card in a photo. Refuses (no corners) when the strips are not found where the layout says;
 * `reasons` then says why.
 */
/**
 * Whether the card placed at `other` puts every patch and strip window of the card placed at `q` on that same patch or
 * strip: the two placements then agree about everything that is read.
 */
export function readWindows(
  layout: CardLayout,
  q: Quad,
): (other: Quad) => boolean {
  const { width, height, strips } = layout;
  const rows = layout.rows ?? 1;
  const rowH = height / rows;
  const H = quadHomography(width, height, q);
  type Box = { u0: number; u1: number; v0: number; v1: number };
  const corners = (h: number[], b: Box) => [
    proj(h, b.u0, b.v0),
    proj(h, b.u1, b.v0),
    proj(h, b.u1, b.v1),
    proj(h, b.u0, b.v1),
  ];
  const windows: { win: Box; on: Box }[] = [];
  for (let r = 0; r < rows; r++) {
    const vm = (r + 0.5) * rowH;
    const v = { v0: vm - CARD.patch / 2, v1: vm + CARD.patch / 2 };
    const on = { v0: r * rowH, v1: (r + 1) * rowH };
    strips.forEach((s, i) => {
      windows.push({
        win: stripWin(s, v.v0, v.v1),
        on: { u0: s.u0, u1: s.u1, ...on },
      });
      const next = strips[i + 1];
      if (!next) return;
      const um = (s.u1 + next.u0) / 2;
      windows.push({
        win: { u0: um - CARD.patch / 2, u1: um + CARD.patch / 2, ...v },
        on: { u0: s.u1, u1: next.u0, ...on },
      });
    });
  }
  return (other) => {
    const Ho = quadHomography(width, height, other);
    if (!H || !Ho) return false;
    return windows.every(({ win, on }) => {
      const face = corners(Ho, on);
      return corners(H, win).every((p) => {
        const side = face.map((a, i) => {
          const b = face[(i + 1) % 4];
          return Math.sign(
            (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x),
          );
        });
        return side.every((x) => x === side[0]);
      });
    });
  };
}

/** One coarse search: the strips of one direction in one picture. Independent of the others, so they can run apart. */
export interface SeedJob {
  pic: Gray;
  nu: Bundle;
  layout: CardLayout;
  scales: number[];
  /** noise of the coarse picture */
  noise: number;
}

export interface Seeded {
  quad: Quad;
  score: number;
}

/** What `detectCardSteps` hands out: how far it is (0..1) and, at `jobs`, work whose results it takes back. */
export interface CardStep {
  progress: number;
  /** the progress once the jobs are done */
  to: number;
  jobs?: SeedJob[];
}

export function runSeedJob({
  pic,
  nu,
  layout,
  scales,
  noise,
}: SeedJob): Seeded[] {
  const frame = rotateFrame(pic, nu);
  const cs = columnSums(frame.f);
  return coarseSearch(cs, frame.f.w, layout, scales, 3, COARSE_KEEP).map(
    (b) => {
      // ranked by the normalised correlation (one strong edge of the background is not a pattern); the noise term keeps
      // flat regions from scoring
      const score = patternScore(
        cs,
        frame.f.w,
        boundaries(layout),
        layout,
        b.wpx,
        b.q,
        b.tx,
        b.yc,
        noise,
      );
      // corners of the seed: left and right ends of the pattern, strip length from the perspective term
      const s = b.wpx / layout.width;
      const c = Math.sqrt(1 + b.q);
      const hl = layout.height * s * c,
        hr = (layout.height * s * c) / (1 + b.q);
      const quad: Quad = [
        frameToImage(nu, frame, b.tx, b.yc - hl / 2),
        frameToImage(nu, frame, b.tx + b.wpx, b.yc - hr / 2),
        frameToImage(nu, frame, b.tx + b.wpx, b.yc + hr / 2),
        frameToImage(nu, frame, b.tx, b.yc + hl / 2),
      ];
      return { quad, score };
    },
  );
}

export function detectCard(
  img: ImageLike,
  layout: CardLayout,
  opts: DetectOptions = {},
): CardDetection {
  const steps = detectCardSteps(img, layout, opts);
  let r = steps.next();
  while (!r.done) r = steps.next(r.value.jobs?.map(runSeedJob));
  return r.value;
}

/** `detectCard`, with its coarse searches handed out to the caller. */
export function* detectCardSteps(
  img: ImageLike,
  layout: CardLayout,
  opts: DetectOptions = {},
): Generator<CardStep, CardDetection, Seeded[][] | undefined> {
  const t0 = performance.now();
  const done = (
    d: Omit<CardDetection, 'stats'> & { found?: number; res?: number },
  ): CardDetection => {
    const { found, res, ...rest } = d;
    return {
      ...rest,
      stats:
        found === undefined
          ? undefined
          : { found, residualMm: res ?? Infinity, ms: performance.now() - t0 },
    };
  };
  const fail = (why: string): CardDetection =>
    done({ confidence: 0, reasons: [why] });
  if (img.width < 64 || img.height < 64) return fail('photo too small');

  const L = Math.max(img.width, img.height);
  const longs = [480, 1000, 1600].map((x) => Math.min(x, L));
  const dims = longs.map((l) => ({
    w: Math.max(2, Math.round((img.width * l) / L)),
    h: Math.max(2, Math.round((img.height * l) / L)),
  }));
  // finest level from the photo, the others from it
  const p2 = planesFromImage(img, dims[2].w, dims[2].h);
  const p1 = resizePlanes(p2, dims[1].w, dims[1].h);
  const p0 = resizePlanes(p1, dims[0].w, dims[0].h);
  // linear-light planes: the sRGB decoding (IEC 61966-2-1), then the same resampling and blur as the encoded planes
  const pls: Gray[][] = (() => {
    const lut = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      const c = i / 255;
      lut[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    }
    const { width: sw, data } = img;
    const l2 = areaResize(sw, img.height, dims[2].w, dims[2].h, 3, (y, out) => {
      let p = y * sw * 4;
      for (let x = 0; x < sw; x++, p += 4) {
        out[0][x] = lut[data[p] as number];
        out[1][x] = lut[data[p + 1] as number];
        out[2][x] = lut[data[p + 2] as number];
      }
    });
    const l1 = resizePlanes(l2, dims[1].w, dims[1].h);
    const l0 = resizePlanes(l1, dims[0].w, dims[0].h);
    return [l0, l1, l2];
  })();
  const levels: Level[] = [p0, p1, p2].map((p, li) => {
    const g = p.map((q) => blur(q));
    return {
      gl: pls[li].map((q) => blur(q)),
      g,
      luma: lumaOf(g),
      k: p[0].w / img.width,
      noise: BASES.map((d) => stepNoise(g, d)),
    };
  });

  // 1. coarse
  const c0 = lumaOf(levels[0].g);
  // Convergences searched. Along a card that spans the picture's long side L the strips' slope runs to k L / 2 at the
  // ends; the pattern still matches while the slope moves a strip boundary by less than half a black strip (1.5 mm) at
  // the ends of its 20 mm, that is a slope of 0.15: steps of kL = 2 x 0.15 / 0.5 = 0.6. The range is a camera pitched up
  // to 45 degrees at the main camera's focal length of 0.72 L (26 mm on 36 mm): kL = tan 45 / 0.72 = 1.4.
  const slope = blackWidth(layout) / 2 / (layout.height / 2);
  const kStep = (2 * slope) / 0.5 / Math.max(c0.w, c0.h);
  const kMax = 1 / 0.72 / Math.max(c0.w, c0.h);
  const conv: number[] = [];
  for (let k = 0; k - kStep / 2 < kMax; k += kStep) conv.push(k);
  const minFrac = opts.minCardFraction ?? 0.15;
  const sMin = (minFrac * c0.w) / layout.width,
    sMax = Math.max(c0.w, c0.h) / layout.width;
  const scales: number[] = [];
  for (let s = sMin; s <= sMax; s *= 1.04) scales.push(s);
  const lens = lensOf(img.width, img.height, opts.f35);
  interface Hyp {
    /** pose and lens (cardPose.ts) */
    vec: number[];
    found: number;
    ends: number;
    /** all probes pooled: the ranking of hypotheses */
    all: number;
    res: number;
    score: number;
    /** covariance of vec (alignStage) */
    cov?: number[][];
  }
  // A half-turn symmetric card looks the same along a direction and its opposite, so each line direction is searched
  // once, each seed starts the way up a photo mostly shows it (first corner above last) and the best outlines are
  // fitted the other way up too. Otherwise both senses of every direction are searched: the
  // matched filter's signed contrast then fixes the orientation.
  const symmetric = halfTurnSymmetric(layout);
  const fresh = { found: 0, ends: 0, all: 0, res: Infinity };
  /** a hypothesis from an outline in the photo's pixels, corners in card order */
  const fromQuad = (quad: Quad, score: number): Hyp[] => {
    const H = quadHomography(layout.width, layout.height, quad);
    const vec = H && poseFromHomography(H, lens);
    return vec ? [{ ...fresh, vec, score }] : [];
  };
  const turned = (h: Hyp): Hyp => ({
    ...h,
    ...fresh,
    vec: turnPose(h.vec, layout.width, layout.height),
    cov: undefined,
  });
  /** Seeds of the card in a coarse picture, best first; undefined: the picture has no straight edges. */
  function* search(
    pic: Gray,
    from: number,
    to: number,
  ): Generator<CardStep, Hyp[] | undefined, Seeded[][] | undefined> {
    const nus = bundles(pic, conv, 6);
    if (!nus.length) return undefined;
    const senses = symmetric
      ? nus
      : nus.flatMap((a) => [a, { ...a, nu: a.nu + Math.PI, k: -a.k }]);
    const jobs = senses.map((nu) => ({
      pic,
      nu,
      layout,
      scales,
      noise: levels[0].noise[0],
    }));
    const seeded = (yield { progress: from, to, jobs })!;
    return seeded
      .flat()
      .flatMap(({ quad, score }) =>
        fromQuad(
          (symmetric && quad[3].y < quad[0].y
            ? [quad[2], quad[3], quad[0], quad[1]]
            : quad
          ).map((p) => ({
            x: p.x / levels[0].k,
            y: p.y / levels[0].k,
          })) as Quad,
          score,
        ),
      )
      .sort((a, b) => b.score - a.score);
  }
  let hyps: Hyp[] = [];
  if (!opts.from) {
    const first = yield* search(c0, 0.05, 0.4);
    if (!first) return fail('no straight edges in the photo');
    if (!first.length) return fail('no strip pattern found');
    hyps = first;
  }
  if (opts.from) {
    // the clicks, as clicked and (for symmetric strips) turned
    hyps = fromQuad(opts.from, 1);
    if (symmetric) hyps = hyps.flatMap((h) => [h, turned(h)]);
  }
  hyps = hyps.slice(0, CARRY_FIRST);

  // 2. fine: stages in order; after the first stage only the hypotheses that found most strips go on
  const probes = [buildProbes(layout, false), buildProbes(layout, true)];
  const run = (h: Hyp, st: Stage) => {
    const r = alignStage(
      levels[st.level],
      layout,
      lens,
      h.vec,
      st,
      probes[st.level === FINE_LEVEL ? 1 : 0],
    );
    h.vec = r.vec;
    h.found = r.found;
    h.ends = r.foundEnds;
    h.all = r.foundAll;
    h.res = r.residualMm;
    h.cov = r.cov;
  };
  const STAGES = stagesFor(layout);
  const outlines = new Map<number[], Quad>();
  const pose = (h: Hyp): Quad => {
    let q = outlines.get(h.vec);
    if (!q) {
      q = poseCorners(h.vec, layout) ?? vecToCorners(new Array(8).fill(0));
      outlines.set(h.vec, q);
    }
    return q;
  };
  const farthest = (a: Quad, b: Quad) =>
    Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));
  /** one and the same placement, the same way up */
  const same = (a: Quad, b: Quad) =>
    farthest(a, b) <
    (blackWidth(layout) * Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y)) /
      layout.width;
  /** the same outline, whichever way up */
  const outline = (a: Quad, b: Quad) =>
    same(a, b) || same([a[2], a[3], a[0], a[1]], b);
  /** the full stages for the first `count` distinct outlines of `list` */
  const fit = (list: Hyp[], count: number): Hyp[] => {
    for (const h of list) run(h, STAGES[0]);
    list.sort((a, b) => b.all - a.all || a.res - b.res);
    // copies go before the cut, so that it keeps `count` different places
    const kept: Hyp[] = [];
    for (const h of list)
      if (kept.length < count && !kept.some((o) => outline(pose(o), pose(h))))
        kept.push(h);
    for (const h of kept) for (const st of STAGES.slice(1)) run(h, st);
    return kept;
  };
  yield { progress: 0.4, to: 0.4 };
  hyps = fit(hyps, CARRY_FULL);
  // 2b. The strips repeat, so a fit that sits on the pattern may sit on the wrong copy of it. Every placement moved
  // along the card by whole periods that still touches the picture is a hypothesis of its own, fitted from there.
  const P = periodOf(layout);
  /** `list` with every whole-period move of its fits, each fitted */
  const withMoves = (list: Hyp[]): Hyp[] => {
    const all = [...list];
    const queue = opts.from || !P ? [] : list.filter((h) => h.found >= 0.5);
    const seen = list.map(pose);
    while (queue.length && seen.length < MAX_HYPOTHESES) {
      const h = queue.shift()!;
      for (const m of [-1, 1]) {
        const moved: Hyp = {
          ...h,
          vec: shiftPose(h.vec, m * P!),
          cov: undefined,
        };
        const H1 = poseHomography(moved.vec);
        if (!H1) continue;
        const { width: w, height: hh } = layout;
        const z = [0, w].map((u) => H1[6] * u + 1);
        if (!(Math.min(...z) > 0.1)) continue;
        const q = pose(moved);
        const c = proj(H1, w / 2, hh / 2);
        if (c.x < 0 || c.y < 0 || c.x > img.width || c.y > img.height) continue;
        if (seen.some((s) => same(s, q))) continue;
        for (const st of STAGES.slice(2)) run(moved, st);
        const nq = pose(moved);
        if (seen.some((s) => same(s, nq))) continue;
        seen.push(nq);
        if (moved.found >= 0.5) queue.push(moved);
        all.push(moved);
      }
    }
    return all;
  };
  yield { progress: 0.5, to: 0.5 };
  hyps = withMoves(hyps);
  // 2c. One likelihood for all of them (cardEvidence), and what the solid says besides: the camera is above the surface
  // the card stands on. That is what tells the two ways up of one outline apart where the picture alone does not (a
  // dark cloth behind the card looks like its foot).
  const atFine = (h: Hyp) =>
    cornersToVec(pose(h)).map((x) => x * levels[FINE_LEVEL].k);
  const ev = new Map<Hyp, { llr: number; score: number; above: number }>();
  const weigh = (h: Hyp) => {
    const lv = levels[FINE_LEVEL];
    const llr = cardEvidence(
      lv,
      layout,
      atFine(h),
      // only a camera above the table sees the solid as it is predicted
      cameraMargin(h.vec, layout.height) > 0
        ? posePoint(h.vec, lv.k)
        : undefined,
    ).llr;
    const above = logCameraAbove(h.vec, h.cov, layout.height);
    // the posterior: the picture's likelihood, the camera's place and the lens's prior
    const prior = lens.mean.reduce(
      (sum, m, i) => sum - ((h.vec[LENS_AT + i] - m) / lens.sigma[i]) ** 2 / 2,
      0,
    );
    ev.set(h, { llr, above, score: llr + above + prior });
  };
  hyps.forEach(weigh);
  const rank = (a: Hyp, b: Hyp) =>
    ev.get(b)!.score - ev.get(a)!.score || a.res - b.res;
  hyps.sort(rank);
  /** the best outlines of `list` turned by half a turn and fitted, so that each stands both ways up */
  const bothWays = (list: Hyp[]) => {
    if (!symmetric) return;
    const best = list
      .filter(
        (h, i) => !list.slice(0, i).some((o) => outline(pose(o), pose(h))),
      )
      .slice(0, TURNED);
    for (const h of best) {
      const other = turned(h);
      for (const st of STAGES.slice(2)) run(other, st);
      hyps.push(other);
      weigh(other);
    }
    hyps.sort(rank);
  };
  // by the strips and rows, which read alike both ways up
  bothWays([...hyps].sort((a, b) => ev.get(b)!.llr - ev.get(a)!.llr));
  // A second look with the best placement painted over (deflation): a second card in the picture loses every place in
  // the first search to the shifted copies of the brighter one.
  const inQuad = (q: Quad, p: Pt) => {
    const t = q.map((a, i) => {
      const b = q[(i + 1) % 4];
      return Math.sign((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x));
    });
    return t.every((x) => x === t[0]);
  };
  const centre = (q: Quad) => ({
    x: q.reduce((a, p) => a + p.x, 0) / 4,
    y: q.reduce((a, p) => a + p.y, 0) / 4,
  });
  /** a card with its foot and its top face, which repeats the strips: a quarter of the card's height on every side */
  const whole = (q: Quad): Quad => {
    const Hq = quadHomography(layout.width, layout.height, q);
    const m = layout.height / 4;
    const { width: cw, height: ch } = layout;
    return Hq
      ? ([
          [-m, -m],
          [cw + m, -m],
          [cw + m, ch + m],
          [-m, ch + m],
        ].map(([u, v]) => proj(Hq, u, v)) as Quad)
      : q;
  };
  /** b is the band of a's own top face or foot: next to it and ending on the same two end lines, to a black strip */
  const band = (a: Quad, b: Quad) => {
    const mm = Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y) / layout.width;
    const toLine = (p: Pt, c: Pt, d: Pt) =>
      Math.abs((d.x - c.x) * (p.y - c.y) - (d.y - c.y) * (p.x - c.x)) /
      Math.hypot(d.x - c.x, d.y - c.y);
    return (
      inQuad(whole(a), centre(b)) &&
      [b, [b[2], b[3], b[0], b[1]]].some((t) =>
        t.every((p, i) => {
          const [c, d] = i === 0 || i === 3 ? [a[0], a[3]] : [a[1], a[2]];
          return toLine(p, c, d) < blackWidth(layout) * mm;
        }),
      )
    );
  };
  const apart = (a: Quad, b: Quad) =>
    !inQuad(a, centre(b)) &&
    !inQuad(b, centre(a)) &&
    !band(a, b) &&
    !band(b, a);
  // A best fit without a homography or a residual is refused as it is below, whatever a second look adds: it can only
  // contest the best placement, never replace it.
  const failed = !Number.isFinite(hyps[0].res);
  if (!opts.from && !failed) {
    const q0 = pose(hyps[0]);
    const pad = whole(q0).map((p) => ({
      x: p.x * levels[0].k,
      y: p.y * levels[0].k,
    })) as Quad;
    const rest: Gray = { ...c0, d: c0.d.slice() };
    {
      const level = median([...c0.d]);
      for (let y = 0; y < c0.h; y++)
        for (let x = 0; x < c0.w; x++)
          if (inQuad(pad, { x: x + 0.5, y: y + 0.5 }))
            rest.d[y * c0.w + x] = level;
    }
    yield { progress: 0.65, to: 0.65 };
    const more = ((yield* search(rest, 0.65, 0.95)) ?? [])
      .filter((h) => apart(q0, pose(h)))
      .slice(0, CARRY_FIRST / 2);
    for (const h of withMoves(fit(more, CARRY_FULL / 2))) {
      if (!apart(q0, pose(h))) continue;
      hyps.push(h);
      weigh(h);
    }
    hyps.sort(rank);
  }
  // fits that ended in one placement count once
  hyps = hyps.filter(
    (h, i) => !hyps.slice(0, i).some((o) => same(pose(o), pose(h))),
  );
  let chosen = hyps[0];
  const limit = Math.log((1 - GUARD_ALPHA) / GUARD_ALPHA);
  // corners the user clicked stand as clicked unless the picture decides the other way up
  if (opts.from && symmetric) {
    const asClicked = hyps.find((h) => same(opts.from!, pose(h)));
    if (asClicked && ev.get(chosen)!.score - ev.get(asClicked)!.score < limit)
      chosen = asClicked;
  }
  const best = chosen;
  const q = pose(best);
  // A placement that leaves every window of this one on the same patch and strip does not contest what is read (a fit
  // that takes in the top face or the foot, say), so it is no second place for the card.
  const reads = readWindows(layout, q);
  const rivals = hyps.filter((h) => h !== best && !outline(q, pose(h)));
  const turnedRound = hyps.filter((h) => h !== best && outline(q, pose(h)));

  // 3. verification on the finest level
  const lv = levels[2];
  const luma = lv.luma;
  const H = quadHomography(
    layout.width,
    layout.height,
    vecToCorners(cornersToVec(q).map((x) => x * lv.k)),
  );
  if (!H || failed)
    return done({
      confidence: 0,
      reasons: ['alignment failed'],
      candidate: q,
      found: best.found,
    });
  const reasons: string[] = [];
  // the posterior odds against every other placement together (equal priors), at the guards' error rate
  const own = ev.get(best)!;
  const against = (list: Hyp[]) =>
    list
      .filter((h) => !reads(pose(h)))
      .reduce((s, h) => s + Math.exp(ev.get(h)!.score - own.score), 0);
  const most = GUARD_ALPHA / (1 - GUARD_ALPHA);
  if (!(own.llr > limit))
    reasons.push('the pattern is not told from the background');
  if (!(against(rivals) < most))
    reasons.push('the pattern fits in more than one place');
  else if (!opts.from && !(against([...rivals, ...turnedRound]) < most))
    reasons.push('which way up the card is cannot be told');
  // strips that are not symmetric have chosen the way up: the fit must then leave the camera above the table
  if (!symmetric && own.above < Math.log(GUARD_ALPHA))
    reasons.push('the dark foot is on the wrong side for these strips');
  // a second whole card elsewhere in the picture: which one is meant is not in the picture
  const longer = cardEvidence(levels[FINE_LEVEL], layout, atFine(best)).longer;
  if (longer.some((x) => x > limit))
    reasons.push('the strips go on beyond the end of this card');
  const qBest = pose(best);
  const plainShare = (h: Hyp) => {
    const Hr = poseHomography(h.vec, lv.k);
    return Hr ? flatCellShare(lv, Hr, layout, DETECT_TOLERANCE_MM) : 0;
  };
  if (
    rivals.some((h) => {
      const r = pose(h);
      return (
        ev.get(h)!.llr > limit &&
        h.found >= minBoundaryShare(layout) &&
        h.ends >= 0.5 &&
        apart(qBest, r) &&
        // it is a card only if it has a card's plain patches (the same limit the chosen one has to pass)
        plainShare(h) >= 0.5
      );
    })
  )
    reasons.push('there is a second card in the photo');
  const cross = (a: Pt, b: Pt, c: Pt) =>
    (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
  const sg = [0, 1, 2, 3].map((i) =>
    Math.sign(cross(q[i], q[(i + 1) % 4], q[(i + 2) % 4])),
  );
  if (!sg.every((x) => x === sg[0] && x !== 0))
    reasons.push('the corners do not form a convex card');
  if (best.found < minBoundaryShare(layout))
    reasons.push(
      `only ${(best.found * 100).toFixed(0)} % of the strip edges were found`,
    );
  if (best.ends < 0.5)
    reasons.push(
      `only ${(best.ends * 100).toFixed(0)} % of the card's top and bottom edge was found`,
    );
  const past = (h: Hyp) =>
    pose(h).some(
      (p) =>
        p.x < -2 || p.y < -2 || p.x > img.width + 2 || p.y > img.height + 2,
    );
  // Where fewer than half the strip edges are found, no placement is the card as a whole (a cut card shows only a
  // part to fit), which placement comes first is decided by very little, and the edge of the photo is named when any
  // placement that stands out of the background reaches past it. Half is a stated assumption: it only picks the words
  // of a refusal.
  const partial =
    best.found < 0.5 && hyps.some((h) => ev.get(h)!.llr > limit && past(h));
  if (past(best) || partial)
    reasons.push('the card reaches past the edge of the photo');
  if (best.res > DETECT_TOLERANCE_MM)
    reasons.push(`strip edges fit to only ${best.res.toFixed(2)} mm`);
  const flat = flatCellShare(lv, H, layout, DETECT_TOLERANCE_MM);
  if (flat < 0.5)
    reasons.push(
      `only ${(flat * 100).toFixed(0)} % of the patch area is plain colour`,
    );
  const flatV = flatHeightShare(lv, H, layout, DETECT_TOLERANCE_MM);
  if (flatV < 0.5)
    reasons.push(
      `only ${(flatV * 100).toFixed(0)} % of the patches are plain down their height`,
    );
  const px = Math.hypot(
    proj(H, 1, 0).x - proj(H, 0, 0).x,
    proj(H, 1, 0).y - proj(H, 0, 0).y,
  );
  if (!stripsUniform(luma, H, layout, DETECT_TOLERANCE_MM + 3 / px, px))
    reasons.push(
      'the strips change along their length (the card ends are not where the fit put them)',
    );
  // strips read black and white in order, on the corners that are returned
  const ks: number[] = [],
    ws: number[] = [];
  for (const st of layout.strips) {
    const m = (st.u1 - st.u0) / 4;
    const r = readRect(
      luma,
      H,
      st.u0 + m,
      st.u1 - m,
      layout.height * 0.2,
      layout.height * 0.8,
    );
    (st.kind === 'black' ? ks : ws).push(r.mean);
  }
  if (ks.length && ws.length && !(Math.max(...ks) < Math.min(...ws)))
    reasons.push('the strips do not read black and white in order');
  const cov = best.cov && cornerCov(best.vec, best.cov, layout);
  if (reasons.length)
    return done({
      confidence: 0,
      reasons,
      candidate: q,
      found: best.found,
      res: best.res,
    });
  return done({
    corners: q,
    cov,
    homography: quadHomography(layout.width, layout.height, q)!,
    confidence:
      best.found * flat * Math.max(0, 1 - best.res / DETECT_TOLERANCE_MM),
    reasons,
    found: best.found,
    res: best.res,
  });
}
