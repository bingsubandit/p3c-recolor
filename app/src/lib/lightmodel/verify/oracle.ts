/**
 * Independent staircase oracle (test only). A port of the stand-alone C tracer that found the fold defect (Dec 13); it shares
 * no code with mc.ts (forward walk of v1) or with wasm/kernel.rs (reciprocal engine): its own generator, its own geometry
 * march, one scalar loop. It exists to give both kernels a third opinion on the sloped, mirror-backed face.
 *
 * Geometry (2D cross-section, x depth into the part, z build direction). Layer j occupies z in [jP, (j+1)P) and is solid
 * for x in [j w, j w + D], w = P / tan(theta): the surface is a sawtooth (risers at x = j w, treads at z = jP) and the
 * back of the wall is the same sawtooth offset by D. Nothing else exists: no side walls, no neighbours.
 *
 * Backings:
 *  - 'sawtooth': the geometric mirror. The back faces of the sawtooth reflect specularly with probability rback (a back
 *    riser flips ux, a back tread, the underside of the layer above, flips uz) and absorb otherwise. This is the physical
 *    problem and it is reciprocal: forward and adjoint estimate the same number.
 *  - 'fold': the per-layer fold of the shipped kernels. A flight whose end lies behind x = j w + D (in the layer where it
 *    ends) is reflected about that plane with probability rback. A flight that crosses the underside of the next layer
 *    is moved sideways instead of reflected, so the result is not reciprocal. Kept to reproduce the defect.
 * Surface: Fresnel-like internal reflection with the constant probability ri at risers and treads (specular, flips the
 * component normal to the face), entry is free. Scattering is isotropic with the albedo of the sub-layer material.
 *
 * Directions: 'forward' draws photons at the surface cosine weighted about the surface normal and tallies the escapes
 * inside the camera cone, weighted 1 / sin^2(cone); 'adjoint' draws them uniformly in the cone's projected solid angle and
 * tallies every escape. By reciprocity both estimate the same radiance factor.
 */
export interface OracleInput {
  /** Face angle to horizontal, degrees (< 90). */
  theta: number;
  /** Layer height P, mm. */
  layer: number;
  /** Wall depth D behind the sawtooth, mm. */
  depth: number;
  ri: number;
  rback: number;
  backing: 'sawtooth' | 'fold';
  direction: 'forward' | 'adjoint';
  /** Per sub-layer of one layer, bottom to top: extinction (1/mm), albedo and the upper z of the sub-layer in the layer. */
  mut: number[];
  alb: number[];
  zend: number[];
  photons: number;
  seed: number;
  /** Majorant for the null-collision tracking; default the largest mut. */
  mumax?: number;
}

export interface OracleResult {
  value: number;
  /** Standard error of the mean from this run alone. */
  se: number;
}

const CONE_DEG = 19.47;

/** sfc32 (public domain), seeded from one integer through a 32-bit mix. */
function makeRng(seed: number): () => number {
  let a = (seed ^ 0x9e3779b9) | 0;
  let b = Math.imul(seed + 0x85ebca6b, 0xc2b2ae35) | 0;
  let c = Math.imul(seed ^ 0x27d4eb2f, 0x165667b1) | 0;
  let d = 1;
  const next = () => {
    const t = (((a + b) | 0) + d) | 0;
    d = (d + 1) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    c = (c + t) | 0;
    return t >>> 0;
  };
  for (let i = 0; i < 20; i++) next();
  // 53 bits from two draws
  return () => (next() * 2097152 + (next() >>> 11)) / 9007199254740992;
}

const NONE = 0;
const FRONT_RISER = 1;
const BACK_RISER = 2;
const FRONT_TREAD = 3;
const BACK_TREAD = 4;

export function oracleStaircase(inp: OracleInput): OracleResult {
  const { layer: P, depth: D, ri: RI, rback: RB, backing, direction } = inp;
  const sawtooth = backing === 'sawtooth';
  const W = P / Math.tan((inp.theta * Math.PI) / 180);
  const L = Math.hypot(P, W);
  const NX = -P / L;
  const NZ = W / L;
  const TX = W / L;
  const TZ = P / L;
  const COSC = Math.cos((CONE_DEG * Math.PI) / 180);
  const sin2 = 1 - COSC * COSC;
  const MUMAX = inp.mumax ?? Math.max(...inp.mut);
  const nsub = inp.mut.length;
  const rnd = makeRng(inp.seed);
  const matAt = (zz: number) => {
    for (let k = 0; k < nsub; k++) if (zz < inp.zend[k]) return k;
    return nsub - 1;
  };

  // the walk's state
  let x = 0;
  let z = 0;
  let j = 0;

  /** Fly inside the solid for a distance s. Returns the event that ends the flight (and the position of it). */
  const marchIn = (ux: number, uz: number, s: number): number => {
    let cx = x;
    let cz = z;
    let jj = j;
    let t = 0;
    for (let g = 0; g < 1e6; g++) {
      let tz =
        uz > 0
          ? ((jj + 1) * P - cz) / uz
          : uz < 0
            ? (jj * P - cz) / uz
            : Infinity;
      let tf = ux < 0 ? (jj * W - cx) / ux : Infinity;
      let tb = sawtooth && ux > 0 ? (jj * W + D - cx) / ux : Infinity;
      if (tz < 0) tz = 0;
      if (tf < 0) tf = 0;
      if (tb < 0) tb = 0;
      const tm = Math.min(tz, tf, tb);
      if (t + tm >= s) {
        x = cx + ux * (s - t);
        z = cz + uz * (s - t);
        j = jj;
        return NONE;
      }
      if (tm === tf) {
        x = jj * W;
        z = cz + uz * tf;
        j = jj;
        return FRONT_RISER;
      }
      if (tm === tb) {
        x = jj * W + D;
        z = cz + uz * tb;
        j = jj;
        return BACK_RISER;
      }
      const xc = cx + ux * tz;
      t += tz;
      if (uz > 0) {
        const jn = jj + 1;
        if (xc < jn * W) {
          x = xc;
          z = jn * P;
          j = jj;
          return FRONT_TREAD;
        }
        cx = xc;
        cz = jn * P;
        jj = jn;
      } else {
        const jn = jj - 1;
        if (sawtooth && xc > jn * W + D) {
          x = xc;
          z = jj * P;
          j = jj;
          return BACK_TREAD;
        }
        cx = xc;
        cz = jj * P;
        jj = jn;
      }
    }
    return -1;
  };

  const AIR_ESCAPED = 0;
  const AIR_ENTERED = 1;
  const AIR_ABSORBED = 2;
  /** Direction along z at the end of the last marchAir (a mirror hit from the air flips it). */
  let airUz = 0;

  /**
   * Fly through the air above the staircase. Entering the solid updates the position and layer. A sawtooth backing
   * thinner than one riser run (D < W) leaves the part of each back tread beyond the layer below (xc > jn W + D) open to
   * the air: a ray reaching it meets the mirror, which absorbs with probability 1 - RB and otherwise flips uz.
   */
  const marchAir = (ux: number, uz: number): number => {
    let cx = x;
    let cz = z;
    let jj = j;
    let vz = uz;
    airUz = uz;
    for (let g = 0; g < 1e6; g++) {
      const dn = ux * NX + vz * NZ;
      const h = cx * NX + (cz - P) * NZ;
      const th = dn > 0 ? (h >= 0 ? 0 : -h / dn) : Infinity;
      let tz =
        vz > 0
          ? ((jj + 1) * P - cz) / vz
          : vz < 0
            ? (jj * P - cz) / vz
            : Infinity;
      if (tz < 0) tz = 0;
      let tr = ux > 0 ? (jj * W - cx) / ux : Infinity;
      if (tr < 0) tr = 0;
      if (th <= tr && th <= tz) {
        airUz = vz;
        return AIR_ESCAPED;
      }
      if (tr <= tz) {
        x = jj * W;
        z = cz + vz * tr;
        j = jj;
        airUz = vz;
        return AIR_ENTERED;
      }
      const xc = cx + ux * tz;
      if (vz > 0) {
        cx = xc;
        cz = (jj + 1) * P;
        jj++;
      } else {
        const jn = jj - 1;
        if (sawtooth && xc > jn * W + D) {
          if (rnd() >= RB) return AIR_ABSORBED;
          cx = xc;
          cz = jj * P;
          vz = -vz;
          continue;
        }
        if (xc >= jn * W) {
          x = xc;
          z = jj * P;
          j = jn;
          airUz = vz;
          return AIR_ENTERED;
        }
        cx = xc;
        cz = jj * P;
        jj = jn;
      }
    }
    airUz = vz;
    return AIR_ESCAPED;
  };

  let tot = 0;
  let tot2 = 0;
  for (let it = 0; it < inp.photons; it++) {
    const s0 = rnd() * L;
    x = TX * s0;
    z = P + TZ * s0;
    j = Math.floor(z / P);
    if (x >= j * W) x = j * W - 1e-12;
    const ph = 2 * Math.PI * rnd();
    let a: number;
    let b: number;
    if (direction === 'forward') {
      const u1 = rnd();
      a = Math.sqrt(u1);
      b = Math.sqrt(1 - u1);
    } else {
      const s2 = sin2 * rnd();
      a = Math.sqrt(1 - s2);
      b = Math.sqrt(s2);
    }
    let ux = -a * NX + b * Math.cos(ph) * TX;
    let uz = -a * NZ + b * Math.cos(ph) * TZ;
    let w = 1;
    let esc = false;
    const first = marchAir(ux, uz);
    if (first === AIR_ABSORBED) continue;
    uz = airUz;
    if (first === AIR_ESCAPED) esc = true;
    while (!esc) {
      const s = -Math.log(1 - rnd()) / MUMAX;
      const e = marchIn(ux, uz, s);
      if (e < 0) {
        w = 0;
        break;
      }
      if (e === FRONT_RISER || e === FRONT_TREAD) {
        if (rnd() < RI) {
          if (e === FRONT_RISER) ux = -ux;
          else uz = -uz;
          continue;
        }
        const jSave = j;
        j = e === FRONT_TREAD ? j + 1 : j;
        const air = marchAir(ux, uz);
        uz = airUz;
        if (air === AIR_ENTERED) continue;
        if (air === AIR_ABSORBED) {
          w = 0;
          break;
        }
        j = jSave;
        esc = true;
        break;
      }
      if (e === BACK_RISER || e === BACK_TREAD) {
        if (rnd() >= RB) {
          w = 0;
          break;
        }
        if (e === BACK_RISER) ux = -ux;
        else uz = -uz;
        continue;
      }
      if (!sawtooth) {
        // fold: the flight's end behind the back plane of its layer is reflected about it
        const d = x - j * W;
        if (d > D) {
          if (rnd() >= RB) {
            w = 0;
            break;
          }
          x = 2 * (j * W + D) - x;
          ux = -ux;
        }
      }
      const m = matAt(z - j * P);
      if (rnd() * MUMAX > inp.mut[m]) continue;
      w *= inp.alb[m];
      if (w <= 0) break;
      // Russian roulette, unbiased
      if (w < 1e-3) {
        if (rnd() < 0.1) w *= 10;
        else {
          w = 0;
          break;
        }
      }
      const cz = 2 * rnd() - 1;
      const p2 = 2 * Math.PI * rnd();
      const sz = Math.sqrt(1 - cz * cz);
      ux = cz;
      uz = sz * Math.cos(p2);
    }
    if (esc) {
      let sc: number;
      if (direction === 'forward') {
        const dn = ux * NX + uz * NZ;
        sc = dn > COSC ? w / sin2 : 0;
      } else sc = w;
      tot += sc;
      tot2 += sc * sc;
    }
  }
  const n = inp.photons;
  const mean = tot / n;
  return {
    value: mean,
    se: Math.sqrt(Math.max(0, tot2 / n - mean * mean) / n),
  };
}
