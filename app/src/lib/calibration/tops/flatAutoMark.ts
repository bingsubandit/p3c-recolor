// Automatic marking of the flat top print: the four outer corners of the outer white strips from the image alone,
// twice, in place of the two rounds of clicks (READOUT-FREEZE.md, AMENDMENT2). Only the two outer strips' outer
// edges are used, and only positions leave this module.
//
// Method (each step an established one; every number is derived or the standard value):
//  1. coarse: Otsu's threshold on gray linear light; the plate is the dark region whose holes hold three strip-like
//     bright regions (elongation nearer the strips' 70 : 10 than the tiles' 1 : 1 in log, i.e. above sqrt 7);
//  2. edge points: at every pixel along an edge, the peak of the derivative of a Gaussian (sigma = 1 px, the sample
//     pitch) of the profile across it, refined by a parabola. The search reaches half the 3 mm black border either
//     side (halfway to the next edge) and stays that far from the segment's ends (the crossing edge);
//  3. lines: orthogonal (total least squares) regression with Tukey weights (c = 4.685, 95 % efficiency for Gaussian
//     errors; scale 1.4826 MAD). Lines are fitted in lens-corrected coordinates, where the edges are straight;
//  4. corners: intersections, mapped back to the raw pixels of the photo, where clicks are made;
//  5. two rounds: the difference between them is the difference of two fits on disjoint halves of the edge points,
//     each edge segment split into its two contiguous halves (the longest blocks two halves can have, so that
//     neighbouring correlated points stay together: a printed edge wanders over an unknown length). Round 1 is the
//     fit of all points plus half that difference, round 2 minus half: their mean is the most accurate estimate and
//     clickSigma reads the split-half error. (The mean of the two half fits themselves is worse: each extrapolates.)
import type { ImageLike, Pt } from '../measure';
import { unwarpPoint, warpPoint, type LensWarp } from '../raw/lens';
import { FLAT_LAYOUT } from './flatReadout';

const [PLATE_W] = FLAT_LAYOUT.size;
const STRIP = FLAT_LAYOUT.white[0];
/** strip length over width */
const ELONGATION = (STRIP.y1 - STRIP.y0) / (STRIP.x1 - STRIP.x0);
/** mm between the outer edges of the two outer strips */
const OUTER_SPAN = FLAT_LAYOUT.clicks[1][0] - FLAT_LAYOUT.clicks[0][0];
/** half the black border around the outer strips, mm */
const SEARCH_MM = (PLATE_W - OUTER_SPAN) / 4;
const TUKEY_C = 4.685;
const MAD_TO_SIGMA = 1.4826;

export interface AutoMark {
  /** the two rounds: four corners each, clockwise in the photo, from an arbitrary start */
  rounds: [Pt[], Pt[]];
  /** edge points used in each of the six edge segments */
  edges: number[];
}

function gray(img: ImageLike): Float32Array {
  const d = img.dataF32;
  if (!img.linear || !d) throw new Error('a linear (RAW) image is needed');
  const g = new Float32Array(img.width * img.height);
  for (let i = 0; i < g.length; i++)
    g[i] = (d[4 * i] + d[4 * i + 1] + d[4 * i + 2]) / 3;
  return g;
}

function otsu(g: Float32Array): number {
  const bins = 1024;
  let max = 0;
  for (const v of g) if (v > max) max = v;
  const h = new Float64Array(bins);
  for (const v of g)
    h[Math.min(bins - 1, Math.max(0, Math.floor((v / max) * bins)))]++;
  let total = 0;
  for (let i = 0; i < bins; i++) total += i * h[i];
  let w = 0,
    s = 0,
    best = 0,
    cut = 0;
  for (let i = 0; i < bins - 1; i++) {
    w += h[i];
    s += i * h[i];
    const rest = g.length - w;
    if (!w || !rest) continue;
    const between = w * rest * (s / w - (total - s) / rest) ** 2;
    if (between > best) {
      best = between;
      cut = i;
    }
  }
  return ((cut + 1) / bins) * max;
}

/** 4-connected components of the pixels where `on`; each a list of pixel indices. */
function components(on: Uint8Array, w: number): number[][] {
  const seen = new Uint8Array(on.length);
  const out: number[][] = [];
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || seen[i]) continue;
    const list = [i];
    seen[i] = 1;
    for (let k = 0; k < list.length; k++) {
      const p = list[k];
      const x = p % w;
      for (const q of [
        x > 0 ? p - 1 : -1,
        x < w - 1 ? p + 1 : -1,
        p - w,
        p + w,
      ])
        if (q >= 0 && q < on.length && on[q] && !seen[q]) {
          seen[q] = 1;
          list.push(q);
        }
    }
    out.push(list);
  }
  return out;
}

interface Region {
  px: number[];
  c: Pt;
  e1: Pt;
  L: number;
  W: number;
}

function region(px: number[], w: number): Region {
  let mx = 0,
    my = 0;
  for (const p of px) {
    mx += p % w;
    my += Math.floor(p / w);
  }
  mx /= px.length;
  my /= px.length;
  let a = 0,
    b = 0,
    c = 0;
  for (const p of px) {
    const x = (p % w) - mx,
      y = Math.floor(p / w) - my;
    a += x * x;
    b += x * y;
    c += y * y;
  }
  a /= px.length;
  b /= px.length;
  c /= px.length;
  const t = 0.5 * Math.atan2(2 * b, a - c);
  const d = Math.hypot((a - c) / 2, b);
  // a uniform rectangle of side s has variance s^2 / 12 along it
  return {
    px,
    c: { x: mx + 0.5, y: my + 0.5 },
    e1: { x: Math.cos(t), y: Math.sin(t) },
    L: Math.sqrt(3 * ((a + c) / 2 + d)),
    W: Math.sqrt(Math.max(1e-9, 3 * ((a + c) / 2 - d))),
  };
}

/** The three strip regions of the plate. */
function findStrips(g: Float32Array, w: number, h: number): Region[] {
  const cut = otsu(g);
  const dark = new Uint8Array(g.length);
  for (let i = 0; i < g.length; i++) dark[i] = g[i] < cut ? 1 : 0;
  const plates = components(dark, w).sort((a, b) => b.length - a.length);
  for (const plate of plates) {
    let x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0;
    for (const p of plate) {
      const x = p % w,
        y = Math.floor(p / w);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
    // too small to hold a plate of OUTER_SPAN mm at one pixel per mm
    if (x1 - x0 < OUTER_SPAN && y1 - y0 < OUTER_SPAN) break;
    // holes: what a flood from a one pixel frame around the bounding box cannot reach
    const bw = x1 - x0 + 3,
      bh = y1 - y0 + 3;
    const free = new Uint8Array(bw * bh).fill(1);
    for (const p of plate)
      free[(Math.floor(p / w) - y0 + 1) * bw + (p % w) - x0 + 1] = 0;
    const outside = components(free, bw).find((c) => c[0] === 0)!;
    const hole = new Uint8Array(bw * bh).fill(1);
    for (const p of outside) hole[p] = 0;
    for (const p of plate)
      hole[(Math.floor(p / w) - y0 + 1) * bw + (p % w) - x0 + 1] = 0;
    const strips = components(hole, bw)
      .map((c) =>
        region(
          c.map((q) => (Math.floor(q / bw) + y0 - 1) * w + (q % bw) + x0 - 1),
          w,
        ),
      )
      .filter((r) => r.L / r.W > Math.sqrt(ELONGATION))
      .sort((a, b) => b.px.length - a.px.length)
      .slice(0, 3);
    if (strips.length === 3) return strips;
  }
  throw new Error('the three white strips were not found');
}

interface Seg {
  /** from, to and outward unit normal, lens-corrected coordinates */
  a: Pt;
  b: Pt;
  n: Pt;
  /** which of the four lines: 0 left, 1 right, 2 end +, 3 end - */
  line: number;
}

/** The six edge segments from the coarse regions, in raw pixels, with each segment's outward direction. */
function coarseSegments(strips: Region[], w: number): Seg[] {
  const e1 = strips[0].e1;
  const e2 = { x: -e1.y, y: e1.x };
  const along = (r: Region) => r.c.x * e2.x + r.c.y * e2.y;
  const [left, , right] = [...strips].sort((a, b) => along(a) - along(b));
  /** the corner of a strip towards (s along e1, t along e2) */
  const corner = (r: Region, s: number, t: number): Pt => {
    let best = -Infinity,
      at = r.c;
    for (const p of r.px) {
      const x = (p % w) + 0.5,
        y = Math.floor(p / w) + 0.5;
      const dx = x - r.c.x,
        dy = y - r.c.y;
      const v =
        (s * (dx * e1.x + dy * e1.y)) / r.L +
        (t * (dx * e2.x + dy * e2.y)) / r.W;
      if (v > best) {
        best = v;
        at = { x, y };
      }
    }
    return at;
  };
  const neg = (p: Pt) => ({ x: -p.x, y: -p.y });
  const long = (r: Region, t: number, line: number): Seg => ({
    a: corner(r, -1, t),
    b: corner(r, 1, t),
    n: t < 0 ? neg(e2) : e2,
    line,
  });
  const end = (r: Region, s: number, line: number): Seg => ({
    a: corner(r, s, -1),
    b: corner(r, s, 1),
    n: s < 0 ? neg(e1) : e1,
    line,
  });
  return [
    long(left, -1, 0),
    long(right, 1, 1),
    end(left, 1, 2),
    end(right, 1, 2),
    end(left, -1, 3),
    end(right, -1, 3),
  ];
}

const bilinear = (
  g: Float32Array,
  w: number,
  h: number,
  x: number,
  y: number,
) => {
  const u = Math.min(w - 1.001, Math.max(0, x - 0.5)),
    v = Math.min(h - 1.001, Math.max(0, y - 0.5));
  const i = Math.floor(u),
    j = Math.floor(v),
    a = u - i,
    b = v - j,
    k = j * w + i;
  return (
    (1 - b) * ((1 - a) * g[k] + a * g[k + 1]) +
    b * ((1 - a) * g[k + w] + a * g[k + w + 1])
  );
};

/** derivative of a Gaussian of sigma 1 sample, radius 3 sigma, scaled to read a unit ramp as 1 */
const DOG = (() => {
  const k = [-3, -2, -1, 0, 1, 2, 3].map((t) => t * Math.exp((-t * t) / 2));
  const s = k.reduce((a, v, i) => a + v * (i - 3), 0);
  return k.map((v) => v / s);
})();

/** Sub-pixel edge points across one segment (corrected coordinates): the steepest fall going outwards. */
function edgePoints(
  g: Float32Array,
  w: number,
  h: number,
  lens: LensWarp | undefined,
  s: Seg,
  reach: number,
): Pt[] {
  const len = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
  const d = { x: (s.b.x - s.a.x) / len, y: (s.b.y - s.a.y) / len };
  // the normal of the segment, turned outwards
  let n = { x: -d.y, y: d.x };
  if (n.x * s.n.x + n.y * s.n.y < 0) n = { x: -n.x, y: -n.y };
  const r = Math.ceil(reach);
  const out: Pt[] = [];
  for (let t = reach; t <= len - reach; t++) {
    const prof: number[] = [];
    for (let o = -r - 4; o <= r + 4; o++) {
      let p = { x: s.a.x + d.x * t + n.x * o, y: s.a.y + d.y * t + n.y * o };
      if (lens) p = warpPoint(lens, p.x, p.y);
      prof.push(bilinear(g, w, h, p.x, p.y));
    }
    const slope: number[] = [];
    for (let i = 3; i < prof.length - 3; i++)
      slope.push(DOG.reduce((a, k, j) => a + k * prof[i + j - 3], 0));
    // slope[i] is at offset i - r - 1
    let at = 1;
    for (let i = 2; i < slope.length - 1; i++) if (slope[i] < slope[at]) at = i;
    const [l, c, q] = [slope[at - 1], slope[at], slope[at + 1]];
    // no peak inside the reach
    if (c >= 0 || c > l || c > q) continue;
    const curv = l - 2 * c + q;
    const o = at - r - 1 + (curv > 0 ? (0.5 * (l - q)) / curv : 0);
    out.push({
      x: s.a.x + d.x * t + n.x * o,
      y: s.a.y + d.y * t + n.y * o,
    });
  }
  return out;
}

/** n . p = c */
export interface Line {
  nx: number;
  ny: number;
  c: number;
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b),
    m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

function tls(p: Pt[], wt: number[]): Line {
  let sw = 0,
    mx = 0,
    my = 0;
  p.forEach((q, i) => {
    sw += wt[i];
    mx += wt[i] * q.x;
    my += wt[i] * q.y;
  });
  mx /= sw;
  my /= sw;
  let a = 0,
    b = 0,
    c = 0;
  p.forEach((q, i) => {
    const x = q.x - mx,
      y = q.y - my;
    a += wt[i] * x * x;
    b += wt[i] * x * y;
    c += wt[i] * y * y;
  });
  const t = 0.5 * Math.atan2(2 * b, a - c);
  const nx = -Math.sin(t),
    ny = Math.cos(t);
  return { nx, ny, c: nx * mx + ny * my };
}

/** Robust orthogonal line fit: total least squares reweighted with Tukey's biweight. */
export function fitLine(p: Pt[]): Line {
  if (p.length < 2) throw new Error('too few edge points');
  // outliers cannot be far (the search window bounds them), so the unweighted fit is a safe start
  let line = tls(
    p,
    p.map(() => 1),
  );
  for (let it = 0; it < 50; it++) {
    const r = p.map((q) => line.nx * q.x + line.ny * q.y - line.c);
    const scale = MAD_TO_SIGMA * median(r.map(Math.abs));
    if (scale === 0) break;
    const wt = r.map((v) => {
      const u = v / (TUKEY_C * scale);
      return Math.abs(u) < 1 ? (1 - u * u) ** 2 : 0;
    });
    const next = tls(p, wt);
    const sign = next.nx * line.nx + next.ny * line.ny < 0 ? -1 : 1;
    const moved =
      Math.abs(sign * next.c - line.c) +
      Math.hypot(sign * next.nx - line.nx, sign * next.ny - line.ny);
    line = { nx: sign * next.nx, ny: sign * next.ny, c: sign * next.c };
    if (moved < 1e-9) break;
  }
  return line;
}

const cross = (a: Line, b: Line): Pt => {
  const det = a.nx * b.ny - a.ny * b.nx;
  return {
    x: (a.c * b.ny - a.ny * b.c) / det,
    y: (a.nx * b.c - a.c * b.nx) / det,
  };
};
/** corners of the four lines: (left, end+), (right, end+), (right, end-), (left, end-) */
const cornersOf = (l: Line[]): Pt[] => [
  cross(l[0], l[2]),
  cross(l[1], l[2]),
  cross(l[1], l[3]),
  cross(l[0], l[3]),
];

export function autoMark(img: ImageLike, lens?: LensWarp): AutoMark {
  const { width: w, height: h } = img;
  const g = gray(img);
  const flat = (p: Pt): Pt => (lens ? unwarpPoint(lens, p.x, p.y) : p);
  let segs = coarseSegments(findStrips(g, w, h), w).map((s) => ({
    ...s,
    a: flat(s.a),
    b: flat(s.b),
  }));
  let points: Pt[][] = [];
  let lines: Line[] = [];
  const linesOf = (pts: Pt[][]) =>
    [0, 1, 2, 3].map((i) =>
      fitLine(pts.filter((_, k) => segs[k].line === i).flat()),
    );
  // the second pass searches around the first pass's lines
  for (let pass = 0; pass < 2; pass++) {
    const c = cornersOf(
      pass
        ? lines
        : [0, 1, 2, 3].map((i) =>
            fitLine(
              segs.filter((s) => s.line === i).flatMap((s) => [s.a, s.b]),
            ),
          ),
    );
    const perMm =
      (Math.hypot(c[1].x - c[0].x, c[1].y - c[0].y) +
        Math.hypot(c[2].x - c[3].x, c[2].y - c[3].y)) /
      2 /
      OUTER_SPAN;
    points = segs.map((s) => edgePoints(g, w, h, lens, s, SEARCH_MM * perMm));
    lines = linesOf(points);
    segs = segs.map((s) => {
      const l = lines[s.line];
      const onto = (p: Pt): Pt => {
        const e = l.nx * p.x + l.ny * p.y - l.c;
        return { x: p.x - e * l.nx, y: p.y - e * l.ny };
      };
      return { ...s, a: onto(s.a), b: onto(s.b) };
    });
  }
  if (points.some((p) => p.length < 4))
    throw new Error('an edge has too few points');
  const half = (which: number) =>
    points.map((p) => {
      const mid = Math.floor(p.length / 2);
      return which ? p.slice(mid) : p.slice(0, mid);
    });
  const all = cornersOf(lines);
  const [one, two] = [0, 1].map((which) => cornersOf(linesOf(half(which))));
  let rounds = [1, -1].map((sign) =>
    all.map((p, i) => ({
      x: p.x + (sign * (one[i].x - two[i].x)) / 2,
      y: p.y + (sign * (one[i].y - two[i].y)) / 2,
    })),
  );
  // clockwise on screen (y down): positive shoelace sum
  const area = rounds[0].reduce((s, a, i) => {
    const b = rounds[0][(i + 1) % 4];
    return s + a.x * b.y - b.x * a.y;
  }, 0);
  if (area < 0) rounds = rounds.map((r) => [r[0], r[3], r[2], r[1]]);
  const raw = (p: Pt): Pt => (lens ? warpPoint(lens, p.x, p.y) : p);
  return {
    rounds: [rounds[0].map(raw), rounds[1].map(raw)],
    edges: points.map((p) => p.length),
  };
}
