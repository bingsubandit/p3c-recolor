// Penalised B-splines in the mixed-model form of Eilers and Marx (1996), Currie and Durban (2002): a spline
// s(u) = B(u) a with a second-order difference penalty |D a|^2 / sigma^2 is the same model as a fixed straight line plus
// iid random effects, s(u) = beta0 + beta1 u + B(u) Z b, b ~ N(0, sigma^2 I), with Z = D'(D D')^-1. The random effects
// are plain ridge columns, so they enter the variable projection (vp.ts) like any other column and their sd (the
// smoothing parameter) is estimated by EM / REML like a variance component.

/** Cubic B-spline basis on `nseg` uniform segments over [lo, hi]: nseg + 3 values at u (clamped to the range). */
export function bsplineBasis(
  u: number,
  nseg: number,
  lo = -1.05,
  hi = 1.05,
): Float64Array {
  const deg = 3;
  const K = nseg + deg;
  const h = (hi - lo) / nseg;
  const x = Math.min(hi - 1e-9, Math.max(lo + 1e-9, u));
  const t = (i: number) => lo + (i - deg) * h; // knots t_0 .. t_{nseg + 2 deg}
  const out = new Float64Array(K);
  // Cox-de Boor on uniform knots
  const seg = Math.min(nseg - 1, Math.floor((x - lo) / h)) + deg;
  const N = new Float64Array(deg + 1);
  N[0] = 1;
  const left = new Float64Array(deg + 1);
  const right = new Float64Array(deg + 1);
  for (let j = 1; j <= deg; j++) {
    left[j] = x - t(seg + 1 - j);
    right[j] = t(seg + j) - x;
    let saved = 0;
    for (let r = 0; r < j; r++) {
      const tmp = N[r] / (right[r + 1] + left[j - r]);
      N[r] = saved + right[r + 1] * tmp;
      saved = left[j - r] * tmp;
    }
    N[j] = saved;
  }
  for (let r = 0; r <= deg; r++) out[seg - deg + r] = N[r];
  return out;
}

/** Z = D'(D D')^-1 (K x (K - 2)) for the second-order difference matrix D of K coefficients. */
export function randomEffectMap(K: number): Float64Array {
  const m = K - 2;
  const D = new Float64Array(m * K);
  for (let i = 0; i < m; i++) {
    D[i * K + i] = 1;
    D[i * K + i + 1] = -2;
    D[i * K + i + 2] = 1;
  }
  // DD' is pentadiagonal SPD; solve DD' W = D (m x K) by dense Cholesky-free Gauss elimination
  const A = new Float64Array(m * m);
  for (let i = 0; i < m; i++)
    for (let j = 0; j < m; j++) {
      let s = 0;
      for (let k = 0; k < K; k++) s += D[i * K + k] * D[j * K + k];
      A[i * m + j] = s;
    }
  const W = Float64Array.from(D); // m x K, becomes (DD')^-1 D
  for (let c = 0; c < m; c++) {
    let piv = c;
    for (let r = c + 1; r < m; r++)
      if (Math.abs(A[r * m + c]) > Math.abs(A[piv * m + c])) piv = r;
    if (piv !== c) {
      for (let k = 0; k < m; k++) {
        const t = A[c * m + k];
        A[c * m + k] = A[piv * m + k];
        A[piv * m + k] = t;
      }
      for (let k = 0; k < K; k++) {
        const t = W[c * K + k];
        W[c * K + k] = W[piv * K + k];
        W[piv * K + k] = t;
      }
    }
    const d = A[c * m + c];
    for (let r = 0; r < m; r++) {
      if (r === c) continue;
      const f = A[r * m + c] / d;
      if (f === 0) continue;
      for (let k = 0; k < m; k++) A[r * m + k] -= f * A[c * m + k];
      for (let k = 0; k < K; k++) W[r * K + k] -= f * W[c * K + k];
    }
    for (let k = 0; k < m; k++) A[c * m + k] /= d;
    for (let k = 0; k < K; k++) W[c * K + k] /= d;
  }
  // Z = D' W' ... Z (K x m) = D' (DD')^-1: Z[k][i] = W[i][k]
  const Z = new Float64Array(K * m);
  for (let k = 0; k < K; k++)
    for (let i = 0; i < m; i++) Z[k * m + i] = W[i * K + k];
  return Z;
}

/** The nseg + 1 random-effect regressors B(u) Z at u. */
export function splineRandomColumns(
  u: number,
  nseg: number,
  Z: Float64Array,
): Float64Array {
  const B = bsplineBasis(u, nseg);
  const K = B.length;
  const m = K - 2;
  const out = new Float64Array(m);
  for (let k = 0; k < K; k++) {
    const b = B[k];
    if (b === 0) continue;
    for (let i = 0; i < m; i++) out[i] += b * Z[k * m + i];
  }
  return out;
}
