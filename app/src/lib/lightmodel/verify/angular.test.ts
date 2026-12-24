import { describe, expect, it } from 'vitest';
import { COSC } from '../mc';
import { defaultQuad, interp, solveSlab } from './ad';
import { slabCase, v1Run, v2Run } from './harness';
import { coneAverage, semiInfiniteAlbedo } from './refs';
import {
  ALPHA_CASE,
  ALPHA_COMBINED,
  SLOW,
  compareToValue,
  fisherCombine,
  seedList,
} from './stats';

/**
 * Escape-angle distribution. Total flux is blind to a wrong escape direction, but the reciprocal kernel's
 * view-tilt psi reads the radiance leaving at polar angle psi under uniform illumination. For a
 * semi-infinite isotropic medium with Ri = 0 that radiance is exactly the plane albedo
 * 1 - sqrt(1 - omega) H(cos psi) (Chandrasekhar), which is far from Lambertian: a flat reading in psi
 * would mean the escape direction is wrong. With Ri > 0 and finite slabs the adding-doubling solution
 * gives the same quantity (matched boundary conditions, see ad.ts).
 */
const SEEDS = seedList(SLOW ? 16 : 6);
const N = SLOW ? 60000 : 15000;
/**
 * Relative uncertainty allowed for the reference (adding-doubling with 56 polar streams and a cubic
 * interpolation, cone quadrature): the slow set resolves differences of 0.1%, below that level.
 */
const REF_ERR = 2e-3;
const PSIS = SLOW ? [0, 15, 30, 45, 60, 70] : [0, 30, 60];

function verify(
  checks: { name: string; run: (s: number) => number; ref: number }[],
) {
  const ps: number[] = [];
  const fails: string[] = [];
  for (const c of checks) {
    const r = compareToValue(SEEDS.map(c.run), c.ref, REF_ERR);
    ps.push(r.p);
    if (process.env.VERIFY_VERBOSE)
      console.log(
        c.name,
        r.a.mean.toFixed(5),
        '+-',
        r.a.se.toFixed(5),
        'ref',
        c.ref.toFixed(5),
        'p',
        r.p.toExponential(2),
      );
    if (r.p < ALPHA_CASE)
      fails.push(
        `${c.name}: ${r.a.mean.toFixed(5)}+-${r.a.se.toFixed(5)} vs ref ${c.ref.toFixed(5)} (p=${r.p.toExponential(2)})`,
      );
  }
  expect(fails).toEqual([]);
  expect(fisherCombine(ps)).toBeGreaterThan(ALPHA_COMBINED);
}

describe('escape-angle distribution in the diffusion limit', () => {
  it('the reference itself is far from Lambertian (the test can see a direction error)', () => {
    const A = semiInfiniteAlbedo(0.9);
    expect(A(0.95) / A(0.1)).toBeLessThan(0.7);
  });

  it('thick, scattering, Ri 0: radiance vs view angle follows 1 - sqrt(1-omega) H(mu) (top and wall)', () => {
    const checks = [];
    for (const omega of [0.9, 0.99]) {
      const A = semiInfiniteAlbedo(omega);
      for (const [mode, theta] of [
        ['top', 0],
        ['face', 90],
      ] as const)
        for (const psi of PSIS) {
          // tau = 60 is many diffusion lengths for these albedos.
          const c = slabCase({
            mode,
            theta,
            depth: 1,
            mut: 60,
            alb: omega,
            ri: 0,
            backing: { kind: 'escape' },
            psi,
          });
          checks.push({
            name: `${mode} omega ${omega} psi ${psi}`,
            run: (s: number) => v2Run(c, omega > 0.95 ? N / 3 : N, s),
            ref: coneAverage(A, psi),
          });
        }
    }
    verify(checks);
  }, 3_600_000);

  it('v1 forward walk (cone about the normal) on a thick wall reads the same albedo', () => {
    const checks = [];
    for (const omega of [0.9, 0.99]) {
      const c = slabCase({
        mode: 'face',
        theta: 90,
        depth: 1,
        mut: 60,
        alb: omega,
        ri: 0,
        backing: { kind: 'escape' },
      });
      checks.push({
        name: `v1 omega ${omega}`,
        run: (s: number) => v1Run(c, 3 * N, s),
        ref: coneAverage(semiInfiniteAlbedo(omega), 0),
      });
    }
    verify(checks);
  }, 3_600_000);

  it('with Ri 0.6 and finite slabs the angular profile matches adding-doubling', () => {
    const quad = defaultQuad(COSC);
    const checks = [];
    for (const [tau, omega, ri] of [
      [30, 0.9, 0.6],
      [30, 0.9, 0],
      [6, 0.8, 0.6],
    ])
      for (const [mode, theta] of [
        ['top', 0],
        ['face', 90],
      ] as const) {
        const res = solveSlab(
          { tau, omega, ri, backing: { kind: 'escape' } },
          quad,
        );
        for (const psi of SLOW ? [0, 30, 55, 70] : [0, 55]) {
          const c = slabCase({
            mode,
            theta,
            depth: 0.5,
            mut: tau / 0.5,
            alb: omega,
            ri,
            backing: { kind: 'escape' },
            psi,
          });
          checks.push({
            name: `${mode} tau ${tau} omega ${omega} Ri ${ri} psi ${psi}`,
            run: (s: number) => v2Run(c, N, s),
            ref: coneAverage((mu) => interp(quad, res.refl, mu), psi),
          });
        }
      }
    verify(checks);
  }, 3_600_000);
});
