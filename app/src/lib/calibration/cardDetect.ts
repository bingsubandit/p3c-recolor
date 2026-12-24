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
//  2. Fine: model-based alignment of the full 8-parameter homography by iteratively reweighted Gauss-Newton on
//     the four corners (the classic RAPiD / model-tracking formulation). Features are searched along the model
//     normal at sub-pixel resolution: the strip boundaries as signed edges and the card's ends, with a search
//     window that shrinks as the fit tightens (scale space in card millimetres). Cell
//     colours are unknown, so the alignment uses only the strips (full height) and the card ends; direct
//     intensity alignment (ECC / Lucas-Kanade) would need the cell colours masked, which leaves exactly this.
//     Robust weights are Tukey's biweight (c = 4.685, 95 % efficiency at the normal).
//  3. Confidence: the fraction of expected strip-boundary samples found at the final stage must be a majority
//     (an M-estimator is only meaningful below the 50 % breakdown point), the robust residual must stay inside
//     the margin the strip sample windows have (card.ts CARD: kStripW / 2 - kWindowW / 2 = 0.9 mm), and the strips
//     must read in the right order (every black strip darker than every white strip).
import { chi2Upper, GUARD_ALPHA, invert, PIX_CORR } from './guards';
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
  /** why it was refused, or warnings when accepted (for example an uncertain card orientation) */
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

// ---- coarse stage -------------------------------------------------------------------------------------

/** Candidate directions (radians, mod pi) of the strong straight-edge normals, strongest first. */
function orientationPeaks(g: Gray, count: number): number[] {
  const bins = 180;
  const hist = new Float64Array(bins);
  const { w, h, d } = g;
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const gx = d[y * w + x + 1] - d[y * w + x - 1],
        gy = d[(y + 1) * w + x] - d[(y - 1) * w + x];
      const m = Math.hypot(gx, gy);
      if (m < 1e-6) continue;
      let a = Math.atan2(gy, gx);
      if (a < 0) a += Math.PI;
      if (a >= Math.PI) a -= Math.PI;
      hist[Math.min(bins - 1, Math.floor((a / Math.PI) * bins))] += m;
    }
  // circular Gaussian smoothing, sigma 2 bins (a perspective-spread bundle of lines stays one peak)
  const sm = new Float64Array(bins);
  for (let i = 0; i < bins; i++)
    for (let k = -6; k <= 6; k++)
      sm[i] += hist[(i + k + bins) % bins] * Math.exp(-(k * k) / 8);
  const order = [...sm.keys()]
    .filter(
      (i) => sm[i] >= sm[(i + bins - 1) % bins] && sm[i] > sm[(i + 1) % bins],
    )
    .sort((a, b) => sm[b] - sm[a]);
  const picked: number[] = [];
  for (const i of order) {
    if (picked.length >= count) break;
    if (
      picked.every(
        (j) => Math.min(Math.abs(i - j), bins - Math.abs(i - j)) >= 8,
      )
    )
      picked.push(i);
  }
  return picked.map((i) => ((i + 0.5) / bins) * Math.PI);
}

/** Frame in which direction `nu` (the strip normal) is +x and the strips run along +y. */
function rotateFrame(g: Gray, nu: number): { f: Gray; cx: number; cy: number } {
  const S = Math.ceil(Math.hypot(g.w, g.h));
  const c = Math.cos(nu),
    s = Math.sin(nu);
  const f = new Float32Array(S * S);
  const cx = g.w / 2,
    cy = g.h / 2,
    m = S / 2;
  const { w, h, d } = g;
  for (let yr = 0; yr < S; yr++) {
    const b = yr + 0.5 - m;
    for (let xr = 0; xr < S; xr++) {
      const a = xr + 0.5 - m;
      const x = cx + a * c - b * s,
        y = cy + a * s + b * c;
      if (x < 0.5 || y < 0.5 || x > w - 0.5 || y > h - 0.5) {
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
  nu: number,
  cand: { f: Gray; cx: number; cy: number },
  x: number,
  y: number,
): Pt {
  const c = Math.cos(nu),
    s = Math.sin(nu),
    m = cand.f.w / 2;
  const a = x - m,
    b = y - m;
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
): number {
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
    sc += (b.sign * (at(x, y1) - at(x, y0))) / hp;
  }
  return sc;
}

interface Seed {
  wpx: number;
  q: number;
  tx: number;
  yc: number;
  score: number;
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
    const offs = Int32Array.from(bd, (b) => Math.round(b.u * s));
    const sgn = Float64Array.from(bd, (b) => b.sign);
    const hh = Math.round(hp / 2);
    const nb = offs.length;
    const nx = S - offs[nb - 1];
    const nBins =
      nx > 0 ? Math.floor(((Math.ceil(nx / step) - 1) * step) / binW) + 1 : 0;
    const bs = new Float64Array(nBins),
      bt = new Int32Array(nBins),
      by = new Int32Array(nBins).fill(-1);
    const diff = new Float64Array(S);
    const den = Math.max(1, 2 * hh);
    for (let yc = hh + 1; yc + hh < S - 1; yc += step) {
      const r0 = (yc - hh) * S,
        r1 = (yc + hh) * S;
      for (let x = 0; x < S; x++) diff[x] = cs[r1 + x] - cs[r0 + x];
      for (let tx = 0; tx < nx; tx += step) {
        let sc = 0;
        for (let k = 0; k < nb; k++) sc += sgn[k] * diff[tx + offs[k]];
        sc /= den;
        const key = Math.floor(tx / binW);
        if (by[key] < 0 || sc > bs[key]) {
          bs[key] = sc;
          bt[key] = tx;
          by[key] = yc;
        }
      }
    }
    const bins: Seed[] = [];
    for (let k = 0; k < nBins; k++)
      if (by[k] >= 0)
        bins.push({ wpx, q: 0, tx: bt[k], yc: by[k], score: bs[k] });
    for (const m of bins) if (m.score > 0) all.push(m);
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
          Math.abs(Math.log(o.wpx / m.wpx)) > 0.08,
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
          const q = Math.max(-0.5, Math.min(0.5, best.q + kq * steps.q));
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
 * the row boundary). The black foot sits in front of the face, beyond one end (`foot`: +1 beyond v = height, -1
 * beyond v = 0). Going out of the face: a white strip always gets darker (the foot, or the surroundings), a black
 * strip gets lighter into the surroundings (no edge into the foot, so no probe there). The signs are of dI/dv.
 */
function buildProbes(layout: CardLayout, foot: 1 | -1, fine: boolean): Probe[] {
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
        if (out === foot) {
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
 * One alignment stage on one pyramid level: iteratively reweighted Gauss-Newton on the eight corner
 * coordinates. `vec` is in the level's pixels.
 */
/** Index of a card-end probe group in the found-share counters (the strip boundaries have their own counters). */
const END_GROUP = { foot: 0, far: 1, row: 2 } as const;
function alignStage(
  lv: Level,
  layout: CardLayout,
  vec0: number[],
  stage: Stage,
  probes: Probe[],
): {
  vec: number[];
  found: number;
  foundEnds: number;
  foundAll: number;
  residualMm: number;
  /** covariance of `vec` (level px^2), from the last iteration's Jacobian and Tukey weights; undefined when not estimable */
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
  let before2: number[] | undefined;
  for (let it = 0; it < stage.iter; it++) {
    const H = quadHomography(layout.width, layout.height, vecToCorners(vec));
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
    // numeric Jacobian rows of the probe position w.r.t. the 8 corner coordinates
    const posPlus: Pt[][] = [];
    for (let j = 0; j < 8; j++) {
      const v2 = vec.slice();
      v2[j] += 0.5;
      const H2 = quadHomography(layout.width, layout.height, vecToCorners(v2));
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
      for (let j = 0; j < 8; j++) {
        const pp = posPlus[j][i];
        J.push(
          pp ? ((pp.x - pos[i].x) * nx + (pp.y - pos[i].y) * ny) / 0.5 : 0,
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
    const A = Array.from({ length: 8 }, () => new Array(8).fill(0));
    const b = new Array(8).fill(0);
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
      for (let i = 0; i < 8; i++) {
        b[i] += w * o.J[i] * o.e;
        for (let j = 0; j < 8; j++) A[i][j] += w * o.J[i] * o.J[j];
      }
    }
    resMm = Math.sqrt(ss / Math.max(1, inl)) / pxmm;
    // covariance of the corner coordinates (the detector has none of its own): the Gauss-Newton covariance of the
    // weighted fit, s^2 (J^T W J)^-1, with s^2 = sum w e^2 / (sum w - 8): the Tukey-weighted residual variance of the
    // inlier probes, 8 parameters fitted. The probes are treated as independent, which a boundary's many probes are
    // not exactly (they share one edge), so this is a lower bound; the G3 margin of 2 px absorbs the difference.
    const Ai = invert(A.map((r) => r.slice()));
    cov =
      Ai && sumW > 8
        ? Ai.map((r) => r.map((v) => (v * ssW) / (sumW - 8)))
        : undefined;
    for (let i = 0; i < 8; i++) A[i][i] += 1e-3 * (A[i][i] + 1e-6) + 1e-9;
    const d = solve(A, b);
    if (!d) break;
    const mx = Math.max(...d.map(Math.abs));
    const lim = R;
    const f = mx > lim ? lim / mx : 1;
    const prev = vec;
    vec = vec.map((x, i) => x + d[i] * f);
    // Converged when the step is statistically insignificant: the Newton decrement d^T (J^T W J) d / s^2 is the
    // chi-square the step removes (the fit's own scale s^2 as in the covariance above), and under 1 % of one
    // degree of freedom is a step of a tenth of a standard error. A clipped step is never converged.
    const s2 = Math.max(sumW > 8 ? ssW / (sumW - 8) : 0, (dt * dt) / 12);
    const decrement = (step: number[]) => {
      let c = 0;
      for (let i = 0; i < 8; i++)
        for (let j = 0; j < 8; j++) c += step[i] * A[i][j] * step[j];
      return c / s2;
    };
    if (f === 1 && decrement(d) < 0.01) break;
    // A limit cycle: the picked edges flip between two sets (a probe on the gate, a quantised sample) and the fit
    // alternates between two states for ever. It is the same test on the displacement over two steps: back where it
    // was two steps ago, to within a tenth of a standard error.
    if (before2 && decrement(vec.map((x, i) => x - before2![i])) < 0.01) break;
    before2 = prev;
  }
  return { vec, found, foundEnds, foundAll, residualMm: resMm, cov };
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
 * Chi-square of a weighted least-squares quadratic through points (x, y +- se): the misfit left when the smoothest
 * shading a light source casts over a few millimetres (a constant, a gradient and a curvature) is taken out.
 */
export function quadraticMisfit(
  x: readonly number[],
  y: readonly number[],
  se: readonly number[],
): number {
  const A = [0, 1, 2].map(() => [0, 0, 0]);
  const b = [0, 0, 0];
  x.forEach((xi, i) => {
    const f = [1, xi, xi * xi];
    const w = 1 / se[i] ** 2;
    for (let r = 0; r < 3; r++) {
      b[r] += w * f[r] * y[i];
      for (let c = 0; c < 3; c++) A[r][c] += w * f[r] * f[c];
    }
  });
  const Ai = invert(A);
  if (!Ai) return Infinity;
  const p = Ai.map((row) => row.reduce((s, v, c) => s + v * b[c], 0));
  return x.reduce(
    (s, xi, i) => s + ((y[i] - p[0] - p[1] * xi - p[2] * xi * xi) / se[i]) ** 2,
    0,
  );
}

/**
 * Every strip must be plain near its two ends: the strips are plain full-height bars, so a step near an end means
 * the fitted end lies off the card (in the foot or the background, or inside it) by more than the margin. The
 * light is not even along a strip (a window or a lamp shades a 20 mm strip by several per cent), so the ends are not
 * compared with the middle by a fixed percentage. Instead eight bands of 0.6 mm are read inward from each end and a
 * quadratic in the distance from the end (smooth shading, whatever its strength) is fitted through them; the
 * misfit is a chi-square with 8 - 3 = 5 degrees of freedom, refused above its limit at 5 % over the 2 N ends
 * (Bonferroni). A step anywhere in the bands (the true end, or a shadow edge, which the cells' own G4 would refuse as
 * well) is not quadratic. An end off by more than the 4.8 mm of the bands has no edge where the fit put the card's
 * top or bottom and is caught by the share of end edges found.
 */
function stripsUniform(
  luma: Gray,
  H: number[],
  layout: CardLayout,
  marginMm: number,
  pxPerMm: number,
): boolean {
  const h = layout.height;
  const nEnds = 2 * layout.strips.length;
  const limit = chi2Upper(END_BANDS - 3, GUARD_ALPHA / nEnds);
  const xs = Array.from(
    { length: END_BANDS },
    (_, i) => (i + 0.5) * END_BAND_MM,
  );
  // one glare spot spoils one strip (a strip is at most 6 mm wide, the spot is not wider than the card is tall); a
  // fitted end off the card spoils the strips along most of its length, so the fit is refused when two change
  const changed = layout.strips.filter((s) => {
    const m = (s.u1 - s.u0) / 4;
    return [1, -1].some((dir) => {
      const r = xs.map((x) => {
        const a = marginMm + x - END_BAND_MM / 2;
        const [v0, v1] =
          dir > 0 ? [a, a + END_BAND_MM] : [h - a - END_BAND_MM, h - a];
        return readBand(luma, H, s.u0 + m, s.u1 - m, v0, v1, pxPerMm);
      });
      const chi2 = quadraticMisfit(
        xs,
        r.map((q) => q.mean),
        r.map((q) => q.se),
      );
      return !(chi2 <= limit);
    });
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

/**
 * The two bands beside the card's ends, 1 mm wide at 0.4 mm from the end: below v = height and above v = 0. The black
 * foot sits in front of the face, so the band beyond the foot's end is darker than the band beyond the other end.
 */
function endBands(luma: Gray, H: number[], layout: CardLayout) {
  const below = readRect(
    luma,
    H,
    0,
    layout.width,
    layout.height + 0.4,
    layout.height + 1.4,
    40,
    3,
  );
  const above = readRect(luma, H, 0, layout.width, -1.4, -0.4, 40, 3);
  return { below, above };
}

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
 * Find the card in a photo. Refuses (no corners) when the strips are not found where the layout says;
 * `reasons` then says why.
 */
export function detectCard(
  img: ImageLike,
  layout: CardLayout,
  opts: DetectOptions = {},
): CardDetection {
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
  const nus = orientationPeaks(c0, 6);
  if (!nus.length) return fail('no straight edges in the photo');
  const minFrac = opts.minCardFraction ?? 0.15;
  const sMin = (minFrac * c0.w) / layout.width,
    sMax = Math.max(c0.w, c0.h) / layout.width;
  const scales: number[] = [];
  for (let s = sMin; s <= sMax; s *= 1.04) scales.push(s);
  interface Hyp {
    vec: number[];
    found: number;
    ends: number;
    /** all probes pooled: the ranking of hypotheses */
    all: number;
    res: number;
    cur: number;
    score: number;
    /** which end the foot is beyond (1: v = height) */
    foot: 1 | -1;
    /** covariance of vec at its level (alignStage) */
    cov?: number[][];
  }
  let hyps: Hyp[] = [];
  // A half-turn symmetric card looks the same along a direction and its opposite, so each line direction is searched
  // once and both ends are tried as the foot. Otherwise both senses of every direction are searched with the foot
  // at v = height: the matched filter's signed contrast then fixes the orientation.
  const symmetric = halfTurnSymmetric(layout);
  const feet = symmetric ? ([1, -1] as const) : ([1] as const);
  for (const nu of symmetric ? nus : nus.flatMap((a) => [a, a + Math.PI])) {
    const frame = rotateFrame(c0, nu);
    const cs = columnSums(frame.f);
    for (const b of coarseSearch(
      cs,
      frame.f.w,
      layout,
      scales,
      3,
      COARSE_KEEP,
    )) {
      // corners of the seed: left and right ends of the pattern, strip length from the perspective term
      const s = b.wpx / layout.width;
      const c = Math.sqrt(1 + b.q);
      const hl = layout.height * s * c,
        hr = (layout.height * s * c) / (1 + b.q);
      const q0: Quad = [
        frameToImage(nu, frame, b.tx, b.yc - hl / 2),
        frameToImage(nu, frame, b.tx + b.wpx, b.yc - hr / 2),
        frameToImage(nu, frame, b.tx + b.wpx, b.yc + hr / 2),
        frameToImage(nu, frame, b.tx, b.yc + hl / 2),
      ];
      for (const foot of feet)
        hyps.push({
          vec: cornersToVec(q0),
          found: 0,
          ends: 0,
          all: 0,
          res: Infinity,
          cur: 0,
          score: b.score,
          foot,
        });
    }
  }
  if (!hyps.length) return fail('no strip pattern found');
  if (opts.from)
    hyps = feet.map((foot) => ({
      vec: cornersToVec(opts.from!).map((x) => x * levels[0].k),
      found: 0,
      ends: 0,
      all: 0,
      res: Infinity,
      cur: 0,
      score: 1,
      foot,
    }));
  hyps.sort((a, b) => b.score - a.score);
  hyps = hyps.slice(0, CARRY_FIRST);

  // 2. fine: stages in order; after the first stage only the hypotheses that found most strips go on
  const probes = [false, true].map((fine) => [
    buildProbes(layout, 1, fine),
    buildProbes(layout, -1, fine),
  ]);
  const run = (h: Hyp, st: Stage) => {
    const k = levels[st.level].k / levels[h.cur].k;
    const v = h.vec.map((x) => x * k);
    const r = alignStage(
      levels[st.level],
      layout,
      v,
      st,
      probes[st.level === FINE_LEVEL ? 1 : 0][h.foot === 1 ? 0 : 1],
    );
    h.vec = r.vec;
    h.cur = st.level;
    h.found = r.found;
    h.ends = r.foundEnds;
    h.all = r.foundAll;
    h.res = r.residualMm;
    h.cov = r.cov;
  };
  const STAGES = stagesFor(layout);
  for (const h of hyps) run(h, STAGES[0]);
  hyps.sort((a, b) => b.all - a.all || a.res - b.res);
  hyps = hyps.slice(0, CARRY_FULL);
  for (const h of hyps) for (const st of STAGES.slice(1)) run(h, st);
  // Symmetric strips: which end is the foot decides before the fit's quality does: with the light from behind, the wrong orientation
  // can fit the strips as well as the right one (they are symmetric), and only the foot tells them apart. The test
  // is the one that sets the output order below (the band beyond the foot's end is darker than the band beyond the
  // other end); a hypothesis that passes it ranks first, then the share of edges found, then the residual.
  const footSeen = new Map(
    (symmetric ? hyps : []).map((h) => {
      const Hh = quadHomography(
        layout.width,
        layout.height,
        vecToCorners(h.vec),
      );
      if (!Hh) return [h, 0] as const;
      const { below, above } = endBands(levels[h.cur].luma, Hh, layout);
      return [
        h,
        (h.foot === 1 ? below.mean < above.mean : above.mean < below.mean)
          ? 1
          : 0,
      ] as const;
    }),
  );
  hyps.sort(
    (a, b) =>
      (footSeen.get(b) ?? 0) - (footSeen.get(a) ?? 0) ||
      b.all - a.all ||
      a.res - b.res,
  );
  const best = hyps[0];
  const q = vecToCorners(best.vec.map((x) => x / levels[best.cur].k));

  // 3. verification on the finest level
  const lv = levels[2];
  const luma = lv.luma;
  const H = quadHomography(layout.width, layout.height, vecToCorners(best.vec));
  if (!H || !Number.isFinite(best.res))
    return done({
      confidence: 0,
      reasons: ['alignment failed'],
      candidate: q,
      found: best.found,
    });
  const reasons: string[] = [];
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
  if (
    q.some(
      (p) =>
        p.x < -2 || p.y < -2 || p.x > img.width + 2 || p.y > img.height + 2,
    )
  )
    reasons.push('the card reaches past the edge of the photo');
  if (best.res > DETECT_TOLERANCE_MM)
    reasons.push(`strip edges fit to only ${best.res.toFixed(2)} mm`);
  const flat = flatCellShare(lv, H, layout, DETECT_TOLERANCE_MM);
  if (flat < 0.5)
    reasons.push(
      `only ${(flat * 100).toFixed(0)} % of the patch area is plain colour`,
    );
  const px = Math.hypot(
    proj(H, 1, 0).x - proj(H, 0, 0).x,
    proj(H, 1, 0).y - proj(H, 0, 0).y,
  );
  if (!stripsUniform(luma, H, layout, DETECT_TOLERANCE_MM + 3 / px, px))
    reasons.push(
      'the strips change along their length (the card ends are not where the fit put them)',
    );
  // orientation: the dark foot sits below the face, the surroundings above are lighter
  const { below, above } = endBands(luma, H, layout);
  const se = Math.hypot(below.se, above.se);
  const sure = Math.abs(above.mean - below.mean) > 3 * se;
  const darkAbove = above.mean < below.mean;
  // the strips read on the card as fitted (symmetric strips read the same set in both orientations)
  const stripMeans = (corners: Quad) => {
    const Hs = quadHomography(layout.width, layout.height, corners)!;
    const ks: number[] = [],
      ws: number[] = [];
    for (const s of layout.strips) {
      const m = (s.u1 - s.u0) / 4;
      const r = readRect(
        luma,
        Hs,
        s.u0 + m,
        s.u1 - m,
        layout.height * 0.2,
        layout.height * 0.8,
      );
      (s.kind === 'black' ? ks : ws).push(r.mean);
    }
    return { ks, ws };
  };
  // Which end is the foot. The foot test needs the background beyond the top to be lighter than the foot; a dark cloth
  // behind the card (the photo instruction) can be darker, and the test then turns the card. So when BOTH end bands
  // are nearer the black strips than the white ones (nearest reference, no tuned level), neither brightness is
  // evidence, and the card stands as it does in the upright photo: its first corner above its last. Only where the
  // card's sides are nearer vertical than horizontal in the photo (nearest quarter turn); else the foot decides.
  const own = vecToCorners(best.vec);
  const { ks: k0, ws: w0 } = stripMeans(own);
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const mid = k0.length && w0.length ? (mean(k0) + mean(w0)) / 2 : -Infinity;
  const downX = own[3].x - own[0].x;
  const downY = own[3].y - own[0].y;
  const byGeometry =
    below.mean < mid && above.mean < mid && Math.abs(downY) > Math.abs(downX);
  // symmetric strips: the foot (or the upright photo) chooses between the two orientations; otherwise the strips have
  // chosen, and a foot that clearly says the opposite means the fit is wrong
  const flip = symmetric && (byGeometry ? downY < 0 : darkAbove);
  if (!symmetric && darkAbove && sure)
    reasons.push('the dark foot is on the wrong side for these strips');
  const turn = (c: Quad): Quad => (flip ? [c[2], c[3], c[0], c[1]] : c);
  const out = turn(q);
  // strips read black and white in order, on the corners that are returned
  const { ks, ws } = stripMeans(turn(own));
  if (ks.length && ws.length && !(Math.max(...ks) < Math.min(...ws)))
    reasons.push('the strips do not read black and white in order');
  // covariance in photo px^2, in the order of `out`
  const k2 = levels[best.cur].k ** 2;
  const perm = flip ? [2, 3, 0, 1] : [0, 1, 2, 3];
  const idx = (a: number, i: number) => 2 * perm[a] + i;
  const cov = best.cov
    ? Array.from({ length: 8 }, (_, r) =>
        Array.from(
          { length: 8 },
          (_, c) => best.cov![idx(r >> 1, r & 1)][idx(c >> 1, c & 1)] / k2,
        ),
      )
    : undefined;
  if (reasons.length)
    return done({
      confidence: 0,
      reasons,
      candidate: out,
      found: best.found,
      res: best.res,
    });
  return done({
    corners: out,
    cov,
    homography: quadHomography(layout.width, layout.height, out)!,
    confidence:
      best.found * flat * Math.max(0, 1 - best.res / DETECT_TOLERANCE_MM),
    reasons:
      sure || (symmetric && byGeometry)
        ? []
        : ['card orientation not certain (no dark foot seen under the face)'],
    found: best.found,
    res: best.res,
  });
}
