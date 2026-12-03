import { describe, expect, it } from 'vitest';
import { COSC } from '../mc';
import { runKernel } from '../v2/kernel';
import { defaultQuad, interp, solveSlab } from './ad';
import { slabCase, v1Run, v2Input, v2Run } from './harness';
import { absorberOverMirror, coneAverage } from './refs';
import { ALPHA_CASE, compare, compareToValue, seedList } from './stats';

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

describe('v2 Lambert backing: no extra collision test at the reflection plane (fixed)', () => {
  // Regression test for a fixed kernel defect. After a Lambertian return the photon used to be placed on
  // the plane and fall through to the collision test of the flight that ended beyond it, so each return
  // got a spurious zero-length collision with probability mu_t / mumax (an extra absorption 1 - albedo and
  // an isotropising scatter; 7% low at mu_t 55, default majorant 60/mm). The kernel now starts a fresh
  // flight from the plane (exact by memorylessness). A mirror fold is different: the unfolded flight end
  // is a legitimate collision candidate there.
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
  it('tau 3, mu_t 55, albedo 0.99, r 0.8 matches adding-doubling at the default majorant', () => {
    const r = compareToValue(reads(mk(), 15000), ref);
    expect(r.p, `v2 ${r.a.mean} vs AD ${ref}`).toBeGreaterThan(ALPHA_CASE);
  });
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

describe('v1 and v2 disagree on a thin sloped wall with a mirror behind', () => {
  // Open, not attributed to either kernel (which is right is undefined for overlapping per-layer back
  // planes). Face at 60 deg, layer 0.185 mm (riser run w 0.107), D 0.16 mm, mu_t 9.2, albedo 0.84, Ri 0.6,
  // mirror r 1: v1 0.2690 +- 0.0013, v2 0.3047 +- 0.0005 (10 seeds, 60000/20000 photons). v2 does not move
  // with the majorant (mumax 60, 300, 1500 agree to 0.001 on a related case), so it is not a flight-end
  // artefact. The gap shrinks with depth and is within noise by D about 0.2 to 0.3 mm (theta 60: D/w 2 gives
  // v1 0.3552 vs v2 0.3565) and is absent for walls (theta 90) and, within 3%, for an escape backing. The
  // random and grid slow sets exclude this regime (harness.ts, thinSlopedMinDepth); printed walls
  // (D >= 0.4 mm) are outside it.
  const c = slabCase({
    mode: 'face',
    theta: 60,
    layer: 0.185,
    depth: 0.16,
    mut: 9.2,
    alb: 0.84,
    ri: 0.6,
    backing: { kind: 'mirror', r: 1 },
  });
  it.fails('v1 forward and v2 reciprocal agree (v1 reads 12% low)', () => {
    const a = SEEDS.map((s) => v1Run(c, 60000, s));
    const b = SEEDS.map((s) => v2Run(c, 20000, 1000 + s));
    const r = compare(a, b);
    expect(r.p, `v1 ${r.a.mean} v2 ${r.b.mean}`).toBeGreaterThan(ALPHA_CASE);
  });
});
