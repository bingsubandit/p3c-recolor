// Corner assist for the v3 click points: after a click, snap to the corner where two straight dark/bright
// edges meet. Port of the edge-line idea of data/measurements/scripts/plate_v3_A/base2.py: sub-pixel edge
// crossings along rows and columns, a robust straight line through each family, and the intersection.
// Pixel (i, j) has its centre at (i + 0.5, j + 0.5), as everywhere in calibration/v3.
import type { Pt } from '../measure';

export interface CornerImage {
  width: number;
  height: number;
  /** RGBA */
  data: ArrayLike<number>;
  /** linear RGBA floats of a RAW photo (same grid); preferred when present */
  dataF32?: ArrayLike<number>;
}

export interface CornerFitOptions {
  /** Half size of the search window around the click, px. */
  radius?: number;
  /** Crossings closer than this to the first corner estimate are dropped (blur rounds the corner), px. */
  exclude?: number;
  /** Largest allowed move from the click, px. */
  maxMove?: number;
  /** Largest RMS of the crossings about their lines, px: a worse fit is not a clean corner (default 1.5). */
  maxRms?: number;
}

export interface CornerFit {
  point: Pt;
  /** Distance from the click, px. */
  move: number;
  /** Crossings kept by the near-vertical and the near-horizontal line. */
  nVertical: number;
  nHorizontal: number;
  /** RMS distance of the kept crossings from their lines, px. */
  rms: number;
}

interface Line {
  /** u = a + b * t */
  a: number;
  b: number;
  n: number;
  rms: number;
}

function luminance(
  img: CornerImage,
  x0: number,
  y0: number,
  w: number,
  h: number,
) {
  const f = img.dataF32;
  const d = f ?? img.data;
  const out = new Float64Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = ((y0 + y) * img.width + x0 + x) * 4;
      out[y * w + x] = (d[i] + d[i + 1] + d[i + 2]) / 3;
    }
  return out;
}

/** Least squares line u = a + b t with iterative trimming at 3 robust sigmas. */
function robustLine(t: number[], u: number[]): Line | null {
  let ts = t,
    us = u;
  let a = 0,
    b = 0;
  for (let it = 0; it < 5; it++) {
    const n = ts.length;
    if (n < 5) return null;
    const mt = ts.reduce((s, v) => s + v, 0) / n;
    const mu = us.reduce((s, v) => s + v, 0) / n;
    let stt = 0,
      stu = 0;
    for (let i = 0; i < n; i++) {
      stt += (ts[i] - mt) ** 2;
      stu += (ts[i] - mt) * (us[i] - mu);
    }
    if (stt < 1e-9) return null;
    b = stu / stt;
    a = mu - b * mt;
    const r = ts.map((v, i) => us[i] - (a + b * v));
    const med = [...r.map(Math.abs)].sort((p, q) => p - q)[r.length >> 1];
    const lim = 3 * (1.4826 * med + 0.05);
    const kt: number[] = [],
      ku: number[] = [];
    for (let i = 0; i < n; i++)
      if (Math.abs(r[i]) <= lim) {
        kt.push(ts[i]);
        ku.push(us[i]);
      }
    if (kt.length === n) break;
    ts = kt;
    us = ku;
  }
  const rr = ts.map((v, i) => us[i] - (a + b * v));
  const rms = Math.sqrt(
    rr.reduce((s, v) => s + v * v, 0) / Math.max(1, rr.length),
  );
  return { a, b, n: ts.length, rms };
}

/**
 * Snap a click to the corner of the dark base nearby. The corner is where a near-vertical and a near-horizontal
 * dark/bright edge meet (the plate is photographed roughly square, within about 30 degrees). Returns null when
 * no clean corner is found (too little contrast, edges too short, lines nearly parallel, or a move over
 * `maxMove`); the caller then keeps the click.
 */
export function fitCorner(
  img: CornerImage,
  click: Pt,
  opts: CornerFitOptions = {},
): CornerFit | null {
  const R = opts.radius ?? 20;
  const exclude = opts.exclude ?? 6;
  const maxMove = opts.maxMove ?? R / 2;
  const x0 = Math.max(0, Math.floor(click.x - R)),
    y0 = Math.max(0, Math.floor(click.y - R));
  const x1 = Math.min(img.width, Math.ceil(click.x + R)),
    y1 = Math.min(img.height, Math.ceil(click.y + R));
  const w = x1 - x0,
    h = y1 - y0;
  if (w < 12 || h < 12) return null;
  const L = luminance(img, x0, y0, w, h);
  const sorted = Array.from(L).sort((p, q) => p - q);
  const lo = sorted[Math.floor(0.05 * (sorted.length - 1))];
  const hi = sorted[Math.floor(0.95 * (sorted.length - 1))];
  if (hi - lo < 0.15 * Math.max(hi, 1e-6) || hi - lo < 1e-4) return null;
  const half = (lo + hi) / 2;
  const at = (x: number, y: number) =>
    L[Math.min(h - 1, Math.max(0, y)) * w + Math.min(w - 1, Math.max(0, x))];
  const side = (v: number) => v > half;
  // gradient of a 3x3 box average, to tell a near-vertical edge from a near-horizontal one
  const gx = (x: number, y: number) =>
    at(x + 1, y - 1) +
    at(x + 1, y) +
    at(x + 1, y + 1) -
    at(x - 1, y - 1) -
    at(x - 1, y) -
    at(x - 1, y + 1);
  const gy = (x: number, y: number) =>
    at(x - 1, y + 1) +
    at(x, y + 1) +
    at(x + 1, y + 1) -
    at(x - 1, y - 1) -
    at(x, y - 1) -
    at(x + 1, y - 1);
  const cx = click.x - x0,
    cy = click.y - y0;
  // vertical family: per row, the step crossing nearest the click (x as a function of y)
  const vy: number[] = [],
    vx: number[] = [];
  for (let y = 0; y < h; y++) {
    let best = Infinity,
      bx = 0;
    for (let x = 0; x + 1 < w; x++) {
      const a = L[y * w + x],
        b = L[y * w + x + 1];
      if (side(a) === side(b)) continue;
      if (side(at(x - 2, y)) !== side(a) || side(at(x + 3, y)) !== side(b))
        continue;
      if (Math.abs(gx(x, y)) < Math.abs(gy(x, y))) continue;
      const px = x + 0.5 + (half - a) / (b - a);
      if (Math.abs(px - cx) < best) {
        best = Math.abs(px - cx);
        bx = px;
      }
    }
    if (best < Infinity) {
      vy.push(y + 0.5);
      vx.push(bx);
    }
  }
  const hx: number[] = [],
    hy: number[] = [];
  for (let x = 0; x < w; x++) {
    let best = Infinity,
      by = 0;
    for (let y = 0; y + 1 < h; y++) {
      const a = L[y * w + x],
        b = L[(y + 1) * w + x];
      if (side(a) === side(b)) continue;
      if (side(at(x, y - 2)) !== side(a) || side(at(x, y + 3)) !== side(b))
        continue;
      if (Math.abs(gy(x, y)) < Math.abs(gx(x, y))) continue;
      const py = y + 0.5 + (half - a) / (b - a);
      if (Math.abs(py - cy) < best) {
        best = Math.abs(py - cy);
        by = py;
      }
    }
    if (best < Infinity) {
      hx.push(x + 0.5);
      hy.push(by);
    }
  }
  const intersect = (v: Line, hz: Line): Pt | null => {
    // x = v.a + v.b y ; y = hz.a + hz.b x
    const den = 1 - v.b * hz.b;
    if (Math.abs(den) < 0.5) return null; // lines within about 30 degrees of each other
    const x = (v.a + v.b * hz.a) / den;
    return { x, y: hz.a + hz.b * x };
  };
  let V = robustLine(vy, vx),
    H = robustLine(hx, hy);
  if (!V || !H) return null;
  let c = intersect(V, H);
  if (!c) return null;
  // second pass without the crossings near the corner, where blur rounds it
  const far = (px: number, py: number) =>
    Math.hypot(px - c!.x, py - c!.y) > exclude;
  const keepV = vy
    .map((y, i) => [y, vx[i]] as const)
    .filter(([y, x]) => far(x, y));
  const keepH = hx
    .map((x, i) => [x, hy[i]] as const)
    .filter(([x, y]) => far(x, y));
  const V2 = robustLine(
    keepV.map((p) => p[0]),
    keepV.map((p) => p[1]),
  );
  const H2 = robustLine(
    keepH.map((p) => p[0]),
    keepH.map((p) => p[1]),
  );
  if (V2 && H2) {
    const c2 = intersect(V2, H2);
    if (c2) {
      V = V2;
      H = H2;
      c = c2;
    }
  }
  const point = { x: c.x + x0, y: c.y + y0 };
  const move = Math.hypot(point.x - click.x, point.y - click.y);
  if (!Number.isFinite(move) || move > maxMove) return null;
  const n = V.n + H.n;
  const rms = Math.sqrt((V.rms ** 2 * V.n + H.rms ** 2 * H.n) / n);
  if (rms > (opts.maxRms ?? 1.5)) return null;
  return {
    point,
    move,
    nVertical: V.n,
    nHorizontal: H.n,
    rms,
  };
}
