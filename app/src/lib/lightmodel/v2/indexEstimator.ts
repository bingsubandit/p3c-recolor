/**
 * The refractive index of a filament inferred from its clear fit coupons (stage 3C, Dec 18). Written and unit-tested
 * on synthetic data only; no real data has been run through it (project/decisions.md).
 *
 * Why: no citable PETG index exists, so n is unknown within the band [PLA_INDEX, PETG_INDEX_BOUND]. The upper end is
 * the highest value found in any source (an uncited list row, 1.57) and is a BOUND here, not an estimate. The
 * non-absorbing plateau of a clear coupon (thickness chosen so that absorption is negligible) transmits
 *   T = (1 - R)^2 / (1 - R^2) = (1 - R) / (1 + R)
 * with R the cone-averaged Fresnel reflectance of one face (two faces, incoherent multiple reflections), so T is a
 * monotone function of n alone. The forward model is the adding-doubling oracle (`ad.ts`) on a non-absorbing slab with
 * the diffuser terminal, the arrival-side window factor and the view factor of the aperture, so the same geometry as the
 * kernel's reading; the inversion is standard weighted least squares in one parameter with its standard error from the
 * Jacobian (Gauss, the Fisher information 1 / sum (df/dn)^2 / sd^2), scaled by sqrt(chi^2 / dof) when that is above 1.
 *
 * Guard: only coupons of the FIT split enter. A reserved coupon throws. Nothing is scored here.
 *
 * Joint fit (Dec 18, lead): `estimateClear` replaces the plateau rule. n and the clear filament's absorption scale s
 * are estimated together from ALL clear fit coupons (every thickness) by two-parameter weighted least squares on the
 * full forward model (thickness, scattering floor, absorption, faces, window and return factors), so no rule about
 * which thicknesses count as a plateau is needed. The single-parameter `estimateIndex` stays as the special case of a
 * non-absorbing slab (its tests are unchanged) but the fit does not use it.
 */
import { PLA_INDEX } from '../../genericOptics';
import { adExitDistribution, adReturnExitDistribution, adValue } from './ad';
import {
  arrivalWindowFactor,
  fPointToWindow,
  returnWindowFactor,
  type DiffuserAperture,
} from './viewFactor';
import type { KernelInput } from './types';
import { CLEAR_MUS, DEFAULT_ATTENUATION_MM } from './transparent';

/** Upper end of the band for PETG: the highest value found in any source (uncited), used as a bound only. */
export const PETG_INDEX_BOUND = 1.57;
export const INDEX_BAND: [number, number] = [PLA_INDEX, PETG_INDEX_BOUND];

export interface PlateauCoupon {
  /** the coupon's split: only 'fit' is accepted */
  split: 'fit' | 'reserved';
  /** measured plateau transmittance of the backlit part, one channel, and its standard deviation */
  y: number;
  sd: number;
  /** the half angle of the camera cone, degrees (default 0) */
  psiDeg?: number;
  /** the diffuser's reflectance behind the coupon (default 0: nothing returns) */
  rd?: number;
  /** the window and mask of the rig; absent: no window factor (the diffuser is unbounded) */
  aperture?: DiffuserAperture;
}

/** A slab at the index n: thickness `depth`, extinction `mut`, albedo `alb`; the diffuser terminal at r = 0. */
function slabInput(
  n: number,
  psiDeg: number,
  depth: number,
  mut: number,
  alb: number,
  specular?: number,
): KernelInput {
  return {
    geometry: {
      mode: 'transmit',
      theta: 0,
      psi: psiDeg,
      depth,
      layer: 0.2,
      backing: {
        kind: 'diffuser',
        r: 0,
        ...(specular !== undefined ? { specular } : {}),
      },
    },
    stack: { mat: Int32Array.of(0), zend: Float64Array.of(0.2) },
    materials: {
      mut: Float64Array.of(mut),
      alb: Float64Array.of(alb),
      g: Float64Array.of(0),
    },
    ri: 0.5,
    photons: 1,
    seed: 1,
    lambertWeight: true,
    surface: { n },
  };
}

/** T = Phi T_s / (1 - r_d F Phi_R R_s) of one slab input in the coupon's rig. */
function rigTransmittance(
  inp: KernelInput,
  c: Pick<PlateauCoupon, 'rd' | 'aperture'>,
): number {
  const ad = adValue(inp);
  const { ts, rs } = ad.diffuser!;
  const reach = c.aperture
    ? arrivalWindowFactor(adExitDistribution(inp), c.aperture)
    : 1;
  const reachReturn =
    c.aperture && (c.rd ?? 0) > 0
      ? returnWindowFactor(adReturnExitDistribution(inp), c.aperture)
      : 1;
  const f = c.aperture ? fPointToWindow(c.aperture.window, c.aperture.gap) : 1;
  return (reach * ts) / (1 - (c.rd ?? 0) * f * reachReturn * rs);
}

/** The share of a specular round trip that lands on the diffuser again (the view factor at twice the gap). */
function specularOf(ap?: DiffuserAperture): number | undefined {
  return ap ? fPointToWindow(ap.window, 2 * ap.gap) : undefined;
}

/** The forward model of one coupon: the plateau transmittance at index n. */
export function plateauTransmittance(
  n: number,
  c: Pick<PlateauCoupon, 'psiDeg' | 'rd' | 'aperture'>,
): number {
  return rigTransmittance(
    slabInput(n, c.psiDeg ?? 0, 1, 1e-9, 0, specularOf(c.aperture)),
    c,
  );
}

export interface IndexEstimate {
  n: number;
  /** standard error of n: Fisher information, scaled by sqrt(chi2 / dof) when that exceeds 1 */
  se: number;
  chi2: number;
  dof: number;
  /** the minimum is at an end of the band: the band, not the data, limits n */
  atBound: boolean;
}

/** Weighted least squares for n over the band, from the coupons of the fit split. */
export function estimateIndex(
  coupons: PlateauCoupon[],
  band: [number, number] = INDEX_BAND,
): IndexEstimate {
  if (coupons.length === 0) throw new Error('estimateIndex: no coupons');
  if (coupons.some((c) => c.split !== 'fit'))
    throw new Error('estimateIndex: reserved coupons are never used to fit');
  const chi2 = (n: number) =>
    coupons.reduce((s, c) => {
      const r = (c.y - plateauTransmittance(n, c)) / c.sd;
      return s + r * r;
    }, 0);
  // bracket on a grid, then golden-section refinement (a one-parameter, smooth, near-monotone problem)
  const G = 16;
  const xs = Array.from(
    { length: G + 1 },
    (_, i) => band[0] + ((band[1] - band[0]) * i) / G,
  );
  const vs = xs.map(chi2);
  let k = 0;
  vs.forEach((v, i) => {
    if (v < vs[k]) k = i;
  });
  let a = xs[Math.max(0, k - 1)];
  let b = xs[Math.min(G, k + 1)];
  const phi = (Math.sqrt(5) - 1) / 2;
  let c1 = b - phi * (b - a);
  let c2 = a + phi * (b - a);
  let f1 = chi2(c1);
  let f2 = chi2(c2);
  for (let it = 0; it < 60; it++) {
    if (f1 < f2) {
      b = c2;
      c2 = c1;
      f2 = f1;
      c1 = b - phi * (b - a);
      f1 = chi2(c1);
    } else {
      a = c1;
      c1 = c2;
      f1 = f2;
      c2 = a + phi * (b - a);
      f2 = chi2(c2);
    }
  }
  let n = (a + b) / 2;
  const atBound = n - band[0] < 1e-6 || band[1] - n < 1e-6;
  // Jacobian by central differences (inside the band's width)
  const h = Math.min(1e-4, (band[1] - band[0]) / 4);
  let info = 0;
  for (const c of coupons) {
    const lo = Math.max(band[0] - 1e-3, n - h);
    const hi = n + h;
    const d =
      (plateauTransmittance(hi, c) - plateauTransmittance(lo, c)) / (hi - lo);
    info += (d / c.sd) ** 2;
  }
  const x2 = chi2(n);
  const dof = coupons.length - 1;
  const scale = dof > 0 ? Math.sqrt(Math.max(1, x2 / dof)) : 1;
  n = Math.min(band[1], Math.max(band[0], n));
  return { n, se: scale / Math.sqrt(info), chi2: x2, dof, atBound };
}

// ---------------------------------------------------------------------------------------------------------------
// Joint fit of n and the absorption scale from every clear fit coupon (stage 3C, Dec 18)

/** Band of the absorption scale s: mu_a = s / DEFAULT_ATTENUATION_MM (1/mm); s = 0 is a non-absorbing filament. */
export const ABSORPTION_BAND: [number, number] = [0, 4];

export interface ClearCoupon extends PlateauCoupon {
  /** the slab's thickness, mm */
  thicknessMm: number;
}

/** Full forward model of a clear coupon: faces at n, scattering floor CLEAR_MUS, absorption s / DEFAULT_ATTENUATION_MM. */
export function clearTransmittance(
  n: number,
  s: number,
  c: Pick<ClearCoupon, 'thicknessMm' | 'psiDeg' | 'rd' | 'aperture'>,
): number {
  const mua = s / DEFAULT_ATTENUATION_MM;
  const mut = mua + CLEAR_MUS;
  return rigTransmittance(
    slabInput(
      n,
      c.psiDeg ?? 0,
      c.thicknessMm,
      mut,
      CLEAR_MUS / mut,
      specularOf(c.aperture),
    ),
    c,
  );
}

/** Deterministic forward-model values, shared across fits (the oracle has no randomness). */
const modelCache = new Map<string, number>();

export interface ClearEstimate {
  n: number;
  /** absorption scale: mu_a = s / DEFAULT_ATTENUATION_MM */
  s: number;
  /** covariance of (n, s): (J' W J)^-1 scaled by chi2 / dof when that exceeds 1 */
  cov: [[number, number], [number, number]];
  seN: number;
  seS: number;
  /** correlation of the two estimates; near +-1 the pair is not separated by these coupons */
  corr: number;
  chi2: number;
  dof: number;
  /** a parameter ended at a band end: the band, not the data, limits it */
  atBound: { n: boolean; s: boolean };
  /** the information matrix is numerically singular: the two parameters are not jointly identified */
  singular: boolean;
}

/**
 * Two-parameter weighted least squares for (n, s) over the bands from the clear fit coupons of every thickness.
 * Projected Levenberg-Marquardt (a parameter at a band end whose gradient points outward is held), started from the best
 * point of a 9 x 9 grid; the Jacobian by central differences (one-sided at a band end); the covariance from the
 * Gauss-Newton information matrix. A reserved coupon throws.
 */
export function estimateClear(
  coupons: ClearCoupon[],
  bandN: [number, number] = INDEX_BAND,
  bandS: [number, number] = ABSORPTION_BAND,
): ClearEstimate {
  if (coupons.length === 0) throw new Error('estimateClear: no coupons');
  if (coupons.some((c) => c.split !== 'fit'))
    throw new Error('estimateClear: reserved coupons are never used to fit');
  const lo = [bandN[0], bandS[0]];
  const hi = [bandN[1], bandS[1]];
  const clamp = (p: number[]) =>
    p.map((v, i) => Math.min(hi[i], Math.max(lo[i], v)));
  if (modelCache.size > 100000) modelCache.clear();
  const cache = modelCache;
  const model = (p: number[], c: ClearCoupon) => {
    const key = `${p[0]}|${p[1]}|${c.thicknessMm}|${c.psiDeg ?? 0}|${c.rd ?? 0}|${c.aperture ? `${c.aperture.window},${c.aperture.gap}` : ''}`;
    let v = cache.get(key);
    if (v === undefined) {
      v = clearTransmittance(p[0], p[1], c);
      cache.set(key, v);
    }
    return v;
  };
  const resid = (p: number[]) => coupons.map((c) => (c.y - model(p, c)) / c.sd);
  const chi2Of = (p: number[]) => resid(p).reduce((a, r) => a + r * r, 0);
  // weighted Jacobian of the model, d (f / sd) / d p
  const H = [1e-4, 1e-4];
  const jac = (p: number[]) =>
    coupons.map((c) => {
      const row = [0, 0];
      for (let k = 0; k < 2; k++) {
        const a = [...p];
        const b = [...p];
        a[k] = Math.max(lo[k], p[k] - H[k]);
        b[k] = Math.min(hi[k], p[k] + H[k]);
        row[k] = (model(b, c) - model(a, c)) / (b[k] - a[k]) / c.sd;
      }
      return row;
    });
  // grid start
  const G = 8;
  let p = [lo[0], lo[1]];
  let best = Infinity;
  for (let i = 0; i <= G; i++)
    for (let j = 0; j <= G; j++) {
      const q = [
        lo[0] + ((hi[0] - lo[0]) * i) / G,
        lo[1] + ((hi[1] - lo[1]) * j) / G,
      ];
      const v = chi2Of(q);
      if (v < best) {
        best = v;
        p = q;
      }
    }
  let lambda = 1e-3;
  let cur = best;
  for (let it = 0; it < 200; it++) {
    const J = jac(p);
    const r = resid(p);
    const g = [0, 0];
    const A = [
      [0, 0],
      [0, 0],
    ];
    J.forEach((row, m) => {
      for (let a = 0; a < 2; a++) {
        g[a] += row[a] * r[m];
        for (let b = 0; b < 2; b++) A[a][b] += row[a] * row[b];
      }
    });
    // hold a parameter at a band end whose descent direction points outward
    const free = [0, 1].map(
      (k) => !((p[k] <= lo[k] && g[k] < 0) || (p[k] >= hi[k] && g[k] > 0)),
    );
    let accepted = false;
    for (let tries = 0; tries < 30 && !accepted; tries++) {
      const M = [
        [A[0][0] * (1 + lambda), A[0][1]],
        [A[1][0], A[1][1] * (1 + lambda)],
      ];
      let d = [0, 0];
      if (free[0] && free[1]) {
        const det = M[0][0] * M[1][1] - M[0][1] * M[1][0];
        if (det > 0)
          d = [
            (M[1][1] * g[0] - M[0][1] * g[1]) / det,
            (M[0][0] * g[1] - M[1][0] * g[0]) / det,
          ];
      } else if (free[0] && M[0][0] > 0) d = [g[0] / M[0][0], 0];
      else if (free[1] && M[1][1] > 0) d = [0, g[1] / M[1][1]];
      const q = clamp([p[0] + d[0], p[1] + d[1]]);
      const v = chi2Of(q);
      if (v < cur) {
        const step = Math.max(
          Math.abs(q[0] - p[0]) / (hi[0] - lo[0]),
          Math.abs(q[1] - p[1]) / (hi[1] - lo[1]),
        );
        const gain = cur - v;
        p = q;
        cur = v;
        lambda = Math.max(1e-9, lambda / 5);
        accepted = true;
        if (step < 1e-9 || gain < 1e-12 * (1 + cur)) it = 1e9;
      } else lambda *= 5;
    }
    if (!accepted) break;
  }
  // covariance at the minimum
  const J = jac(p);
  const I = [
    [0, 0],
    [0, 0],
  ];
  for (const row of J)
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++) I[a][b] += row[a] * row[b];
  const det = I[0][0] * I[1][1] - I[0][1] * I[1][0];
  const singular =
    !(det > 1e-12 * I[0][0] * I[1][1]) || !(I[0][0] > 0 && I[1][1] > 0);
  const dof = coupons.length - 2;
  const scale = dof > 0 ? Math.sqrt(Math.max(1, cur / dof)) : 1;
  const cov: [[number, number], [number, number]] = singular
    ? [
        [Infinity, 0],
        [0, Infinity],
      ]
    : [
        [(scale ** 2 * I[1][1]) / det, (-(scale ** 2) * I[0][1]) / det],
        [(-(scale ** 2) * I[1][0]) / det, (scale ** 2 * I[0][0]) / det],
      ];
  const e = 1e-6;
  return {
    n: p[0],
    s: p[1],
    cov,
    seN: Math.sqrt(cov[0][0]),
    seS: Math.sqrt(cov[1][1]),
    corr: singular ? NaN : cov[0][1] / Math.sqrt(cov[0][0] * cov[1][1]),
    chi2: cur,
    dof,
    atBound: {
      n:
        p[0] - lo[0] < e * (hi[0] - lo[0]) ||
        hi[0] - p[0] < e * (hi[0] - lo[0]),
      s:
        p[1] - lo[1] < e * (hi[1] - lo[1]) ||
        hi[1] - p[1] < e * (hi[1] - lo[1]),
    },
    singular,
  };
}
