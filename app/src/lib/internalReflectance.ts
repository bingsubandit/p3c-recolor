/**
 * Internal diffuse reflectance of a dielectric slab surface (Egan and Hilgeman; Judd 1942), from the
 * Fresnel equations. Light inside the material, diffuse (Lambertian), meets the surface with probability of
 * return r_i = 1 - (1 - r_e) / n^2, where r_e is the unpolarised Fresnel reflectance of the outside,
 * cosine-weighted over the hemisphere: r_e = integral_0^(pi/2) R(theta) 2 sin(theta) cos(theta) dtheta.
 * The 1/n^2 factor is the radiance compression on entering the denser medium (Snell).
 */

/** Unpolarised Fresnel reflectance from air (n=1) onto a medium of index n at incidence theta (rad). */
export function fresnelUnpolarised(n: number, theta: number): number {
  const s = Math.sin(theta) / n;
  const ct = Math.sqrt(1 - s * s);
  const ci = Math.cos(theta);
  const rs = (ci - n * ct) / (ci + n * ct);
  const rp = (n * ci - ct) / (n * ci + ct);
  return 0.5 * (rs * rs + rp * rp);
}

/** r_e: cosine-weighted hemispherical average of the Fresnel reflectance seen from outside (Simpson). */
export function externalDiffuseReflectance(n: number, steps = 2000): number {
  const h = Math.PI / 2 / steps;
  let sum = 0;
  for (let i = 0; i <= steps; i++) {
    const t = i * h;
    const w = i === 0 || i === steps ? 1 : i % 2 ? 4 : 2;
    sum += w * fresnelUnpolarised(n, t) * 2 * Math.sin(t) * Math.cos(t);
  }
  return (sum * h) / 3;
}

/** r_i: probability that diffuse light inside is reflected back at the surface. */
export function internalDiffuseReflectance(n: number): number {
  return 1 - (1 - externalDiffuseReflectance(n)) / (n * n);
}

/** PLA refractive index, Cauchy n = 1.445 + 4892 nm^2 / lambda^2 (Hutchinson et al. 2006, J Polym Environ). */
export function plaIndex(lambdaNm = 589): number {
  return 1.445 + 4892 / (lambdaNm * lambdaNm);
}
