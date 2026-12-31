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
