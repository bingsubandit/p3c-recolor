/**
 * View factors for the diffuser terminal of a transmit slab (stage 3C G7). The coupon sits on a mask of thickness g
 * over a diffuse backlight, a window of side W is open in the mask, and the mask's walls are black. A point of the
 * coupon's underside, inside the window, sees the diffuser only through the window, so a Lambert return from the
 * underside reaches the diffuser with the point-to-rectangle view factor F (the rest hits the black wall and is lost),
 * and the diffuser's own reflectance r_d acts on the slab as r_eff = r_d F.
 *
 * Source: Howell, "A Catalog of Radiation Heat Transfer Configuration Factors", configuration B-3
 * (http://www.thermalradiation.net/sectionb/B-3.html): differential planar element to a finite parallel rectangle a x b
 * at the distance c, the element's normal passing through a corner of the rectangle (Hottel 1931; Hamilton and Morgan
 * 1952), with A = a / c and B = b / c:
 *   F = 1 / (2 pi) [ A / sqrt(1 + A^2) atan(B / sqrt(1 + A^2)) + B / sqrt(1 + B^2) atan(A / sqrt(1 + B^2)) ].
 * A point that is not under a corner is handled by the algebra of configuration factors (Howell, "Factor algebra"): the
 * rectangle is the signed sum of four corner rectangles, F = G(x1, y1) - G(x0, y1) - G(x1, y0) + G(x0, y0) with
 * G(x, y) = sign(x) sign(y) F_B3(|x|, |y|) for the rectangle from the point's foot to (x, y). The enclosure of
 * enclosure.ts uses the catalogue's section C (finite to finite) for the same kind of box.
 *
 * Specular underside, image method. A ray from the diffuser that the coupon's underside reflects specularly (the
 * Fresnel reflection of the air gap) goes back to the diffuser as if it came from the mirror image of the diffuser in
 * the underside plane: the image patch lies at the distance 2 g. The ray crosses the underside plane inside the window
 * whenever its start and its end are inside the prism of the window (the prism is convex), so the share of a point's
 * Lambert emission that is reflected back onto the diffuser is the same point-to-rectangle view factor at 2 g.
 *
 * No constant is fitted: the inputs are the window side, the mask thickness and the point.
 */

/** Howell B-3: differential element to a parallel rectangle a x b at distance c, normal through a corner. */
export function fHowellB3(a: number, b: number, c: number): number {
  if (!(a > 0) || !(b > 0)) return 0;
  const A = a / c;
  const B = b / c;
  const sa = Math.sqrt(1 + A * A);
  const sb = Math.sqrt(1 + B * B);
  return (
    ((A / sa) * Math.atan(B / sa) + (B / sb) * Math.atan(A / sb)) /
    (2 * Math.PI)
  );
}

/**
 * View factor from a point (its foot at the origin) to the parallel rectangle [x0, x1] x [y0, y1] at the distance c
 * (factor algebra over the four corner rectangles of B-3).
 */
export function fPointToRect(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  c: number,
): number {
  const G = (x: number, y: number) =>
    Math.sign(x) * Math.sign(y) * fHowellB3(Math.abs(x), Math.abs(y), c);
  return G(x1, y1) - G(x0, y1) - G(x1, y0) + G(x0, y0);
}

/** The point (px, py), measured from the window's centre, to the square window of side `w`, at the distance c. */
export function fPointToWindow(w: number, c: number, px = 0, py = 0): number {
  const h = w / 2;
  return fPointToRect(-h - px, h - px, -h - py, h - py, c);
}

export interface DiffuserAperture {
  /** side of the square window, mm */
  window: number;
  /** distance from the coupon's underside to the diffuser, mm (the mask thickness) */
  gap: number;
  /** the point of the underside seen by the camera, from the window's centre, mm (default the centre) */
  at?: [number, number];
}

/**
 * Effective diffuser of a transmit slab behind a finite window: `r` is the diffuser's reflectance times the view
 * factor of one diffuse leg (`f`), `specular` the share of the specular round trip that lands on the diffuser again
 * (the view factor at twice the gap). Use them as the `r` and `specular` of KernelInput's `{kind: 'diffuser'}`.
 */
export function effectiveDiffuser(
  rd: number,
  ap: DiffuserAperture,
): { r: number; specular: number; f: number } {
  const [px, py] = ap.at ?? [0, 0];
  const f = fPointToWindow(ap.window, ap.gap, px, py);
  return {
    r: rd * f,
    specular: fPointToWindow(ap.window, 2 * ap.gap, px, py),
    f,
  };
}

/**
 * The robustness subset of a tile: light trapped in the coupon by total internal reflection moves 2 t tan(theta_c)
 * sideways per round trip (theta_c the critical angle, sin theta_c = 1 / n); the one-dimensional slab model holds for
 * the window when that is below half of its side. Returns the lateral step, mm, and whether the tile is in the subset.
 */
export function lateralSubset(
  thicknessMm: number,
  n: number,
  windowMm: number,
): { step: number; inSubset: boolean } {
  const s = 1 / n;
  const step = (2 * thicknessMm * s) / Math.sqrt(1 - s * s);
  return { step, inSubset: step < windowMm / 2 };
}

/**
 * Arrival-side window factor (stage 3C G7, Dec 18). A ray that leaves the coupon's underside at the polar angle theta
 * in air (cosine `cosAir`) lands on the diffuser plane at the lateral distance L = g tan(theta) from where it left.
 * It reaches the diffuser only if that landing point lies inside the window; otherwise it hits the black wall of the
 * mask. For the point at the window's centre the landing point is inside the square window of side W exactly when
 * L max(|cos phi|, |sin phi|) < W / 2 (phi the azimuth), so with s = W / (2 L) the share of azimuths that reach it is
 *   s >= 1: 1;   1 / sqrt 2 < s < 1: 1 - (4 / pi) acos(s);   s <= 1 / sqrt 2: 0
 * (in the first octant of phi the condition cos phi < s holds for phi > acos s, and the octants repeat eight times).
 * A point off the centre has no such closed form: the share is the exact radial limit of the rectangle along each
 * azimuth, integrated by a midpoint rule over the azimuth (`AZIMUTH_NODES`, a quadrature, not a fitted number).
 * The Lambert exit distribution gives back `fPointToWindow` exactly (Howell B-3 is that integral): the test pins it.
 */
export const AZIMUTH_NODES = 4096;

export function windowReach(cosAir: number, ap: DiffuserAperture): number {
  if (!(cosAir > 0)) return 0;
  const L = (ap.gap * Math.sqrt(Math.max(0, 1 - cosAir * cosAir))) / cosAir;
  const [px, py] = ap.at ?? [0, 0];
  const h = ap.window / 2;
  if (px === 0 && py === 0) {
    const s = h / L;
    if (!(s < 1)) return 1;
    if (s <= Math.SQRT1_2) return 0;
    return 1 - (4 * Math.acos(s)) / Math.PI;
  }
  let inside = 0;
  for (let k = 0; k < AZIMUTH_NODES; k++) {
    const phi = (2 * Math.PI * (k + 0.5)) / AZIMUTH_NODES;
    const c = Math.cos(phi);
    const s = Math.sin(phi);
    // distance from the point to the boundary of [-h, h]^2 along (c, s)
    const tx = c > 0 ? (h - px) / c : c < 0 ? (-h - px) / c : Infinity;
    const ty = s > 0 ? (h - py) / s : s < 0 ? (-h - py) / s : Infinity;
    if (L < Math.min(tx, ty)) inside++;
  }
  return inside / AZIMUTH_NODES;
}

/**
 * Flux-weighted share of a first-arrival exit distribution (`adExitDistribution`: cosines in air and fluxes) that
 * reaches the window: Phi = sum flux_i reach(cos_i) / sum flux_i. 1 when nothing leaves.
 */
export function arrivalWindowFactor(
  exits: { cosAir: number[]; flux: number[] },
  ap: DiffuserAperture,
): number {
  let num = 0;
  let den = 0;
  exits.flux.forEach((f, i) => {
    num += f * windowReach(exits.cosAir[i], ap);
    den += f;
  });
  return den > 0 ? num / den : 1;
}

/**
 * Return-leg window factor (stage 3C, Dec 18). The light that the tile reflects back toward the diffuser (R_s, the
 * return leg) leaves the underside through the same mask aperture as the first arrival, so the same geometry limits it:
 * a ray leaving at the air angle theta lands at L = g tan(theta) and hits the black wall unless that point is inside the
 * window. Derivation of the geometric series: after the first arrival (T_s, window share Phi) the diffuser reflects a
 * share r_d of it as a Lambert emission; the share F of that emission reaches the underside (view factor of the
 * window, the walls are black); the tile reflects R_s of it into the exit distribution of `adReturnExitDistribution`;
 * of that, the window share Phi_R reaches the diffuser again (the rest is absorbed by the wall). One round trip
 * therefore multiplies by r_d F Phi_R R_s, and the series 1 + x + x^2 + ... with x = r_d F Phi_R R_s gives
 *   T = Phi T_s / (1 - r_d F Phi_R R_s).
 * The specular share of the return (`specular`, spec (1 - enter)) is a ray that never entered: its landing on the
 * window is already in the kernel's `specular` (the view factor at twice the gap), so it counts as reach 1 here and
 * Phi_R is (specular + sum flux_i reach_i) / (specular + sum flux_i). 1 when nothing returns. Like Phi, no constant is
 * fitted; for a huge window Phi_R is exactly 1.
 */
export function returnWindowFactor(
  exits: { cosAir: number[]; flux: number[]; specular?: number },
  ap: DiffuserAperture,
): number {
  const sp = exits.specular ?? 0;
  let num = sp;
  let den = sp;
  exits.flux.forEach((f, i) => {
    num += f * windowReach(exits.cosAir[i], ap);
    den += f;
  });
  return den > 0 ? num / den : 1;
}

/**
 * The backlit transmittance behind the diffuser, T(r_d) = Phi T_s / (1 - r_d F Phi_R R_s): `reach` is the
 * arrival-side window factor Phi and `reachReturn` the return-leg factor Phi_R (`returnWindowFactor`); both 1 leave the
 * kernel's T_s and R_s as measured. `f` is the departure-side view factor of the aperture. `reachReturn` = 1 is
 * bit-identical to the curve without it (a product with 1 is exact).
 */
export function backlitT(
  ts: number,
  rs: number,
  rd: number,
  f: number,
  reach = 1,
  reachReturn = 1,
): number {
  return (reach * ts) / (1 - rd * f * reachReturn * rs);
}
