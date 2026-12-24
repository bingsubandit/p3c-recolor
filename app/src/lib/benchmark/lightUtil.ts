// Two tiny helpers with no heavy imports, so that `scripts/job1_analysis.ts` runs under plain tsx (calibratedArm.ts
// reaches the bake worker, which only Vite can load). calibratedArm.ts re-exports both.
import { deltaE00, linToLab, type RGB } from '../color';

export { mulberry32 } from '../rng';

/** dE00 between two linear-RGB colours (D65, from linear sRGB). */
export const dE00Lin = (a: RGB, b: RGB): number =>
  deltaE00(linToLab(a), linToLab(b));
