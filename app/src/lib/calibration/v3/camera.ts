// Camera model for the v3 photos (WS3): a 3x4 projective camera fitted from clicked plate points by the
// normalised DLT, then a few Levenberg-Marquardt steps on the reprojection error. Image coordinates follow
// the canvas convention: pixel (i, j) covers [i, i+1) x [j, j+1), so its centre is (i + 0.5, j + 0.5).
import type { Pt } from '../measure';
import { unwarpPoint, warpPoint, type LensWarp } from '../raw/lens';
import type { CameraModel, ClickPoint, V3 } from './types';

type Mat = number[][];

/** Eigenvector of the smallest eigenvalue of a symmetric matrix (cyclic Jacobi). */
function smallestEigenvector(a: Mat): number[] {
  const n = a.length;
  const A = a.map((r) => r.slice());
  const V: Mat = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  );
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) off += A[i][j] * A[i][j];
    if (off < 1e-26) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const theta = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t =
          Math.sign(theta || 1) /
          (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = A[k][p],
            akq = A[k][q];
          A[k][p] = c * akp - s * akq;
          A[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p][k],
            aqk = A[q][k];
          A[p][k] = c * apk - s * aqk;
          A[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p],
            vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
  }
  let best = 0;
  for (let i = 1; i < n; i++) if (A[i][i] < A[best][best]) best = i;
  return V.map((r) => r[best]);
}

/** Solve (A) x = b by Gaussian elimination with partial pivoting; returns undefined when singular. */
function solve(A: Mat, b: number[]): number[] | undefined {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-300) return undefined;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let r = n - 1; r >= 0; r--) {
    let s = M[r][n];
    for (let k = r + 1; k < n; k++) s -= M[r][k] * x[k];
    x[r] = s / M[r][r];
  }
  return x;
}

/** Project a plate point (mm) into the image (px). */
export function project(cam: CameraModel, p: V3): Pt {
  const P = cam.P;
  const w = P[8] * p[0] + P[9] * p[1] + P[10] * p[2] + P[11];
  const x = (P[0] * p[0] + P[1] * p[1] + P[2] * p[2] + P[3]) / w;
  const y = (P[4] * p[0] + P[5] * p[1] + P[6] * p[2] + P[7]) / w;
  return cam.lens ? warpPoint(cam.lens, x, y) : { x, y };
}

export const projectQuad = (
  cam: CameraModel,
  q: [V3, V3, V3, V3],
): [Pt, Pt, Pt, Pt] => q.map((p) => project(cam, p)) as [Pt, Pt, Pt, Pt];

function rms(P: number[], pts: ClickPoint[]): number {
  const cam: CameraModel = { kind: 'dlt', P, rmsPx: 0 };
  let s = 0;
  for (const c of pts) {
    const q = project(cam, c.world);
    s += (q.x - c.px.x) ** 2 + (q.y - c.px.y) ** 2;
  }
  return Math.sqrt(s / Math.max(1, pts.length));
}

/**
 * Fit the camera to clicked points. Needs at least 6 points that are not all in one plane. The result is
 * normalised so that its last row's first three entries have unit length.
 * Throws on too few points.
 */
export function fitCamera(
  points: ClickPoint[],
  opts?: FitOptions,
): CameraModel {
  const lens = opts?.lens;
  if (!lens) return fitPinholeCamera(points, opts);
  // the clicks are on uncorrected pixels: undo the lens warp, fit the pinhole, then reattach the warp
  const corrected = points.map((c) => ({
    ...c,
    px: unwarpPoint(lens, c.px.x, c.px.y),
  }));
  const cam = fitPinholeCamera(corrected, opts);
  const out: CameraModel = { ...cam, lens };
  let s = 0;
  for (const c of points) {
    const q = project(out, c.world);
    s += (q.x - c.px.x) ** 2 + (q.y - c.px.y) ** 2;
  }
  return { ...out, rmsPx: Math.sqrt(s / Math.max(1, points.length)) };
}

function fitPinholeCamera(
  points: ClickPoint[],
  opts?: FitOptions,
): CameraModel {
  if (points.length < 6)
    throw new Error('Camera fit needs at least 6 clicked points.');
  // normalise: world to zero mean and mean distance sqrt(3), image to zero mean and mean distance sqrt(2)
  const n = points.length;
  const wc: V3 = [0, 0, 0];
  let ux = 0,
    uy = 0;
  for (const p of points) {
    for (let k = 0; k < 3; k++) wc[k] += p.world[k] / n;
    ux += p.px.x / n;
    uy += p.px.y / n;
  }
  let ws = 0,
    us = 0;
  for (const p of points) {
    ws += Math.hypot(
      p.world[0] - wc[0],
      p.world[1] - wc[1],
      p.world[2] - wc[2],
    );
    us += Math.hypot(p.px.x - ux, p.px.y - uy);
  }
  ws = ws / n / Math.sqrt(3) || 1;
  us = us / n / Math.sqrt(2) || 1;
  const rows: number[][] = [];
  for (const p of points) {
    const X = [
      (p.world[0] - wc[0]) / ws,
      (p.world[1] - wc[1]) / ws,
      (p.world[2] - wc[2]) / ws,
      1,
    ];
    const u = (p.px.x - ux) / us,
      v = (p.px.y - uy) / us;
    rows.push([...X, 0, 0, 0, 0, ...X.map((x) => -u * x)]);
    rows.push([0, 0, 0, 0, ...X, ...X.map((x) => -v * x)]);
  }
  const AtA: Mat = Array.from({ length: 12 }, () => new Array(12).fill(0));
  for (const r of rows)
    for (let i = 0; i < 12; i++)
      for (let j = 0; j < 12; j++) AtA[i][j] += r[i] * r[j];
  const pn = smallestEigenvector(AtA);
  // denormalise: P = Tu^-1 * Pn * Tw
  const T = [
    [1 / ws, 0, 0, -wc[0] / ws],
    [0, 1 / ws, 0, -wc[1] / ws],
    [0, 0, 1 / ws, -wc[2] / ws],
    [0, 0, 0, 1],
  ];
  const Pd: number[] = new Array(12).fill(0);
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 4; j++) {
      let s = 0;
      for (let k = 0; k < 4; k++) s += pn[i * 4 + k] * T[k][j];
      Pd[i * 4 + j] = s;
    }
  // Tu^-1: x = us * u + ux
  const P: number[] = [
    us * Pd[0] + ux * Pd[8],
    us * Pd[1] + ux * Pd[9],
    us * Pd[2] + ux * Pd[10],
    us * Pd[3] + ux * Pd[11],
    us * Pd[4] + uy * Pd[8],
    us * Pd[5] + uy * Pd[9],
    us * Pd[6] + uy * Pd[10],
    us * Pd[7] + uy * Pd[11],
    Pd[8],
    Pd[9],
    Pd[10],
    Pd[11],
  ];
  // Levenberg-Marquardt on the reprojection error
  const resid = (q: number[]): number[] => reprojection(normaliseP(q), points);
  const cur = lm(normaliseP(P), resid, normaliseP);
  const dlt: CameraModel = { kind: 'dlt', P: cur, rmsPx: rms(cur, points) };
  if (!opts?.principal) return dlt;
  return fitPinhole(dlt, points, opts.principal);
}

export interface FitOptions {
  /**
   * Image principal point (px), normally the image centre. When given, the camera is constrained to a pinhole
   * with square pixels, no skew and this principal point (7 parameters: focal length, rotation, translation).
   * Much steadier than the free 11-parameter DLT when the clicks are few (6 in the F photo); do not use it on
   * cropped photos.
   */
  principal?: Pt;
  /** Lens warp of the photo (DNG WarpRectilinear, raw/lens.ts); the clicks are on uncorrected pixels. The principal point is then that of the corrected image. */
  lens?: LensWarp;
}

/**
 * Click noise assumed when a point carries no sigma, px (a hand click; snapped corners carry 0.3, clicks.ts
 * clickSigma). Also the weight of such a point in the fit.
 */
export const DEFAULT_CLICK_SIGMA = 1;

/**
 * Residuals of the fit, in units of each click's own sigma. The fit is the weighted least-squares estimate, the
 * maximum likelihood estimate for independent Gaussian click noise of sigma_i, and so the estimator whose cost is
 * exactly the chi-square that guard G1 tests (guards.ts, quality.ts cameraPrecision).
 */
function reprojection(P: number[], pts: ClickPoint[]): number[] {
  const cam: CameraModel = { kind: 'dlt', P, rmsPx: 0 };
  const r: number[] = [];
  for (const c of pts) {
    const pr = project(cam, c.world);
    const sg = c.sigma ?? DEFAULT_CLICK_SIGMA;
    r.push((pr.x - c.px.x) / sg, (pr.y - c.px.y) / sg);
  }
  return r;
}

/** Levenberg-Marquardt with a numeric Jacobian; `fix` maps a candidate to its canonical form. */
function lm(
  x0: number[],
  resid: (x: number[]) => number[],
  fix: (x: number[]) => number[] = (x) => x,
  maxIter = 40,
): number[] {
  let cur = x0;
  let curCost = sumSq(resid(cur));
  let lambda = 1e-3;
  const m = cur.length;
  for (let it = 0; it < maxIter && curCost > 1e-18; it++) {
    const r0 = resid(cur);
    const J: number[][] = [];
    for (let k = 0; k < m; k++) {
      const h = 1e-6 * Math.max(1e-3, Math.abs(cur[k]));
      const q = cur.slice();
      q[k] += h;
      J.push(resid(q).map((v, i) => (v - r0[i]) / h));
    }
    const H: Mat = Array.from({ length: m }, (_, i) =>
      Array.from({ length: m }, (_, j) =>
        J[i].reduce((s, v, n) => s + v * J[j][n], 0),
      ),
    );
    const g = J.map((row) => row.reduce((s, v, n) => s + v * r0[n], 0));
    let improved = false;
    for (let tries = 0; tries < 8 && !improved; tries++) {
      const Hd = H.map((r, i) =>
        r.map((v, j) => (i === j ? v * (1 + lambda) + 1e-12 : v)),
      );
      const d = solve(
        Hd,
        g.map((v) => -v),
      );
      if (!d) {
        lambda *= 10;
        continue;
      }
      const cand = fix(cur.map((v, i) => v + d[i]));
      const cc = sumSq(resid(cand));
      if (cc < curCost) {
        const rel = (curCost - cc) / curCost;
        cur = cand;
        curCost = cc;
        lambda = Math.max(1e-9, lambda / 5);
        improved = true;
        if (rel < 1e-10) it = 1e9;
      } else lambda *= 10;
    }
    if (!improved) break;
  }
  return cur;
}

export type V = [number, number, number];
const vcross = (a: V, b: V): V => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const vdot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const vscale = (a: V, s: number): V => [a[0] * s, a[1] * s, a[2] * s];
const vsub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const vunit = (a: V): V => vscale(a, 1 / (Math.hypot(...a) || 1));

/** The 3x4 camera of focal length f (px), rotation rows R, translation t and principal point pp. */
export function pinholeP(pp: Pt, f: number, R: V[], t: V): number[] {
  return [
    f * R[0][0] + pp.x * R[2][0],
    f * R[0][1] + pp.x * R[2][1],
    f * R[0][2] + pp.x * R[2][2],
    f * t[0] + pp.x * t[2],
    f * R[1][0] + pp.y * R[2][0],
    f * R[1][1] + pp.y * R[2][1],
    f * R[1][2] + pp.y * R[2][2],
    f * t[1] + pp.y * t[2],
    R[2][0],
    R[2][1],
    R[2][2],
    t[2],
  ];
}

/** Focal length, rotation rows and translation of a pinhole camera P with the principal point pp (inverse of pinholeP). */
export function decomposePinhole(
  P: number[],
  pp: Pt,
): { f: number; R: V[]; t: V } {
  const s3 = Math.hypot(P[8], P[9], P[10]);
  const row = (i: number): V => [
    P[4 * i] / s3,
    P[4 * i + 1] / s3,
    P[4 * i + 2] / s3,
  ];
  const r3 = vunit(row(2));
  const a1 = vsub(row(0), vscale(r3, pp.x));
  const a2 = vsub(row(1), vscale(r3, pp.y));
  const f = (Math.hypot(...a1) + Math.hypot(...a2)) / 2;
  const r1 = vunit(vsub(a1, vscale(r3, vdot(a1, r3))));
  const t3 = P[11] / s3;
  return {
    f,
    R: [r1, vcross(r3, r1), r3],
    t: [(P[3] / s3 - pp.x * t3) / f, (P[7] / s3 - pp.y * t3) / f, t3],
  };
}

/** Rotation by the rotation vector d applied to the rows of R (R' = exp(d) R). */
export function rotateRows(R: V[], d: V): V[] {
  const th = Math.hypot(...d);
  if (th < 1e-14) return R;
  const k = vscale(d, 1 / th);
  const c = Math.cos(th),
    s = Math.sin(th);
  // R' = Rot * R, row i of R' = sum_j Rot[i][j] R[j]; Rot = c I + s [k]x + (1-c) k k^T
  const Rot: V[] = [
    [
      c + (1 - c) * k[0] * k[0],
      (1 - c) * k[0] * k[1] - s * k[2],
      (1 - c) * k[0] * k[2] + s * k[1],
    ],
    [
      (1 - c) * k[1] * k[0] + s * k[2],
      c + (1 - c) * k[1] * k[1],
      (1 - c) * k[1] * k[2] - s * k[0],
    ],
    [
      (1 - c) * k[2] * k[0] - s * k[1],
      (1 - c) * k[2] * k[1] + s * k[0],
      c + (1 - c) * k[2] * k[2],
    ],
  ];
  return Rot.map(
    (row) =>
      [0, 1, 2].map(
        (c2) => row[0] * R[0][c2] + row[1] * R[1][c2] + row[2] * R[2][c2],
      ) as V,
  );
}

/** Constrained refinement: square pixels, no skew, principal point fixed; started from the DLT camera. */
function fitPinhole(dlt: CameraModel, pts: ClickPoint[], pp: Pt): CameraModel {
  let P = dlt.P.slice();
  // sign: points must be in front
  const w0 = pts.reduce(
    (s, c) =>
      s + P[8] * c.world[0] + P[9] * c.world[1] + P[10] * c.world[2] + P[11],
    0,
  );
  if (w0 < 0) P = P.map((v) => -v);
  const d0 = decomposePinhole(P, pp);
  let f = d0.f;
  let R: V[] = d0.R;
  let t: V = d0.t;
  const build = (fv: number, Rm: V[], tv: V): number[] =>
    pinholeP(pp, fv, Rm, tv);
  // alternate: LM over (f, delta rotation, t) with the rotation re-based after every outer pass
  for (let outer = 0; outer < 6; outer++) {
    const R0 = R;
    const x = lm(
      [f, 0, 0, 0, t[0], t[1], t[2]],
      (p) =>
        reprojection(
          build(p[0], rotateRows(R0, [p[1], p[2], p[3]]), [p[4], p[5], p[6]]),
          pts,
        ),
      (p) => p,
      15,
    );
    f = x[0];
    R = rotateRows(R0, [x[1], x[2], x[3]]);
    t = [x[4], x[5], x[6]];
  }
  const out = normaliseP(build(f, R, t));
  return { kind: 'dlt', P: out, rmsPx: rms(out, pts), principal: pp };
}

const sumSq = (v: number[]): number => v.reduce((s, x) => s + x * x, 0);

/** Scale so the depth row (P[8..10]) has unit length. */
function normaliseP(P: number[]): number[] {
  const s = Math.hypot(P[8], P[9], P[10]) || 1;
  return P.map((v) => v / s);
}

/** Camera centre in plate coordinates (the null vector of P). */
export function cameraCentre(cam: CameraModel): V3 {
  const P = cam.P;
  const M: Mat = [
    [P[0], P[1], P[2]],
    [P[4], P[5], P[6]],
    [P[8], P[9], P[10]],
  ];
  const x = solve(M, [-P[3], -P[7], -P[11]]);
  if (!x) throw new Error('Degenerate camera.');
  return [x[0], x[1], x[2]];
}

/** Back-project an image point onto the plane z = height (plate mm). */
export function unprojectToZ(cam: CameraModel, p: Pt, z: number): V3 {
  const P = cam.P;
  // (P0 - x P2) . X = -(P03 - x P23) etc. with X = (x, y, z, 1): solve the 2x2 system for x, y
  const a = [
    [P[0] - p.x * P[8], P[1] - p.x * P[9]],
    [P[4] - p.y * P[8], P[5] - p.y * P[9]],
  ];
  const b = [
    -(P[2] - p.x * P[10]) * z - (P[3] - p.x * P[11]),
    -(P[6] - p.y * P[10]) * z - (P[7] - p.y * P[11]),
  ];
  const s = solve(a, b);
  if (!s) throw new Error('Degenerate camera.');
  return [s[0], s[1], z];
}

/** Reprojection error (px) of each held-out check point through a fitted camera. */
export function checkErrors(cam: CameraModel, checks: ClickPoint[]): number[] {
  return checks.map((c) => {
    const q = project(cam, c.world);
    return Math.hypot(q.x - c.px.x, q.y - c.px.y);
  });
}
