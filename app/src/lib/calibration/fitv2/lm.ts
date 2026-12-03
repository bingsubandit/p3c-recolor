// Pure Levenberg-Marquardt / damped Gauss-Newton core on small dense problems (WS7). No model, no kernel.
// Written as a generator so the same code runs under a synchronous driver (tests, node) and under an async one
// (worker pool): `evalAt` may yield evaluation requests to its driver and return the residuals and Jacobian.

/** Residuals r (m) and Jacobian J (m x n, row-major) at a point. */
export interface LmEval {
  r: Float64Array;
  J: Float64Array;
}

export interface LmOptions {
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
  /** Called after every trial (accepted or not). */
  onTrial?: (t: {
    iter: number;
    cost: number;
    lambda: number;
    accepted: boolean;
  }) => void;
}

export interface LmResult {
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
export function* lmGen<Req, Res>(
  evalAt: (x: Float64Array) => Generator<Req, LmEval, Res>,
  x0: Float64Array,
  opts: LmOptions = {},
): Generator<Req, LmResult, Res> {
  const n = x0.length;
  const maxIter = opts.maxIter ?? 12;
  const tolRel = opts.tolRel ?? 1e-3;
  const minDec = opts.minDecrease ?? 1e-4;
  const maxStep = opts.maxStep ?? 2;
  const maxReject = opts.maxReject ?? 8;
  let x = Float64Array.from(x0);
  let cur = yield* evalAt(x);
  let c = cost(cur.r);
  let passes = 1;
  let lambda = opts.lambda0 ?? 1e-2;
  const costHistory = [c];
  let iterations = 0;
  let converged = false;
  let rejects = 0;
  const m = cur.r.length;
  let A = normalMatrix(cur.J, m, n);
  let g = gradient(cur.J, cur.r, n);
  while (iterations < maxIter && !converged) {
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
    const cn = cost(next.r);
    const ok = Number.isFinite(cn) && cn < c * (1 - minDec);
    opts.onTrial?.({
      iter: iterations,
      cost: ok ? cn : c,
      lambda,
      accepted: ok,
    });
    if (ok) {
      const rel = (c - cn) / Math.max(c, 1e-300);
      x = xn;
      cur = next;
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
        cur = { r: cur.r, J: Jm };
        A = normalMatrix(cur.J, m, n);
        g = gradient(cur.J, cur.r, n);
      }
    }
  }
  return {
    x,
    cost: c,
    r: cur.r,
    J: cur.J,
    iterations,
    passes,
    converged,
    costHistory,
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
