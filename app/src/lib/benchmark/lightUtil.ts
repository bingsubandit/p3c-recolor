// Two tiny helpers with no heavy imports, so that `scripts/job1_analysis.ts` runs under plain tsx (calibratedArm.ts
// reaches the bake worker, which only Vite can load). calibratedArm.ts re-exports both.
import { deltaE00, linToLab, type RGB } from '../color';

/** mulberry32 (Tommy Ettinger's public-domain 32-bit generator), seeded. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** dE00 between two linear-RGB colours (D65, from linear sRGB). */
export const dE00Lin = (a: RGB, b: RGB): number =>
  deltaE00(linToLab(a), linToLab(b));
