// Derivation of SIGMA_B_PRIOR (src/lib/calibration/guards.ts): the between-photo scatter, in natural-log linear
// colour, of one unit's K/W-normalised value, from the six-photo lighting study of the T1 print
// (project/test-prints/lighting/lighting_T1.json: per unit the across-photo median colour and the dE00 of each photo to
// it). Model: each photo's value = median-colour x exp(e), e ~ N(0, sigma^2) independent per channel and photo. For a
// trial sigma we simulate six photos per unit, take the per-channel median, compute each photo's dE00 to it (the same
// statistic as the study) and the pooled median over units and photos; bisection finds the sigma at which it equals
// the study's pooled median. Deterministic (fixed seed). Run from app/: npx tsx scripts/sigma_b_prior.ts
import { readFileSync } from 'node:fs';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { median } from '../src/lib/calibration/stats';

const study = JSON.parse(
  readFileSync('../project/test-prints/lighting/lighting_T1.json', 'utf8'),
) as {
  units: {
    median: RGB;
    perPhoto: { dE00: number }[];
  }[];
};
const observed = median(
  study.units.flatMap((u) => u.perPhoto.map((p) => p.dE00)),
);

function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

function pooledMedian(sigma: number, reps = 400): number {
  const z = rng(20261215);
  const all: number[] = [];
  for (let r = 0; r < reps; r++)
    for (const u of study.units) {
      const n = u.perPhoto.length;
      const photos = Array.from(
        { length: n },
        () => u.median.map((v) => v * Math.exp(sigma * z())) as RGB,
      );
      const med = [0, 1, 2].map((c) => median(photos.map((p) => p[c]))) as RGB;
      for (const p of photos) all.push(deltaE00(linToLab(p), linToLab(med)));
    }
  return median(all);
}

let lo = 0.001,
  hi = 0.5;
for (let i = 0; i < 40; i++) {
  const mid = (lo + hi) / 2;
  if (pooledMedian(mid) < observed) lo = mid;
  else hi = mid;
}
console.log(
  `units ${study.units.length}, photos per unit ${study.units[0].perPhoto.length}`,
);
console.log(`observed pooled median dE00 ${observed.toFixed(3)}`);
console.log(
  `SIGMA_B_PRIOR ${((lo + hi) / 2).toFixed(4)} (simulated median ${pooledMedian((lo + hi) / 2).toFixed(3)})`,
);
