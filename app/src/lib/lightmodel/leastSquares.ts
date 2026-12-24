// Bounded, low-dimensional, noisy least squares for the user-calibration fit (calibrate.ts).
//
// The fit minimises the colour difference between predicted and photographed patches over log mu_t of every fitted
// filament and channel (15 numbers for a five filament set). The predictions are Monte Carlo estimates, but a fixed
// seed per observation (common random numbers) makes each estimate a deterministic smooth function of the parameters:
// this is the sample average approximation (SAA) of the stochastic program (Kleywegt, Shapiro, Homem-de-Mello 2002,
// "The sample average approximation method for stochastic discrete optimization", SIAM J. Optim. 12(2); Shapiro,
// Dentcheva, Ruszczynski 2014, "Lectures on Stochastic Programming" ch. 5). The SAA solution converges to the true
// optimum as the sample grows, so the search takes its samples progressively larger (Pasupathy 2010, "On choosing
// parameters in retrospective-approximation algorithms", Oper. Res. 58(4)): coarse photons while the parameters are
// far from the optimum, fine photons at the end (calibrate.ts re-plans the photons per round).
//
// levenbergMarquardt: damped Gauss-Newton with the Marquardt scaling of the damping by diag(J'J) and Nielsen's gain
// ratio update of the damping (Marquardt 1963, SIAM J. Appl. Math. 11(2); Nielsen 1999, "Damping parameter in
// Marquardt's method", IMM-REP-1999-05; Nocedal & Wright 2006, "Numerical Optimization" ch. 10). Bounds by projection:
// variables that sit on a bound with the gradient pointing out of the box are held (the active set rule of
// Kanzow, Yamashita, Fukushima 2004, "Levenberg-Marquardt methods with strong local convergence properties for
// solving nonlinear equations with convex constraints", J. Comput. Appl. Math. 172). Jacobians come from forward
// differences in the log parameters (a relative step); under common random numbers they carry no sampling noise.
//
// cmaes: the (mu/mu_w, lambda)-CMA-ES with the default strategy parameters of Hansen (2016), "The CMA Evolution
// Strategy: A Tutorial", arXiv:1604.00772; box bounds by clipping the evaluated point.

export interface LmOptions {
  lo: number[];
  hi: number[];
  /** residual vector at x, (1/2)||r||^2 is the cost */
  residual: (x: number[]) => number[];
  /**
   * Jacobian (rows = residuals, columns = parameters) at x with residual r0 = residual(x). The default is the
   * forward difference with relative step `fdStep` in x (x is already a log parameter).
   */
  jacobian?: (x: number[], r0: number[]) => number[][];
  fdStep?: number;
  maxIter?: number;
  /** stop when the step is shorter than this (parameter units) */
  xtol?: number;
  /** stop when an accepted step lowers the cost by less than this share of it */
  ftol?: number;
  /** initial damping, as a share of the largest diagonal element of J'J */
  tau0?: number;
  /**
   * stop (converged) when the linear model's predicted decrease of the cost for the step is below this (the cost is
   * 1/2 |r|^2; the tolerance is the Monte Carlo sd of the cost, S3 v2)
   */
  predTol?: number;
  onIter?: (iter: number, cost: number) => void;
}

export interface LmResult {
  x: number[];
  cost: number;
  iterations: number;
  stop: 'tolerance' | 'stall' | 'cap';
  /** residual evaluations (Jacobian columns included when the default Jacobian is used) */
  evals: number;
}

const half = (r: number[]) => 0.5 * r.reduce((s, v) => s + v * v, 0);
const clip = (v: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, v));

/** solve A x = b (A symmetric positive definite, n small) by Cholesky; undefined when not positive definite */
export function solveSpd(A: number[][], b: number[]): number[] | undefined {
  const n = b.length;
  const L = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = A[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (!(s > 1e-300)) return undefined;
        L[i][i] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  const y = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= L[i][k] * y[k];
    y[i] = s / L[i][i];
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k];
    x[i] = s / L[i][i];
  }
  return x;
}

/**
 * Effective number of parameters of a Gaussian-prior least-squares fit per parameter group (MacKay 1992, Neural
 * Comput. 4:415): gamma_g = P_g - alpha_g sum_{k in g} [A^-1]_kk with A = beta J'J + diag(alpha_group(k)). `group[k]`
 * is the group (0..alpha.length-1) of parameter k; J has one row per residual. Throws when A is not positive definite.
 */
export function evidenceGamma(
  J: number[][],
  group: number[],
  alpha: readonly number[],
  beta: number,
): { gamma: number[]; params: number[] } {
  const P = group.length;
  const A = Array.from({ length: P }, (_, a) =>
    Array.from({ length: P }, (_, b) => {
      let t = 0;
      for (const row of J) t += row[a] * row[b];
      return beta * t + (a === b ? alpha[group[a]] : 0);
    }),
  );
  const gamma = alpha.map(() => 0);
  const params = alpha.map(() => 0);
  for (let k = 0; k < P; k++) {
    const e = new Array<number>(P).fill(0);
    e[k] = 1;
    const col = solveSpd(A, e);
    if (!col) throw new Error('evidence: A is not positive definite');
    gamma[group[k]] += 1 - alpha[group[k]] * col[k];
    params[group[k]]++;
  }
  return { gamma, params };
}

export function levenbergMarquardt(x0: number[], o: LmOptions): LmResult {
  const n = x0.length;
  const maxIter = o.maxIter ?? 20;
  const xtol = o.xtol ?? 1e-3;
  const ftol = o.ftol ?? 1e-3;
  const h = o.fdStep ?? 0.1;
  let evals = 0;
  const res = (x: number[]) => {
    evals++;
    return o.residual(x);
  };
  const jac =
    o.jacobian ??
    ((x: number[], r0: number[]) => {
      const cols = x.map((_, k) => {
        // step toward the interior when at the upper bound
        const step = x[k] + h <= o.hi[k] ? h : -h;
        const xp = x.slice();
        xp[k] += step;
        const rp = res(xp);
        return rp.map((v, i) => (v - r0[i]) / step);
      });
      return r0.map((_, i) => cols.map((c) => c[i]));
    });
  let x = x0.map((v, k) => clip(v, o.lo[k], o.hi[k]));
  let r = res(x);
  let cost = half(r);
  let lambda = -1;
  let nu = 2;
  let it = 0;
  let stop: 'tolerance' | 'stall' | 'cap' = 'cap';
  for (; it < maxIter; it++) {
    const J = jac(x, r);
    const m = r.length;
    const g = new Array<number>(n).fill(0);
    const A = Array.from({ length: n }, () => new Array<number>(n).fill(0));
    for (let i = 0; i < m; i++)
      for (let a = 0; a < n; a++) {
        g[a] += J[i][a] * r[i];
        for (let b = 0; b <= a; b++) A[a][b] += J[i][a] * J[i][b];
      }
    for (let a = 0; a < n; a++)
      for (let b = a + 1; b < n; b++) A[a][b] = A[b][a];
    // free set: not on a bound with the descent direction (-g) pointing out of the box
    const free: number[] = [];
    for (let a = 0; a < n; a++) {
      const atLo = x[a] <= o.lo[a] && g[a] > 0;
      const atHi = x[a] >= o.hi[a] && g[a] < 0;
      if (!atLo && !atHi) free.push(a);
    }
    if (!free.length || Math.sqrt(g.reduce((s, v) => s + v * v, 0)) < 1e-12) {
      stop = 'tolerance';
      break;
    }
    if (lambda < 0)
      lambda = (o.tau0 ?? 1e-3) * Math.max(...free.map((a) => A[a][a]), 1e-12);
    let accepted = false;
    let converged = false;
    // damping loop: raise lambda until a step lowers the cost
    for (let tries = 0; tries < 12 && !accepted; tries++) {
      const Af = free.map((a, i) =>
        free.map(
          (b, j) => A[a][b] + (i === j ? lambda * Math.max(A[a][a], 1e-12) : 0),
        ),
      );
      const d = solveSpd(
        Af,
        free.map((a) => -g[a]),
      );
      if (!d) {
        lambda *= nu;
        nu *= 2;
        continue;
      }
      const xn = x.slice();
      free.forEach((a, i) => (xn[a] = clip(x[a] + d[i], o.lo[a], o.hi[a])));
      const s = xn.map((v, a) => v - x[a]);
      const slen = Math.sqrt(s.reduce((q, v) => q + v * v, 0));
      if (slen < xtol) {
        converged = true;
        break;
      }
      // predicted reduction of the linear model for the step actually taken
      let pred = 0;
      for (let i = 0; i < m; i++) {
        let jr = 0;
        for (let a = 0; a < n; a++) jr += J[i][a] * s[a];
        pred += r[i] * jr + 0.5 * jr * jr;
      }
      if (o.predTol !== undefined && -pred < o.predTol) {
        converged = true;
        break;
      }
      const rn = res(xn);
      const cn = half(rn);
      const rho = (cost - cn) / Math.max(-pred, 1e-300);
      if (cn < cost && rho > 0) {
        const gain = cost - cn;
        x = xn;
        r = rn;
        cost = cn;
        lambda *= Math.max(1 / 3, 1 - (2 * rho - 1) ** 3);
        nu = 2;
        accepted = true;
        if (gain < ftol * (cn + gain)) converged = true;
      } else {
        lambda *= nu;
        nu *= 2;
      }
    }
    o.onIter?.(it + 1, cost);
    if (!accepted || converged) {
      stop = converged ? 'tolerance' : 'stall';
      it++;
      break;
    }
  }
  return { x, cost, iterations: it, stop, evals };
}

export interface CmaOptions {
  lo: number[];
  hi: number[];
  /** initial step size (sd of the search distribution) in parameter units */
  sigma0: number;
  maxEvals: number;
  /** seed of the sampling generator */
  seed?: number;
  popsize?: number;
  /** stop when sigma * sqrt(max eigenvalue of C) falls below this */
  xtol?: number;
  onGeneration?: (evals: number, best: number) => void;
}

export interface CmaResult {
  x: number[];
  cost: number;
  evals: number;
}

function eigenSym(C: number[][]): { values: number[]; vectors: number[][] } {
  // cyclic Jacobi, n is small
  const n = C.length;
  const A = C.map((r) => r.slice());
  const V: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  );
  for (let sweep = 0; sweep < 60; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) off += A[p][q] ** 2;
    if (off < 1e-24) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        if (Math.abs(A[p][q]) < 1e-300) continue;
        const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
        const t = Math.sign(th || 1) / (Math.abs(th) + Math.sqrt(th * th + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const akp = A[k][p];
          const akq = A[k][q];
          A[k][p] = c * akp - s * akq;
          A[k][q] = s * akp + c * akq;
        }
        for (let k = 0; k < n; k++) {
          const apk = A[p][k];
          const aqk = A[q][k];
          A[p][k] = c * apk - s * aqk;
          A[q][k] = s * apk + c * aqk;
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p];
          const vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
  }
  return { values: A.map((r, i) => Math.max(r[i], 1e-300)), vectors: V };
}

export function cmaes(
  f: (x: number[]) => number,
  x0: number[],
  o: CmaOptions,
): CmaResult {
  const n = x0.length;
  const lambda = o.popsize ?? 4 + Math.floor(3 * Math.log(n));
  const mu = Math.floor(lambda / 2);
  const wRaw = Array.from(
    { length: mu },
    (_, i) => Math.log(lambda / 2 + 0.5) - Math.log(i + 1),
  );
  const wSum = wRaw.reduce((a, b) => a + b, 0);
  const w = wRaw.map((v) => v / wSum);
  const mueff = 1 / w.reduce((s, v) => s + v * v, 0);
  const cc = (4 + mueff / n) / (n + 4 + (2 * mueff) / n);
  const cs = (mueff + 2) / (n + mueff + 5);
  const c1 = 2 / ((n + 1.3) ** 2 + mueff);
  const cmu = Math.min(
    1 - c1,
    (2 * (mueff - 2 + 1 / mueff)) / ((n + 2) ** 2 + mueff),
  );
  const damps = 1 + 2 * Math.max(0, Math.sqrt((mueff - 1) / (n + 1)) - 1) + cs;
  const chiN = Math.sqrt(n) * (1 - 1 / (4 * n) + 1 / (21 * n * n));
  let s = (o.seed ?? 1) >>> 0;
  const u = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const gauss = () =>
    Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  let mean = x0.map((v, k) => clip(v, o.lo[k], o.hi[k]));
  let sigma = o.sigma0;
  let C: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)),
  );
  let B = C.map((r) => r.slice());
  let D = new Array<number>(n).fill(1);
  const pc = new Array<number>(n).fill(0);
  const ps = new Array<number>(n).fill(0);
  let evals = 0;
  let bestX = mean.slice();
  let bestF = f(bestX);
  evals++;
  let gen = 0;
  while (evals + lambda <= o.maxEvals) {
    gen++;
    const ys: number[][] = [];
    const pts: { x: number[]; y: number[]; f: number }[] = [];
    for (let k = 0; k < lambda; k++) {
      const z = Array.from({ length: n }, () => gauss());
      const y = new Array<number>(n).fill(0);
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) y[i] += B[i][j] * D[j] * z[j];
      const x = mean.map((m, i) => clip(m + sigma * y[i], o.lo[i], o.hi[i]));
      const fx = f(x);
      evals++;
      if (fx < bestF) {
        bestF = fx;
        bestX = x.slice();
      }
      // y of the clipped point so that the update follows the evaluated point
      ys.push(x.map((v, i) => (v - mean[i]) / sigma));
      pts.push({ x, y: ys[k], f: fx });
    }
    pts.sort((a, b) => a.f - b.f);
    const old = mean;
    const yw = new Array<number>(n).fill(0);
    for (let k = 0; k < mu; k++)
      for (let i = 0; i < n; i++) yw[i] += w[k] * pts[k].y[i];
    mean = old.map((m, i) => clip(m + sigma * yw[i], o.lo[i], o.hi[i]));
    // C^(-1/2) yw
    const t = new Array<number>(n).fill(0);
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) t[j] += B[i][j] * yw[i];
    const invsqrt = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) invsqrt[i] += B[i][j] * (t[j] / D[j]);
    for (let i = 0; i < n; i++)
      ps[i] = (1 - cs) * ps[i] + Math.sqrt(cs * (2 - cs) * mueff) * invsqrt[i];
    const psn = Math.sqrt(ps.reduce((a, b) => a + b * b, 0));
    const hsig =
      psn / Math.sqrt(1 - (1 - cs) ** (2 * gen)) / chiN < 1.4 + 2 / (n + 1)
        ? 1
        : 0;
    for (let i = 0; i < n; i++)
      pc[i] =
        (1 - cc) * pc[i] + hsig * Math.sqrt(cc * (2 - cc) * mueff) * yw[i];
    const dh = (1 - hsig) * cc * (2 - cc);
    C = C.map((row, i) =>
      row.map((cij, j) => {
        let rank = 0;
        for (let k = 0; k < mu; k++) rank += w[k] * pts[k].y[i] * pts[k].y[j];
        return (1 - c1 - cmu + c1 * dh) * cij + c1 * pc[i] * pc[j] + cmu * rank;
      }),
    );
    sigma *= Math.exp((cs / damps) * (psn / chiN - 1));
    const e = eigenSym(C);
    D = e.values.map((v) => Math.sqrt(v));
    B = e.vectors;
    o.onGeneration?.(evals, bestF);
    if (sigma * Math.max(...D) < (o.xtol ?? 1e-3)) break;
  }
  return { x: bestX, cost: bestF, evals };
}
