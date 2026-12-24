/**
 * Port of reflect_slope_c (reference/mc/mc3c.py): 2D staircase wall cross-section,
 * Woodcock tracking, isotropic scattering, albedo weighting, internal reflection Ri at
 * facets, back reflector Rback at depth D. Only photons leaving within the camera cone
 * are tallied.
 */
export const CONE_HALF_ANGLE_DEG = 19.47;
export const COSC = Math.cos((CONE_HALF_ANGLE_DEG * Math.PI) / 180);

/** xoshiro128** seeded via splitmix32. random() is in [0,1). */
export class Rng {
  private s0 = 0;
  private s1 = 0;
  private s2 = 0;
  private s3 = 0;
  constructor(seed: number) {
    this.reseed(seed);
  }
  /** Re-initialise the state from a 32-bit seed (splitmix32). */
  reseed(seed: number): void {
    let x = seed | 0;
    const sm = () => {
      x = (x + 0x9e3779b9) | 0;
      let z = x ^ (x >>> 16);
      z = Math.imul(z, 0x21f0aaad);
      z ^= z >>> 15;
      z = Math.imul(z, 0x735a2d97);
      return (z ^ (z >>> 15)) | 0;
    };
    this.s0 = sm();
    this.s1 = sm();
    this.s2 = sm();
    this.s3 = sm();
    if ((this.s0 | this.s1 | this.s2 | this.s3) === 0) this.s0 = 1;
  }
  random(): number {
    const s1 = this.s1;
    let m = Math.imul(s1, 5);
    m = (m << 7) | (m >>> 25);
    const r = Math.imul(m, 9);
    const t = s1 << 9;
    this.s2 ^= this.s0;
    this.s3 ^= s1;
    this.s1 ^= this.s2;
    this.s0 ^= this.s3;
    this.s2 ^= t;
    this.s3 = (this.s3 << 11) | (this.s3 >>> 21);
    return (r >>> 0) / 4294967296;
  }
}

/**
 * @param fil   filament index per sublayer, bottom to top (index into mut/alb)
 * @param zend  cumulative sublayer end heights (mm) within a layer
 * @param layer layer height P (mm)
 * @param depth wall depth D (mm)
 * @param core  filament index behind the wall, or -1 for back reflector
 * @param mut   extinction coefficient per filament (this channel), 1/mm
 * @param alb   single scattering albedo per filament (this channel)
 * @param thetaDeg face angle to horizontal (90 = vertical wall)
 * @returns radiance estimate (linear reflectance, white-normalised like the Python)
 */
export function reflectSlope(
  fil: ArrayLike<number>,
  zend: ArrayLike<number>,
  layer: number,
  depth: number,
  core: number,
  mut: ArrayLike<number>,
  alb: ArrayLike<number>,
  rback: number,
  n: number,
  rng: Rng,
  ri: number,
  thetaDeg: number,
): number {
  const P = layer;
  const D = depth;
  const w = thetaDeg < 89.999 ? P / Math.tan((thetaDeg * Math.PI) / 180) : 0.0;
  const L = Math.sqrt(P * P + w * w);
  const nx = -P / L;
  const nz = w / L;
  const tx = w / L;
  const tz = P / L;
  const nf = fil.length;
  let mumax = 60.0;
  for (let k = 0; k < nf; k++) if (mut[fil[k]] > mumax) mumax = mut[fil[k]];
  if (core >= 0 && mut[core] > mumax) mumax = mut[core];
  const lastFil = fil[nf - 1];
  const TWO_PI = 2 * Math.PI;
  let tot = 0.0;
  // Each photon gets its own stream derived from one draw of `rng`. Unlike a single shared stream
  // (numpy in the Python), an early termination (wt<1e-4) then cannot shift later photons, so the
  // estimate is a smooth, monotone function of albedo for a fixed seed (needed for bisection).
  const base = (rng.random() * 4294967296) | 0;
  for (let it = 0; it < n; it++) {
    rng.reseed(base + Math.imul(it + 1, 0x9e3779b1));
    const s0 = (rng.random() - 0.5) * 200 * L;
    let x = tx * s0 + nx * 1e-4;
    let z = P + tz * s0 + nz * 1e-4;
    const u1 = rng.random();
    const u2 = rng.random();
    const a = Math.sqrt(u1);
    const b = Math.sqrt(1 - u1) * Math.cos(TWO_PI * u2);
    let ux = -a * nx + b * tx;
    let uz = -a * nz + b * tz;
    let wt = 1.0;
    let inside = false;
    for (let step = 0; step < 200000; step++) {
      const s = -Math.log(1.0 - rng.random()) / mumax;
      const x1 = x + ux * s;
      const z1 = z + uz * s;
      const j = Math.floor(z1 / P);
      const in1 = x1 >= j * w;
      if (!in1) {
        if (inside) {
          // Find the facet where this flight actually left the solid. The flight was collision-free up
          // to there, so a reflected photon restarts from that point (the exponential is memoryless).
          let cx = x;
          let cz = z;
          let ct = 0;
          let hitTop = false;
          let hit = false;
          for (let guard = 0; guard < 64; guard++) {
            const jc = Math.floor(cz / P);
            const tWall = ux < 0 ? (jc * w - cx) / ux : Infinity;
            const tLay =
              uz > 0
                ? ((jc + 1) * P - cz) / uz
                : uz < 0
                  ? (jc * P - cz) / uz
                  : Infinity;
            if (tWall <= tLay) {
              if (ct + tWall <= s) {
                cx += ux * tWall;
                cz += uz * tWall;
                hit = true;
              }
              break;
            }
            if (ct + tLay > s) break;
            cx += ux * tLay;
            cz += uz * tLay;
            ct += tLay;
            if (uz > 0 && cx < (jc + 1) * w) {
              hitTop = true;
              hit = true;
              break;
            }
            cz += uz > 0 ? 1e-9 : -1e-9;
          }
          if (rng.random() < ri) {
            if (hit && hitTop) {
              x = cx;
              z = cz - 1e-9;
              uz = -uz;
            } else if (hit) {
              x = cx + 1e-9;
              z = cz;
              ux = -ux;
            } else {
              ux = -ux;
            }
            continue;
          }
          inside = false;
        }
        x = x1;
        z = z1;
        const h = x * nx + (z - P) * nz;
        if (h > 0 && ux * nx + uz * nz > 0) {
          if (ux * nx + uz * nz > COSC) tot += wt;
          break;
        }
        continue;
      }
      inside = true;
      x = x1;
      z = z1;
      let d = x - j * w;
      let f: number;
      if (d > D && core < 0) {
        // Back reflector: fold the overshoot back across the plane. The flight ends at the folded
        // point, so a real collision is still tested there (no `continue`).
        if (rng.random() >= rback) break;
        x = 2 * (j * w + D) - x;
        ux = -ux;
        d = x - j * w;
      }
      if (d > D) {
        f = core;
        if (d > D + 6.0) break;
      } else {
        const zz = z - j * P;
        f = lastFil;
        for (let k = 0; k < nf; k++) {
          if (zz < zend[k]) {
            f = fil[k];
            break;
          }
        }
      }
      if (rng.random() * mumax > mut[f]) continue;
      wt *= alb[f];
      if (wt < 1e-4) break;
      const cz = 2 * rng.random() - 1;
      const ph = TWO_PI * rng.random();
      const sz = Math.sqrt(1 - cz * cz);
      ux = cz;
      uz = sz * Math.cos(ph);
    }
  }
  return tot / n / (1 - COSC * COSC);
}
