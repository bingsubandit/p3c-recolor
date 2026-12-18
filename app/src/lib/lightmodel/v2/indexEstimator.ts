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
 */
import { PLA_INDEX } from '../../genericOptics';
import { adExitDistribution, adValue } from './ad';
import {
  arrivalWindowFactor,
  fPointToWindow,
  type DiffuserAperture,
} from './viewFactor';
import type { KernelInput } from './types';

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

/** A non-absorbing slab (a vanishing extinction, so only the faces act) at the index n. */
function plateauInput(n: number, psiDeg: number): KernelInput {
  return {
    geometry: {
      mode: 'transmit',
      theta: 0,
      psi: psiDeg,
      depth: 1,
      layer: 0.2,
      backing: { kind: 'diffuser', r: 0 },
    },
    stack: { mat: Int32Array.of(0), zend: Float64Array.of(0.2) },
    materials: {
      mut: Float64Array.of(1e-9),
      alb: Float64Array.of(0),
      g: Float64Array.of(0),
    },
    ri: 0.5,
    photons: 1,
    seed: 1,
    lambertWeight: true,
    surface: { n },
  };
}

/** The forward model of one coupon: the plateau transmittance at index n. */
export function plateauTransmittance(
  n: number,
  c: Pick<PlateauCoupon, 'psiDeg' | 'rd' | 'aperture'>,
): number {
  const inp = plateauInput(n, c.psiDeg ?? 0);
  const ad = adValue(inp);
  const { ts, rs } = ad.diffuser!;
  const reach = c.aperture
    ? arrivalWindowFactor(adExitDistribution(inp), c.aperture)
    : 1;
  const f = c.aperture ? fPointToWindow(c.aperture.window, c.aperture.gap) : 1;
  return (reach * ts) / (1 - (c.rd ?? 0) * f * rs);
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
