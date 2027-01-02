// The app's card finder (tracker U.20/T.1). cardDetect.ts, which this file is a copy of, stays as it is: it is pinned
// by the registered evaluation. What differs:
//  a. coarse search over the strips' vanishing point and yaw (`bundles`, YAWS), ranked by normalised correlation;
//  b. the fit is the card's pose in space and the lens (cardPose.ts), not a free outline: the lens comes from the
//     photo's EXIF tag, and an outline that takes in the top face or the foot no longer fits;
//  c. one score, the likelihood of the edges of the solid card (cardScore.ts), fits the pose and compares places,
//     ways up and layouts.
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
//  2. Seed fit: model-based alignment of the pose and lens (6 + 3 parameters) by iteratively reweighted Gauss-Newton
//     (the classic RAPiD / model-tracking formulation). Features are searched along the model
//     normal at sub-pixel resolution: the strip boundaries as signed edges and the card's ends, with a search
//     window that shrinks as the fit tightens (scale space in card millimetres). Cell
//     colours are unknown, so the alignment uses only the strips (full height) and the card ends; direct
//     intensity alignment (ECC / Lucas-Kanade) would need the cell colours masked, which leaves exactly this.
//     Robust weights are Tukey's biweight (c = 4.685, 95 % efficiency at the normal).
//  3. Score (cardScore.ts): each seed is fitted on the solid's edges, then the best are moved along the card by the
//     strips' symmetries (one cell, a cell with its strips, a period, half a turn) until none is better, and once more
//     with the best painted over, which finds a second card.
//  4. Accepted when, at the guards' one error rate (odds 19 : 1), the evidence of the best place holds against the
//     background, against all other places and against the card turned round; 95 % of its posterior lies within the
//     tolerance of the reported corners; one column more or fewer explains the photo worse; there is no second card and
//     no corner past the photo's edge.
import { CARD } from './cardGeometry';
import {
  BASES,
  EDGE_GATE,
  photoClutter,
  sample,
  type CardLayout,
  type Gray,
  type Level,
} from './cardEdges';
import { stripWin } from './cardMeasure';
import {
  LENS_AT,
  lensOf,
  POSE_PARAMS,
  POSE_STEPS,
  poseFromHomography,
  poseHomography,
  shiftPose,
  turnPose,
  type Lens,
} from './cardPose';
import {
  cellOdds,
  fitPlace,
  resized,
  shareWithin,
  type Photo,
  type Place,
} from './cardScore';
import { GUARD_ALPHA } from './guards';
import type { ImageLike } from './measure';

export interface Pt {
  x: number;
  y: number;
}
export type Quad = [Pt, Pt, Pt, Pt];

export type { CardLayout, Gray };

export interface CardDetection {
  /** top left, top right, bottom right, bottom left of the card face; absent when refused */
  corners?: Quad;
  /** card mm to photo px, same convention as cardMeasure `cardHomography` (h33 = 1); absent when refused */
  homography?: number[];
  /** posterior share of the placements within the tolerance of `corners`; only meaningful with corners */
  confidence: number;
  /** why it was refused; empty when accepted */
  reasons: string[];
  /** the best hypothesis even when refused (for diagnostics and tests) */
  candidate?: Quad;
  /** share of the strips' measurement lines with their edge, and the RMS offset of those edges (mm) */
  stats?: { found: number; residualMm: number; ms: number };
  /**
   * Covariance (photo px^2, 8 x 8, in the order of `corners`: x0 y0 x1 y1 ...) of the corner coordinates from the
   * score's fit (cardScore.ts `refinePose`). Guard G3 (guards.ts) uses it.
   */
  cov?: number[][];
  /**
   * cells that a photo's corners are accepted with but that something covers (column between strips `col` and
   * `col` + 1, row from the top): their patches are not the card's
   */
  covered?: { row: number; col: number }[];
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
): { vec: number[]; foundAll: number; residualMm: number } {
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
  let foundAll = 0,
    resMm = Infinity;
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
    // responses are in noise sigmas
    const gate = EDGE_GATE;
    const obs: Obs[] = [];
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
    foundAll = obs.length / probes.length;
    if (obs.length < 12) {
      resMm = Infinity;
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
    // chi-square the step removes (the fit's own scale s^2, the weighted residual variance), and under 1 % of one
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
  return { vec, foundAll, residualMm: resMm };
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

/** The shift that maps the strips onto themselves (black strip to black strip), mm; undefined: fewer than two blacks. */
function periodOf(layout: CardLayout): number | undefined {
  const k = layout.strips.filter((s) => s.kind === 'black');
  return k.length > 1 ? k[1].u0 - k[0].u0 : undefined;
}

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

/** Find the card in a photo. Refuses (no corners) when it is not sure; `reasons` then says why. */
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

/** The photo at the three sizes the finder works on, the finest last. */
export function levelsOf(img: ImageLike): Level[] {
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
  return [p0, p1, p2].map((p, li) => {
    const g = p.map((q) => blur(q));
    return {
      gl: pls[li].map((q) => blur(q)),
      g,
      luma: lumaOf(g),
      k: p[0].w / img.width,
      noise: BASES.map((d) => stepNoise(g, d)),
    };
  });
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

  const levels = levelsOf(img);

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
  /** a seed of the search: a pose and lens (cardPose.ts), and what the seed fit ranks it by */
  interface Hyp {
    vec: number[];
    all: number;
    res: number;
    score: number;
  }
  // A half-turn symmetric card looks the same along a direction and its opposite, so each line direction is searched
  // once, each seed starts the way up a photo mostly shows it (first corner above last) and the best places are
  // fitted the other way up too. Otherwise both senses of every direction are searched: the
  // matched filter's signed contrast then fixes the orientation.
  const symmetric = halfTurnSymmetric(layout);
  /** a seed from an outline in the photo's pixels, corners in card order */
  const fromQuad = (quad: Quad, score: number): Hyp[] => {
    const H = quadHomography(layout.width, layout.height, quad);
    const vec = H && poseFromHomography(H, lens);
    return vec ? [{ vec, score, all: 0, res: Infinity }] : [];
  };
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
    hyps = first.slice(0, CARRY_FIRST);
  } else {
    // the clicks, as clicked and (for symmetric strips) turned
    hyps = fromQuad(opts.from, 1);
    if (symmetric)
      hyps = hyps.flatMap((h) => [
        h,
        { ...h, vec: turnPose(h.vec, layout.width, layout.height) },
      ]);
  }

  // 2. seed fits: the alignment stages, in order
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
    h.all = r.foundAll;
    h.res = r.residualMm;
  };
  const STAGES = stagesFor(layout);
  const outlines = new Map<number[], Quad>();
  const pose = ({ vec }: { vec: number[] }): Quad => {
    let q = outlines.get(vec);
    if (!q) {
      q = poseCorners(vec, layout) ?? vecToCorners(new Array(8).fill(0));
      outlines.set(vec, q);
    }
    return q;
  };
  const farthest = (a: Quad, b: Quad) =>
    Math.max(...a.map((p, i) => Math.hypot(p.x - b[i].x, p.y - b[i].y)));
  const pxPerMm = (a: Quad) =>
    Math.hypot(a[1].x - a[0].x, a[1].y - a[0].y) / layout.width;
  /** one and the same placement, the same way up */
  const same = (a: Quad, b: Quad) =>
    farthest(a, b) < blackWidth(layout) * pxPerMm(a);
  /** the same outline, whichever way up */
  const outline = (a: Quad, b: Quad) =>
    same(a, b) || same([a[2], a[3], a[0], a[1]], b);
  /** the same answer: every corner within the tolerance */
  const alike = (a: Quad, b: Quad) =>
    farthest(a, b) < DETECT_TOLERANCE_MM * pxPerMm(a);

  // 3. the score
  const photo: Photo = {
    lv: levels[FINE_LEVEL],
    lens,
    clutter: photoClutter(levels[FINE_LEVEL]),
    width: img.width,
    height: img.height,
    minFraction: minFrac,
  };
  /** every distinct placement fitted so far */
  const pool: Place[] = [];
  const add = (f: Place) => {
    const i = pool.findIndex((o) => alike(pose(o), pose(f)));
    if (i < 0) pool.push(f);
    else if (f.ev > pool[i].ev) pool[i] = f;
  };
  const byEvidence = (a: Place, b: Place) => b.ev - a.ev;
  /** fitted both ways, all edges at once and the face's own first; the better by the score */
  const fitBoth = (vec: number[]): Place => {
    const a = fitPlace(photo, layout, vec);
    const b = fitPlace(photo, layout, vec, { faceFirst: true });
    return b.ev > a.ev ? b : a;
  };
  const limit = Math.log((1 - GUARD_ALPHA) / GUARD_ALPHA);
  // moves along the card that put a strip edge on another one of the same sign
  const [s0, s1] = layout.strips;
  const gap = s1.u0 - s0.u1;
  const P = periodOf(layout);
  const hops = [
    gap,
    gap + (s0.u1 - s0.u0) + (s1.u1 - s1.u0),
    ...(P ? [P] : []),
  ];
  /**
   * The seeds through the alignment stages, the `count` best different places through the score, and those moved by
   * the strips' symmetries for as long as that finds something better. `second`: looking for a second card only.
   */
  const climb = (seeds: Hyp[], count: number, second: boolean) => {
    for (const h of seeds) run(h, STAGES[0]);
    seeds.sort((a, b) => b.all - a.all || a.res - b.res);
    const kept: Hyp[] = [];
    for (const h of seeds)
      if (kept.length < count && !kept.some((o) => outline(pose(o), pose(h))))
        kept.push(h);
    for (const h of kept) for (const st of STAGES.slice(1)) run(h, st);
    const mine = kept.map((h) => fitBoth(h.vec));
    mine.forEach(add);
    // best-first, until the three best places have been tried under every move; 24 bounds a runaway. Corners the
    // user clicked are not moved.
    const open = new Set(mine);
    for (let tries = 0; !opts.from && tries < 24; tries++) {
      const from = mine
        .sort(byEvidence)
        .slice(0, second ? 1 : 3)
        .find((f) => open.has(f));
      if (!from || (second && from.ev < limit)) break;
      open.delete(from);
      for (const vec of [
        ...hops.flatMap((d) => [
          shiftPose(from.vec, d),
          shiftPose(from.vec, -d),
        ]),
        ...(symmetric ? [turnPose(from.vec, layout.width, layout.height)] : []),
      ]) {
        if (!poseHomography(vec)) continue;
        if (pool.some((o) => same(pose(o), pose({ vec })))) continue;
        const f = fitPlace(photo, layout, vec);
        // a place already held, at least as well fitted (to one unit of log evidence)
        if (mine.some((o) => alike(pose(o), pose(f)) && o.ev >= f.ev - 1))
          continue;
        add(f);
        mine.push(f);
        open.add(f);
      }
    }
    // the best two once more, both ways
    for (const f of mine.sort(byEvidence).slice(0, 2)) add(fitBoth(f.vec));
  };
  yield { progress: 0.4, to: 0.4 };
  climb(hyps, opts.from ? hyps.length : CARRY_FULL, false);
  pool.sort(byEvidence);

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
  /** neither placement's middle lies in the other */
  const apart = (a: Quad, b: Quad) =>
    !inQuad(a, centre(b)) && !inQuad(b, centre(a));

  // A second look with the best place painted over (deflation): a second card in the picture loses every place in
  // the first search to the shifted copies of the brighter one. Painted out: half the card's height on every side,
  // more than its depth and its foot reach.
  const Hb = pool.length
    ? quadHomography(layout.width, layout.height, pose(pool[0]))
    : null;
  if (!opts.from && Hb) {
    const m = layout.height / 2,
      { width: cw, height: ch } = layout;
    const pad = [
      [-m, -m],
      [cw + m, -m],
      [cw + m, ch + m],
      [-m, ch + m],
    ].map(([u, v]) => {
      const p = proj(Hb, u, v);
      return { x: p.x * levels[0].k, y: p.y * levels[0].k };
    }) as Quad;
    const rest: Gray = { ...c0, d: c0.d.slice() };
    const level = median([...c0.d]);
    for (let y = 0; y < c0.h; y++)
      for (let x = 0; x < c0.w; x++)
        if (inQuad(pad, { x: x + 0.5, y: y + 0.5 }))
          rest.d[y * c0.w + x] = level;
    yield { progress: 0.65, to: 0.65 };
    const q0 = pose(pool[0]);
    const more = ((yield* search(rest, 0.65, 0.95)) ?? [])
      .filter((h) => apart(q0, pose(h)))
      .slice(0, CARRY_FIRST / 2);
    if (more.length) climb(more, CARRY_FULL / 2, true);
  }
  pool.sort(byEvidence);
  if (!pool.length) return fail('alignment failed');

  // 4. what is accepted
  let best = pool[0];
  // corners the user clicked stand as clicked unless the picture decides the other way up
  if (opts.from && symmetric) {
    const clicked = pool.find((f) => same(opts.from!, pose(f)));
    if (clicked && best.ev - clicked.ev < limit) best = clicked;
  }
  const q = pose(best);
  // A placement that leaves every window of this one on the same patch and strip does not contest what is read (a fit
  // that takes in the top face or the foot, say), so it is no second place for the card.
  const reads = readWindows(layout, q);
  const logSum = (list: Place[]) => {
    if (!list.length) return -Infinity;
    const most = Math.max(...list.map((f) => f.ev));
    return most + Math.log(list.reduce((s, f) => s + Math.exp(f.ev - most), 0));
  };
  const others = pool.filter((f) => f !== best);
  const rivals = others.filter((f) => !outline(q, pose(f)) && !reads(pose(f)));
  const turnedRound = others.filter((f) => outline(q, pose(f)));
  /** the posterior share of the placements within the tolerance of `f`'s corners, among `against` and its own fit */
  const nearness = (f: Place, against: Place[]) =>
    shareWithin(f, DETECT_TOLERANCE_MM) /
    (1 + against.reduce((s, o) => s + Math.exp(Math.min(50, o.ev - f.ev)), 0));
  // the way up of clicked corners is the user's
  const near = nearness(
    best,
    opts.from ? others.filter((f) => !outline(q, pose(f))) : others,
  );
  /**
   * How much better the card with one column more, or one fewer, explains the photo from the same spot, under the
   * same clutter (ln of the evidence ratio).
   */
  const columns = (f: Place) => {
    const fixed = { anneal: [0.2, 0], clutter: photo.clutter };
    const base = fitPlace(photo, layout, f.vec, fixed).ev;
    return [
      [1, 0],
      [0, 1],
      [1, 1],
      [-1, 0],
      [0, -1],
    ].flatMap(([left, right]) => {
      const r = resized(layout, left, right);
      return r
        ? [
            {
              longer: left + right > 0,
              gain:
                fitPlace(photo, r.layout, shiftPose(f.vec, r.du), fixed).ev -
                base,
            },
          ]
        : [];
    });
  };
  const alternatives = columns(best);
  const past = (f: Place) =>
    pose(f).some(
      (p) =>
        p.x < -2 || p.y < -2 || p.x > img.width + 2 || p.y > img.height + 2,
    );
  const reasons: string[] = [];
  if (!(best.ev > limit))
    reasons.push('the pattern is not told from the background');
  if (!(best.ev - logSum(rivals) > limit))
    reasons.push('the pattern fits in more than one place');
  if (!opts.from && !(best.ev - logSum(turnedRound) > limit))
    reasons.push('which way up the card is cannot be told');
  if (!(near >= 1 - GUARD_ALPHA)) reasons.push('corners not certain');
  if (alternatives.some((a) => a.longer && a.gain > -limit))
    reasons.push('a longer card fits');
  if (alternatives.some((a) => !a.longer && a.gain > -limit))
    reasons.push('a shorter card fits');
  // Where fewer than half the strip edges are found, no placement is the card as a whole (a cut card shows only a
  // part to fit), which placement comes first is decided by very little, and the edge of the photo is named when any
  // placement that stands out of the background reaches past it. Half is a stated assumption: it only picks the words
  // of a refusal.
  if (
    past(best) ||
    (reasons.length &&
      best.seen < 0.5 &&
      pool.some((f) => f.ev > limit && past(f)))
  )
    reasons.push('the card reaches past the edge of the photo');
  // A second whole card elsewhere in the picture (which one is meant is not in the picture): a place apart from this
  // one that would itself be accepted.
  const second = rivals.filter((f) => apart(q, pose(f))).sort(byEvidence)[0];
  if (
    !opts.from &&
    second &&
    second.ev > limit &&
    shareWithin(second, DETECT_TOLERANCE_MM) >= 1 - GUARD_ALPHA &&
    columns(second).every((a) => a.gain < -limit)
  )
    reasons.push('there is a second card in the photo');

  const stats = { found: best.seen, res: best.residualMm };
  if (reasons.length)
    return done({ confidence: 0, reasons, candidate: q, ...stats });
  return done({
    corners: q,
    cov: best.cov && cornerCov(best.vec, best.cov, layout),
    covered: cellOdds(photo, best).flatMap((cells, row) =>
      cells.flatMap((odds, col) => (odds < -limit ? [{ row, col }] : [])),
    ),
    homography: quadHomography(layout.width, layout.height, q)!,
    confidence: near,
    reasons,
    ...stats,
  });
}
