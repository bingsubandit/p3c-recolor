// Step 1 diagnostics of the one-step palette design: hull excess (how far targets inside the convex hull of the
// candidate predictions sit from the nearest candidate), the neutral-jump bound of the planned gamut map, and
// the number of unique colours per generated texture. No solver code.
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { Vector3 } from 'three';
import { deltaE00, labToLin, type Lab } from '../color';
import { weightedMean, weightedQuantile } from './metrics';
import { packedToLab, type TestCase } from './testset';

/** Convex hull of points in CIELAB as plane inequalities n . p <= c (coordinates a, b, L). */
export interface Hull {
  planes: { n: [number, number, number]; c: number }[];
}
export function buildHull(labs: readonly Lab[]): Hull {
  const pts = labs.map((l) => new Vector3(l[1], l[2], l[0]));
  const h = new ConvexHull().setFromPoints(pts);
  return {
    planes: h.faces.map((f) => ({
      n: [f.normal.x, f.normal.y, f.normal.z] as [number, number, number],
      c: f.constant,
    })),
  };
}
/** Largest plane violation of a Lab point, in Lab units (<= 0 inside the hull). */
export function hullViolation(h: Hull, lab: Lab): number {
  let m = -Infinity;
  for (const { n, c } of h.planes)
    m = Math.max(m, n[0] * lab[1] + n[1] * lab[2] + n[2] * lab[0] - c);
  return m;
}
export const inHull = (h: Hull, lab: Lab, eps = 1e-9): boolean =>
  hullViolation(h, lab) <= eps;

/** Min ΔE00 from a Lab colour to a candidate list. */
export function minDeltaE00(lab: Lab, cands: readonly Lab[]): number {
  let m = Infinity;
  for (const c of cands) {
    const d = deltaE00(lab, c);
    if (d < m) m = d;
  }
  return m;
}

export interface CaseGeometry {
  /** Lab of every colour of the case, in case order */
  labs: Lab[];
  w: number[];
  /** colour inside the convex hull of the candidate predictions */
  inside: boolean[];
  /** min ΔE00 to any candidate prediction (the per-colour reach floor) */
  reach: number[];
}
export function caseGeometry(
  c: TestCase,
  cands: readonly Lab[],
  hull: Hull,
): CaseGeometry {
  const labs = c.colors.map((x) => packedToLab(x.packed));
  return {
    labs,
    w: c.colors.map((x) => x.w),
    inside: labs.map((l) => inHull(hull, l)),
    reach: labs.map((l) => minDeltaE00(l, cands)),
  };
}

export interface HullExcess {
  /** area share of the case inside the hull */
  insideShare: number;
  /** among in-hull colours: area-weighted mean, P95 and max of the min ΔE00 to a candidate */
  mean: number;
  p95: number;
  max: number;
}
/** Hull excess of the in-hull colours of a case (NaN fields when no colour is inside). */
export function hullExcess(g: CaseGeometry): HullExcess {
  const idx = g.inside.flatMap((b, i) => (b ? [i] : []));
  const total = g.w.reduce((s, x) => s + x, 0);
  const inW = idx.reduce((s, i) => s + g.w[i], 0);
  if (!idx.length) return { insideShare: 0, mean: NaN, p95: NaN, max: NaN };
  const v = idx.map((i) => g.reach[i]),
    w = idx.map((i) => g.w[i]);
  return {
    insideShare: inW / total,
    mean: weightedMean(v, w),
    p95: weightedQuantile(v, w, 0.95),
    max: Math.max(...v),
  };
}

export const uniqueColours = (c: TestCase): number => c.colors.length;

// ---- neutral-jump bound of the planned gamut map ----------------------------------------------------

/** Vertices of the cross-section of the hull with the half-plane of hue `hDeg` through the L axis, as (r, L). */
function section(h: Hull, hDeg: number): [number, number][] {
  const u: [number, number] = [
    Math.cos((hDeg * Math.PI) / 180),
    Math.sin((hDeg * Math.PI) / 180),
  ];
  let poly: [number, number][] = [
    [0, -60],
    [400, -60],
    [400, 200],
    [0, 200],
  ];
  for (const { n, c } of h.planes) {
    const A = n[0] * u[0] + n[1] * u[1],
      B = n[2];
    const f = (p: [number, number]) => A * p[0] + B * p[1] - c;
    const out: [number, number][] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i],
        q = poly[(i + 1) % poly.length];
      const fp = f(p),
        fq = f(q);
      if (fp <= 0) out.push(p);
      if (fp <= 0 !== fq <= 0) {
        const t = fp / (fp - fq);
        out.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]);
      }
    }
    poly = out;
    if (!poly.length) break;
  }
  return poly;
}
const SAMPLES_PER_EDGE = 400;
/**
 * Hue-plane minimum-ΔE00 projection (HPMINDE, CIELAB planes) of a target onto the hull: the target itself when
 * inside, otherwise the point of the cross-section with the half-plane of the target's hue that has the smallest
 * ΔE00 (boundary sampled at SAMPLES_PER_EDGE points per edge). `hDeg` is the hue of the plane.
 */
export function hpminde(h: Hull, target: Lab, hDeg: number): Lab {
  if (inHull(h, target)) return target;
  const poly = section(h, hDeg);
  const cu = Math.cos((hDeg * Math.PI) / 180),
    su = Math.sin((hDeg * Math.PI) / 180);
  const toLab = (r: number, L: number): Lab => [L, r * cu, r * su];
  let best: Lab = toLab(poly[0][0], poly[0][1]),
    bd = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i],
      q = poly[(i + 1) % poly.length];
    for (let s = 0; s <= SAMPLES_PER_EDGE; s++) {
      const t = s / SAMPLES_PER_EDGE;
      const cand = toLab(p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]));
      const d = deltaE00(target, cand);
      if (d < bd) {
        bd = d;
        best = cand;
      }
    }
  }
  return best;
}

/** Interval of L where the neutral axis lies inside the hull. */
export function axisInterval(h: Hull): [number, number] {
  let lo = -Infinity,
    hi = Infinity;
  for (const { n, c } of h.planes) {
    if (Math.abs(n[2]) < 1e-12) continue;
    const z = c / n[2];
    if (n[2] > 0) hi = Math.min(hi, z);
    else lo = Math.max(lo, z);
  }
  return [lo, hi];
}

export interface NeutralJump {
  /** largest ΔE00 between the axis projection of a neutral and the hue-plane projection of the same neutral
   * with chroma epsilon, over lightness levels and hues */
  bound: number;
  atL: number;
  atHue: number;
  axis: [number, number];
  /** same bound restricted to neutrals outside the axis interval (where the map moves them) */
  epsilon: number;
}
/**
 * Neutral-jump bound: a neutral target (L, 0, 0) maps along the axis; a target of tiny chroma epsilon and hue h
 * maps in its own hue plane. As epsilon -> 0 the two projections differ by up to the largest value of this
 * function; it is the discontinuity of the map at the neutral axis. Compared against the 1.3 ΔE00 repeat-photo
 * figure of the design note.
 */
export function neutralJumpBound(
  h: Hull,
  opts: { epsilon?: number; lStep?: number; hStep?: number } = {},
): NeutralJump {
  const epsilon = opts.epsilon ?? 1e-3,
    lStep = opts.lStep ?? 1,
    hStep = opts.hStep ?? 5;
  const axis = axisInterval(h);
  let bound = 0,
    atL = NaN,
    atHue = NaN;
  for (let L = 0; L <= 100 + 1e-9; L += lStep) {
    const nAxis: Lab = [Math.min(axis[1], Math.max(axis[0], L)), 0, 0];
    for (let hd = 0; hd < 360; hd += hStep) {
      const t: Lab = [
        L,
        epsilon * Math.cos((hd * Math.PI) / 180),
        epsilon * Math.sin((hd * Math.PI) / 180),
      ];
      const p = hpminde(h, t, hd);
      const j = deltaE00(nAxis, p);
      if (j > bound) {
        bound = j;
        atL = L;
        atHue = hd;
      }
    }
  }
  return { bound, atL, atHue, axis, epsilon };
}

/** sRGB-gamut check of a Lab colour (used by tests). */
export const inSrgb = (lab: Lab): boolean =>
  labToLin(lab).every((c) => c >= -1e-9 && c <= 1 + 1e-9);
