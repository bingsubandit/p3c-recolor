// Variable projection (Golub and Pereyra 1973, Kaufman 1975) for one photo of the joint likelihood. Given the kernel's
// predictions R of the photo's windows (and their derivatives w.r.t. the optics), the photo's nuisances are linear:
//
//   y_ic = sum_b nu_cb phi_ib [R_ic if column b is a field term] + e_ic
//
// with columns for the light-field terms (multiplying the predicted reflectance), the black / flare offset and the
// sheen of each surface class (additive). Each channel c has its own coefficients. The problem is the ridge-regularised
// weighted least squares (weights sqrt(w_i) / sigma_ic, a Gaussian prior on every column that is its ridge row):
//
//   minimise |A nu - y|^2 + sum_b lambda_b nu_b^2    ->    nu* = G A'y,  G = (A'A + Lambda)^-1.
//
// The projected residual is r(theta) = y_a - A_a nu*(theta) (the augmented system, ridge rows included) and its
// Jacobian is the exact Golub-Pereyra one, with the term Kaufman drops:
//
//   dr/dtheta_k = -[ P D_k + A_a G (dA/dtheta_k)' r ] = -D_a,k + A_a G (A'D_k - v_k),
//   D_k = (dA/dtheta_k) nu*,   v_k = (dA/dtheta_k)' r,
//
// where only the field columns of A depend on theta (through R). No kernel run is needed. Pure numerics, no model.
import { invertSPD, symEig } from './lm';

export type ColumnKind = 'field' | 'black' | 'sheen';

export interface PhotoBasis {
  /** Number of windows of the photo and of columns. */
  nw: number;
  p: number;
  kind: ColumnKind[];
  /** Basis values, row-major nw x p. */
  phi: Float64Array;
  /** Ridge sd of every column, in units of the photo-channel scale. */
  sd: number[];
}

export interface VpIn {
  basis: PhotoBasis;
  /** Scale of the photo per channel (raw units of a white reading): ridge sds are relative to it. */
  scale: [number, number, number];
  /** Effective predicted reflectance, 3 per window (3k + c). */
  R: Float64Array;
  /** Measured raw values and their total sd, 3 per window. */
  y: Float64Array;
  sigma: Float64Array;
  /** IRLS weight of every window. */
  w: Float64Array;
  /** d R / d theta, (3 nw) x n row-major; needed for the Jacobian. */
  dR?: Float64Array;
  n: number;
}

export interface VpOut {
  /** Coefficients nu*, channel-major (c p + b). */
  nu: Float64Array;
  /** Residual (y - A nu) / sigma per window and channel (unweighted), 3 per window. */
  res: Float64Array;
  /** Leverage of every data row (diagonal of the hat matrix of the augmented system). */
  lev: Float64Array;
  /** Field factor sum_b nu_b phi_ib over the field columns (R multiplies it) and the additive part. */
  field: Float64Array;
  add: Float64Array;
  /** Weighted projected residual of the data rows: sqrt(w) res. */
  rw: Float64Array;
  /** Diagonal of the posterior covariance G of the coefficients (unit noise), channel-major (c p + b). */
  gdiag: Float64Array;
  /** Ridge residuals -sqrt(lambda_b) nu_b, channel-major (c p + b). */
  rRidge: Float64Array;
  /** Jacobians: data rows ((3 k + c) x n) and ridge rows ((c p + b) x n). */
  Jdata?: Float64Array;
  Jridge?: Float64Array;
  /** Eigenvalues of the unregularised weighted Gram matrix (smallest first), channel 1, and of its field and black columns only. */
  eigAll?: number[];
  eigNoSheen?: number[];
}

const lambdaOf = (sd: number, scale: number): number => 1 / (sd * scale) ** 2;

/** Solve one photo (all three channels). */
export function vpSolve(inp: VpIn, wantJ: boolean, diagnose = false): VpOut {
  const { basis: B, n } = inp;
  const { nw, p, kind, phi } = B;
  const nu = new Float64Array(3 * p);
  const res = new Float64Array(3 * nw);
  const lev = new Float64Array(3 * nw);
  const field = new Float64Array(3 * nw);
  const add = new Float64Array(3 * nw);
  const rw = new Float64Array(3 * nw);
  const rRidge = new Float64Array(3 * p);
  const gdiag = new Float64Array(3 * p);
  const Jdata = wantJ ? new Float64Array(3 * nw * n) : undefined;
  const Jridge = wantJ ? new Float64Array(3 * p * n) : undefined;
  let eigAll: number[] | undefined;
  let eigNoSheen: number[] | undefined;
  const A = new Float64Array(nw * p);
  const yt = new Float64Array(nw);
  const lam = new Float64Array(p);
  for (let c = 0; c < 3; c++) {
    for (let b = 0; b < p; b++) lam[b] = lambdaOf(B.sd[b], inp.scale[c]);
    for (let k = 0; k < nw; k++) {
      const s = Math.sqrt(inp.w[k]) / inp.sigma[3 * k + c];
      yt[k] = s * inp.y[3 * k + c];
      for (let b = 0; b < p; b++)
        A[k * p + b] =
          s * phi[k * p + b] * (kind[b] === 'field' ? inp.R[3 * k + c] : 1);
    }
    // M = A'A + Lambda
    const M = new Float64Array(p * p);
    for (let k = 0; k < nw; k++)
      for (let a = 0; a < p; a++) {
        const va = A[k * p + a];
        if (va === 0) continue;
        for (let b = 0; b < p; b++) M[a * p + b] += va * A[k * p + b];
      }
    if (diagnose && c === 1) {
      eigAll = Array.from(symEig(Float64Array.from(M), p).values).sort(
        (x, z) => x - z,
      );
      const keep = kind
        .map((q, i) => (q === 'sheen' ? -1 : i))
        .filter((i) => i >= 0);
      const m2 = new Float64Array(keep.length ** 2);
      keep.forEach((a, ia) =>
        keep.forEach((b, ib) => (m2[ia * keep.length + ib] = M[a * p + b])),
      );
      eigNoSheen = Array.from(symEig(m2, keep.length).values).sort(
        (x, z) => x - z,
      );
    }
    for (let b = 0; b < p; b++) M[b * p + b] += lam[b] + 1e-12;
    const G = invertSPD(M, p);
    for (let b = 0; b < p; b++) gdiag[c * p + b] = G[b * p + b];
    const Aty = new Float64Array(p);
    for (let k = 0; k < nw; k++)
      for (let b = 0; b < p; b++) Aty[b] += A[k * p + b] * yt[k];
    const nuc = new Float64Array(p);
    for (let a = 0; a < p; a++)
      for (let b = 0; b < p; b++) nuc[a] += G[a * p + b] * Aty[b];
    for (let b = 0; b < p; b++) {
      nu[c * p + b] = nuc[b];
      rRidge[c * p + b] = -Math.sqrt(lam[b]) * nuc[b];
    }
    // residuals, leverage, field and additive parts
    const rt = new Float64Array(nw);
    for (let k = 0; k < nw; k++) {
      let pred = 0,
        f = 0,
        ad = 0;
      for (let b = 0; b < p; b++) {
        const v = nuc[b] * phi[k * p + b];
        if (kind[b] === 'field') f += v;
        else ad += v;
        pred += nuc[b] * A[k * p + b];
      }
      rt[k] = yt[k] - pred;
      const s = Math.sqrt(inp.w[k]) / inp.sigma[3 * k + c];
      res[3 * k + c] = rt[k] / Math.sqrt(inp.w[k] || 1e-12);
      rw[3 * k + c] = rt[k];
      field[3 * k + c] = f;
      add[3 * k + c] = ad;
      // leverage a_k G a_k'
      let h = 0;
      for (let a = 0; a < p; a++) {
        const va = A[k * p + a];
        if (va === 0) continue;
        let t = 0;
        for (let b = 0; b < p; b++) t += G[a * p + b] * A[k * p + b];
        h += va * t;
      }
      lev[3 * k + c] = h;
      void s;
    }
    if (!wantJ || !inp.dR) continue;
    // D~ (nw x n), AtD (p x n), v (p x n)
    const dR = inp.dR;
    const T = new Float64Array(p * n);
    const Dt = new Float64Array(nw * n);
    for (let k = 0; k < nw; k++) {
      const s = Math.sqrt(inp.w[k]) / inp.sigma[3 * k + c];
      let f = 0;
      for (let b = 0; b < p; b++)
        if (kind[b] === 'field') f += nuc[b] * phi[k * p + b];
      const row = (3 * k + c) * n;
      for (let j = 0; j < n; j++) {
        const g = dR[row + j];
        if (g === 0) continue;
        const d = s * f * g;
        Dt[k * n + j] = d;
        for (let b = 0; b < p; b++) {
          const ab = A[k * p + b];
          // (A'D)_bj
          if (ab !== 0) T[b * n + j] += ab * d;
          // minus v_bj = (s phi_kb g) r~_k  for field columns
          if (kind[b] === 'field')
            T[b * n + j] -= s * phi[k * p + b] * g * rt[k];
        }
      }
    }
    // Z = G T
    const Z = new Float64Array(p * n);
    for (let a = 0; a < p; a++)
      for (let b = 0; b < p; b++) {
        const g = G[a * p + b];
        if (g === 0) continue;
        for (let j = 0; j < n; j++) Z[a * n + j] += g * T[b * n + j];
      }
    for (let k = 0; k < nw; k++) {
      const row = (3 * k + c) * n;
      for (let j = 0; j < n; j++) {
        let v = -Dt[k * n + j];
        for (let b = 0; b < p; b++) v += A[k * p + b] * Z[b * n + j];
        Jdata![row + j] = v;
      }
    }
    for (let b = 0; b < p; b++) {
      const sl = Math.sqrt(lam[b]);
      for (let j = 0; j < n; j++)
        Jridge![(c * p + b) * n + j] = sl * Z[b * n + j];
    }
  }
  return {
    nu,
    res,
    lev,
    field,
    add,
    rw,
    rRidge,
    gdiag,
    ...(Jdata ? { Jdata, Jridge } : {}),
    ...(eigAll ? { eigAll, eigNoSheen } : {}),
  };
}
