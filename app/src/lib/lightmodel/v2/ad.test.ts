import { describe, expect, it } from 'vitest';
import { slabCase, v2Input } from '../verify/harness';
import {
  absorberOverMirror,
  beer,
  coneAverage,
  semiInfiniteAlbedo,
  singleScatterReflect,
} from '../verify/refs';
import { adValue } from './ad';
import { runKernel } from './kernel';

// Analytic limits of the adding-doubling prototype (exact conventions of the kernel: no entry loss, constant ri).
const ad = (c: Parameters<typeof v2Input>[0]) =>
  adValue(v2Input(c, 1, 1)).value;

describe('adding-doubling: non-scattering slab (Beer-Lambert with Fresnel)', () => {
  it('transmit mode: cone average of exp(-tau / mu), also with ri', () => {
    for (const ri of [0, 0.5]) {
      const c = slabCase({
        depth: 0.05,
        mut: 20,
        alb: 0,
        ri,
        backing: { kind: 'escape' },
      });
      const inp = v2Input(c, 1, 1);
      inp.geometry = { ...inp.geometry, mode: 'transmit' };
      const ref = coneAverage((mu) => beer(1, mu));
      expect(adValue(inp).value).toBeCloseTo(ref, 5);
    }
  });
  it('over a mirror: round trip and the ri series, tilted camera too', () => {
    for (const [psi, ri, r] of [
      [0, 0.6, 1],
      [20, 0.3, 0.8],
      [-45, 0.6, 1],
    ]) {
      const c = slabCase({
        depth: 0.015,
        mut: 20,
        alb: 0,
        ri,
        psi,
        backing: { kind: 'mirror', r },
      });
      const ref = coneAverage((mu) => absorberOverMirror(0.3, mu, ri, r), psi);
      expect(ad(c)).toBeCloseTo(ref, 5);
    }
  });
  it('a clear slab over a Lambert paper: the ri series', () => {
    const c = slabCase({
      depth: 1,
      mut: 0,
      alb: 0,
      ri: 0.6,
      backing: { kind: 'lambert', r: 0.9 },
    });
    expect(ad(c)).toBeCloseTo((0.9 * 0.4) / (1 - 0.6 * 0.9), 6);
  });
});

describe('adding-doubling: isotropic scattering', () => {
  it('semi-infinite slab matches the Chandrasekhar H-function albedo (cone average)', () => {
    for (const omega of [0.5, 0.9, 0.99]) {
      const c = slabCase({
        depth: 400 / 10,
        mut: 10,
        alb: omega,
        ri: 0,
        backing: { kind: 'escape' },
      });
      const ref = coneAverage(semiInfiniteAlbedo(omega));
      expect(Math.abs(ad(c) - ref)).toBeLessThan(2e-4);
    }
  });
  it('thin slab, low albedo: single scattering', () => {
    const tau = 0.05;
    const omega = 0.3;
    const c = slabCase({
      depth: tau / 10,
      mut: 10,
      alb: omega,
      ri: 0,
      backing: { kind: 'escape' },
    });
    const ref = coneAverage((mu) => singleScatterReflect(omega, tau, mu));
    // second order scattering is of the order omega^2 tau^2 ~ 2e-4
    expect(Math.abs(ad(c) - ref)).toBeLessThan(5e-4);
  });
  it('conservative slab over a perfect mirror with ri = 1 returns everything', () => {
    const c = slabCase({
      depth: 0.5,
      mut: 10,
      alb: 1,
      ri: 0,
      backing: { kind: 'mirror', r: 1 },
    });
    expect(ad(c)).toBeCloseTo(1, 6);
  });
  it('converges in the quadrature and the thin layer', () => {
    const c = slabCase({
      depth: 0.4,
      mut: 12,
      alb: 0.9,
      ri: 0.5,
      psi: 30,
      backing: { kind: 'lambert', r: 0.9 },
    });
    const i = v2Input(c, 1, 1);
    const a = adValue(i, { n: 16 }).value;
    expect(Math.abs(a - adValue(i, { n: 32, cone: 10 }).value)).toBeLessThan(
      3e-4,
    );
    expect(Math.abs(a - adValue(i, { init: 0.002 }).value)).toBeLessThan(1e-5);
  });
});

describe('adding-doubling: Henyey-Greenstein with delta-M', () => {
  it('a thick strongly forward slab agrees with the kernel and with a finer quadrature', () => {
    const c = slabCase({
      depth: 2,
      mut: 10,
      alb: 0.95,
      g: 0.8,
      ri: 0.3,
      psi: 15,
      backing: { kind: 'escape' },
      mumax: 40,
    });
    const i = v2Input(c, 100000, 3);
    const mc = runKernel(i);
    const a16 = adValue(i).value;
    expect(Math.abs(a16 - mc.value)).toBeLessThan(
      4 * Math.sqrt(mc.variance ?? 0) + 1e-4,
    );
    expect(Math.abs(a16 - adValue(i, { n: 32 }).value)).toBeLessThan(2e-3);
  });
  it('agrees with the Monte Carlo kernel (real HG) within 4 sd', () => {
    for (const g of [0.5, 0.9]) {
      const c = slabCase({
        depth: 0.3,
        mut: 10,
        alb: 0.8,
        g,
        ri: 0.4,
        psi: 10,
        backing: { kind: 'mirror', r: 0.7 },
        mumax: 40,
      });
      const mc = runKernel(v2Input(c, 200000, 5));
      const sd = Math.sqrt(mc.variance ?? 0);
      expect(Math.abs(ad(c) - mc.value)).toBeLessThan(4 * sd + 1e-4);
    }
  });
  it('the same for a gap, planes and a solid chain (cavity, rLayer)', () => {
    const c = slabCase({
      depth: 0.6,
      mut: 8,
      alb: 0.7,
      ri: 0.5,
      backing: { kind: 'escape' },
    });
    const inp = v2Input(c, 200000, 9);
    inp.geometry = {
      ...inp.geometry,
      backing: {
        kind: 'cavity',
        gap: 1,
        farWall: { recipe: { comps: [0], ratios: [1] }, depth: 0.6 },
        then: {
          kind: 'solid',
          material: 0,
          thickness: 0.5,
          then: { kind: 'lambert', r: 0.8 },
        },
      },
    };
    inp.interfaces = { rLayer: 0.15 };
    inp.mumax = 40;
    const mc = runKernel(inp);
    const r = adValue(inp);
    expect(r.exact).toBe(true);
    expect(Math.abs(r.value - mc.value)).toBeLessThan(
      4 * Math.sqrt(mc.variance ?? 0) + 1e-4,
    );
  });
});
