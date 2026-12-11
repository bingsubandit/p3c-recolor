// The photometric nuisance model of one photo in the joint likelihood (standard photometric calibration of a camera
// looking at a known scene). A window's raw reading is
//
//   y_ic = scale_c G_c [ F_i (R_ic + s_g(i)) + e ] + noise,
//
// R the predicted reflectance of the optics and every nuisance below a physical effect with a stated range:
//
//  - F_i, the light field: ONE grey shape per photo, shared by the three channels. A lamp's falloff, the cosine of the
//    incidence angle and the camera's vignetting do not depend on the wavelength of the filament, so one polynomial in
//    the position u along the piece (1, u, u^2) and the window height z (z, u z) serves all channels. Its constant is
//    pinned to 1 (the first group; further field groups, the surfaces with their own scale such as roofs, carry a
//    free constant). A per-channel field is what hid the model error of the first v2 refit (the red field stayed
//    flat while the blue one varied 2.8x along a row, which no lamp does).
//  - G_c, the white balance: a single gain per channel and photo (scale_c is the W reading over WHITE_LEVEL, so G is
//    near 1). It is pinned by the K and W references of the same photo. It is the only per-channel freedom of the
//    photo: the colour of the light and the camera's channel sensitivities multiply the whole reading.
//  - e >= 0, the flare: the veiling glare of the lens (light scattered inside the camera, an additive, achromatic
//    haze in the scene's own colour units, so it sits inside the gain). A phone lens scatters about 0.5 to 3 % of
//    the mean scene luminance (ISO 18844 veiling-glare index); the mean scene of these photos (white and black
//    parts, paper) is about 0.3 to 0.5 of white, so e is about 0.002 to 0.015 in reflectance units (white = 0.85).
//    Prior: half-normal on e with sd FLARE_SD = 0.01. e = FLARE_SD softplus(eta) keeps it positive; the sign is a
//    constraint, because a negative offset (the old fit found -5 to -7 % of white in red and green) is not physical
//    and is what absorbed the model error.
//  - s_g >= 0, the sheen: a grey specular glint, in reflectance units, so the light field multiplies it. Fresnel
//    reflection of PLA (n about 1.46 to 1.5) is ((n - 1)/(n + 1))^2 = 3.5 to 4 % at normal incidence. The kernel has
//    NO external surface reflection (photons start inside the face; only the internal reflectance ri acts: stage 0 of
//    project/research/v2-fair-test/stage0/, kernel_black_surface.json: K albedo 0 predicts 0), so this sheen is the
//    only place a surface term can enter here, at most the Fresnel value of the part of the environment (lamp, window)
//    that is mirrored into the lens, mostly far below it. Prior: half-normal with
//    sd SHEEN_SD = 0.02 (half of the Fresnel value). Faces seen flat-on (the camera along the normal sees only itself,
//    a dark room) reflect no environment: the sheen is only estimated for roof (slanted) groups by default.
//
// Every photo's nuisances are estimated with the optics held fixed (Levenberg-Marquardt on the small problem), and the
// optics see the projected residual: variable projection with the Gauss-Newton Jacobian
//   dr/dtheta = (I - Jn (Jn'Jn)^-1 Jn') Jtheta,
// Jn the Jacobian of the photo's residuals (data and prior rows) in its nuisances. With all terms physical and few,
// model error stays visible in the residuals of the optics instead of being absorbed.
import { invertSPD, symEig } from './lm';
import type { VpOut } from './vp';

export const FLARE_SD = 0.01;
export const SHEEN_SD = 0.02;
const SD_SHAPE = 0.6;
const SD_CONST = 10;
const SD_GAIN = 10;

/** Dimensionless nuisance of one photo (field coefficient list, sheen groups). */
export interface PhotometricBasis {
  nw: number;
  /** Field columns: value of column b at window k is phi[k nb + b] (zero outside the term's group). */
  nb: number;
  phi: Float64Array;
  /** Fixed value (the constant of the first group) or free with its prior mean and sd. */
  fixed: (number | null)[];
  mean: number[];
  sd: number[];
  names: string[];
  /** Sheen index of every window, -1 for none; the names of the sheen terms. */
  sheenOf: number[];
  sheenNames: string[];
}

export interface PhotometricIn {
  basis: PhotometricBasis;
  scale: [number, number, number];
  R: Float64Array;
  y: Float64Array;
  sigma: Float64Array;
  w: Float64Array;
  dR?: Float64Array;
  n: number;
}

export interface PhotometricOut extends VpOut {
  /** Names of the nuisance parameters, in the order of `nuVals`. */
  nuNames: string[];
  nuVals: number[];
}

const softplus = (x: number) =>
  x > 30 ? x : x < -30 ? Math.exp(x) : Math.log1p(Math.exp(x));
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

export function photometricSolve(
  inp: PhotometricIn,
  wantJ: boolean,
  diagnose = false,
): PhotometricOut {
  const { basis: B, n, scale } = inp;
  const { nw, nb } = B;
  const free = B.fixed
    .map((f, b) => (f === null ? b : -1))
    .filter((b) => b >= 0);
  const nA = free.length;
  const nS = B.sheenNames.length;
  // parameter vector: free field coefficients, three gains, the flare eta, the sheen zetas
  const iG = nA,
    iE = nA + 3,
    iS = nA + 4,
    p = nA + 4 + nS;
  const x = new Float64Array(p);
  free.forEach((b, i) => (x[i] = B.mean[b]));
  // gain start: least squares of y on scale R at F = 1
  for (let c = 0; c < 3; c++) {
    let sy = 0,
      sr = 0;
    for (let k = 0; k < nw; k++) {
      const wt = inp.w[k] / inp.sigma[3 * k + c] ** 2;
      sy += wt * inp.y[3 * k + c] * inp.R[3 * k + c];
      sr += wt * inp.R[3 * k + c] ** 2;
    }
    x[iG + c] = sr > 0 && sy > 0 ? sy / sr / scale[c] : 1;
  }
  x[iE] = -3;
  for (let j = 0; j < nS; j++) x[iS + j] = -3;
  const nData = 3 * nw;
  const nR = p; // one prior row per nuisance parameter
  const rows = nData + nR;
  const sq = Float64Array.from(inp.w, (v) => Math.sqrt(v));
  const freePos = new Map<number, number>(free.map((b, i) => [b, i]));
  const F = new Float64Array(nw);
  const r = new Float64Array(rows);
  const Jn = new Float64Array(rows * p);
  const evalAt = (xv: Float64Array, wantJac: boolean) => {
    const e = FLARE_SD * softplus(xv[iE]);
    const de = FLARE_SD * sigmoid(xv[iE]);
    if (wantJac) Jn.fill(0);
    for (let k = 0; k < nw; k++) {
      let f = 0;
      for (let b = 0; b < nb; b++) {
        const v = B.phi[k * nb + b];
        if (v === 0) continue;
        const fb = B.fixed[b];
        f += v * (fb !== null ? fb : xv[freePos.get(b)!]);
      }
      F[k] = f;
      const sj = B.sheenOf[k];
      const s = sj >= 0 ? SHEEN_SD * softplus(xv[iS + sj]) : 0;
      const ds = sj >= 0 ? SHEEN_SD * sigmoid(xv[iS + sj]) : 0;
      for (let c = 0; c < 3; c++) {
        const wt = sq[k] / inp.sigma[3 * k + c];
        const R = inp.R[3 * k + c];
        const Gc = xv[iG + c];
        const inner = f * (R + s) + e;
        const m = scale[c] * Gc * inner;
        const row = 3 * k + c;
        r[row] = wt * (inp.y[3 * k + c] - m);
        if (!wantJac) continue;
        const o = row * p;
        for (let b = 0; b < nb; b++) {
          const v = B.phi[k * nb + b];
          const q = freePos.get(b);
          if (v === 0 || q === undefined) continue;
          Jn[o + q] = -wt * scale[c] * Gc * v * (R + s);
        }
        Jn[o + iG + c] = -wt * scale[c] * inner;
        Jn[o + iE] = -wt * scale[c] * Gc * de;
        if (sj >= 0) Jn[o + iS + sj] = -wt * scale[c] * Gc * f * ds;
      }
    }
    // prior rows: (a - mean)/sd, (G - 1)/sd, softplus(eta), softplus(zeta) (half-normal priors on e and s)
    let q = nData;
    free.forEach((b, i) => {
      r[q] = (xv[i] - B.mean[b]) / B.sd[b];
      if (wantJac) Jn[q * p + i] = 1 / B.sd[b];
      q++;
    });
    for (let c = 0; c < 3; c++, q++) {
      r[q] = (xv[iG + c] - 1) / SD_GAIN;
      if (wantJac) Jn[q * p + iG + c] = 1 / SD_GAIN;
    }
    r[q] = softplus(xv[iE]);
    if (wantJac) Jn[q * p + iE] = sigmoid(xv[iE]);
    q++;
    for (let j = 0; j < nS; j++, q++) {
      r[q] = softplus(xv[iS + j]);
      if (wantJac) Jn[q * p + iS + j] = sigmoid(xv[iS + j]);
    }
  };
  const cost = () => {
    let s = 0;
    for (let i = 0; i < rows; i++) s += r[i] * r[i];
    return s;
  };
  // Levenberg-Marquardt on the nuisances
  evalAt(x, true);
  let c0 = cost();
  let lambda = 1e-3;
  for (let it = 0; it < 60; it++) {
    const H = new Float64Array(p * p);
    const g = new Float64Array(p);
    for (let i = 0; i < rows; i++)
      for (let a = 0; a < p; a++) {
        const va = Jn[i * p + a];
        if (va === 0) continue;
        g[a] += va * r[i];
        for (let b = 0; b < p; b++) H[a * p + b] += va * Jn[i * p + b];
      }
    let accepted = false;
    for (let tries = 0; tries < 12 && !accepted; tries++) {
      const Hd = Float64Array.from(H);
      for (let a = 0; a < p; a++)
        Hd[a * p + a] += lambda * (H[a * p + a] + 1e-9) + 1e-12;
      const Hi = invertSPD(Hd, p);
      const xn = Float64Array.from(x);
      for (let a = 0; a < p; a++) {
        let d = 0;
        for (let b = 0; b < p; b++) d += Hi[a * p + b] * g[b];
        xn[a] -= d;
      }
      for (const j of [iE, ...Array.from({ length: nS }, (_, q) => iS + q)])
        xn[j] = Math.min(30, Math.max(-30, xn[j]));
      evalAt(xn, false);
      const cn = cost();
      if (cn <= c0) {
        const rel = (c0 - cn) / Math.max(c0, 1e-30);
        x.set(xn);
        c0 = cn;
        lambda = Math.max(lambda / 5, 1e-12);
        accepted = true;
        evalAt(x, true);
        if (rel < 1e-13) it = 1e9;
      } else lambda *= 8;
    }
    if (!accepted) break;
  }
  evalAt(x, true);
  // Gauss-Newton Gram at the optimum, and the projected Jacobian
  const H = new Float64Array(p * p);
  for (let i = 0; i < rows; i++)
    for (let a = 0; a < p; a++) {
      const va = Jn[i * p + a];
      if (va === 0) continue;
      for (let b = 0; b < p; b++) H[a * p + b] += va * Jn[i * p + b];
    }
  const Hr = Float64Array.from(H);
  for (let a = 0; a < p; a++) Hr[a * p + a] += 1e-12;
  const G = invertSPD(Hr, p);
  const e = FLARE_SD * softplus(x[iE]);
  const res = new Float64Array(3 * nw);
  const lev = new Float64Array(3 * nw);
  const field = new Float64Array(3 * nw);
  const add = new Float64Array(3 * nw);
  const rw = new Float64Array(3 * nw);
  for (let k = 0; k < nw; k++) {
    const sj = B.sheenOf[k];
    const s = sj >= 0 ? SHEEN_SD * softplus(x[iS + sj]) : 0;
    for (let c = 0; c < 3; c++) {
      const row = 3 * k + c;
      rw[row] = r[row];
      res[row] = r[row] / (sq[k] || 1e-6);
      field[row] = scale[c] * x[iG + c] * F[k];
      add[row] = scale[c] * x[iG + c] * (F[k] * s + e);
      let h = 0;
      for (let a = 0; a < p; a++) {
        const va = Jn[row * p + a];
        if (va === 0) continue;
        let t = 0;
        for (let b = 0; b < p; b++) t += G[a * p + b] * Jn[row * p + b];
        h += va * t;
      }
      lev[row] = h;
    }
  }
  const rRidge = new Float64Array(nR);
  for (let i = 0; i < nR; i++) rRidge[i] = r[nData + i];
  let Jdata: Float64Array | undefined;
  let Jridge: Float64Array | undefined;
  if (wantJ && inp.dR) {
    // Jtheta (data rows): d r / d theta at fixed nuisances = -wt scale_c G_c F_k dR/dtheta
    const Jt = new Float64Array(nData * n);
    for (let k = 0; k < nw; k++)
      for (let c = 0; c < 3; c++) {
        const row = 3 * k + c;
        const f = (sq[k] / inp.sigma[row]) * scale[c] * x[iG + c] * F[k];
        for (let j = 0; j < n; j++) Jt[row * n + j] = -f * inp.dR[row * n + j];
      }
    // T = Jn' Jtheta (data rows only), Z = G T
    const T = new Float64Array(p * n);
    for (let i = 0; i < nData; i++)
      for (let a = 0; a < p; a++) {
        const va = Jn[i * p + a];
        if (va === 0) continue;
        for (let j = 0; j < n; j++) T[a * n + j] += va * Jt[i * n + j];
      }
    const Z = new Float64Array(p * n);
    for (let a = 0; a < p; a++)
      for (let b = 0; b < p; b++) {
        const gv = G[a * p + b];
        if (gv === 0) continue;
        for (let j = 0; j < n; j++) Z[a * n + j] += gv * T[b * n + j];
      }
    Jdata = new Float64Array(nData * n);
    for (let i = 0; i < nData; i++)
      for (let j = 0; j < n; j++) {
        let v = Jt[i * n + j];
        for (let a = 0; a < p; a++) v -= Jn[i * p + a] * Z[a * n + j];
        Jdata[i * n + j] = v;
      }
    Jridge = new Float64Array(nR * n);
    for (let i = 0; i < nR; i++)
      for (let j = 0; j < n; j++) {
        let v = 0;
        for (let a = 0; a < p; a++) v -= Jn[(nData + i) * p + a] * Z[a * n + j];
        Jridge[i * n + j] = v;
      }
  }
  let eigAll: number[] | undefined;
  let eigNoSheen: number[] | undefined;
  if (diagnose) {
    // unregularised Gram of the data rows (identifiability), with and without the sheen columns
    const gram = (cols: number[]) => {
      const m = new Float64Array(cols.length ** 2);
      for (let i = 0; i < nData; i++)
        cols.forEach((a, ia) => {
          const va = Jn[i * p + a];
          if (va !== 0)
            cols.forEach(
              (b, ib) => (m[ia * cols.length + ib] += va * Jn[i * p + b]),
            );
        });
      return Array.from(symEig(m, cols.length).values).sort((u, v) => u - v);
    };
    const all = Array.from({ length: p }, (_, i) => i);
    eigAll = gram(all);
    eigNoSheen = gram(all.filter((i) => i < iS));
  }
  const nuNames = [
    ...free.map((b) => B.names[b]),
    'gain.r',
    'gain.g',
    'gain.b',
    'flare',
    ...B.sheenNames,
  ];
  const nuVals = [
    ...free.map((_, i) => x[i]),
    scale[0] * x[iG],
    scale[1] * x[iG + 1],
    scale[2] * x[iG + 2],
    e,
    ...B.sheenNames.map((_, j) => SHEEN_SD * softplus(x[iS + j])),
  ];
  return {
    nu: Float64Array.from(nuVals),
    res,
    lev,
    field,
    add,
    rw,
    rRidge,
    ...(Jdata ? { Jdata, Jridge } : {}),
    ...(eigAll ? { eigAll, eigNoSheen } : {}),
    nuNames,
    nuVals,
  };
}

export const PHOTOMETRIC_SD = { shape: SD_SHAPE, constant: SD_CONST };
