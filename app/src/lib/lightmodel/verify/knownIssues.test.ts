import { describe, expect, it } from 'vitest';
import { COSC } from '../mc';
import { runKernel } from '../v2/kernel';
import { defaultQuad, interp, solveSlab } from './ad';
import { slabCase, v2Input } from './harness';
import { absorberOverMirror, coneAverage } from './refs';
import { ALPHA_CASE, compareToValue, seedList } from './stats';

/**
 * Kernel defects found by this suite. Each is written as the correct expectation and marked `it.fails`,
 * so it flips to a failure the moment the kernel is fixed (then drop the `.fails`). The companion tests
 * show the same configuration passing with a larger Woodcock majorant, which isolates the cause. Kernel
 * code is deliberately not changed here.
 */
const SEEDS = seedList(8);

function reads(c: ReturnType<typeof slabCase>, n: number, mumax?: number) {
  return SEEDS.map((s) => {
    const i = v2Input(c, n, s);
    if (mumax !== undefined) i.mumax = mumax;
    return runKernel(i).value;
  });
}

describe('v2 Lambert backing: extra collision test at the reflection plane', () => {
  // After a Lambertian return the photon is placed on the plane and then falls through to the collision
  // test of the flight that ended beyond it, so each return gets a spurious zero-length collision with
  // probability mu_t / mumax (an extra absorption 1 - albedo and an isotropising scatter). A mirror fold
  // is exact because the unfolded flight end is a legitimate collision candidate; the Lambert redirect
  // is not. Near mu_t = mumax (dense filament, default majorant 60/mm) the bias is large.
  const quad = defaultQuad(COSC);
  const mk = () =>
    slabCase({
      mode: 'top',
      depth: 3 / 55,
      mut: 55,
      alb: 0.99,
      ri: 0,
      backing: { kind: 'lambert', r: 0.8 },
    });
  const res = solveSlab(
    { tau: 3, omega: 0.99, ri: 0, backing: { kind: 'lambert', r: 0.8 } },
    quad,
  );
  const ref = coneAverage((mu) => interp(quad, res.refl, mu));
  it.fails(
    'tau 3, mu_t 55, albedo 0.99, r 0.8 matches adding-doubling at the default majorant (kernel reads about 7% low)',
    () => {
      const r = compareToValue(reads(mk(), 15000), ref);
      expect(r.p, `v2 ${r.a.mean} vs AD ${ref}`).toBeGreaterThan(ALPHA_CASE);
    },
  );
  it('the same slab matches adding-doubling once mumax >> mu_t (bias is O(mu_t / mumax))', () => {
    const r = compareToValue(reads(mk(), 15000, 6000), ref);
    expect(r.p, `v2 ${r.a.mean} vs AD ${ref}`).toBeGreaterThan(ALPHA_CASE);
  });
});

describe('v2 thin slab with a back-reflector fold', () => {
  // The fold reflects a flight about the plane once, which is exact only if the overshoot is smaller than
  // the slab. With D * mumax of about 1 many flights overshoot 2D and the folded endpoint lands outside the
  // slab, where a collision is still tested. Irrelevant for printed walls (D >= 0.4 mm, D * mumax >= 24) but
  // wrong for a thin slab at the default majorant.
  const tau = 0.3;
  const mk = () =>
    slabCase({
      mode: 'top',
      depth: 0.015,
      mut: 20,
      alb: 0,
      ri: 0,
      backing: { kind: 'mirror', r: 1 },
    });
  const ref = coneAverage((mu) => absorberOverMirror(tau, mu, 0));
  it.fails(
    'absorber over a mirror, D 0.015 mm, mu_t 20 (kernel reads 0.442 vs exact 0.539)',
    () => {
      const r = compareToValue(reads(mk(), 15000), ref);
      expect(r.p, `v2 ${r.a.mean} vs exact ${ref}`).toBeGreaterThan(ALPHA_CASE);
    },
  );
  it('the same slab is exact with mumax = 2000', () => {
    const r = compareToValue(reads(mk(), 15000, 2000), ref);
    expect(r.p, `v2 ${r.a.mean} vs exact ${ref}`).toBeGreaterThan(ALPHA_CASE);
  });
});
