// Pure Levenberg-Marquardt / damped Gauss-Newton core on small dense problems (WS7). No model, no kernel.
// Written as a generator so the same code runs under a synchronous driver (tests, node) and under an async one
// (worker pool): `evalAt` may yield evaluation requests to its driver and return the residuals and Jacobian.

/** Residuals r (m) and Jacobian J (m x n, row-major) at a point. */
export interface LmEval {
  r: Float64Array;
  J: Float64Array;
  /** Monte Carlo variance of each residual (optional); enables the noise stop (`noiseZ`). */
  rowVar?: Float64Array;
  /**
   * The full Monte Carlo covariance of the residuals when predictions are shared between rows (see McTerms); the
   * Laplace sandwich uses it in place of the diagonal `rowVar`.
   */
  mc?: McTerms;
  /**
   * The cost 0.5 |r|^2 replaced by this value when the residuals are IRLS-scaled (a robust likelihood): r and J then give
   * the gradient and the Gauss-Newton matrix, and `cost` is the true robust objective that decides whether a step is
   * accepted.
   */
  cost?: number;
}

/**
 * Monte Carlo error of the predictions as a sparse linear map: row i of the residuals moves by fac_t delta_g for every
 * term t = (row_t, group_t, fac_t), the delta_g independent with variance var_g. Rows that share a prediction (the
 * same window seen in several frames) share a group, so their errors are fully correlated: the covariance of the
 * residuals is sum_g var_g f_g f_g' with f_g the column of fac_t over the terms of the group, not a diagonal.
 */
export interface McTerms {
  row: Int32Array;
  group: Int32Array;
  fac: Float64Array;
  var: Float64Array;
}

/**
 * sum_g var_g (Ja' f_g)(Jb' f_g)', symmetrised: the scatter of the score J'r from the Monte Carlo error of the
 * predictions, with the cross product of two independent Jacobians (as crossNormal) and the full (grouped)
 * covariance. Rows in [skip0, skip1) (prior rows) carry no Monte Carlo error.
 */
export function crossNormalTerms(
  Ja: Float64Array,
  Jb: Float64Array,
  n: number,
  mc: McTerms,
): Float64Array {
  const G = mc.var.length;
  const ga = new Float64Array(G * n);
  const gb = new Float64Array(G * n);
  for (let t = 0; t < mc.row.length; t++) {
    const g = mc.group[t] * n;
    const row = mc.row[t] * n;
    const f = mc.fac[t];
    for (let a = 0; a < n; a++) {
      ga[g + a] += f * Ja[row + a];
      gb[g + a] += f * Jb[row + a];
    }
  }
  const A = new Float64Array(n * n);
  for (let g = 0; g < G; g++) {
    const v = mc.var[g];
    if (v === 0) continue;
    for (let a = 0; a < n; a++) {
      const xa = v * ga[g * n + a];
      const ya = v * gb[g * n + a];
      if (xa === 0 && ya === 0) continue;
      for (let b = 0; b < n; b++)
        A[a * n + b] += 0.5 * (xa * gb[g * n + b] + ya * ga[g * n + b]);
    }
  }
  return psdProject(A, n);
}

/**
 * The empirical (Huber-White, cluster-robust) meat sum_c sym(s_c^a s_c^b') of the scores s_c = sum over the rows of
 * cluster c of J_i r_i, from two independent evaluations a and b (independent Monte Carlo seeds) so that the noise of
 * the Jacobian and of the residual does not square into the meat. Rows with a negative cluster id (prior, ridge and
 * anchor rows) are excluded. Returns the meat, the number of clusters and of rows.
 */
export function clusterMeat(
  Ja: Float64Array,
  ra: Float64Array,
  Jb: Float64Array,
  rb: Float64Array,
  n: number,
  cluster: Int32Array,
): { B: Float64Array; G: number; rows: number } {
  const ids = new Map<number, number>();
  for (const c of cluster) if (c >= 0 && !ids.has(c)) ids.set(c, ids.size);
  const G = ids.size;
  const Sa = new Float64Array(G * n);
  const Sb = new Float64Array(G * n);
  let rows = 0;
  for (let i = 0; i < cluster.length; i++) {
    if (cluster[i] < 0) continue;
    rows++;
    const g = ids.get(cluster[i])! * n;
    for (let a = 0; a < n; a++) {
      Sa[g + a] += Ja[i * n + a] * ra[i];
      Sb[g + a] += Jb[i * n + a] * rb[i];
    }
  }
  const B = new Float64Array(n * n);
  for (let g = 0; g < G; g++)
    for (let a = 0; a < n; a++) {
      const xa = Sa[g * n + a];
      const ya = Sb[g * n + a];
      if (xa === 0 && ya === 0) continue;
      for (let b = 0; b < n; b++)
        B[a * n + b] += 0.5 * (xa * Sb[g * n + b] + ya * Sa[g * n + b]);
    }
  return { B: psdProject(B, n), G, rows };
}

/** Variance of the cost 0.5 |r|^2 from the residuals' variances (delta method): sum r_i^2 var_i. */
export function costVariance(r: Float64Array, rowVar: Float64Array): number {
  let s = 0;
  for (let i = 0; i < r.length; i++) s += r[i] * r[i] * rowVar[i];
  return s;
}

export interface LmOptions {
  /**
   * Noise stop: after a rejected trial, stop when the Gauss-Newton predicted decrease of the step is below
   * noiseZ * sqrt(var(cost at x) + var(cost at trial)). Needs `rowVar` on the evaluations; 0 or unset: off.
   */
  noiseZ?: number;
  /**
   * 'pred' (default, rule 1): the predicted-decrease test above. 'accepted' (rule 2): stop after `noiseRejects`
   * consecutive rejections when the last accepted step gained less than noiseZ * sqrt(var(c_prev) + var(c_new)).
   */
  noiseRule?: 'pred' | 'accepted';
  /** Rejections in a row (rule 2), default 2. */
  noiseRejects?: number;
  /** Accepted iterations. */
  maxIter?: number;
  /** Initial damping relative to the diagonal of J'J. */
  lambda0?: number;
  /** Stop when an accepted step lowers the cost by less than this fraction. */
  tolRel?: number;
  /** A step is accepted only if cost_new < cost * (1 - minDecrease). */
  minDecrease?: number;
  /** Largest change of one unconstrained variable per step. */
  maxStep?: number;
  /** Rejected steps in a row before giving up. */
  maxReject?: number;
  lo?: Float64Array;
  hi?: Float64Array;
  /** Checked before every iteration: true ends the loop (wall-clock budget). */
  stop?: () => boolean;
  /** Called after every trial (accepted or not). */
  onTrial?: (t: {
    iter: number;
    cost: number;
    lambda: number;
    accepted: boolean;
  }) => void;
}

export interface LmResult<E extends LmEval = LmEval> {
  /** The evaluation at x. */
  ev: E;
  /** Damping at the end. */
  lambda: number;
  x: Float64Array;
  /** 0.5 * |r|^2 at x. */
  cost: number;
  r: Float64Array;
  J: Float64Array;
  /** Accepted iterations. */
  iterations: number;
  /** Evaluations of (r, J), accepted or not. */
  passes: number;
  converged: boolean;
  costHistory: number[];
  /** True when the noise stop ended the loop. */
  noiseStopped?: boolean;
}

export const cost = (r: ArrayLike<number>): number => {
  let s = 0;
  for (let i = 0; i < r.length; i++) s += r[i] * r[i];
  return 0.5 * s;
};

/** J'J (n x n, row-major) of a row-major m x n Jacobian. */
export function normalMatrix(J: Float64Array, m: number, n: number) {
  const A = new Float64Array(n * n);
  for (let i = 0; i < m; i++) {
    const row = i * n;
    for (let a = 0; a < n; a++) {
      const ja = J[row + a];
      if (ja === 0) continue;
      for (let b = a; b < n; b++) A[a * n + b] += ja * J[row + b];
    }
  }
  for (let a = 0; a < n; a++)
    for (let b = 0; b < a; b++) A[a * n + b] = A[b * n + a];
  return A;
}

/** J'r. */
export function gradient(J: Float64Array, r: Float64Array, n: number) {
  const g = new Float64Array(n);
  for (let i = 0; i < r.length; i++) {
    const ri = r[i];
    if (ri === 0) continue;
    for (let a = 0; a < n; a++) g[a] += J[i * n + a] * ri;
  }
  return g;
}

/** In-place Cholesky factor (lower) of an SPD matrix copy; undefined when not positive definite. */
function cholesky(A: Float64Array, n: number): Float64Array | undefined {
  const L = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      if (i === j) {
        if (!(s > 0)) return undefined;
        L[i * n + i] = Math.sqrt(s);
      } else L[i * n + j] = s / L[j * n + j];
    }
  }
  return L;
}

function maxDiag(A: Float64Array, n: number): number {
  let m = 0;
  for (let i = 0; i < n; i++) m = Math.max(m, A[i * n + i]);
  return m;
}

/** Cholesky with escalating diagonal jitter. */
function factor(A: Float64Array, n: number): Float64Array {
  const scale = Math.max(maxDiag(A, n), 1e-300);
  for (let jit = 0, e = 1e-12; jit < 12; jit++, e *= 10) {
    const B = Float64Array.from(A);
    if (jit) for (let i = 0; i < n; i++) B[i * n + i] += e * scale;
    const L = cholesky(B, n);
    if (L) return L;
  }
  throw new Error('normal matrix is not positive definite');
}

function solveL(L: Float64Array, n: number, b: Float64Array): Float64Array {
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i * n + k] * y[k];
    y[i] = s / L[i * n + i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k * n + i] * x[k];
    x[i] = s / L[i * n + i];
  }
  return x;
}

/** Solve A x = b for SPD A (n x n, row-major), with jitter if needed. */
export function solveSPD(A: Float64Array, b: Float64Array, n: number) {
  return solveL(factor(A, n), n, b);
}

/** Inverse of an SPD matrix. */
export function invertSPD(A: Float64Array, n: number): Float64Array {
  const L = factor(A, n);
  const inv = new Float64Array(n * n);
  const e = new Float64Array(n);
  for (let c = 0; c < n; c++) {
    e.fill(0);
    e[c] = 1;
    const col = solveL(L, n, e);
    for (let r = 0; r < n; r++) inv[r * n + c] = col[r];
  }
  return inv;
}

const d2 = (a: Float64Array, b: Float64Array): number => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2;
  return s;
};

/** Damped Gauss-Newton with Marquardt (diagonal) scaling; accepts only steps that lower the cost. */
export function* lmGen<Req, Res, E extends LmEval = LmEval>(
  evalAt: (x: Float64Array) => Generator<Req, E, Res>,
  x0: Float64Array,
  opts: LmOptions = {},
): Generator<Req, LmResult<E>, Res> {
  const n = x0.length;
  const maxIter = opts.maxIter ?? 12;
  const tolRel = opts.tolRel ?? 1e-3;
  const minDec = opts.minDecrease ?? 1e-4;
  const maxStep = opts.maxStep ?? 2;
  const maxReject = opts.maxReject ?? 8;
  let x = Float64Array.from(x0);
  let cur: E = yield* evalAt(x);
  let last: E = cur;
  const costOf = (e: LmEval) => e.cost ?? cost(e.r);
  let c = costOf(cur);
  let passes = 1;
  let lambda = opts.lambda0 ?? 1e-2;
  const costHistory = [c];
  let iterations = 0;
  let converged = false;
  let rejects = 0;
  let noiseStopped = false;
  const noiseZ = opts.noiseZ ?? 0;
  const rule2 = opts.noiseRule === 'accepted';
  const noiseRejects = opts.noiseRejects ?? 2;
  let lastFlat = false;
  const m = cur.r.length;
  let A = normalMatrix(cur.J, m, n);
  let g = gradient(cur.J, cur.r, n);
  while (iterations < maxIter && !converged && !opts.stop?.()) {
    const damped = Float64Array.from(A);
    const dmax = Math.max(maxDiag(A, n), 1e-300);
    for (let i = 0; i < n; i++)
      damped[i * n + i] += lambda * Math.max(A[i * n + i], 1e-9 * dmax);
    const neg = g.map((v) => -v);
    const d = solveSPD(damped, neg, n);
    const xn = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const step = Math.max(-maxStep, Math.min(maxStep, d[i]));
      let v = x[i] + step;
      if (opts.lo) v = Math.max(opts.lo[i], v);
      if (opts.hi) v = Math.min(opts.hi[i], v);
      xn[i] = v;
    }
    const next = yield* evalAt(xn);
    passes++;
    const cn = costOf(next);
    const ok = Number.isFinite(cn) && cn < c * (1 - minDec);
    opts.onTrial?.({
      iter: iterations,
      cost: ok ? cn : c,
      lambda,
      accepted: ok,
    });
    if (ok) {
      const rel = (c - cn) / Math.max(c, 1e-300);
      lastFlat =
        noiseZ > 0 && !!cur.rowVar && !!next.rowVar
          ? c - cn <
            noiseZ *
              Math.sqrt(
                costVariance(cur.r, cur.rowVar) +
                  costVariance(next.r, next.rowVar),
              )
          : false;
      x = xn;
      cur = next;
      last = next;
      c = cn;
      costHistory.push(c);
      iterations++;
      lambda = Math.max(lambda / 3, 1e-9);
      rejects = 0;
      A = normalMatrix(cur.J, m, n);
      g = gradient(cur.J, cur.r, n);
      if (rel < tolRel) converged = true;
    } else {
      lambda *= 4;
      if (++rejects >= maxReject) {
        converged = true;
      }
      if (rule2) {
        if (noiseZ > 0 && lastFlat && rejects >= noiseRejects) {
          converged = true;
          noiseStopped = true;
        }
      } else if (
        noiseZ > 0 &&
        cur.rowVar &&
        next.rowVar &&
        Number.isFinite(cn)
      ) {
        // Gauss-Newton predicted decrease of the damped step d (before clamping and bounds, which only say how
        // far the model is trusted): -g'd - 0.5 d'Ad. Shrinks by about 4x per rejection (lambda x 4).
        let pred = 0;
        for (let a = 0; a < n; a++) {
          let ad = 0;
          for (let b = 0; b < n; b++) ad += A[a * n + b] * d[b];
          pred -= g[a] * d[a] + 0.5 * d[a] * ad;
        }
        const sd = Math.sqrt(
          costVariance(cur.r, cur.rowVar) + costVariance(next.r, next.rowVar),
        );
        if (pred < noiseZ * sd) {
          converged = true;
          noiseStopped = true;
        }
      }
      // The cost is smooth at fixed seeds but the gradient estimates are noisy: pool the two Jacobians and
      // correct the pooled one along the step with the exact residual change (Broyden), then retry.
      const dd = d2(xn, x);
      if (dd > 0 && Number.isFinite(cn)) {
        const Jm = new Float64Array(cur.J.length);
        for (let i = 0; i < Jm.length; i++)
          Jm[i] = 0.5 * (cur.J[i] + next.J[i]);
        for (let i = 0; i < m; i++) {
          let pred = 0;
          for (let a = 0; a < n; a++) pred += Jm[i * n + a] * (xn[a] - x[a]);
          const e = (next.r[i] - cur.r[i] - pred) / dd;
          if (e !== 0)
            for (let a = 0; a < n; a++) Jm[i * n + a] += e * (xn[a] - x[a]);
        }
        cur = { ...cur, r: cur.r, J: Jm };
        A = normalMatrix(cur.J, m, n);
        g = gradient(cur.J, cur.r, n);
      }
    }
  }
  return {
    ev: last,
    lambda,
    x,
    cost: c,
    r: cur.r,
    J: cur.J,
    iterations,
    passes,
    converged,
    costHistory,
    noiseStopped,
  };
}

/** Synchronous driver for a plain evaluation function. */
export function lmSolve(
  f: (x: Float64Array) => LmEval,
  x0: Float64Array,
  opts?: LmOptions,
): LmResult {
  const gen = lmGen<never, never>(
    function* (x) {
      yield* [] as never[];
      return f(x);
    },
    x0,
    opts,
  );
  const out = gen.next();
  if (!out.done) throw new Error('unexpected request');
  return out.value;
}

/** Posterior covariance (J'J)^-1 of the final Jacobian (prior rows included). */
export function covariance(J: Float64Array, m: number, n: number) {
  return invertSPD(normalMatrix(J, m, n), n);
}

/** Eigen-decomposition of a symmetric matrix by cyclic Jacobi rotations: A = V diag(values) V'. */
export function symEig(
  A: Float64Array,
  n: number,
): { values: Float64Array; vectors: Float64Array } {
  const a = Float64Array.from(A);
  const v = new Float64Array(n * n);
  for (let i = 0; i < n; i++) v[i * n + i] = 1;
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0,
      diag = 0;
    for (let p = 0; p < n; p++) {
      diag += a[p * n + p] ** 2;
      for (let q = p + 1; q < n; q++) off += a[p * n + q] ** 2;
    }
    if (off <= 1e-30 * Math.max(diag, 1e-300)) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        const apq = a[p * n + q];
        if (apq === 0) continue;
        const theta = (a[q * n + q] - a[p * n + p]) / (2 * apq);
        const t =
          Math.sign(theta || 1) /
          (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1),
          s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = a[k * n + p],
            akq = a[k * n + q];
          a[k * n + p] = c * akp - s * akq;
          a[k * n + q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = a[p * n + k],
            aqk = a[q * n + k];
          a[p * n + k] = c * apk - s * aqk;
          a[q * n + k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = v[k * n + p],
            vkq = v[k * n + q];
          v[k * n + p] = c * vkp - s * vkq;
          v[k * n + q] = s * vkp + c * vkq;
        }
      }
  }
  return {
    values: Float64Array.from({ length: n }, (_, i) => a[i * n + i]),
    vectors: v,
  };
}

/**
 * Unbiased normal matrix from two independent Jacobian estimates of the same rows: (Ja'Jb + Jb'Ja) / 2 over the
 * noisy rows, projected onto the positive semi-definite cone (negative eigenvalues, which only noise produces,
 * are set to zero), plus J'J of the rows in `exact` (e.g. prior rows, identical in both), which keep their full
 * curvature. E[Ja'Jb] = J'J exactly when the estimation errors of Ja and Jb are independent, whereas the J'J of
 * a noisy J is inflated by the noise. With `weight`, row i counts weight_i times: J' W J.
 */
export function crossNormal(
  Ja: Float64Array,
  Jb: Float64Array,
  m: number,
  n: number,
  exact: [number, number] = [m, m],
  weight?: Float64Array,
): Float64Array {
  const A = new Float64Array(n * n);
  for (let i = 0; i < m; i++) {
    if (i >= exact[0] && i < exact[1]) continue;
    const w = weight ? weight[i] : 1;
    if (w === 0) continue;
    const row = i * n;
    for (let a = 0; a < n; a++) {
      const ja = w * Ja[row + a],
        jb = w * Jb[row + a];
      if (ja === 0 && jb === 0) continue;
      for (let b = 0; b < n; b++)
        A[a * n + b] += 0.5 * (ja * Jb[row + b] + jb * Ja[row + b]);
    }
  }
  const P = psdProject(A, n);
  for (let i = exact[0]; i < exact[1]; i++) {
    const w = weight ? weight[i] : 1;
    if (w === 0) continue;
    const row = i * n;
    for (let a = 0; a < n; a++) {
      const ja = w * Ja[row + a];
      if (ja === 0) continue;
      for (let b = 0; b < n; b++) P[a * n + b] += ja * Ja[row + b];
    }
  }
  return P;
}

/** Nearest positive semi-definite matrix (in Frobenius norm) of a symmetric matrix. */
export function psdProject(A: Float64Array, n: number): Float64Array {
  const { values, vectors } = symEig(A, n);
  if (values.every((x) => x >= 0)) return A;
  const out = new Float64Array(n * n);
  for (let k = 0; k < n; k++) {
    const l = values[k];
    if (l <= 0) continue;
    for (let a = 0; a < n; a++) {
      const va = vectors[a * n + k] * l;
      if (va === 0) continue;
      for (let b = 0; b < n; b++) out[a * n + b] += va * vectors[b * n + k];
    }
  }
  return out;
}
