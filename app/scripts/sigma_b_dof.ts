// Simulated effective degrees of freedom nu of the pooled median sigma_b^2 estimate (guards.ts pooledSigmaB),
// compared with the asymptotic pooledSigmaBDof. nu_sim = 2 / Var(sigma_hat^2 / sigma^2) over fixed-seed noise-only cards.
// Run from app/: npx tsx scripts/sigma_b_dof.ts
// Result (seed 20261215, sigma 0.05, 20000 cards each): K=3, 16 cells nu_sim 46.7 (asymptotic 46.1); K=3, 40 cells 118.2
// (115.3); K=4, 16 cells 77.5 (76.3); K=4, 40 cells 192.7 (190.7): the closed form nu = 8 n f(1)^2 (guards.ts
// pooledSigmaBDof, from the asymptotic variance of a sample median, Serfling 1980 Thm 2.3.3) holds within 3 %, so no
// constant is fitted. The tests do NOT use the full-data estimate, though: with the tested cell inside the median, the
// exact-looking t / F quantiles over-correct by 2x at 16 cells (3 photos: 58/2000 cards instead of about 100), because
// a cell with a large scatter shifts the median by about one rank; combine.ts therefore leaves the tested cell out
// (external studentisation), where the pivot is exactly t / F with the leave-one-out nu.
import {
  logReading,
  pooledSigmaB,
  pooledSigmaBDof,
  type LogReading,
} from '../src/lib/calibration/guards';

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
const z = rng(20261215);
const sigma = 0.05;
const R = 20000;
for (const K of [3, 4])
  for (const cells of [16, 40]) {
    const v: number[] = [];
    let nuA = 0;
    for (let r = 0; r < R; r++) {
      const cs: LogReading[][] = Array.from({ length: cells }, () =>
        Array.from({ length: K }, () =>
          logReading(
            [0.3, 0.3, 0.3].map((x) => x * Math.exp(sigma * z())) as [
              number,
              number,
              number,
            ],
          ),
        ),
      );
      v.push((pooledSigmaB(cs)! / sigma) ** 2);
      nuA = pooledSigmaBDof(cs);
    }
    const m = v.reduce((a, b) => a + b, 0) / R;
    const va = v.reduce((a, b) => a + (b - m) ** 2, 0) / (R - 1);
    console.log(
      `K=${K} cells=${cells}: mean ${m.toFixed(3)}, nu_sim ${(2 / va).toFixed(1)} (2 mean^2/var ${((2 * m * m) / va).toFixed(1)}), asymptotic ${nuA.toFixed(1)}`,
    );
  }
