/**
 * Analytic and numerical references for the verification suite: Beer-Lambert, first-order scattering,
 * the Chandrasekhar H-function, and the cone average that maps a reflectance function of the polar
 * cosine onto what the kernels report.
 */
import { COSC } from '../mc';
import { gaussLegendre } from './ad';

const SIN2 = 1 - COSC * COSC;

/**
 * Cone average of f(mu) as the reciprocal kernel defines it: directions within the camera cone (half
 * angle 19.47 deg about an axis tilted psi from the normal), with solid-angle density proportional to the
 * cosine from the axis, each weighted by cos(normal) / cos(axis). That is the projected-solid-angle
 * average of f over the cone. Deterministic midpoint quadrature in (sin^2 theta, phi).
 */
export function coneAverage(f: (mu: number) => number, psiDeg = 0): number {
  const ps = (psiDeg * Math.PI) / 180;
  const cps = Math.cos(ps);
  const sps = Math.sin(ps);
  const ns = 240;
  const nphi = 360;
  let num = 0;
  let den = 0;
  for (let a = 0; a < ns; a++) {
    const s2 = (SIN2 * (a + 0.5)) / ns;
    const c0 = Math.sqrt(1 - s2);
    const r0 = Math.sqrt(s2);
    for (let b = 0; b < nphi; b++) {
      const ph = (2 * Math.PI * (b + 0.5)) / nphi;
      const mu = c0 * cps - r0 * Math.cos(ph) * sps;
      if (mu <= 1e-6) continue;
      const wgt = mu / c0;
      num += wgt * f(mu);
      den += wgt;
    }
  }
  return num / den;
}

/** Beer-Lambert transmission of a purely absorbing slab at polar cosine mu. */
export const beer = (tau: number, mu: number) => Math.exp(-tau / mu);

/**
 * Reflectance of a purely absorbing slab over a mirror with constant internal reflectance ri (specular, so
 * mu is conserved): a round trip transmits exp(-2 tau / mu); at the top the photon leaves with 1 - ri
 * or is reflected back for another round trip.
 */
export function absorberOverMirror(
  tau: number,
  mu: number,
  ri: number,
  r = 1,
): number {
  const t = r * Math.exp(-(2 * tau) / mu);
  return ((1 - ri) * t) / (1 - ri * t);
}

/** Medium-free slab over a Lambert backing of reflectance r: the Fresnel/Ri-only series. */
export function emptyOverLambert(ri: number, r: number): number {
  return (r * (1 - ri)) / (1 - ri * r);
}

/**
 * First-order (single scattering) reflected fraction of a collimated beam at cosine mu0 into the whole
 * upper hemisphere, isotropic phase function, slab of optical thickness tau, no refraction, ri = 0:
 *   (omega / 2) * int_0^1 mu / (mu + mu0) * (1 - exp(-tau (1/mu0 + 1/mu))) dmu.
 */
const Q96 = gaussLegendre(96, 0, 1);
export function singleScatterReflect(
  omega: number,
  tau: number,
  mu0: number,
): number {
  const q = Q96;
  let s = 0;
  for (let i = 0; i < q.mu.length; i++) {
    const mu = q.mu[i];
    s += q.w[i] * (mu / (mu + mu0)) * (1 - Math.exp(-tau * (1 / mu0 + 1 / mu)));
  }
  return (omega / 2) * s;
}

/** Chandrasekhar H-function for isotropic scattering with albedo omega < 1 (fixed-point iteration). */
export function hFunction(omega: number): (mu: number) => number {
  const q = gaussLegendre(96, 0, 1);
  let h = q.mu.map(() => 1);
  const evalH = (mu: number, hv: number[]) => {
    let s = 0;
    for (let j = 0; j < q.mu.length; j++)
      s += (q.w[j] * hv[j]) / (mu + q.mu[j]);
    return 1 / (1 - (omega / 2) * mu * s);
  };
  for (let it = 0; it < 2000; it++) {
    const nh = q.mu.map((m) => evalH(m, h));
    let d = 0;
    for (let i = 0; i < h.length; i++) d = Math.max(d, Math.abs(nh[i] - h[i]));
    h = nh;
    if (d < 1e-13) break;
  }
  return (mu: number) => evalH(mu, h);
}

/**
 * Plane albedo of a semi-infinite isotropic medium for a beam at cosine mu: 1 - sqrt(1 - omega) H(mu).
 * By reciprocity this is also the radiance seen at cosine mu under uniform (Lambertian) illumination,
 * normalised so a perfect white diffuser reads 1. With Ri = 0 and n = 1 at the entry.
 */
export function semiInfiniteAlbedo(omega: number): (mu: number) => number {
  const H = hFunction(omega);
  const k = Math.sqrt(1 - omega);
  return (mu) => 1 - k * H(mu);
}
