import { describe, expect, it } from 'vitest';
import { Rng, reflectSlope } from './mc';

/**
 * Energy conservation of the forward walk. A slab with albedo 1 (nothing absorbed) and a perfect back
 * reflector (nothing transmitted) sends every photon back out: reflected + transmitted + absorbed =
 * 1 + 0 + 0, so the white-normalised radiance estimate is 1.00 up to Monte Carlo noise (about 0.3% here).
 * Internal reflection at the surface only delays escape; it must never add or remove energy. (The walk
 * used to restart a reflected photon from where its flight began instead of from the facet, which
 * inflated this to about 1.07 at high extinction.)
 */
const run = (alb: number, ri: number, theta: number, mut = 60) => {
  let sum = 0;
  for (const seed of [11, 12, 13])
    sum += reflectSlope(
      [0],
      [0.2],
      0.2,
      1.2,
      -1,
      Float64Array.of(mut),
      Float64Array.of(alb),
      1,
      60000,
      new Rng(seed),
      ri,
      theta,
    );
  return sum / 3;
};

describe('reflectSlope energy conservation (lossless slab)', () => {
  // Vertical wall only: its escaping radiance is Lambertian by symmetry. A staircase face redistributes
  // the angles (the cone estimate is then not 1 even though the total flux is).
  for (const ri of [0, 0.3, 0.6])
    it(`albedo 1, perfect mirror back, Ri ${ri} returns 1.00`, () => {
      const r = run(1, ri, 90);
      expect(r).toBeGreaterThan(0.985);
      expect(r).toBeLessThan(1.015);
    });
  it('absorption only ever lowers the result', () => {
    expect(run(0.9, 0.6, 90, 25)).toBeLessThan(0.97);
    expect(run(0.9, 0.6, 90, 25)).toBeLessThan(run(0.99, 0.6, 90, 25));
  });
});
