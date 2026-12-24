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
        let edge = false;
        for (let p = 0; p < common.length && !edge; p++)
          for (let q = p + 1; q < common.length && !edge; q++)
            if (lenv(crossv(planes[common[p]].n, planes[common[q]].n)) > 1e-9)
              edge = true;
        if (edge) out.push({ id: out.length, solid, a: vs[i].x, b: vs[j].x });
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
): { probes: Probe[]; stats: ProbeStats; trust: { X: V3; R: number }[] } {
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
    trust: visible.map((q) => ({ X: q.X, R: R.get(q.edge)! })),
  };
}

// ---- edge response (item 4) -----------------------------------------------------------------------------------------

export interface EdgeImage {
  planes: Gray[];
  /** flat-region step noise at each baseline of BASES (plane units), measured on the blurred planes */
  noise: number[];
  width: number;
  height: number;
}

/** The blurred colour planes (binomial blur, sigma 1 px) in 0..255 units, and the photo-wide step noise (`stepNoise`, MAD). */
export function edgeImage(img: ImageLike): EdgeImage {
  const { width: w, height: h } = img;
  const src = img.dataF32 ? img.dataF32 : img.data;
  const k = img.dataF32 ? 255 : 1;
  const planes: Gray[] = [0, 1, 2].map((c) => {
    const d = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) d[i] = src[i * 4 + c] * k;
    return blur({ w, h, d });
  });
  return {
    planes,
    noise: BASES.map((b) => stepNoise(planes, b)),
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
 * number of eigenvalues above the floor.
 */
export function spdInverse(
  M: number[][],
  floor = 1e-12,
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
  const eff = lam.map((l) => Math.max(l, floor * top));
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

export interface Row {
  J: number[];
  e: number;
  /** Tukey weight times 1 / sigma_i^2 */
  w: number;
  cluster: number;
}

export interface Sandwich {
  /** (J^T W J)^-1 */
  model: number[][];
  /** (J^T W J)^-1 B (J^T W J)^-1 G / (G - 7); undefined when G <= 7 */
  robust?: number[][];
  /** clusters with at least `minProbes` probes */
  G: number;
  /** eigenvalues of J^T W J above 1e-12 of the largest (7 when the edges determine the camera) and its condition number */
  rank: number;
  cond: number;
}

/**
 * Cluster-robust (sandwich) covariance (item 6): Sigma = A^-1 B A^-1 G / (G - 7), A = sum w J J^T,
 * B = sum over clusters of (sum_i w_i J_i e_i)(sum_i w_i J_i e_i)^T. With one probe per cluster and e_i^2 = s^2 sigma_i^2
 * (w_i = 1 / sigma_i^2) it is s^2 A^-1 G / (G - 7): the card detector's s^2 (J^T W J)^-1.
 * Rows with weight 0 are outliers and do not count towards a cluster's size.
 */
export function sandwich(rows: Row[], minProbes = 3): Sandwich | undefined {
  const A = Array.from({ length: N_PARAMS }, () =>
    new Array<number>(N_PARAMS).fill(0),
  );
  const sums = new Map<number, { s: number[]; n: number }>();
  for (const r of rows) {
    if (r.w <= 0) continue;
    for (let a = 0; a < N_PARAMS; a++)
      for (let b = 0; b < N_PARAMS; b++) A[a][b] += r.w * r.J[a] * r.J[b];
    const c = sums.get(r.cluster) ?? {
      s: new Array<number>(N_PARAMS).fill(0),
      n: 0,
    };
    for (let a = 0; a < N_PARAMS; a++) c.s[a] += r.w * r.J[a] * r.e;
    c.n++;
    sums.set(r.cluster, c);
  }
  const { inv: Ai, rank, cond } = spdInverse(A);
  const G = [...sums.values()].filter((c) => c.n >= minProbes).length;
  if (G <= N_PARAMS) return { model: Ai, G, rank, cond };
  const B = Array.from({ length: N_PARAMS }, () =>
    new Array<number>(N_PARAMS).fill(0),
  );
  for (const c of sums.values())
    for (let a = 0; a < N_PARAMS; a++)
      for (let b = 0; b < N_PARAMS; b++) B[a][b] += c.s[a] * c.s[b];
  const mul = (X: number[][], Y: number[][]) =>
    X.map((_, i) =>
      Y[0].map((__, j) => X[i].reduce((s, v, k) => s + v * Y[k][j], 0)),
    );
  const S = mul(mul(Ai, B), Ai);
  const k = G / (G - N_PARAMS);
  return {
    model: Ai,
    robust: S.map((r) => r.map((v) => v * k)),
    G,
    rank,
    cond,
  };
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

export interface ClusterStat {
  edge: number;
  n: number;
  mean: number;
  /** mean of sigma_loc^2 over the cluster's inlier probes */
  locVar: number;
  /** sigma_g (px) at the cluster's scale */
  sigmaG: number;
}

/**
 * G1 as the edge-fit adequacy test (item 7): chi2 = sum_j mean_j^2 / (sigma_g^2 + mean sigma_loc^2 / n_j) over the G
 * clusters with at least 3 inlier probes, dof = G - 7, pass when chi2 <= chi2_0.99(dof); G below 8 fails.
 */
export function adequacy(clusters: ClusterStat[]): G1Result {
  const cs = clusters.filter((c) => c.n >= 3);
  const G = cs.length;
  const dof = G - N_PARAMS;
  const chi2 = cs.reduce(
    (s, c) => s + c.mean ** 2 / (c.sigmaG ** 2 + c.locVar / c.n),
    0,
  );
  const limit = dof >= 1 ? chi2Upper(dof, GUARD_CHI2_P) : 0;
  return { chi2, dof, limit, pass: G >= 8 && chi2 <= limit };
}

// ---- the fit ---------------------------------------------------------------------------------------------------------

export interface EdgeFitOptions {
  /**
   * Replaces the image reading (tests of the estimator on its own generative model: item 6 and 7 assume a printed
   * error per edge plus location noise): the observation of each probe at the given camera, or undefined.
   */
  observe?: (probes: Probe[], cam: CameraModel) => (Observation | undefined)[];
  /** printed edge position tolerance as one layer height (mm), default 0.2 */
  layerMm?: number;
  maxIter?: number;
}

export interface EdgeRegistration {
  camera: CameraModel;
  /** camera covariance of the final camera (parameters of `uncertainty.at`): the cluster-robust one when estimable */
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
  /** the model-based covariance (J^T W J)^-1 and whether the robust one was available */
  modelSigma: number[][];
  robust: boolean;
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

/**
 * Edge registration (items 1 to 8) of a photo of one piece: starts from the hand-click camera (`clicks` fit with the
 * principal point), refines the 7 pinhole parameters on the plate model's edges, and returns the camera, its
 * cluster-robust covariance and the adequacy test (G1).
 *
 * Each iteration (at most 12): probe the model edges at the current camera (windows from the current covariance),
 * measure, Tukey weights, then a Levenberg-damped Gauss-Newton step limited by the trust region (no probe moves by more
 * than its own window). The step is accepted when the Tukey objective sum rho(e_i) / sigma_i^2 does not rise at the same
 * model points re-measured at the trial camera; otherwise the damping grows tenfold and the step is retried. Stops when
 * no parameter moves by more than 0.01 of its own standard deviation, or when no damped step lowers the objective.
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
  const im = o.observe
    ? ({
        planes: [],
        noise: [1, 1],
        width: img.width,
        height: img.height,
      } as EdgeImage)
    : edgeImage(img);
  const camera0 = a.camera ?? fitCamera(a.clicks, { principal: a.principal });
  const unc0 = cameraUncertainty(camera0, a.clicks);
  const scale0 = Math.max(1, unc0.chi2 / Math.max(1, unc0.dof));
  const sigmaGmm = (o.layerMm ?? LAYER_MM) / Math.sqrt(12);
  const sigmaN = im.noise[0] / Math.SQRT2;
  const size = { width: im.width, height: im.height };

  const u0 = uOf(cameraParametrisation(camera0).jacobian, unc0.sigma, scale0);
  const window0 = Math.ceil(
    3 * Math.max(...edges.map((e) => u0(e.a))) + BLUR_REACH_PX,
  );
  const P0 = spdInverse(unc0.sigma).inv.map((r) => r.map((v) => v / scale0));
  let cam = camera0;
  let sigma = unc0.sigma;
  let scale = scale0;
  let converged = false;
  let iterations = 0;
  let windowPx = 0;
  const reasons: string[] = [];

  interface Meas {
    pr: Probe;
    ob: Observation;
    sigLoc: number;
    sigG: number;
  }
  const observeAll = (probes: Probe[], c: CameraModel) => {
    const injected = o.observe?.(probes, c);
    const meas: (Meas | undefined)[] = probes.map((pr, i) => {
      const ob = injected ? injected[i] : observeProbe(im, pr);
      return ob
        ? {
            pr,
            ob,
            sigLoc: locationSd(sigmaN, ob.A),
            sigG: sigmaGmm * pr.scale,
          }
        : undefined;
    });
    return meas;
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
    const rows: Row[] = meas.map((m) => {
      const J = par.jacobian(m.pr.X);
      const Jn = J[0].map((v, k) => m.pr.n.x * v + m.pr.n.y * J[1][k]);
      return {
        J: Jn,
        e: m.ob.e,
        w: tukeyWeight(m.ob.e, s) / (m.sigLoc ** 2 + m.sigG ** 2),
        cluster: m.pr.edge,
      };
    });
    return { rows, s };
  };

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
    const { rows, s } = rowsOf(par, meas);
    const A = Array.from({ length: N_PARAMS }, () =>
      new Array<number>(N_PARAMS).fill(0),
    );
    const b = new Array<number>(N_PARAMS).fill(0);
    for (const r of rows) {
      if (r.w <= 0) continue;
      for (let p = 0; p < N_PARAMS; p++) {
        b[p] += r.w * r.J[p] * r.e;
        for (let q = 0; q < N_PARAMS; q++) A[p][q] += r.w * r.J[p] * r.J[q];
      }
    }
    const sw = sandwich(rows);
    const sg = sw?.robust ?? sw?.model;
    const var2 = meas.map((m) => m.sigLoc ** 2 + m.sigG ** 2);
    const cost0 = meas.reduce(
      (c, m, i) => c + tukeyRho(m.ob.e, s) / var2[i],
      0,
    );
    const cap = tukeyRho(Infinity, s);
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
      const cost1 = again.reduce(
        (c, m, i) => c + (m ? tukeyRho(m.ob.e, s) : cap) / var2[i],
        0,
      );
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

  // final pass at the final camera: residuals, robust covariance and the adequacy test
  const { par, meas, stats } = last;
  const { rows } = rowsOf(par, meas);
  const nInl = rows.filter((r) => r.w > 0).length;
  const byEdge = new Map<number, number[]>();
  rows.forEach((r, i) => {
    if (r.w <= 0) return;
    const l = byEdge.get(r.cluster) ?? [];
    l.push(i);
    byEdge.set(r.cluster, l);
  });
  const clusters: ClusterStat[] = [...byEdge].map(([edge, idx]) => ({
    edge,
    n: idx.length,
    mean: idx.reduce((acc, i) => acc + rows[i].e, 0) / idx.length,
    locVar: idx.reduce((acc, i) => acc + meas[i].sigLoc ** 2, 0) / idx.length,
    sigmaG: idx.reduce((acc, i) => acc + meas[i].sigG, 0) / idx.length,
  }));
  const g1 = adequacy(clusters);
  if (!g1.pass) reasons.push('edge-fit adequacy test failed (G1)');
  const sw = nInl >= N_PARAMS + 1 ? sandwich(rows) : undefined;
  const finalSigma = sw?.robust ?? sw?.model ?? sigma;
  const uncertainty: CameraUncertainty = {
    at: par.at,
    jacobian: par.jacobian,
    sigma: finalSigma,
    chi2: g1.chi2,
    dof: g1.dof,
  };
  return {
    camera: cam,
    uncertainty,
    g1,
    scale: Math.max(1, g1.chi2 / Math.max(1, g1.dof)),
    iterations,
    converged,
    nObs: meas.length,
    nInliers: nInl,
    G: g1.dof + N_PARAMS,
    probeStats: stats,
    initial: {
      camera: camera0,
      uncertainty: unc0,
      scale: scale0,
      windowPx: window0,
    },
    modelSigma: sw?.model ?? finalSigma,
    robust: !!sw?.robust,
    intrinsics: intrinsicsOf(cam, finalSigma),
    windowPx,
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
