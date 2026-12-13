// Gamut mapping for the one-step palette (project/research/onestep-palette-2026-12.md, "Gamut map Π").
//
// A target colour outside the set of printable predictions is moved to a printable one; a colour inside is
// returned unchanged. Boundaries (of the candidate predictions) and mappings are independent choices:
//
//   boundary  SMGBD  segment-maxima gamut boundary descriptor
//                    (Morovič and Luo 2000, "Calculating medium and image gamut boundaries for gamut
//                    mapping", Color Res. Appl. 25, 394-401; Morovič and Sun 2003, "Calculating the gamut
//                    boundary descriptor", Computer Vision and Image Understanding 90, 105-120), or
//             hull   convex hull of the predictions (Morovič 2008, "Color Gamut Mapping", Wiley, ch. 7).
//   mapping   HPMINDE  hue-preserving minimum ΔE: the point of the gamut cross-section with the half-plane of
//                    constant hue through the lightness axis that has the smallest ΔE00 to the target
//                    (CIE 156:2004, "Guidelines for the evaluation of gamut mapping algorithms", HPminDE;
//                    Morovič 2008). Planes are drawn in CIELAB or in CAM16-UCS (Li et al. 2017, Color Res.
//                    Appl. 42, 703; Luo, Cui and Li 2006 for the UCS), because CIELAB hue drifts toward
//                    purple for blues (Hung and Berns 1995).
//             SCLIP  clipping along the straight line toward a focal point on the lightness axis (CIE 156
//                    SCLIP). The focal point is the gamut centre (the point of the axis at the mean
//                    lightness of the predictions), the same centre the SMGBD is built around. The map is
//                    continuous at the neutral axis because every line ends in the same point.
//
// Coordinates inside a space are (lightness, a, b) with hue = atan2(b, a): CIELAB (L*, a*, b*), or CAM16-UCS
// (J', a', b') with J' = 1.7 J / (1 + 0.007 J), M' = ln(1 + 0.0228 M) / 0.0228, a' = M' cos h, b' = M' sin h.
// Neutral targets (zero chroma in the space, no hue) map along the lightness axis.
import { ConvexHull } from 'three/examples/jsm/math/ConvexHull.js';
import { Vector3 } from 'three';
import { deltaE00, labToXyz, xyzToLab, type Lab } from './color';
import { cam16FromXyz, xyzFromCam16 } from './onestep/metrics';

export type GamutSpace = 'lab' | 'cam16ucs';
export type GamutMethod = 'hpminde' | 'sclip';
export type BoundaryKind = 'smgbd' | 'hull';
/** (lightness, a, b) in a GamutSpace. */
export type V3 = [number, number, number];

const EPS_REL = 1e-9;

// ---- colour spaces ----------------------------------------------------------------------------------

export function toSpace(space: GamutSpace, lab: Lab): V3 {
  if (space === 'lab') return [lab[0], lab[1], lab[2]];
  const xyz = labToXyz(lab).map((x) => x * 100) as V3;
  const c = cam16FromXyz(xyz);
  const Jp = (1.7 * c.J) / (1 + 0.007 * c.J);
  const Mp = Math.log(1 + 0.0228 * c.M) / 0.0228;
  const h = (c.h * Math.PI) / 180;
  return [Jp, Mp * Math.cos(h), Mp * Math.sin(h)];
}

export function fromSpace(space: GamutSpace, v: V3): Lab {
  if (space === 'lab') return [v[0], v[1], v[2]];
  const J = v[0] / (1.7 - 0.007 * v[0]);
  const Mp = Math.hypot(v[1], v[2]);
  const M = (Math.exp(0.0228 * Mp) - 1) / 0.0228;
  const h = (Math.atan2(v[2], v[1]) * 180) / Math.PI;
  const xyz = xyzFromCam16(Math.max(0, J), Math.max(0, M), h);
  return xyzToLab([xyz[0] / 100, xyz[1] / 100, xyz[2] / 100]);
}

// ---- boundaries -------------------------------------------------------------------------------------

export interface GamutBoundary {
  space: GamutSpace;
  kind: BoundaryKind;
  /** lightness of the gamut centre (a point of the axis) */
  centre: number;
  /** boundary radius from the centre along elevation alpha (from the horizontal, -pi/2..pi/2) and hue phi */
  radius(alpha: number, phi: number): number;
  /** the cross-section with the half-plane of hue phi as a closed polyline of points in the space */
  curve(phi: number): V3[];
}

/** Elevation, hue and radius of a point as seen from the centre (alpha in -pi/2..pi/2, phi in 0..2pi). */
function polar(
  v: V3,
  centre: number,
): { alpha: number; phi: number; r: number } {
  const dl = v[0] - centre,
    rho = Math.hypot(v[1], v[2]);
  let phi = Math.atan2(v[2], v[1]);
  if (phi < 0) phi += 2 * Math.PI;
  return { alpha: Math.atan2(dl, rho), phi, r: Math.hypot(dl, rho) };
}

export function contains(b: GamutBoundary, v: V3): boolean {
  const { alpha, phi, r } = polar(v, b.centre);
  if (r === 0) return true;
  const rb = b.radius(alpha, phi);
  return r <= rb * (1 + EPS_REL) + EPS_REL;
}

/** Lightness interval of the axis inside the gamut. */
export function axisInterval(b: GamutBoundary): [number, number] {
  return [
    b.centre - b.radius(-Math.PI / 2, 0),
    b.centre + b.radius(Math.PI / 2, 0),
  ];
}

const axisEdge = (lo: number, hi: number, n: number): V3[] =>
  Array.from({ length: n - 1 }, (_, i) => [
    hi - ((hi - lo) * (i + 1)) / n,
    0,
    0,
  ]);

/**
 * Segment-maxima gamut boundary descriptor. The space is cut into K x K segments equal in elevation angle and
 * hue angle about the centre (the axis point at the mean lightness of the points); each segment keeps the
 * radius of its farthest point. Empty segments take the mean of their filled neighbours (repeated until none
 * is empty). Between segment centres the radius is interpolated bilinearly (hue periodic); at the poles it
 * tends to the mean of the first and last row, so the boundary is continuous at the axis.
 */
export function buildSmgbd(
  points: readonly Lab[],
  space: GamutSpace,
  K: number,
): GamutBoundary & { emptyShare: number } {
  const vs = points.map((p) => toSpace(space, p));
  const centre = vs.reduce((s, v) => s + v[0], 0) / vs.length;
  const R = new Float64Array(K * K).fill(0);
  for (const v of vs) {
    const { alpha, phi, r } = polar(v, centre);
    if (r <= 0) continue;
    const row = Math.min(
      K - 1,
      Math.floor(((alpha + Math.PI / 2) * K) / Math.PI),
    );
    const col = Math.min(K - 1, Math.floor((phi * K) / (2 * Math.PI)));
    if (r > R[row * K + col]) R[row * K + col] = r;
  }
  const filled = new Uint8Array(K * K);
  let empty = 0;
  for (let i = 0; i < K * K; i++) {
    filled[i] = R[i] > 0 ? 1 : 0;
    if (!filled[i]) empty++;
  }
  const emptyShare = empty / (K * K);
  while (empty > 0) {
    const nextR = R.slice(),
      nextF = filled.slice();
    let progress = 0;
    for (let row = 0; row < K; row++)
      for (let col = 0; col < K; col++) {
        if (filled[row * K + col]) continue;
        let s = 0,
          n = 0;
        for (let dr = -1; dr <= 1; dr++)
          for (let dc = -1; dc <= 1; dc++) {
            const rr = row + dr;
            if (rr < 0 || rr >= K || (dr === 0 && dc === 0)) continue;
            const j = rr * K + ((col + dc + K) % K);
            if (filled[j]) {
              s += R[j];
              n++;
            }
          }
        if (n) {
          nextR[row * K + col] = s / n;
          nextF[row * K + col] = 1;
          progress++;
        }
      }
    R.set(nextR);
    filled.set(nextF);
    empty -= progress;
    if (!progress) throw new Error('SMGBD: no filled segment');
  }
  let poleLo = 0,
    poleHi = 0;
  for (let col = 0; col < K; col++) {
    poleLo += R[col] / K;
    poleHi += R[(K - 1) * K + col] / K;
  }
  const at = (row: number, vc: number): number => {
    // vc: fractional column coordinate relative to column centres
    const c0 = Math.floor(vc),
      f = vc - c0;
    const a = R[row * K + (((c0 % K) + K) % K)],
      b = R[row * K + ((((c0 + 1) % K) + K) % K)];
    return a + (b - a) * f;
  };
  const radius = (alpha: number, phi: number): number => {
    const u = ((alpha + Math.PI / 2) * K) / Math.PI - 0.5;
    const vc = (phi * K) / (2 * Math.PI) - 0.5;
    if (u <= 0) {
      const s = Math.max(0, u + 0.5) / 0.5;
      return poleLo + (at(0, vc) - poleLo) * s;
    }
    if (u >= K - 1) {
      const s = Math.max(0, K - 0.5 - u) / 0.5;
      return poleHi + (at(K - 1, vc) - poleHi) * s;
    }
    const r0 = Math.floor(u),
      f = u - r0;
    return at(r0, vc) * (1 - f) + at(r0 + 1, vc) * f;
  };
  // curve vertices: a 2 degree grid plus the elevations of the segment centres, where the interpolated
  // radius has its corners (a chord across a corner would cut it)
  const alphas = Array.from(
    { length: 91 },
    (_, i) => -Math.PI / 2 + (i * Math.PI) / 90,
  )
    .concat(
      Array.from(
        { length: K },
        (_, k) => -Math.PI / 2 + ((k + 0.5) * Math.PI) / K,
      ),
    )
    .sort((a, b) => a - b);
  const curve = (phi: number): V3[] => {
    const pts: V3[] = alphas.map((alpha) => {
      const r = radius(alpha, phi);
      return [
        centre + r * Math.sin(alpha),
        r * Math.cos(alpha) * Math.cos(phi),
        r * Math.cos(alpha) * Math.sin(phi),
      ];
    });
    // close along the axis, top to bottom
    return pts.concat(axisEdge(pts[0][0], pts[pts.length - 1][0], 16));
  };
  return { space, kind: 'smgbd', centre, radius, curve, emptyShare };
}

interface HullPlane {
  n: V3; // (a, b, L) order of three.js coordinates is handled in the code below
  c: number;
}

/** Convex hull of the points as a boundary (planes n . (a, b, L) <= c). */
export function buildHullBoundary(
  points: readonly Lab[],
  space: GamutSpace,
): GamutBoundary {
  const vs = points.map((p) => toSpace(space, p));
  const centre = vs.reduce((s, v) => s + v[0], 0) / vs.length;
  const hull = new ConvexHull().setFromPoints(
    vs.map((v) => new Vector3(v[1], v[2], v[0])),
  );
  const planes: HullPlane[] = hull.faces.map((f) => ({
    n: [f.normal.x, f.normal.y, f.normal.z],
    c: f.constant,
  }));
  for (const { n, c } of planes)
    if (n[2] * centre - c > 0)
      throw new Error('gamut centre is outside the convex hull');
  const radius = (alpha: number, phi: number): number => {
    const d: V3 = [
      Math.cos(alpha) * Math.cos(phi),
      Math.cos(alpha) * Math.sin(phi),
      Math.sin(alpha),
    ];
    let t = Infinity;
    for (const { n, c } of planes) {
      const nd = n[0] * d[0] + n[1] * d[1] + n[2] * d[2];
      if (nd > 1e-12) t = Math.min(t, (c - n[2] * centre) / nd);
    }
    return t;
  };
  const SUB = 8;
  const curve = (phi: number): V3[] => {
    const cu = Math.cos(phi),
      su = Math.sin(phi);
    let poly: [number, number][] = [
      [0, -1000],
      [1000, -1000],
      [1000, 1000],
      [0, 1000],
    ];
    for (const { n, c } of planes) {
      const A = n[0] * cu + n[1] * su,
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
    const res: V3[] = [];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i],
        q = poly[(i + 1) % poly.length];
      for (let s = 0; s < SUB; s++) {
        const t = s / SUB;
        const r = p[0] + t * (q[0] - p[0]),
          L = p[1] + t * (q[1] - p[1]);
        res.push([L, r * cu, r * su]);
      }
    }
    return res;
  };
  return { space, kind: 'hull', centre, radius, curve };
}

export function buildBoundary(
  points: readonly Lab[],
  space: GamutSpace,
  kind: BoundaryKind,
  K = 16,
): GamutBoundary {
  return kind === 'smgbd'
    ? buildSmgbd(points, space, K)
    : buildHullBoundary(points, space);
}

// ---- mappings ---------------------------------------------------------------------------------------

const GOLDEN = (Math.sqrt(5) - 1) / 2;

/** Closed-polyline point (in the space) with the smallest ΔE00 to the target Lab: vertex scan, then golden
 * section along the two edges at the best vertex. */
function nearestOnPolyline(
  poly: readonly V3[],
  space: GamutSpace,
  target: Lab,
): Lab {
  const n = poly.length;
  const de = (v: V3) => deltaE00(target, fromSpace(space, v));
  let bi = 0,
    bd = Infinity;
  for (let i = 0; i < n; i++) {
    const d = de(poly[i]);
    if (d < bd) {
      bd = d;
      bi = i;
    }
  }
  let best = poly[bi],
    bestD = bd;
  for (const nb of [(bi + n - 1) % n, (bi + 1) % n]) {
    const p = poly[bi],
      q = poly[nb];
    const at = (t: number): V3 => [
      p[0] + t * (q[0] - p[0]),
      p[1] + t * (q[1] - p[1]),
      p[2] + t * (q[2] - p[2]),
    ];
    let lo = 0,
      hi = 1;
    let x1 = hi - GOLDEN * (hi - lo),
      x2 = lo + GOLDEN * (hi - lo);
    let f1 = de(at(x1)),
      f2 = de(at(x2));
    for (let it = 0; it < 24; it++) {
      if (f1 < f2) {
        hi = x2;
        x2 = x1;
        f2 = f1;
        x1 = hi - GOLDEN * (hi - lo);
        f1 = de(at(x1));
      } else {
        lo = x1;
        x1 = x2;
        f1 = f2;
        x2 = lo + GOLDEN * (hi - lo);
        f2 = de(at(x2));
      }
    }
    const [t, ft] = f1 < f2 ? [x1, f1] : [x2, f2];
    if (ft < bestD) {
      bestD = ft;
      best = at(t);
    }
  }
  return fromSpace(space, best);
}

/**
 * The gamut map Π of a boundary and a method: Lab -> Lab, the identity for colours inside the gamut.
 * 'hpminde' needs the boundary's space as its hue-plane space; 'sclip' works in the boundary's space too
 * (the published SCLIP is defined in CIELAB: use a 'lab' boundary for it).
 */
export function makeGamutMap(
  b: GamutBoundary,
  method: GamutMethod,
): (lab: Lab) => Lab {
  const sp = b.space;
  return (lab: Lab): Lab => {
    const v = toSpace(sp, lab);
    if (contains(b, v)) return [lab[0], lab[1], lab[2]];
    const rho = Math.hypot(v[1], v[2]);
    if (rho < 1e-9) {
      // neutral: along the axis, the nearest end of the axis interval
      const [lo, hi] = axisInterval(b);
      return fromSpace(sp, [Math.min(hi, Math.max(lo, v[0])), 0, 0]);
    }
    if (method === 'hpminde') {
      let phi = Math.atan2(v[2], v[1]);
      if (phi < 0) phi += 2 * Math.PI;
      return nearestOnPolyline(b.curve(phi), sp, lab);
    }
    const { alpha, phi, r } = polar(v, b.centre);
    const t = b.radius(alpha, phi) / r;
    return fromSpace(sp, [
      b.centre + (v[0] - b.centre) * t,
      v[1] * t,
      v[2] * t,
    ]);
  };
}

// ---- choosing K of the SMGBD -------------------------------------------------------------------------

/** mulberry32 */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Seed of the fixed 20% hold-out split used to choose K (not a test seed). */
export const SMGBD_SPLIT_SEED = 20261212;
export const SMGBD_KS = [8, 12, 16, 24, 32] as const;
export const SMGBD_HELD_OUT_TARGET = 1.3;

/**
 * Held-out boundary error of an SMGBD with K segments per angle: a fixed random 20% of the points is held
 * out, the boundary is built from the other 80%, and each held-out point lying beyond it is clipped along the
 * line to the centre; the error is the P95 over the held-out points of the ΔE00 of that clip (0 when inside).
 */
export function smgbdHeldOutError(
  points: readonly Lab[],
  space: GamutSpace,
  K: number,
): number {
  const r = rng(SMGBD_SPLIT_SEED);
  const idx = points.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [idx[i], idx[j]] = [idx[j], idx[i]];
  }
  const nHeld = Math.round(points.length * 0.2);
  const held = idx.slice(0, nHeld).map((i) => points[i]);
  const train = idx.slice(nHeld).map((i) => points[i]);
  const clip = makeGamutMap(buildSmgbd(train, space, K), 'sclip');
  const err = held.map((p) => deltaE00(p, clip(p))).sort((a, b) => a - b);
  return err[Math.min(err.length - 1, Math.ceil(0.95 * err.length) - 1)];
}
