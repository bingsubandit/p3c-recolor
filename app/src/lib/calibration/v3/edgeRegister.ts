// Model-based edge registration of a plate v3 photo (set N Amendment 6(b), `AMENDMENT6.md`): the camera of the photo is
// refined from the edges of the plate model, not from hand clicks. The formulation is the card detector's
// (`cardDetect.ts`, `alignStage`): model-based alignment (RAPiD), one 1D probe along the model normal per sample point
// of a model edge, the sub-pixel peak of the unsigned edge response as the observation, iteratively reweighted
// Gauss-Newton with Tukey's biweight, a search window that shrinks with the achieved precision. The unknowns are the
// 7 parameters of the pinhole camera (`registration.ts` `cameraParametrisation`). No colour is used: the response is
// unsigned and the face colours never enter (a boundary between two like colours has no response above the gate and
// gives no observation). Hand clicks only start the fit; the held-out checks are never used in it (they stay for G2).
//
// Items below are numbered as in Amendment 6(b).
import {
  chi2Upper,
  GUARD_CHI2_P,
  invert,
  maxSemiAxis,
  propagate2,
} from '../guards';
import {
  BASES,
  TUKEY_C,
  blur,
  sample,
  stepNoise,
  type Gray,
} from '../cardDetect';
import type { ImageLike, Pt } from '../measure';
import { cameraCentre, decomposePinhole, fitCamera, project } from './camera';
import {
  EDGE_VISIBLE_MM,
  N_PARAMS,
  cameraParametrisation,
  cameraUncertainty,
  checkRegistration,
  chordMm,
  plateSolids,
  type CameraUncertainty,
  type G1Result,
  type Plane,
  type PlateSolid,
  type RegistrationReport,
} from './registration';
import type { CameraModel, ClickPoint, PlateV3Plan, V3 } from './types';

/** Samples every 3 image pixels: 3 = ceil(sqrt(PIX_CORR)), neighbouring pixels are correlated over about 6 px^2 (item 3). */
export const PROBE_SPACING_PX = 3;
/** Blur reach r_b = 3 sigma_t, sigma_t = 1.5 px (the detector's 1 px blur in quadrature with a defocus of about 1 px) (item 5). */
export const BLUR_SIGMA_PX = 1.5;
export const BLUR_REACH_PX = 3 * BLUR_SIGMA_PX;
/** The card gate: a response above 3 step-noise sigmas (item 4). */
export const GATE = 3;
/** Robust scale floor: the half-pixel profile step over sqrt(12) (item "MAD of the residuals (floor 0.5 px / sqrt(12))"). */
export const SCALE_FLOOR_PX = 0.5 / Math.sqrt(12);
/** Iterations and convergence (item 5). */
export const MAX_ITER = 12;
export const CONVERGED_SD = 0.01;
/** Default layer height (mm): the printed edge position tolerance is a uniform quantisation of it (item 6). */
export const LAYER_MM = 0.2;
/** Fraction of a step's height that is held within +-3 px of a step blurred with sigma_t = 1.5 px (item 6). */
export const STEP_HELD = 0.95;
/** Profile step along the normal (px): as the card detector. */
const DT = 0.5;
/**
 * The parabola of the sub-pixel peak (item 4) goes through the response at the peak and at +-1 px. The profile is
 * bilinear between pixel centres, so its slope has kinks at pixel centres and a parabola through the half-pixel
 * neighbours is biased by up to 0.25 px with the edge's sub-pixel position (measured on a noise-free blurred step);
 * with neighbours one pixel away the bias is at most 0.04 px.
 */
export const PEAK_SPAN_PX = 1;
/** Starting Levenberg damping (relative to the diagonal of J^T W J); the card detector's value. */
const LEVENBERG = 1e-3;

// ---- the model edges ------------------------------------------------------------------------------------------------

export interface ModelEdge {
  /** index in the list; one cluster of the covariance and of G1 */
  id: number;
  /** index of the solid it belongs to */
  solid: number;
  a: V3;
  b: V3;
  /** the two non-parallel bounding planes of the solid that meet in the edge (indices into the solid's planes) */
  planes: [number, number];
}

const TOL_MM = 1e-7;
const dotv = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const crossv = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const lenv = (a: V3) => Math.hypot(a[0], a[1], a[2]);

/** The vertices of a convex solid (intersections of plane triples inside all half-spaces) with the planes through each. */
export function solidVertices(
  planes: PlateSolid,
): { x: V3; planes: number[] }[] {
  const out: { x: V3; planes: number[] }[] = [];
  const m = planes.length;
  const dist = (p: Plane, x: V3) => (dotv(p.n, x) - p.d) / lenv(p.n);
  for (let i = 0; i < m; i++)
    for (let j = i + 1; j < m; j++)
      for (let k = j + 1; k < m; k++) {
        const [a, b, c] = [planes[i], planes[j], planes[k]];
        const bc = crossv(b.n, c.n);
        const det = dotv(a.n, bc);
        if (Math.abs(det) < 1e-9) continue;
        const ca = crossv(c.n, a.n),
          ab = crossv(a.n, b.n);
        const x: V3 = [0, 1, 2].map(
          (q) => (a.d * bc[q] + b.d * ca[q] + c.d * ab[q]) / det,
        ) as V3;
        if (planes.some((p) => dist(p, x) > TOL_MM)) continue;
        if (
          out.some(
            (v) => lenv([v.x[0] - x[0], v.x[1] - x[1], v.x[2] - x[2]]) < 1e-6,
          )
        )
          continue;
        out.push({
          x,
          planes: planes
            .map((p, q) => (Math.abs(dist(p, x)) <= TOL_MM ? q : -1))
            .filter((q) => q >= 0),
        });
      }
  return out;
}

/**
 * Edges of the convex solids (item 1): the segments between two vertices that lie on two common, non-parallel bounding
 * planes. Each is one cluster. Plate mm, in solid order then vertex-pair order.
 */
export function modelEdges(solids: PlateSolid[]): ModelEdge[] {
  const out: ModelEdge[] = [];
  solids.forEach((planes, solid) => {
    const vs = solidVertices(planes);
    for (let i = 0; i < vs.length; i++)
      for (let j = i + 1; j < vs.length; j++) {
        const common = vs[i].planes.filter((q) => vs[j].planes.includes(q));
        let pair: [number, number] | undefined;
        for (let p = 0; p < common.length && !pair; p++)
          for (let q = p + 1; q < common.length && !pair; q++)
            if (lenv(crossv(planes[common[p]].n, planes[common[q]].n)) > 1e-9)
              pair = [common[p], common[q]];
        if (pair)
          out.push({
            id: out.length,
            solid,
            a: vs[i].x,
            b: vs[j].x,
            planes: pair,
          });
      }
  });
  return out;
}

// ---- probes (items 2 and 3) -----------------------------------------------------------------------------------------

export interface Probe {
  edge: number;
  /** the sample point on the model edge, plate mm */
  X: V3;
  /** its projection (px) and the image normal of the projected edge (unit) */
  p: Pt;
  n: Pt;
  /** search half-window R of its edge (px) */
  R: number;
  /** px per mm at the point (focal length over depth) */
  scale: number;
}

export interface ProbeStats {
  samples: number;
  visible: number;
  /** probes kept */
  probes: number;
  /** edges with no visible sample, with a segment shorter than one probe spacing, and probes dropped by rule (i), (ii) */
  hiddenEdges: number;
  shortEdges: number;
  crowded: number;
  offImage: number;
}

export interface ProbeOptions {
  spacing?: number;
  blurReach?: number;
}

/**
 * Probes of the model edges for a camera (items 2 and 3). `u(X)` is the largest 1-sigma semi-axis (px) of the camera
 * covariance at the plate point X; an edge's window is R = ceil(3 u + r_b) with u the largest over its visible samples.
 * A sample is visible when the segment from the camera centre passes through no solid by more than EDGE_VISIBLE_MM
 * (silhouette edges count, edges behind a solid do not). A probe is dropped when (i) another model edge's visible
 * sample lies within R of it, (ii) its window leaves the image, (iii) its edge's projected segment is shorter than one
 * probe spacing. A hidden edge gives no probe.
 */
export function edgeProbes(
  solids: PlateSolid[],
  edges: ModelEdge[],
  cam: CameraModel,
  size: { width: number; height: number },
  u: (X: V3) => number,
  o: ProbeOptions = {},
): {
  probes: Probe[];
  stats: ProbeStats;
  trust: { X: V3; R: number; edge: number }[];
} {
  const spacing = o.spacing ?? PROBE_SPACING_PX;
  const rb = o.blurReach ?? BLUR_REACH_PX;
  const centre = cameraCentre(cam);
  const P = cam.P;
  const depth = (X: V3) => P[8] * X[0] + P[9] * X[1] + P[10] * X[2] + P[11];
  const { f } = decomposePinhole(
    cam.P,
    cam.principal ?? { x: size.width / 2, y: size.height / 2 },
  );
  const stats: ProbeStats = {
    samples: 0,
    visible: 0,
    probes: 0,
    hiddenEdges: 0,
    shortEdges: 0,
    crowded: 0,
    offImage: 0,
  };
  interface S {
    edge: number;
    X: V3;
    p: Pt;
    n: Pt;
    scale: number;
  }
  const visible: S[] = [];
  const R = new Map<number, number>();
  for (const e of edges) {
    const wa = depth(e.a),
      wb = depth(e.b);
    if (wa <= 1e-6 || wb <= 1e-6) {
      stats.hiddenEdges++;
      continue;
    }
    const pa = project(cam, e.a),
      pb = project(cam, e.b);
    const L = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    if (L < spacing) {
      stats.shortEdges++;
      continue; // (iii)
    }
    const nx = -(pb.y - pa.y) / L,
      ny = (pb.x - pa.x) / L;
    const m = Math.floor(L / spacing);
    const mine: S[] = [];
    for (let k = 0; k < m; k++) {
      const t = ((k + 0.5) * spacing) / L;
      // the world point whose projection is at fraction t of the projected segment (projective interpolation)
      const s = (t * wa) / (t * wa + (1 - t) * wb);
      const X: V3 = [
        e.a[0] + s * (e.b[0] - e.a[0]),
        e.a[1] + s * (e.b[1] - e.a[1]),
        e.a[2] + s * (e.b[2] - e.a[2]),
      ];
      stats.samples++;
      if (chordMm(solids, centre, X) > EDGE_VISIBLE_MM) continue;
      stats.visible++;
      mine.push({
        edge: e.id,
        X,
        p: project(cam, X),
        n: { x: nx, y: ny },
        scale: f / depth(X),
      });
    }
    if (!mine.length) {
      stats.hiddenEdges++;
      continue;
    }
    R.set(e.id, Math.ceil(3 * Math.max(...mine.map((s) => u(s.X))) + rb));
    visible.push(...mine);
  }
  // (i) crowding, with a grid of cell size = the largest window
  const rMax = Math.max(1, ...R.values());
  const grid = new Map<string, S[]>();
  const key = (x: number, y: number) =>
    `${Math.floor(x / rMax)},${Math.floor(y / rMax)}`;
  for (const s of visible) {
    const k = key(s.p.x, s.p.y);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(s);
  }
  const probes: Probe[] = [];
  for (const s of visible) {
    const r = R.get(s.edge)!;
    const cx = Math.floor(s.p.x / rMax),
      cy = Math.floor(s.p.y / rMax);
    let crowd = false;
    for (let dx = -1; dx <= 1 && !crowd; dx++)
      for (let dy = -1; dy <= 1 && !crowd; dy++)
        for (const q of grid.get(`${cx + dx},${cy + dy}`) ?? [])
          if (
            q.edge !== s.edge &&
            Math.hypot(q.p.x - s.p.x, q.p.y - s.p.y) <= r
          ) {
            crowd = true;
            break;
          }
    if (crowd) {
      stats.crowded++;
      continue;
    }
    // (ii) the window and the baselines of the largest difference stay inside the image
    const reach = r + Math.max(...BASES);
    const ends = [-reach, reach].map((d) => ({
      x: s.p.x + s.n.x * d,
      y: s.p.y + s.n.y * d,
    }));
    if (
      ends.some(
        (q) => q.x < 0 || q.y < 0 || q.x >= size.width || q.y >= size.height,
      )
    ) {
      stats.offImage++;
      continue;
    }
    probes.push({ edge: s.edge, X: s.X, p: s.p, n: s.n, R: r, scale: s.scale });
  }
  stats.probes = probes.length;
  return {
    probes,
    stats,
    trust: visible.map((q) => ({
      X: q.X,
      R: R.get(q.edge)!,
      edge: q.edge,
    })),
  };
}

// ---- edge response (item 4) -----------------------------------------------------------------------------------------

export interface EdgeImage {
  planes: Gray[];
  /** flat-region step noise at each baseline of BASES (plane units), measured on the blurred planes */
  noise: number[];
  /**
   * Pixel noise of the observed image (plane units): `stepNoise` at 1 px of the UNBLURRED planes over sqrt(2) (the
   * Cramer-Rao derivation's sigma_n, Amendment 8 item 4). `noise` is that of the blurred planes, for the gate only.
   */
  pixelNoise: number;
  width: number;
  height: number;
}

/** The blurred colour planes (binomial blur, sigma 1 px) in 0..255 units, and the photo-wide step noise (`stepNoise`, MAD). */
export function edgeImage(img: ImageLike): EdgeImage {
  const { width: w, height: h } = img;
  const src = img.dataF32 ? img.dataF32 : img.data;
  const k = img.dataF32 ? 255 : 1;
  const raw: Gray[] = [0, 1, 2].map((c) => {
    const d = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) d[i] = src[i * 4 + c] * k;
    return { w, h, d };
  });
  const planes: Gray[] = raw.map((g) => blur(g));
  return {
    planes,
    noise: BASES.map((b) => stepNoise(planes, b)),
    pixelNoise: stepNoise(raw, BASES[0]) / Math.SQRT2,
    width: w,
    height: h,
  };
}

export interface Observation {
  edge: number;
  /** observed minus projected position along the normal (px) */
  e: number;
  /** step height (best channel, 0..255 units) over 0.95 */
  A: number;
  /** response in noise sigmas at the peak */
  z: number;
}

/**
 * One probe's observation (item 4): the unsigned edge difference of the blurred planes at baselines 1 and 3 px, best
 * channel and baseline, in units of the step noise; the strongest response within +-R above the gate; the parabolic
 * sub-pixel peak. Undefined when nothing exceeds the gate.
 */
export function observeProbe(
  im: EdgeImage,
  pr: Probe,
): Observation | undefined {
  const reach = Math.floor(pr.R / DT) + Math.max(...BASES) / DT;
  const ns = Math.floor(pr.R / DT);
  const prof = [0, 1, 2].map((c) => {
    const a = new Float32Array(2 * reach + 1);
    for (let j = -reach; j <= reach; j++)
      a[j + reach] = sample(
        im.planes[c],
        pr.p.x + pr.n.x * j * DT,
        pr.p.y + pr.n.y * j * DT,
      );
    return a;
  });
  const diff = (c: number, bi: number, i: number) => {
    const h = Math.round(BASES[bi] / 2 / DT);
    return Math.abs(prof[c][i + h + reach] - prof[c][i - h + reach]);
  };
  let best = -Infinity,
    bi = 0,
    bc = 0,
    bk = 0;
  for (let i = -ns; i <= ns; i++)
    for (let c = 0; c < 3; c++)
      for (let b = 0; b < BASES.length; b++) {
        const z = diff(c, b, i) / im.noise[b];
        if (z > best) {
          best = z;
          bi = b;
          bc = c;
          bk = i;
        }
      }
  if (!(best > GATE)) return undefined;
  let t = bk * DT;
  // the parabola through the response at the peak and one pixel to each side (see PEAK_SPAN_PX)
  const sp = Math.round(PEAK_SPAN_PX / DT);
  const a = diff(bc, bi, bk - sp),
    b = diff(bc, bi, bk),
    c = diff(bc, bi, bk + sp);
  const den = a - 2 * b + c;
  if (den < 0) t += (PEAK_SPAN_PX * 0.5 * (a - c)) / den;
  // step height A: best channel |I(+3 px) - I(-3 px)| / 0.95 at the edge
  let A = 0;
  for (let q = 0; q < 3; q++) {
    const hi = sample(
      im.planes[q],
      pr.p.x + pr.n.x * (t + 3),
      pr.p.y + pr.n.y * (t + 3),
    );
    const lo = sample(
      im.planes[q],
      pr.p.x + pr.n.x * (t - 3),
      pr.p.y + pr.n.y * (t - 3),
    );
    A = Math.max(A, Math.abs(hi - lo));
  }
  return { edge: pr.edge, e: t, A: A / STEP_HELD, z: best };
}

/**
 * Inverse of a symmetric positive semi-definite matrix (Jacobi eigen decomposition after scaling by the diagonal):
 * eigenvalues below `floor` of the largest are floored, so a direction the data do not determine comes out with a large
 * finite variance instead of the garbage a plain elimination gives at condition numbers near 1e16. `rank` is the
 * number of eigenvalues above the floor. With `pseudo` the directions below the floor are dropped (pseudo-inverse).
 */
export function spdInverse(
  M: number[][],
  floor = 1e-12,
  pseudo = false,
): { inv: number[][]; rank: number; cond: number } {
  const n = M.length;
  const top0 = Math.max(...M.map((r, i) => r[i]), 1e-300);
  const d = M.map((r, i) => Math.sqrt(Math.max(r[i], 1e-14 * top0)));
  const A = M.map((r, i) => r.map((v, j) => v / (d[i] * d[j])));
  const V: number[][] = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) off += A[p][q] ** 2;
    if (off < 1e-26) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1),
          s = t * c;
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
  const lam = A.map((r, i) => r[i]);
  const top = Math.max(...lam, 1e-300);
  // `pseudo`: the Moore-Penrose inverse (eigenvalues at or below the floor contribute nothing)
  const eff = lam.map((l) =>
    pseudo && !(l > floor * top) ? Infinity : Math.max(l, floor * top),
  );
  const inv = M.map((_, i) =>
    M.map((__, j) => {
      let sum = 0;
      for (let k = 0; k < n; k++) sum += (V[i][k] * V[j][k]) / eff[k];
      return sum / (d[i] * d[j]);
    }),
  );
  return {
    inv,
    rank: lam.filter((l) => l > floor * top).length,
    cond: top / Math.max(Math.min(...lam), 1e-300),
  };
}

// ---- weights, covariance, adequacy (items 5 to 7) -------------------------------------------------------------------

/** Cramer-Rao location sd (px) of a step of height A blurred by a Gaussian sigma_t in pixel noise sigma_n (item 6). */
export const locationSd = (sigmaN: number, A: number, sigmaT = BLUR_SIGMA_PX) =>
  (sigmaN * Math.sqrt(2 * Math.sqrt(Math.PI) * sigmaT)) / Math.max(A, 1e-9);

/**
 * The detector's worst sub-pixel peak bias b (px) on a clean blurred step (Amendment 8 (a)): a noiseless ideal step
 * blurred by sigma_t, sampled at the pixel centres, read by the detector (bilinear profile, baselines BASES, the best
 * response, the parabola through the peak and +-PEAK_SPAN_PX), maximised over a grid of the sub-pixel phases of the
 * edge and of the probe point. No data. A uniform phase gives the per-edge bias variance b^2 / 3.
 */
export function peakBiasBound(sigmaT = BLUR_SIGMA_PX, grid = 16): number {
  // normal CDF (Abramowitz and Stegun 7.1.26, error below 1.5e-7)
  const cdf = (z: number) => {
    const x = Math.abs(z) / Math.SQRT2;
    const t = 1 / (1 + 0.3275911 * x);
    const poly =
      t *
      (0.254829592 +
        t *
          (-0.284496736 +
            t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
    const erf = 1 - poly * Math.exp(-x * x);
    return 0.5 * (1 + Math.sign(z) * erf);
  };
  const R = 8;
  const ns = Math.floor(R / DT);
  const reach = ns + Math.max(...BASES) / DT;
  const N = 96;
  const at = (v: Float64Array, x: number) => {
    // as `sample` (pixel centres at +0.5)
    const fx = Math.min(N - 1, Math.max(0, x - 0.5));
    const x0 = Math.floor(fx),
      x1 = Math.min(N - 1, x0 + 1);
    return v[x0] * (1 - (fx - x0)) + v[x1] * (fx - x0);
  };
  let worst = 0;
  for (let ie = 0; ie < grid; ie++) {
    const xe = 48 + ie / grid;
    const v = new Float64Array(N);
    for (let k = 0; k < N; k++) v[k] = 100 * cdf((k + 0.5 - xe) / sigmaT);
    for (let ip = 0; ip < grid; ip++) {
      const p = 48 + ip / grid;
      const prof = new Float64Array(2 * reach + 1);
      for (let j = -reach; j <= reach; j++) prof[j + reach] = at(v, p + j * DT);
      for (let b = 0; b < BASES.length; b++) {
        const h = Math.round(BASES[b] / 2 / DT);
        const diff = (i: number) =>
          Math.abs(prof[i + h + reach] - prof[i - h + reach]);
        let bk = -ns;
        for (let i = -ns; i <= ns; i++) if (diff(i) > diff(bk)) bk = i;
        let t = bk * DT;
        const sp = Math.round(PEAK_SPAN_PX / DT);
        const a = diff(bk - sp),
          m = diff(bk),
          c = diff(bk + sp);
        const den = a - 2 * m + c;
        if (den < 0) t += (PEAK_SPAN_PX * 0.5 * (a - c)) / den;
        worst = Math.max(worst, Math.abs(t - (xe - p)));
      }
    }
  }
  return worst;
}

let biasB: number | undefined;
/** `peakBiasBound()` at the registered blur, computed once. */
export const peakBias = (): number => (biasB ??= peakBiasBound());

// ---- error covariance V, GLS, adequacy (Amendment 8 (a) to (c)) ----------------------------------------------------

/**
 * One inlier probe of the fit. The error model is V = diag(d) + sum_a var_a l_a l_a^T over the random effects a (one per
 * printed face, loading in px per mm of face offset, and one per model edge, the peak bias, loading 1): the known
 * covariance of Amendment 8 (a).
 */
export interface FitRow {
  /** derivative of the projected position along the edge normal w.r.t. the 7 camera parameters */
  J: number[];
  /** observed minus projected position along the normal (px) */
  e: number;
  /** variance of the location noise (px^2) */
  d: number;
  /** Tukey weight in 0..1 (the step divides d by it) */
  w: number;
  /** the model edge (cluster of G1) */
  cluster: number;
  /** random effects: [index into the variance list, loading] */
  re: [number, number][];
}

/**
 * The GLS system of the rows: the normal equations J^T V^-1 J and J^T V^-1 e, and the quadratic form e^T V^-1 e of a
 * residual vector, for V = D + L Lambda L^T (D diagonal; one random effect per face and per edge). With `weighted`
 * the diagonal is d / w (the Tukey step: the weight inflates a probe's own noise); without, it is d (the covariance and
 * the adequacy test, which use the error model V as it is).
 *
 * Computed as the least squares of the whitened system, min ||D^-1/2 (e - J theta - L g)||^2 + ||Lambda^-1/2 g||^2 over
 * (theta, g), by Householder QR with the effects g first: the information of theta is R_tt^T R_tt (a sum of squares, no
 * subtraction: the Woodbury form J^T D^-1 J - P^T K^-1 P loses all its digits in the directions the printed faces can
 * absorb) and e^T V^-1 e is what is left of the whitened residual after the reflections of the g columns.
 */
export function glsSystem(
  rows: FitRow[],
  effVar: number[],
  weighted: boolean,
): { A: number[][]; b: number[]; quad: (e: number[]) => number } {
  const used = new Map<number, number>();
  for (const r of rows)
    for (const [a] of r.re) if (!used.has(a)) used.set(a, used.size);
  const k = used.size;
  const eff = [...used.keys()];
  const n = rows.length;
  const m = n + k;
  const c = k + N_PARAMS + 1;
  const sd = rows.map((r) =>
    Math.sqrt((weighted ? r.d / Math.max(r.w, 1e-12) : r.d) || 1e-12),
  );
  // column-major: M[col][row]
  const M = Array.from({ length: c }, () => new Float64Array(m));
  rows.forEach((r, i) => {
    for (const [a, la] of r.re) M[used.get(a)!][i] = la / sd[i];
    for (let p = 0; p < N_PARAMS; p++) M[k + p][i] = r.J[p] / sd[i];
    M[c - 1][i] = r.e / sd[i];
  });
  for (let q = 0; q < k; q++) M[q][n + q] = 1 / Math.sqrt(effVar[eff[q]]);
  // Householder reflections of the columns 0 .. k + 6 (the g columns are kept for `quad`)
  const refl: { v: Float64Array; norm2: number }[] = [];
  for (let j = 0; j < k + N_PARAMS; j++) {
    const cj = M[j];
    let nx = 0;
    for (let i = j; i < m; i++) nx += cj[i] * cj[i];
    nx = Math.sqrt(nx);
    if (!(nx > 0)) {
      if (j < k) refl.push({ v: new Float64Array(m), norm2: 0 });
      continue;
    }
    const alpha = cj[j] > 0 ? -nx : nx;
    const v = new Float64Array(m);
    for (let i = j; i < m; i++) v[i] = cj[i];
    v[j] -= alpha;
    let vv = 0;
    for (let i = j; i < m; i++) vv += v[i] * v[i];
    for (let col = j; col < c; col++) {
      const cc = M[col];
      let dot = 0;
      for (let i = j; i < m; i++) dot += v[i] * cc[i];
      const f = (2 * dot) / vv;
      for (let i = j; i < m; i++) cc[i] -= f * v[i];
    }
    if (j < k) refl.push({ v, norm2: vv });
  }
  const R = Array.from({ length: N_PARAMS }, (_, p) =>
    Array.from({ length: N_PARAMS }, (__, q) => M[k + q][k + p]),
  );
  const A = Array.from({ length: N_PARAMS }, () =>
    new Array<number>(N_PARAMS).fill(0),
  );
  const b = new Array<number>(N_PARAMS).fill(0);
  for (let p = 0; p < N_PARAMS; p++)
    for (let q = 0; q < N_PARAMS; q++) {
      for (let r = 0; r < N_PARAMS; r++) A[p][q] += R[r][p] * R[r][q];
      b[p] += R[q][p] * M[c - 1][k + q];
    }
  const quad = (e: number[]) => {
    const u = new Float64Array(m);
    for (let i = 0; i < n; i++) u[i] = e[i] / sd[i];
    refl.forEach(({ v, norm2 }, j) => {
      if (!norm2) return;
      let dot = 0;
      for (let i = j; i < m; i++) dot += v[i] * u[i];
      const f = (2 * dot) / norm2;
      for (let i = j; i < m; i++) u[i] -= f * v[i];
    });
    let s = 0;
    for (let i = k; i < m; i++) s += u[i] * u[i];
    return s;
  };
  return { A, b, quad };
}

/** The normal equations of `glsSystem`. */
export const glsNormal = (
  rows: FitRow[],
  effVar: number[],
  weighted: boolean,
): { A: number[][]; b: number[] } => {
  const { A, b } = glsSystem(rows, effVar, weighted);
  return { A, b };
};

/** Sigma = (J^T V^-1 J)^-1 over the rows (Amendment 8 (b)) and the number of eigenvalues above the floor. */
export function glsCovariance(
  rows: FitRow[],
  effVar: number[],
): { sigma: number[][]; rank: number; cond: number } {
  const { A } = glsNormal(rows, effVar, false);
  const { inv, rank, cond } = spdInverse(A);
  return { sigma: inv, rank, cond };
}

/**
 * G1 as the edge-fit adequacy test (Amendment 8 (c)): m = the means of the inlier residuals of the clusters with at
 * least 3 inlier probes, C_m = S (I - H) V (I - H)^T S^T = S V S^T - (S J) Sigma (S J)^T (H = J Sigma J^T V^-1, so that
 * (I - H) V (I - H)^T = V - J Sigma J^T), chi2 = m^T C_m^+ m on r = rank(C_m) degrees of freedom, pass when G >= 8 and
 * chi2 <= chi2_0.99(r). With independent edges and a fit on the edge means it is sum_j m_j^2 / (sigma_g^2 + loc / n_j)
 * with r = G - 7: the earlier statistic.
 */
export function adequacy(
  rows: FitRow[],
  effVar: number[],
  sigma: number[][],
  minProbes = 3,
  info?: { b: number[] },
): G1Result & { G: number } {
  const byCluster = new Map<number, FitRow[]>();
  for (const r of rows) {
    const l = byCluster.get(r.cluster) ?? [];
    l.push(r);
    byCluster.set(r.cluster, l);
  }
  const cl = [...byCluster.values()].filter((l) => l.length >= minProbes);
  const G = cl.length;
  const n = cl.map((l) => l.length);
  // the residuals after the GLS fit, (I - H) e = e - J Sigma J^T V^-1 e: what C_m is the covariance of
  const { b } = info ?? glsNormal(rows, effVar, false);
  const u = sigma.map((r) => r.reduce((s, v, k) => s + v * b[k], 0));
  const fitted = (r: FitRow) => r.e - r.J.reduce((s, v, k) => s + v * u[k], 0);
  const m = cl.map((l, j) => l.reduce((s, r) => s + fitted(r), 0) / n[j]);
  const SJ = cl.map((l, j) =>
    Array.from(
      { length: N_PARAMS },
      (_, p) => l.reduce((s, r) => s + r.J[p], 0) / n[j],
    ),
  );
  const loads = cl.map((l) => {
    const o = new Map<number, number>();
    for (const r of l)
      for (const [a, la] of r.re) o.set(a, (o.get(a) ?? 0) + la);
    return o;
  });
  const C = Array.from({ length: G }, () => new Array<number>(G).fill(0));
  for (let j = 0; j < G; j++)
    for (let q = j; q < G; q++) {
      let v = 0;
      if (j === q) v += cl[j].reduce((s, r) => s + r.d, 0);
      for (const [a, sj] of loads[j]) {
        const sq = loads[q].get(a);
        if (sq !== undefined) v += effVar[a] * sj * sq;
      }
      v /= n[j] * n[q];
      let proj = 0;
      for (let a = 0; a < N_PARAMS; a++)
        for (let c = 0; c < N_PARAMS; c++)
          proj += SJ[j][a] * sigma[a][c] * SJ[q][c];
      C[j][q] = C[q][j] = v - proj;
    }
  if (G < 1) return { chi2: 0, dof: 0, limit: 0, pass: false, G };
  const { inv, rank } = spdInverse(C, 1e-12, true);
  const chi2 = m.reduce(
    (s, a, i) => s + a * inv[i].reduce((q, c, j) => q + c * m[j], 0),
    0,
  );
  const limit = rank >= 1 ? chi2Upper(rank, GUARD_CHI2_P) : 0;
  return { chi2, dof: rank, limit, pass: G >= 8 && chi2 <= limit, G };
}

export const tukeyWeight = (e: number, scale: number): number => {
  const z = e / (TUKEY_C * scale);
  return Math.abs(z) < 1 ? (1 - z * z) ** 2 : 0;
};

const median = (a: number[]): number => {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ---- the fit ---------------------------------------------------------------------------------------------------------

export interface EdgeFitOptions {
  /**
   * Replaces the image reading (tests of the estimator on its own generative model: item 6 and 7 assume a printed
   * error per face plus location noise): the observation of each probe at the given camera, or undefined.
   */
  observe?: (probes: Probe[], cam: CameraModel) => (Observation | undefined)[];
  /** printed face position tolerance as one layer height (mm), default 0.2 */
  layerMm?: number;
  maxIter?: number;
  /** pixel noise sigma_n assumed with `observe` (there is no image to measure it on); default 1 / sqrt(2) */
  pixelNoise?: number;
  /** starts along the main axis of the hand-click covariance, in standard deviations (Amendment 8 (d)) */
  starts?: number[];
}

/** The starts of Amendment 8 (d), in the order of the tie-break: the hand-click camera, then by |k|, negative first. */
export const START_SIGMAS = [0, -1, 1, -2, 2, -3, 3];

export interface StartReport {
  /** distance from the hand-click camera in standard deviations along the main axis */
  k: number;
  camera: CameraModel;
  /** Tukey objective on the common set of sample points (px^2) */
  objective: number;
  iterations: number;
  converged: boolean;
}

export interface EdgeRegistration {
  camera: CameraModel;
  /** camera covariance of the final camera (parameters of `uncertainty.at`): (J^T V^-1 J)^-1 of Amendment 8 (b) */
  uncertainty: CameraUncertainty;
  g1: G1Result;
  /** edge-fit scale of G3: max(1, chi2 / dof) of the adequacy test */
  scale: number;
  iterations: number;
  converged: boolean;
  /** observations, inliers (Tukey weight above 0) and clusters with at least 3 inlier probes */
  nObs: number;
  nInliers: number;
  G: number;
  probeStats: ProbeStats;
  /** the hand-click fit it started from */
  initial: {
    camera: CameraModel;
    uncertainty: CameraUncertainty;
    scale: number;
    windowPx: number;
  };
  /** the covariance (J^T D^-1 J)^-1 of independent location noise alone (what the print and bias terms add to) */
  modelSigma: number[][];
  /** every start's camera and objective, and the chosen one (lowest objective, ties by start order) */
  starts: StartReport[];
  chosen: number;
  /** pixel noise sigma_n of the unblurred image and the detector's peak bias bound b (px) used in V */
  sigmaN: number;
  biasPx: number;
  /** item 9: standard deviations of the focal length (px) and the distance (mm) and their correlation */
  intrinsics: { sdFocalPx: number; sdDistMm: number; corr: number };
  /** search window of the last iteration, largest over edges (px) */
  windowPx: number;
  reasons: string[];
}

/** px scale of the camera covariance: the largest 1-sigma semi-axis of the projection of X, scaled by sqrt(scale). */
const uOf =
  (jac: (X: V3) => number[][], sigma: number[][], scale: number) =>
  (X: V3): number =>
    maxSemiAxis(propagate2(jac(X), sigma).map((r) => r.map((v) => v * scale)));

function intrinsicsOf(cam: CameraModel, sigma: number[][]) {
  const par = cameraParametrisation(cam);
  const { t } = decomposePinhole(cam.P, cam.principal!);
  const d = Math.hypot(...t);
  // d(dist)/du_k = STEP_k t_k / dist for the translation parameters 4..6
  const g = [
    0,
    0,
    0,
    0,
    ...[0, 1, 2].map((q) => (par.steps[4 + q] * t[q]) / d),
  ];
  const gf = [par.steps[0], 0, 0, 0, 0, 0, 0];
  const cov = (a: number[], b: number[]) =>
    a.reduce(
      (s, ai, i) => s + b.reduce((s2, bj, j) => s2 + ai * sigma[i][j] * bj, 0),
      0,
    );
  const vf = cov(gf, gf),
    vd = cov(g, g);
  return {
    sdFocalPx: Math.sqrt(vf),
    sdDistMm: Math.sqrt(vd),
    corr: cov(gf, g) / Math.sqrt(vf * vd),
  };
}

/** Tukey's biweight objective rho(e) (the loss whose IRLS weights are `tukeyWeight`), at most (c s)^2 / 6. */
export const tukeyRho = (e: number, scale: number): number => {
  const cs = TUKEY_C * scale;
  const z = e / cs;
  return ((cs * cs) / 6) * (Math.abs(z) < 1 ? 1 - (1 - z * z) ** 3 : 1);
};

/** The probes of a previous camera re-projected through another camera (same model points, new positions and normals). */
function reprobe(
  cam: CameraModel,
  edges: ModelEdge[],
  probes: Probe[],
): Probe[] {
  return probes.map((pr) => {
    const e = edges[pr.edge];
    const pa = project(cam, e.a),
      pb = project(cam, e.b);
    const L = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
    return {
      ...pr,
      p: project(cam, pr.X),
      n: { x: -(pb.y - pa.y) / L, y: (pb.x - pa.x) / L },
    };
  });
}

// ---- the printed faces behind the edges (Amendment 8 (a)) -----------------------------------------------------------

export interface FaceModel {
  /** number of printed faces (planes of the solids); random effect `f` is face f, effect `nFaces + e` the bias of edge e */
  nFaces: number;
  faceBase: number[];
  /**
   * Per edge, for each of its two faces: the face and the 3D displacement (mm) of the edge line per mm of the face's own
   * offset g_f. A face is offset by g_f along its normal; the sloped roof along y (its printed position, as in the
   * renders' `printed()`: the plane constant moves by n_y g). The edge line between faces 1 and 2 moves by the delta in
   * span(n1, n2) with n_i . delta = (plane constant shift)_i.
   */
  shift: { face: number; v: V3 }[][];
}

export function faceModel(solids: PlateSolid[], edges: ModelEdge[]): FaceModel {
  const faceBase: number[] = [];
  let nFaces = 0;
  for (const s of solids) {
    faceBase.push(nFaces);
    nFaces += s.length;
  }
  const shift = edges.map((e) => {
    const planes = solids[e.solid];
    const [i1, i2] = e.planes;
    const n1 = planes[i1].n,
      n2 = planes[i2].n;
    const c = (p: Plane) => (p.n[1] !== 0 && p.n[2] !== 0 ? p.n[1] : 1);
    const g11 = dotv(n1, n1),
      g12 = dotv(n1, n2),
      g22 = dotv(n2, n2);
    const det = g11 * g22 - g12 * g12;
    // delta = [n1 n2] G^-1 [c1 g1, c2 g2]
    const gi = [
      [g22 / det, -g12 / det],
      [-g12 / det, g11 / det],
    ];
    const per = (k: 0 | 1, p: Plane, i: number) => {
      const v = [0, 1, 2].map(
        (q) => c(p) * (n1[q] * gi[0][k] + n2[q] * gi[1][k]),
      ) as V3;
      return { face: faceBase[e.solid] + i, v };
    };
    return [per(0, planes[i1], i1), per(1, planes[i2], i2)];
  });
  return { nFaces, faceBase, shift };
}

/** d(projection)/dX (2 x 3, px per mm) by central differences of `project`. */
function projectionJacobian(cam: CameraModel, X: V3): number[][] {
  const h = 1e-2;
  const out = [new Array<number>(3), new Array<number>(3)];
  for (let k = 0; k < 3; k++) {
    const a: V3 = [...X],
      b: V3 = [...X];
    a[k] += h;
    b[k] -= h;
    const pa = project(cam, a),
      pb = project(cam, b);
    out[0][k] = (pa.x - pb.x) / (2 * h);
    out[1][k] = (pa.y - pb.y) / (2 * h);
  }
  return out;
}

/** Symmetric eigen decomposition (cyclic Jacobi): eigenvalues and eigenvectors (columns of `vectors`). */
function symEigen(M: number[][]): { values: number[]; vectors: number[][] } {
  const n = M.length;
  const A = M.map((r) => r.slice());
  const V: number[][] = A.map((_, i) => A.map((__, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) off += A[p][q] ** 2;
    if (off < 1e-30) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1),
          s = t * c;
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
  return { values: A.map((r, i) => r[i]), vectors: V };
}

/**
 * The main axis of a camera covariance in image units (Amendment 8 (d)): the parameter step d with d^T Sigma^-1 d = 1
 * (one standard deviation) that moves the plate points `pts` most, d^T Q d, Q = sum_X J(X)^T J(X). It is the top
 * eigenvector of Sigma^(1/2) Q Sigma^(1/2), mapped back by Sigma^(1/2). The sign makes its largest component positive.
 */
export function mainAxis(
  jacobian: (X: V3) => number[][],
  sigma: number[][],
  pts: V3[],
): number[] {
  const n = sigma.length;
  const Q = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (const X of pts) {
    const J = jacobian(X);
    for (let a = 0; a < n; a++)
      for (let b = 0; b < n; b++)
        Q[a][b] += J[0][a] * J[0][b] + J[1][a] * J[1][b];
  }
  const { values, vectors } = symEigen(sigma);
  const R = sigma.map((_, i) =>
    sigma.map((__, j) =>
      values.reduce(
        (s, l, k) =>
          s + vectors[i][k] * vectors[j][k] * Math.sqrt(Math.max(l, 0)),
        0,
      ),
    ),
  );
  const mul = (X: number[][], Y: number[][]) =>
    X.map((_, i) =>
      Y[0].map((__, j) => X[i].reduce((s, v, k) => s + v * Y[k][j], 0)),
    );
  const M = mul(mul(R, Q), R);
  const e = symEigen(M);
  const top = e.values.indexOf(Math.max(...e.values));
  const w = e.vectors.map((r) => r[top]);
  const d = R.map((r) => r.reduce((s, v, k) => s + v * w[k], 0));
  const big = d.reduce((m, v, i) => (Math.abs(v) > Math.abs(d[m]) ? i : m), 0);
  return d[big] < 0 ? d.map((v) => -v) : d;
}

/**
 * Edge registration (items 1 to 8, Amendment 8) of a photo of one piece: starts from the hand-click camera (`clicks` fit
 * with the principal point) and from six cameras along the main axis of its covariance (k = -3..3 standard deviations),
 * refines the 7 pinhole parameters on the plate model's edges from each, keeps the fit with the lowest Tukey objective on
 * the common set of sample points, and returns its camera, its covariance (J^T V^-1 J)^-1 and the adequacy test (G1).
 *
 * Each iteration (at most 12): probe the model edges at the current camera (windows from the current covariance),
 * measure, Tukey weights, then a Levenberg-damped GLS step (the known error covariance V of Amendment 8 (a), the Tukey
 * weight inflating a probe's own location noise) limited by the trust region (no probe moves by more than its own
 * window). The step is accepted when the Tukey objective sum rho(e_i) / var_i does not rise at the same model points
 * re-measured at the trial camera; otherwise the damping grows tenfold and the step is retried. Stops when no parameter
 * moves by more than 0.01 of its own standard deviation, or when no damped step lowers the objective.
 * (The first version of this step was undamped Gauss-Newton: the sub-pixel peak of a discrete profile responds to a
 * camera shift with a gain below 1, and the focal length / distance ridge then oscillated.)
 */
export function edgeRegister(
  plan: PlateV3Plan,
  img: ImageLike,
  a: {
    piece: number;
    clicks: ClickPoint[];
    principal: Pt;
    camera?: CameraModel;
  },
  o: EdgeFitOptions = {},
): EdgeRegistration {
  const solids = plateSolids(plan, a.piece);
  const edges = modelEdges(solids);
  const faces = faceModel(solids, edges);
  const im = o.observe
    ? ({
        planes: [],
        noise: [1, 1],
        pixelNoise: o.pixelNoise ?? 1 / Math.SQRT2,
        width: img.width,
        height: img.height,
      } as EdgeImage)
    : edgeImage(img);
  const camera0 = a.camera ?? fitCamera(a.clicks, { principal: a.principal });
  const unc0 = cameraUncertainty(camera0, a.clicks);
  const scale0 = Math.max(1, unc0.chi2 / Math.max(1, unc0.dof));
  const sigmaGmm = (o.layerMm ?? LAYER_MM) / Math.sqrt(12);
  const sigmaN = im.pixelNoise;
  const biasPx = peakBias();
  // variances of the random effects: faces (mm^2), then the per-edge peak bias (px^2, uniform +-b)
  const effVar = [
    ...new Array<number>(faces.nFaces).fill(sigmaGmm ** 2),
    ...edges.map(() => biasPx ** 2 / 3),
  ];
  const size = { width: im.width, height: im.height };

  const par0 = cameraParametrisation(camera0);
  const u0 = uOf(par0.jacobian, unc0.sigma, scale0);
  const window0 = Math.ceil(
    3 * Math.max(...edges.map((e) => u0(e.a))) + BLUR_REACH_PX,
  );
  const P0 = spdInverse(unc0.sigma).inv.map((r) => r.map((v) => v / scale0));

  interface Meas {
    pr: Probe;
    ob: Observation;
    sigLoc: number;
    /** random effects of the probe: [index, loading] and the diagonal of V (px^2) */
    re: [number, number][];
    vdiag: number;
  }
  const rawObserve = (probes: Probe[], c: CameraModel) =>
    o.observe ? o.observe(probes, c) : probes.map((pr) => observeProbe(im, pr));
  const observeAll = (probes: Probe[], c: CameraModel) => {
    const obs = rawObserve(probes, c);
    return probes.map((pr, i): Meas | undefined => {
      const ob = obs[i];
      if (!ob) return undefined;
      const sigLoc = locationSd(sigmaN, ob.A);
      const Jp = projectionJacobian(c, pr.X);
      const re: [number, number][] = faces.shift[pr.edge].map(({ face, v }) => [
        face,
        pr.n.x * (Jp[0][0] * v[0] + Jp[0][1] * v[1] + Jp[0][2] * v[2]) +
          pr.n.y * (Jp[1][0] * v[0] + Jp[1][1] * v[1] + Jp[1][2] * v[2]),
      ]);
      re.push([faces.nFaces + pr.edge, 1]);
      return {
        pr,
        ob,
        sigLoc,
        re,
        vdiag:
          sigLoc ** 2 + re.reduce((acc, [k, l]) => acc + effVar[k] * l * l, 0),
      };
    });
  };
  const measure = (c: CameraModel, sg: number[][], sc: number) => {
    const par = cameraParametrisation(c);
    const { probes, stats, trust } = edgeProbes(
      solids,
      edges,
      c,
      size,
      uOf(par.jacobian, sg, sc),
    );
    return {
      par,
      probes,
      stats,
      trust,
      meas: observeAll(probes, c).filter((m): m is Meas => !!m),
    };
  };
  const rowsOf = (
    par: ReturnType<typeof cameraParametrisation>,
    meas: Meas[],
  ) => {
    const s = Math.max(
      1.4826 * median(meas.map((m) => Math.abs(m.ob.e))),
      SCALE_FLOOR_PX,
    );
    const rows: FitRow[] = meas.map((m) => {
      const J = par.jacobian(m.pr.X);
      const Jn = J[0].map((v, k) => m.pr.n.x * v + m.pr.n.y * J[1][k]);
      return {
        J: Jn,
        e: m.ob.e,
        d: m.sigLoc ** 2,
        w: tukeyWeight(m.ob.e, s),
        cluster: m.pr.edge,
        re: m.re,
      };
    });
    return { rows, s };
  };

  /** One run of the registered fit from a start camera. */
  const fitFrom = (start: CameraModel) => {
    let cam = start;
    let sigma = unc0.sigma;
    let scale = scale0;
    let converged = false;
    let iterations = 0;
    let windowPx = 0;
    const reasons: string[] = [];
    let last = measure(cam, sigma, scale);
    let lambda = LEVENBERG;
    for (let it = 0; it < (o.maxIter ?? MAX_ITER); it++) {
      iterations = it + 1;
      const { par, meas } = last;
      windowPx = Math.max(0, ...last.probes.map((p) => p.R));
      if (meas.length < 3 * N_PARAMS) {
        reasons.push('too few edge observations to fit the camera');
        break;
      }
      const { rows } = rowsOf(par, meas);
      const idx = rows.flatMap((r, i) => (r.w > 0 ? [i] : []));
      const inl = idx.map((i) => rows[i]);
      const sys = glsSystem(inl, effVar, true);
      const { A, b } = sys;
      // (the weighted information, for the convergence test and the next windows; the final covariance is unweighted)
      const sg = inl.length >= N_PARAMS + 1 ? spdInverse(A).inv : undefined;
      // the step is accepted when the weighted GLS objective e^T V_w^-1 e of the inliers (the IRLS majoriser of the
      // Tukey objective under the error covariance) does not rise at the same model points re-measured at the trial
      // camera; an inlier with no observation there counts with its window half-width as residual
      const cost0 = sys.quad(inl.map((r) => r.e));
      let accepted: { d: number[]; cam: CameraModel } | undefined;
      for (let attempt = 0; attempt < 8 && !accepted; attempt++) {
        const Ad = A.map((r, p) =>
          r.map((v, q) => (p === q ? v * (1 + lambda) + 1e-12 : v)),
        );
        const Adi = invert(Ad);
        if (!Adi) {
          lambda *= 10;
          continue;
        }
        let d = Adi.map((r) => r.reduce((acc, v, k) => acc + v * b[k], 0));
        // trust region: no model point moves by more than its own edge's search window
        // (every visible sample of every model edge, also those no probe survived for: a direction the surviving
        // probes cannot see would otherwise move the rest of the plate by any amount)
        let mv = 0;
        for (const t of last.trust) {
          const J = par.jacobian(t.X);
          const dx = J[0].reduce((acc, v, k) => acc + v * d[k], 0),
            dy = J[1].reduce((acc, v, k) => acc + v * d[k], 0);
          mv = Math.max(mv, Math.hypot(dx, dy) / t.R);
        }
        if (mv > 1) d = d.map((v) => v / mv);
        const trial = par.at(d);
        const again = observeAll(
          reprobe(
            trial,
            edges,
            meas.map((m) => m.pr),
          ),
          trial,
        );
        const cost1 = sys.quad(idx.map((i) => again[i]?.ob.e ?? meas[i].pr.R));
        if (cost1 <= cost0) {
          accepted = { d, cam: trial };
          lambda = Math.max(lambda / 10, 1e-9);
        } else lambda *= 10;
      }
      if (!accepted) {
        converged = true; // no damped step lowers the objective
        break;
      }
      cam = accepted.cam;
      // converged when no parameter moves by more than 0.01 of its own standard deviation
      const small = sg
        ? accepted.d.every(
            (v, k) =>
              Math.abs(v) <= CONVERGED_SD * Math.sqrt(Math.max(0, sg[k][k])),
          )
        : false;
      if (sg) {
        // The edge fit's own u (the chi2 / dof inflation enters through G3, item 8), bounded by the hand clicks': the
        // covariance of the hand-click fit enters as a prior (information P0), so a direction that the edges still do
        // not determine keeps the click precision instead of an unbounded window, and the windows never exceed the
        // first ones. (An unbounded window makes every probe crowded and the fit cannot recover.)
        const next = spdInverse(
          spdInverse(sg).inv.map((r, p) => r.map((v, q) => v + P0[p][q])),
        ).inv;
        if (next.every((r) => r.every(Number.isFinite))) {
          sigma = next;
          scale = 1;
        }
      }
      last = measure(cam, sigma, scale);
      if (small) {
        converged = true;
        break;
      }
    }
    return { cam, sigma, last, iterations, converged, windowPx, reasons };
  };

  // starts along the main axis of the hand-click covariance (Amendment 8 (d))
  const sigmaClick = unc0.sigma.map((r) => r.map((v) => v * scale0));
  const axis = mainAxis(
    par0.jacobian,
    sigmaClick,
    a.clicks.map((c) => c.world),
  );
  const ks = o.starts ?? START_SIGMAS;
  const fits = ks.map((k) =>
    fitFrom(k === 0 ? camera0 : par0.at(axis.map((v) => k * v))),
  );

  // the lowest Tukey objective on the common set of all visible model sample points of the final cameras
  const common = fits.flatMap((f) => f.last.trust);
  const commonE = fits.map((f) => {
    const probes: Probe[] = common.map((q) => {
      const e = edges[q.edge];
      const pa = project(f.cam, e.a),
        pb = project(f.cam, e.b);
      const L = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
      return {
        edge: q.edge,
        X: q.X,
        p: project(f.cam, q.X),
        n: { x: -(pb.y - pa.y) / L, y: (pb.x - pa.x) / L },
        R: q.R,
        scale: 1,
      };
    });
    const inside = probes.map((pr) => {
      const reach = pr.R + Math.max(...BASES);
      return [-reach, reach].every((d) => {
        const x = pr.p.x + pr.n.x * d,
          y = pr.p.y + pr.n.y * d;
        return x >= 0 && y >= 0 && x < size.width && y < size.height;
      });
    });
    const obs = observeAll(probes, f.cam);
    return obs.map((m, i) => (inside[i] && m ? m : undefined));
  });
  // one scale and, per candidate, the variance of a missing observation: the median diagonal of V over its observed points
  const sCommon = Math.max(
    median(
      commonE.map((ms) =>
        Math.max(
          1.4826 *
            median(
              ms.filter((m): m is Meas => !!m).map((m) => Math.abs(m.ob.e)),
            ),
          SCALE_FLOOR_PX,
        ),
      ),
    ),
    SCALE_FLOOR_PX,
  );
  const capCommon = tukeyRho(Infinity, sCommon);
  const objective = commonE.map((ms) => {
    const vMed = median(ms.filter((m): m is Meas => !!m).map((m) => m.vdiag));
    const v = ms.reduce(
      (acc: number, m) =>
        acc + (m ? tukeyRho(m.ob.e, sCommon) / m.vdiag : capCommon / vMed),
      0,
    );
    return Number.isFinite(v) ? v : Infinity;
  });
  let chosen = 0;
  objective.forEach((v, i) => {
    if (v < objective[chosen]) chosen = i;
  });
  const fit = fits[chosen];
  const { cam, last } = fit;
  const reasons = [...fit.reasons];

  // final pass at the chosen camera: residuals, covariance and the adequacy test
  const { par, meas, stats } = last;
  const { rows } = rowsOf(par, meas);
  const inl = rows.filter((r) => r.w > 0);
  const nInl = inl.length;
  let finalSigma = fit.sigma;
  let g1: G1Result & { G: number } = {
    chi2: 0,
    dof: 0,
    limit: 0,
    pass: false,
    G: 0,
  };
  if (nInl >= N_PARAMS + 1) {
    const full = glsSystem(inl, effVar, false);
    finalSigma = spdInverse(full.A).inv;
    g1 = adequacy(inl, effVar, finalSigma, 3, full);
  }
  if (!g1.pass) reasons.push('edge-fit adequacy test failed (G1)');
  const uncertainty: CameraUncertainty = {
    at: par.at,
    jacobian: par.jacobian,
    sigma: finalSigma,
    chi2: g1.chi2,
    dof: g1.dof,
  };
  const indep =
    nInl >= N_PARAMS + 1
      ? spdInverse(
          glsNormal(
            inl.map((r) => ({ ...r, re: [] })),
            effVar,
            false,
          ).A,
        ).inv
      : finalSigma;
  return {
    camera: cam,
    uncertainty,
    g1: { chi2: g1.chi2, dof: g1.dof, limit: g1.limit, pass: g1.pass },
    scale: Math.max(1, g1.chi2 / Math.max(1, g1.dof)),
    iterations: fit.iterations,
    converged: fit.converged,
    nObs: meas.length,
    nInliers: nInl,
    G: g1.G,
    probeStats: stats,
    initial: {
      camera: camera0,
      uncertainty: unc0,
      scale: scale0,
      windowPx: window0,
    },
    modelSigma: indep,
    starts: fits.map((f, i) => ({
      k: ks[i],
      camera: f.cam,
      objective: objective[i],
      iterations: f.iterations,
      converged: f.converged,
    })),
    chosen,
    sigmaN,
    biasPx,
    intrinsics: intrinsicsOf(cam, finalSigma),
    windowPx: fit.windowPx,
    reasons,
  };
}

/** Edge registration and the guards G1 to G3 with the edge covariance (item 8). */
export function registerPhotoByEdges(
  plan: PlateV3Plan,
  img: ImageLike,
  a: {
    view: 'F' | 'T';
    piece: number;
    clicks: ClickPoint[];
    checks: ClickPoint[];
    principal: Pt;
  },
  o: EdgeFitOptions = {},
): { edge: EdgeRegistration; report: RegistrationReport } {
  const edge = edgeRegister(plan, img, a, o);
  const report = checkRegistration(
    plan,
    {
      view: a.view,
      piece: a.piece,
      clicks: a.clicks,
      checks: a.checks,
      camera: edge.camera,
    },
    { uncertainty: edge.uncertainty, g1: edge.g1 },
  );
  return { edge, report };
}
