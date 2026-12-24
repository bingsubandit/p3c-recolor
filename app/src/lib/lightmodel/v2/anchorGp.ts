// Anchor-recipe correction of the v2 bake (design and pre-registered validation: project/research/anchor-gp-validation.md).
// log(cell(recipe)) = log(AD(recipe)) + delta(recipe) at each wall angle and channel (Kennedy-O'Hagan additive
// multi-fidelity, in log space). delta is a Gaussian process on the composition vector (Matern 5/2, one length scale per
// filament, constant mean, type-II maximum likelihood), trained on cell-solver runs at anchor recipes. Optionally
// log(cell) = rho log(AD) + delta (rho by generalised least squares). Worker-safe: no optimizer or DOM imports except
// minFractionAt (a pure function).
import type { RGB } from '../../color';
import { minFractionAt, DEFAULT_LAYER_HEIGHT_MM } from '../../optimizer';
import type { RecipeSpec } from '../bakeCore';
import { cellSolve, type CellOptions } from './cell2d';
import { adPredict, cellSupports } from './hybrid';
import { bakeGeometry } from './backing';
import { buildKernelInput } from './predict';
import type { ModelV2 } from './types';

export const ANCHOR_ANGLES = [90, 60, 30];
const LOG_FLOOR = 1e-6;
const lg = (v: number) => Math.log(Math.max(v, LOG_FLOOR));

// ---------------------------------------------------------------- anchor design

export interface AnchorDesign {
  specs: RecipeSpec[];
  /** budget level of each spec: 0 vertex, 1 edge middle, 2 edge 0.325/0.675 (of 5), 3 other edge points, 4 triangle (lo,lo,1-2lo), 5 triangle edge-middle points */
  level: number[];
}

/** Smallest printable fraction on the 5% grid (as `printableSpecs`). */
export const anchorLo = (layerMm: number = DEFAULT_LAYER_HEIGHT_MM): number =>
  Math.ceil(minFractionAt(layerMm) * 20 - 1e-9) / 20;

/** Vertices, 5 points per edge, 6 interior points per triangle of the printable simplex of n filaments. */
export function anchorDesign(n: number, layerMm?: number): AnchorDesign {
  const lo = anchorLo(layerMm);
  const specs: RecipeSpec[] = [];
  const level: number[] = [];
  const add = (comps: number[], ratios: number[], l: number) => {
    specs.push({ comps, ratios });
    level.push(l);
  };
  for (let i = 0; i < n; i++) add([i], [1], 0);
  // edge points t in [lo, 1 - lo]; level by position
  const ts = [0, 1, 2, 3, 4].map((k) => lo + ((1 - 2 * lo) * k) / 4);
  const edgeLevel = [3, 2, 1, 2, 3];
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      ts.forEach((t, k) => add([a, b], [t, 1 - t], edgeLevel[k]));
  const mid = (1 - lo) / 2;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++) {
        const cs = [a, b, c];
        for (let k = 0; k < 3; k++) {
          const r = [lo, lo, lo];
          r[k] = 1 - 2 * lo;
          add(cs, r, 4);
        }
        for (let k = 0; k < 3; k++) {
          const r = [mid, mid, mid];
          r[k] = lo;
          add(cs, r, 5);
        }
      }
  return { specs, level };
}

// ---------------------------------------------------------------- linear algebra

/** Lower Cholesky factor of a symmetric positive definite matrix (row-major flat), or null. */
function chol(a: Float64Array, m: number): Float64Array | null {
  const l = new Float64Array(m * m);
  for (let i = 0; i < m; i++)
    for (let j = 0; j <= i; j++) {
      let s = a[i * m + j];
      for (let k = 0; k < j; k++) s -= l[i * m + k] * l[j * m + k];
      if (i === j) {
        if (!(s > 0)) return null;
        l[i * m + i] = Math.sqrt(s);
      } else l[i * m + j] = s / l[j * m + j];
    }
  return l;
}
/** Solve L x = b (forward). */
function fwd(l: Float64Array, m: number, b: ArrayLike<number>): Float64Array {
  const x = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= l[i * m + k] * x[k];
    x[i] = s / l[i * m + i];
  }
  return x;
}
/** Solve L^T x = b (backward). */
function bwd(l: Float64Array, m: number, b: ArrayLike<number>): Float64Array {
  const x = new Float64Array(m);
  for (let i = m - 1; i >= 0; i--) {
    let s = b[i];
    for (let k = i + 1; k < m; k++) s -= l[k * m + i] * x[k];
    x[i] = s / l[i * m + i];
  }
  return x;
}

// ---------------------------------------------------------------- Gaussian process

const S5 = Math.sqrt(5);
const matern52 = (r: number) =>
  (1 + S5 * r + (5 / 3) * r * r) * Math.exp(-S5 * r);
function dist(
  a: ArrayLike<number>,
  b: ArrayLike<number>,
  ell: ArrayLike<number>,
) {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = (a[i] - b[i]) / ell[i];
    s += d * d;
  }
  return Math.sqrt(s);
}

export interface GpFit {
  ell: number[];
  /** variance of the process (profiled) */
  sigma2: number;
  /** mean coefficients: [constant] or [constant, rho - 1] (y = log(cell/AD) regressed on log AD) */
  beta: number[];
  /** standard error of rho (rho form only); rho itself is 1 + beta[1] */
  rhoSe?: number;
  rho: boolean;
  /** training compositions and R^-1 (y - H beta) */
  X: number[][];
  alpha: number[];
  nll: number;
}

const JITTER = 1e-8;

interface Concentrated {
  nll: number;
  sigma2: number;
  beta: number[];
  cov: number[][];
  alpha: Float64Array;
}

function concentrated(
  X: number[][],
  y: number[],
  z: number[] | null,
  ell: number[],
): Concentrated | null {
  const m = X.length;
  const R = new Float64Array(m * m);
  for (let i = 0; i < m; i++) {
    R[i * m + i] = 1 + JITTER;
    for (let j = 0; j < i; j++) {
      const v = matern52(dist(X[i], X[j], ell));
      R[i * m + j] = v;
      R[j * m + i] = v;
    }
  }
  const L = chol(R, m);
  if (!L) return null;
  const p = z ? 2 : 1;
  const H: number[][] = [new Array(m).fill(1)];
  if (z) H.push(z);
  const Hs = H.map((h) => fwd(L, m, h));
  const ys = fwd(L, m, y);
  // normal equations of the whitened regression
  const A = Array.from({ length: p }, (_, a) =>
    Array.from({ length: p }, (_, b) => dot(Hs[a], Hs[b])),
  );
  const rhs = Hs.map((h) => dot(h, ys));
  const inv = invSmall(A);
  if (!inv) return null;
  const beta = inv.map((row) => dot(row, rhs));
  const res = Float64Array.from(ys, (v, i) =>
    beta.reduce((s, b, a) => s - b * Hs[a][i], v),
  );
  const sigma2 = Math.max(dot(res, res) / m, 1e-14);
  let logdet = 0;
  for (let i = 0; i < m; i++) logdet += 2 * Math.log(L[i * m + i]);
  const alpha = bwd(L, m, res);
  return {
    nll: 0.5 * (m * Math.log(sigma2) + logdet),
    sigma2,
    beta,
    cov: inv.map((r) => r.map((v) => v * sigma2)),
    alpha,
  };
}

const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
function invSmall(A: number[][]): number[][] | null {
  if (A.length === 1) return A[0][0] > 0 ? [[1 / A[0][0]]] : null;
  const det = A[0][0] * A[1][1] - A[0][1] * A[1][0];
  if (!(Math.abs(det) > 1e-300)) return null;
  return [
    [A[1][1] / det, -A[0][1] / det],
    [-A[1][0] / det, A[0][0] / det],
  ];
}

/** Nelder-Mead minimiser (standard coefficients), returns the best point. */
function nelderMead(
  f: (x: number[]) => number,
  x0: number[],
  step: number,
  maxEval: number,
): number[] {
  const n = x0.length;
  let pts = [
    x0,
    ...x0.map((_, i) => x0.map((v, j) => (i === j ? v + step : v))),
  ];
  let vals = pts.map(f);
  let evals = n + 1;
  while (evals < maxEval) {
    const order = vals.map((_, i) => i).sort((a, b) => vals[a] - vals[b]);
    pts = order.map((i) => pts[i]);
    vals = order.map((i) => vals[i]);
    if (Math.abs(vals[n] - vals[0]) < 1e-9 * (1 + Math.abs(vals[0]))) break;
    const c = x0.map(
      (_, j) => pts.slice(0, n).reduce((s, p) => s + p[j], 0) / n,
    );
    const at = (t: number) => c.map((v, j) => v + t * (pts[n][j] - v));
    const xr = at(-1);
    const fr = f(xr);
    evals++;
    if (fr < vals[0]) {
      const xe = at(-2);
      const fe = f(xe);
      evals++;
      if (fe < fr) ((pts[n] = xe), (vals[n] = fe));
      else ((pts[n] = xr), (vals[n] = fr));
    } else if (fr < vals[n - 1]) ((pts[n] = xr), (vals[n] = fr));
    else {
      const xc = at(fr < vals[n] ? -0.5 : 0.5);
      const fc = f(xc);
      evals++;
      if (fc < Math.min(fr, vals[n])) ((pts[n] = xc), (vals[n] = fc));
      else
        for (let i = 1; i <= n; i++) {
          pts[i] = pts[i].map((v, j) => pts[0][j] + 0.5 * (v - pts[0][j]));
          vals[i] = f(pts[i]);
          evals++;
        }
    }
  }
  let b = 0;
  for (let i = 1; i < vals.length; i++) if (vals[i] < vals[b]) b = i;
  return pts[b];
}

const LOG_ELL = [Math.log(0.03), Math.log(30)];

/**
 * Fit one GP. X: compositions (m x n), y: log(cell / AD) at the anchors, z: log(AD) at the anchors (for the rho form,
 * else null). Length scales by type-II maximum likelihood (concentrated: mean by GLS, variance profiled).
 */
export function fitGp(
  X: number[][],
  y: number[],
  z: number[] | null = null,
): GpFit {
  const n = X[0].length;
  const clamp = (t: number[]) =>
    t.map((v) => Math.min(LOG_ELL[1], Math.max(LOG_ELL[0], v)));
  const obj = (t: number[]) => {
    if (t.some((v) => v < LOG_ELL[0] || v > LOG_ELL[1])) return 1e30;
    const c = concentrated(X, y, z, t.map(Math.exp));
    return c ? c.nll : 1e30;
  };
  let best: number[] | null = null;
  let bestV = Infinity;
  for (const l0 of [Math.log(0.7), Math.log(0.2)]) {
    const t = clamp(nelderMead(obj, new Array(n).fill(l0), 0.5, 120 * n));
    const v = obj(t);
    if (v < bestV) ((bestV = v), (best = t));
  }
  const ell = (best ?? new Array(n).fill(Math.log(0.7))).map(Math.exp);
  const c = concentrated(X, y, z, ell);
  if (!c) throw new Error('anchor GP: covariance not positive definite');
  return {
    ell,
    sigma2: c.sigma2,
    beta: c.beta,
    rho: !!z,
    rhoSe: z ? Math.sqrt(c.cov[1][1]) : undefined,
    X,
    alpha: Array.from(c.alpha),
    nll: c.nll,
  };
}

/** log(cell/AD) predicted at composition x (logAD is needed for the rho form). */
export function predictGp(g: GpFit, x: number[], logAD = 0): number {
  let s = g.beta[0] + (g.rho ? g.beta[1] * logAD : 0);
  for (let i = 0; i < g.X.length; i++)
    s += matern52(dist(x, g.X[i], g.ell)) * g.alpha[i];
  return s;
}

// ---------------------------------------------------------------- anchor solves and the correction

export interface AnchorRow {
  /** spec index, wall angle */
  spec: number;
  angle: number;
  /** log AD per channel */
  logAD: number[];
  /** log(cell / AD) per channel (0 where cell = AD exactly: single filament at 90 degrees) */
  delta: number[];
}

/** Linear RGB of the AD value of a recipe at a wall angle (the cheap fidelity). */
export function adWall(m: ModelV2, spec: RecipeSpec, angle: number): RGB {
  const recipe = { comps: spec.comps, ratios: spec.ratios };
  return adPredict(m, recipe, bakeGeometry(m, recipe, angle)).value;
}

/** Cell-solver linear RGB of a recipe at a wall angle (the expensive fidelity, deterministic). */
export function cellWall(
  m: ModelV2,
  spec: RecipeSpec,
  angle: number,
  cell: CellOptions,
): RGB {
  const recipe = { comps: spec.comps, ratios: spec.ratios };
  const geom = bakeGeometry(m, recipe, angle);
  const out: RGB = [0, 0, 0];
  for (let ch = 0; ch < 3; ch++) {
    const inp = buildKernelInput(m, recipe, geom, ch, 1, 0).input;
    if (!cellSupports(inp))
      throw new Error('cell solver does not support this bake geometry');
    out[ch] = cellSolve(inp, cell).value;
  }
  return out;
}

/** AD and cell of the listed (spec, angle) rows (singles at 90 degrees are exact: delta 0, no cell solve). */
export function solveAnchorRows(
  m: ModelV2,
  specs: RecipeSpec[],
  rows: { spec: number; angle: number }[],
  cell: CellOptions,
  onEach?: (done: number) => void,
): AnchorRow[] {
  return rows.map((r, i) => {
    const s = specs[r.spec];
    const ad = adWall(m, s, r.angle);
    const exact = r.angle === 90 && s.comps.length === 1;
    const cl = exact ? ad : cellWall(m, s, r.angle, cell);
    onEach?.(i + 1);
    return {
      spec: r.spec,
      angle: r.angle,
      logAD: [...ad].map(lg),
      delta: [...cl].map((v, c) => lg(v) - lg(ad[c])),
    };
  });
}

export interface AnchorCorrection {
  n: number;
  angles: number[];
  /** [angle index][channel] */
  fits: GpFit[][];
  rho: boolean;
}

export const compositionOf = (n: number, s: RecipeSpec): number[] => {
  const x = new Array(n).fill(0);
  s.comps.forEach((c, i) => (x[c] = s.ratios[i]));
  return x;
};

/** Fit the 3 x angles GPs from solved anchor rows (every angle needs every anchor spec). */
export function fitCorrection(
  n: number,
  specs: RecipeSpec[],
  rows: AnchorRow[],
  angles: number[] = ANCHOR_ANGLES,
  rho = false,
): AnchorCorrection {
  const fits = angles.map((a) => {
    const rs = rows.filter((r) => r.angle === a);
    const X = rs.map((r) => compositionOf(n, specs[r.spec]));
    return [0, 1, 2].map((ch) =>
      fitGp(
        X,
        rs.map((r) => r.delta[ch]),
        rho ? rs.map((r) => r.logAD[ch]) : null,
      ),
    );
  });
  return { n, angles, fits, rho };
}

/** Corrected linear RGB of a recipe at a wall angle: AD * exp(delta), delta from the GP. */
export function correctedLin(
  m: ModelV2,
  corr: AnchorCorrection,
  spec: RecipeSpec,
  angle: number,
): RGB {
  const k = corr.angles.indexOf(angle);
  if (k < 0) throw new Error(`no correction at ${angle} degrees`);
  const x = compositionOf(corr.n, spec);
  const ad = adWall(m, spec, angle);
  return [0, 1, 2].map((ch) => {
    const la = lg(ad[ch]);
    return Math.exp(la + predictGp(corr.fits[k][ch], x, la));
  }) as RGB;
}
