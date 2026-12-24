// RNG of the f32 emulation: the same xoshiro128** / splitmix32 stream as app/src/lib/lightmodel/mc.ts (u32 integer
// arithmetic, exactly what WGSL u32 does), but random() returns the top 24 bits as an exact f32 in [0, 1 - 2^-24].
// A plain fround of the 32-bit fraction can round up to 1.0 and give -log(0) = Infinity.
export const CONE_HALF_ANGLE_DEG = 19.47;
export const COSC = Math.fround(
  Math.cos((CONE_HALF_ANGLE_DEG * Math.PI) / 180),
);
export class Rng {
  constructor(seed) {
    this.reseed(seed);
  }
  reseed(seed) {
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
  random() {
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
    return (r >>> 8) / 16777216;
  }
}

/** First 32-bit draw of mc.ts Rng(seed) as an int32: the photon-stream base of kernel.ts. */
export function base32(seed) {
  let x = seed | 0;
  const sm = () => {
    x = (x + 0x9e3779b9) | 0;
    let z = x ^ (x >>> 16);
    z = Math.imul(z, 0x21f0aaad);
    z ^= z >>> 15;
    z = Math.imul(z, 0x735a2d97);
    return (z ^ (z >>> 15)) | 0;
  };
  sm();
  const s1 = sm();
  let m = Math.imul(s1, 5);
  m = (m << 7) | (m >>> 25);
  return Math.imul(m, 9) | 0;
}
