/**
 * The interior behind a top shell as a diffuse enclosure (no fitted parameter). Pure geometry and radiative
 * exchange; the optics of the surfaces come from adding-doubling (ad.ts, `adEnclosure`).
 *
 * Model. The space under a top shell is a closed rectangular box L x L x H. Its six faces are the aperture (the
 * underside of the shell, plane 0), the bottom shell (plane 1) and four inner wall faces. Every face but the
 * aperture is a Lambert surface with the effective diffuse reflectance rho_i of what is printed there, with all it
 * lies on (the bottom shell over the bed, a wall over the air): net-radiation method (Hottel and Sarofim 1967;
 * Siegel and Howell, Thermal Radiation Heat Transfer, ch. 6; Modest, Radiative Heat Transfer, ch. 6). With the
 * aperture emitting unit flux, the radiosity of face j (flux leaving it) solves
 *     Phi_j = rho_j * In_j,   In_j = sum_i F_ij Phi_i   (no medium; Phi flux, F_ij the share of i's flux reaching j),
 * F the analytic view factors of the box (parallel and perpendicular rectangles: Howell's catalogue C-11, C-14;
 * reciprocity A_i F_ij = A_j F_ji, summation sum_j F_ij = 1). The flux returned to the aperture, In_0, is the
 * Lambert reflectance of the enclosure seen from the shell.
 *
 * Sparse infill as a random-sheet medium. Infill of volume fraction phi made of sheets of thickness w has surface
 * per volume S = 2 phi / w (two faces per sheet volume). For isotropic randomly placed surfaces the mean free
 * chord between them is 4 (1 - phi) / S (Cauchy 1908; Torquato, Random Heterogeneous Materials, ch. 2 and 6.
 * Santalo, Integral Geometry; Poisson plane process, Mecke and Stoyan), lambda = 2 (1 - phi) w / phi: 16 mm at 5 %
 * with w = 0.42 mm. A ray meets a sheet at rate 1 / lambda. A sheet (a free slab of the filament, AD, diffuse
 * illumination) reflects R_s, transmits T_s and absorbs A_s = 1 - R_s - T_s. Transmitted light is taken to carry
 * on undeflected (a null event: Poisson thinning), so the medium has extinction mu_t = (1 - T_s) / lambda, and
 * single-scatter albedo omega = R_s / (1 - T_s), scattering isotropically (random sheet orientation: the mean
 * cosine of a reflection off a random-normal surface is 0). This is the one approximation of the medium (the
 * transmitted part of a translucent sheet is partly diffuse, not forward). A sheet seen obliquely is thicker, but
 * the diffuse-illumination T_s and R_s already average over the incidence directions.
 *
 * Medium in the enclosure (single well-stirred zone, no fitted constant). A flux leaving a surface meets the
 * medium before the next surface with probability p = 1 - exp(-mu_t Lm), Lm = 4 V / A the mean chord of the box
 * (Cauchy; exact to first order in mu_t, where the exchange is the mean of path lengths, and it needs nothing
 * else: Hottel's 3.6 V / A is a correction for optically thick gas). The part (1 - p) goes surface to surface with
 * the view factors. The part p interacts, is scattered with probability omega and then fills the volume
 * isotropically: it re-interacts with probability p again, and reaches a surface j with probability proportional
 * to its area (an isotropic field delivers pi I A_j to every face), with the geometric series
 * 1 / (1 - omega p). Thin limit: p -> 0 gives the dry enclosure. Energy is accounted: returned flux + flux
 * absorbed by the surfaces (or lost through them, which is what 1 - rho_j means) + flux absorbed in the medium = 1.
 */

export interface BoxGeometry {
  /** lateral side, mm (square footprint) */
  size: number;
  /** inner height between the shell underside and the bottom shell, mm */
  height: number;
}

/** Face index: 0 aperture (shell underside), 1 bottom shell, 2..5 the four wall faces. */
export const FACES = 6;

/** View factor between two identical aligned parallel rectangles a x b a distance c apart (Howell C-11). */
export function fParallel(a: number, b: number, c: number): number {
  if (c <= 0) return 0;
  const X = a / c;
  const Y = b / c;
  const sx = Math.sqrt(1 + X * X);
  const sy = Math.sqrt(1 + Y * Y);
  const t =
    0.5 * Math.log(((1 + X * X) * (1 + Y * Y)) / (1 + X * X + Y * Y)) +
    X * sy * Math.atan(X / sy) +
    Y * sx * Math.atan(Y / sx) -
    X * Math.atan(X) -
    Y * Math.atan(Y);
  return (2 / (Math.PI * X * Y)) * t;
}

/**
 * View factor from rectangle 1 to rectangle 2 when they are perpendicular and share an edge of length `l`;
 * `z` is the extent of rectangle 1 perpendicular to the edge, `w` that of rectangle 2 (Howell C-14).
 */
export function fPerpendicular(l: number, z: number, w: number): number {
  if (l <= 0 || z <= 0 || w <= 0) return 0;
  // Howell's W is the extent of surface 1 (the prefactor 1 / (pi W)), H that of surface 2
  const W = z / l;
  const H = w / l;
  const s = H * H + W * W;
  const A = ((1 + W * W) * (1 + H * H)) / (1 + s);
  const B = (W * W * (1 + s)) / ((1 + W * W) * s);
  const C = (H * H * (1 + s)) / ((1 + H * H) * s);
  const t =
    W * Math.atan(1 / W) +
    H * Math.atan(1 / H) -
    Math.sqrt(s) * Math.atan(1 / Math.sqrt(s)) +
    0.25 * (Math.log(A) + W * W * Math.log(B) + H * H * Math.log(C));
  return t / (Math.PI * W);
}

/** Face areas of the box (order of FACES). */
export function faceAreas(g: BoxGeometry): number[] {
  const a = g.size * g.size;
  const s = g.size * g.height;
  return [a, a, s, s, s, s];
}

/**
 * Full 6 x 6 view-factor matrix of the box, F[i][j] = fraction of the diffuse flux leaving i that arrives at j.
 * Faces 2 and 4 are opposite walls, 3 and 5 are opposite walls.
 */
export function viewFactors(g: BoxGeometry): number[][] {
  const L = g.size;
  const H = g.height;
  const F = Array.from({ length: FACES }, () =>
    new Array<number>(FACES).fill(0),
  );
  if (H <= 0) {
    // a flat box: every flux goes from aperture to bottom and back
    F[0][1] = 1;
    F[1][0] = 1;
    return F;
  }
  F[0][1] = F[1][0] = fParallel(L, L, H);
  const wallPar = fParallel(L, H, L); // opposite walls
  // wall -> aperture / bottom: edge length L, wall extent H, plate extent L
  const wallToPlate = fPerpendicular(L, H, L);
  const plateToWall = fPerpendicular(L, L, H);
  // wall -> adjacent wall: shared edge H, both extents L
  const wallToWall = fPerpendicular(H, L, L);
  for (let k = 2; k < 6; k++) {
    F[0][k] = F[1][k] = plateToWall;
    F[k][0] = F[k][1] = wallToPlate;
    const opp = k < 4 ? k + 2 : k - 2;
    for (let m = 2; m < 6; m++)
      F[k][m] = m === k ? 0 : m === opp ? wallPar : wallToWall;
  }
  return F;
}

/** The medium in the enclosure: extinction mu_t (1/mm) and single-scatter albedo omega. Absent = none. */
export interface BoxMedium {
  mut: number;
  omega: number;
}

/**
 * Random-sheet medium of the infill from the optics of one sheet (see the header). `phi` is the infill volume
 * fraction, `w` the line width (mm); R_s, T_s the diffuse reflectance and transmittance of a free sheet.
 */
export function sheetMedium(
  phi: number,
  w: number,
  Rs: number,
  Ts: number,
): BoxMedium {
  if (!(phi > 0) || !(w > 0)) return { mut: 0, omega: 0 };
  const lambda = (2 * (1 - Math.min(phi, 1)) * w) / phi;
  const ext = 1 - Ts;
  if (ext <= 0 || !Number.isFinite(lambda) || lambda <= 0)
    return { mut: lambda <= 0 ? Infinity : 0, omega: 0 };
  return { mut: ext / lambda, omega: Math.min(1, Rs / ext) };
}

export interface EnclosureResult {
  /** flux returned to the aperture per unit flux emitted by it (the Lambert reflectance of the enclosure) */
  reflectance: number;
  /** flux absorbed by (or lost through) the five surfaces */
  surfaces: number;
  /** flux absorbed in the medium */
  medium: number;
  /** radiosity (flux leaving) of every face, aperture = 1 */
  radiosity: number[];
}

/**
 * Net-radiation solution of the enclosure. `rho` are the effective diffuse reflectances of faces 1..5 (bottom, then
 * the walls); the aperture counts as a perfect absorber (the shell is handled by adding).
 */
export function solveEnclosure(
  g: BoxGeometry,
  rho: number[],
  medium?: BoxMedium,
): EnclosureResult {
  const A = faceAreas(g);
  const F = viewFactors(g);
  const Atot = A.reduce((a, b) => a + b, 0);
  const V = g.size * g.size * g.height;
  const Lm = (4 * V) / Atot;
  const mu = medium?.mut ?? 0;
  const om = medium?.omega ?? 0;
  const p = Number.isFinite(mu) ? 1 - Math.exp(-mu * Lm) : 1;
  const geo = om * p < 1 ? 1 / (1 - om * p) : 0;
  // unknowns Phi_1..Phi_5; Phi_0 = 1.
  // In_j = (1 - p) sum_i F_ij Phi_i + (A_j / Atot) (1 - p) omega p / (1 - omega p) sum_i Phi_i
  const n = FACES - 1;
  const M = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const rhs = new Array<number>(n).fill(0);
  const share = (j: number) => (A[j] / Atot) * (1 - p) * om * p * geo;
  for (let j = 1; j < FACES; j++) {
    const r = j - 1;
    M[r][r] += 1;
    rhs[r] += rho[r] * ((1 - p) * F[0][j] + share(j));
    for (let i = 1; i < FACES; i++)
      M[r][i - 1] -= rho[r] * ((1 - p) * F[i][j] + share(j));
  }
  const Phi = [1, ...gauss(M, rhs)];
  const tot = Phi.reduce((a, b) => a + b, 0);
  const inFlux = (j: number) => {
    let s = 0;
    for (let i = 0; i < FACES; i++) s += F[i][j] * Phi[i];
    return (1 - p) * s + share(j) * tot;
  };
  const reflectance = inFlux(0);
  let surfaces = 0;
  for (let j = 1; j < FACES; j++) surfaces += (1 - rho[j - 1]) * inFlux(j);
  return {
    reflectance,
    surfaces,
    medium: 1 - reflectance - surfaces,
    radiosity: Phi,
  };
}

function gauss(M: number[][], b: number[]): number[] {
  const n = b.length;
  const a = M.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
    [a[c], a[p]] = [a[p], a[c]];
    for (let r = c + 1; r < n; r++) {
      const f = a[r][c] / a[c][c];
      for (let j = c; j <= n; j++) a[r][j] -= f * a[c][j];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let c = n - 1; c >= 0; c--) {
    let s = a[c][n];
    for (let k = c + 1; k < n; k++) s -= a[c][k] * x[k];
    x[c] = s / a[c][c];
  }
  return x;
}
