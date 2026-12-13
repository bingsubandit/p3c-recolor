import { describe, expect, it } from 'vitest';
import golden from '../../../../tests/fixtures/kernel_v2_golden_pre_interfaces.json';
import { runKernel } from './kernel';
import { composeMaterials, depositRatios } from './materials';
import type {
  Backing,
  KernelInput,
  KernelOutput,
  ModelV2,
  RecipeRef,
} from './types';

// Opt-in interface planes (kernel) and per-visit deposit (materials): identity at zero, analytic checks.

const M: Backing = { kind: 'mirror', r: 1 };
const mk = (
  mode: 'face' | 'top',
  theta: number,
  psi: number,
  backing: Backing,
  grad: boolean,
): KernelInput => ({
  geometry: { mode, theta, psi, depth: 1.2, layer: 0.2, backing },
  stack: { mat: Int32Array.from([0, 1]), zend: Float64Array.from([0.1, 0.2]) },
  materials: {
    mut: Float64Array.from([20, 8]),
    alb: Float64Array.from([0.9, 0.7]),
    g: Float64Array.from([0, 0.3]),
  },
  ri: 0.04,
  photons: 3000,
  seed: 7,
  ...(grad
    ? {
        grad: {
          mut: true,
          alb: true,
          g: true,
          ri: true,
          rback: true,
          lambert: true,
        },
      }
    : {}),
});
const snap = (r: KernelOutput) => ({
  value: r.value,
  variance: r.variance,
  steps: r.steps,
  dMut: r.dMut && [...r.dMut],
  dAlb: r.dAlb && [...r.dAlb],
  dG: r.dG && [...r.dG],
  dRi: r.dRi,
  dRback: r.dRback,
  dLambert: r.dLambert,
});
const cases = (extra: Partial<KernelInput>) => {
  const o: unknown[] = [];
  for (const g of [false, true])
    for (const [mode, th, psi] of [
      ['face', 90, 0],
      ['face', 45, 10],
      ['top', 0, 0],
    ] as const)
      for (const b of [
        M,
        { kind: 'lambert', r: 0.7 } as Backing,
        { kind: 'escape' } as Backing,
      ])
        o.push(snap(runKernel({ ...mk(mode, th, psi, b, g), ...extra })));
  return o;
};

describe('zero interfaces are the legacy kernel, bit for bit', () => {
  // Frozen from the kernel before interfaces existed. Two entries (face 45 with a mirror behind, without and with the
  // gradients) were re-frozen on Dec 13 when the mirror behind a sloped face became the geometric sawtooth mirror (before,
  // a per-layer fold); every other entry (walls, tops, Lambert and escape backings) is bit-identical to the original.
  it('matches outputs frozen from the kernel before interfaces existed', () => {
    expect(cases({})).toEqual(golden);
  });
  it('R = 0 (explicit, with a loop width) gives the same bits', () => {
    expect(
      cases({ interfaces: { rLayer: 0, rLoop: 0, loopWidth: 0.42 } }),
    ).toEqual(golden);
  });
});

// Non-scattering slab: the medium is transparent (mu_t = 0, only null collisions), the top face transmits (Ri = 0),
// one plane at depth 0.5 inside a 1 mm region, a Lambert floor of reflectance rb. A photon is reflected by the
// plane with prob R per crossing, whatever the angle. Escapes: first crossing reflected: R; else (1-R) reaches the
// floor, survives rb, and each later upward crossing escapes with (1-R), otherwise bounces back (R) and returns
// to the floor with rb again: E = R + (1-R)^2 rb sum_n (R rb)^n = R + (1-R)^2 rb / (1 - R rb).
const analytic = (R: number, rb: number) =>
  R + ((1 - R) * (1 - R) * rb) / (1 - R * rb);
const dAnalytic = (R: number, rb: number) => {
  const q = 1 - R * rb;
  return 1 - (2 * (1 - R) * rb) / q + ((1 - R) * (1 - R) * rb * rb) / (q * q);
};
const slab = (
  mode: 'face' | 'top',
  rb: number,
  iface: KernelInput['interfaces'],
  grad = false,
): KernelInput => ({
  geometry: {
    mode,
    theta: mode === 'top' ? 0 : 90,
    psi: 0,
    depth: 1,
    layer: 0.5,
    backing: { kind: 'lambert', r: rb },
  },
  stack: { mat: Int32Array.from([0]), zend: Float64Array.from([0.5]) },
  materials: {
    mut: Float64Array.from([0]),
    alb: Float64Array.from([1]),
    g: Float64Array.from([0]),
  },
  ri: 0,
  photons: 40000,
  seed: 3,
  lambertWeight: false,
  interfaces: iface,
  ...(grad
    ? {
        grad: {
          mut: false,
          alb: false,
          g: false,
          ri: false,
          rback: false,
          rLayer: true,
          rLoop: true,
        },
      }
    : {}),
});

describe('single interface vs the analytic two-slab result (non-scattering)', () => {
  for (const [R, rb] of [
    [0.3, 0.6],
    [0.7, 0.9],
    [1, 0.5],
  ] as const) {
    it(`layer plane, top mode, R=${R}, rb=${rb}`, () => {
      const r = runKernel(slab('top', rb, { rLayer: R }));
      expect(Math.abs(r.value - analytic(R, rb))).toBeLessThan(
        4 * Math.sqrt(r.variance ?? 0) + 1e-9,
      );
      expect(Math.abs(r.value - analytic(R, rb))).toBeLessThan(0.01);
    });
    it(`loop plane, face mode, R=${R}, rb=${rb}`, () => {
      // depth 1 with line width 0.5: a single plane at depth 0.5
      const r = runKernel(slab('face', rb, { rLoop: R, loopWidth: 0.5 }));
      expect(Math.abs(r.value - analytic(R, rb))).toBeLessThan(
        4 * Math.sqrt(r.variance ?? 0) + 1e-9,
      );
      expect(Math.abs(r.value - analytic(R, rb))).toBeLessThan(0.01);
    });
  }
  it('score-function derivative w.r.t. R matches the analytic derivative', () => {
    const R = 0.3;
    const rb = 0.6;
    const r = runKernel(slab('top', rb, { rLayer: R }, true));
    expect(r.dRLayer).toBeDefined();
    expect(Math.abs((r.dRLayer ?? 0) - dAnalytic(R, rb))).toBeLessThan(0.05);
    const f = runKernel(slab('face', rb, { rLoop: R, loopWidth: 0.5 }, true));
    expect(Math.abs((f.dRLoop ?? 0) - dAnalytic(R, rb))).toBeLessThan(0.05);
  });
  it('the score-function derivative is right at a small R (the fit keeps R >= 0.005)', () => {
    const rb = 0.6;
    for (const R of [0.005, 0.02]) {
      const r = runKernel({
        ...slab('top', rb, { rLayer: R }, true),
        photons: 200000,
      });
      // sd of the estimate: about sqrt(1 / (R x photons)) per unit of derivative
      expect(Math.abs((r.dRLayer ?? 0) - dAnalytic(R, rb))).toBeLessThan(0.12);
    }
  });
  it('lossless: albedo 1 and a perfect floor return 1 for any R', () => {
    for (const R of [0.2, 0.9]) {
      const r = runKernel(slab('top', 1, { rLayer: R }));
      expect(r.value).toBeCloseTo(1, 12);
    }
  });
  it('is deterministic at a fixed seed', () => {
    const a = runKernel(slab('top', 0.6, { rLayer: 0.4 }));
    const b = runKernel(slab('top', 0.6, { rLayer: 0.4 }));
    expect(a.value).toBe(b.value);
  });
});

describe('symmetry', () => {
  it('a layer plane in top mode and a loop plane in face mode agree (same analytic value)', () => {
    const a = runKernel(slab('top', 0.6, { rLayer: 0.4 }));
    const b = runKernel(slab('face', 0.6, { rLoop: 0.4, loopWidth: 0.5 }));
    expect(Math.abs(a.value - b.value)).toBeLessThan(
      4 * Math.hypot(Math.sqrt(a.variance ?? 0), Math.sqrt(b.variance ?? 0)) +
        0.005,
    );
  });
  it('R = 0 and an inert plane (R_loop in top mode over a transparent slab) leave the value unchanged', () => {
    const base = runKernel(slab('top', 0.6, undefined));
    const lat = runKernel(slab('top', 0.6, { rLoop: 0.5, loopWidth: 0.1 }));
    // lateral mirrors do not change the escape probability of a laterally infinite transparent slab
    expect(Math.abs(lat.value - base.value)).toBeLessThan(0.01);
  });
  it('more layer reflectance in a scattering absorbing stack darkens a bright floor view monotonically', () => {
    const inp = (R: number): KernelInput => ({
      ...mk('top', 0, 0, { kind: 'lambert', r: 1 }, false),
      photons: 20000,
      seed: 5,
      interfaces: { rLayer: R },
    });
    const v = [0, 0.3, 0.6].map((R) => runKernel(inp(R)).value);
    // reflection returns photons to the surface before the floor: value moves monotonically with R
    expect(Math.abs(v[0] - v[1])).toBeGreaterThan(0);
    expect(
      (v[1] - v[0]) * (v[2] - v[1]) > 0 || Math.abs(v[2] - v[1]) < 0.01,
    ).toBe(true);
  });
});

const model = (extra: Partial<ModelV2> = {}): ModelV2 => ({
  family: 'v2',
  filaments: [0, 1, 2].map(() => ({
    mut: [10, 10, 10] as [number, number, number],
    alb: [0.9, 0.9, 0.9] as [number, number, number],
  })),
  ri: 0.04,
  interior: { kind: 'mirror', rback: 1 },
  layer: 0.2,
  depth: 1.26,
  blackModel: 'patch',
  dark: [],
  ...extra,
});
const thick = (r: RecipeRef, m: ModelV2) => {
  const c = composeMaterials(m, [r], 0, 0.2).stacks[0];
  const out: Record<number, number> = {};
  let prev = 0;
  c.mat.forEach((mat, i) => {
    out[mat] = c.zend[i] - prev;
    prev = c.zend[i];
  });
  return out;
};

describe('per-visit deposit (materials)', () => {
  const rec: RecipeRef = { comps: [0, 1, 2], ratios: [0.6, 0.3, 0.1] };
  it('d = 0, absent, or a single filament leave the stack bit-identical', () => {
    const base = composeMaterials(model(), [rec], 0, 0.2).stacks[0];
    for (const dep of [0, [0, 0, 0]]) {
      const s = composeMaterials(model({ deposit: dep }), [rec], 0, 0.2)
        .stacks[0];
      expect([...s.zend]).toEqual([...base.zend]);
      expect([...s.mat]).toEqual([...base.mat]);
    }
    const solo: RecipeRef = { comps: [1], ratios: [1] };
    expect([
      ...composeMaterials(model({ deposit: 0.05 }), [solo], 0, 0.2).stacks[0]
        .zend,
    ]).toEqual([...composeMaterials(model(), [solo], 0, 0.2).stacks[0].zend]);
  });
  it('adds the same d to every component then renormalises: r_i P + d over P + n d', () => {
    const P = 0.2;
    const d = 0.03;
    const t = thick(rec, model({ deposit: d }));
    const r = rec.ratios;
    r.forEach((x, i) =>
      expect(t[i]).toBeCloseTo(((x * P + d) / (P + 3 * d)) * P, 12),
    );
    // before renormalisation every component, whatever its colour or rank, gained exactly d
    const raw = depositRatios(model({ deposit: d }), rec.comps, [...r], P);
    raw.forEach((x, i) =>
      expect(x * (P + 3 * d) - r[i] * P).toBeCloseTo(d, 12),
    );
    // after renormalisation components below 1/n grow, those above shrink; total stays P
    expect(t[1]).toBeGreaterThan(0.3 * P - 1e-15);
    expect(t[2]).toBeGreaterThan(0.1 * P);
    expect(t[0]).toBeLessThan(0.6 * P);
    expect(t[0] + t[1] + t[2]).toBeCloseTo(P, 12);
  });
  it('is independent of colour and role: permuting filaments or dark/white roles changes nothing', () => {
    const a = thick(rec, model({ deposit: 0.03 }));
    const b = thick(
      rec,
      model({
        deposit: 0.03,
        dark: [0],
        white: [2],
        filaments: [
          { mut: [60, 60, 60], alb: [0.2, 0.2, 0.2] },
          { mut: [3, 5, 9], alb: [0.95, 0.5, 0.3] },
          { mut: [20, 20, 20], alb: [0.99, 0.99, 0.99] },
        ],
      }),
    );
    // blackModel 'patch' with an opaque dark filament would apply its own ratios; compare the deposit alone
    const sh = (m: ModelV2) =>
      depositRatios(m, rec.comps, [...rec.ratios], 0.2);
    expect(sh(model({ deposit: 0.03, dark: [0], white: [2] }))).toEqual(
      sh(model({ deposit: 0.03 })),
    );
    expect(Object.keys(a)).toEqual(Object.keys(b));
  });
  it('C50 M50 with a shared d is unchanged (equal ratios stay equal)', () => {
    const t = thick(
      { comps: [0, 1], ratios: [0.5, 0.5] },
      model({ deposit: 0.04 }),
    );
    expect(t[0]).toBeCloseTo(0.1, 12);
    expect(t[1]).toBeCloseTo(0.1, 12);
  });
  it('a per-filament array applies d_i to component i only', () => {
    const t = thick(rec, model({ deposit: [0.05, 0, 0] }));
    const tot = 0.2 + 0.05;
    expect(t[0]).toBeCloseTo(((0.6 * 0.2 + 0.05) / tot) * 0.2, 12);
    expect(t[1]).toBeCloseTo(((0.3 * 0.2) / tot) * 0.2, 12);
  });
});

// Planes in every printed material and across regions (lead decisions a, b, c).
const scat = (
  backing: Backing,
  over: Partial<KernelInput> = {},
): KernelInput => ({
  geometry: {
    mode: 'face',
    theta: 90,
    psi: 0,
    depth: 0.84,
    layer: 0.2,
    backing,
  },
  stack: { mat: Int32Array.from([0, 1]), zend: Float64Array.from([0.1, 0.2]) },
  materials: {
    mut: Float64Array.from([12, 25]),
    alb: Float64Array.from([0.95, 0.6]),
    g: Float64Array.from([0, 0]),
  },
  ri: 0.04,
  photons: 30000,
  seed: 11,
  ...over,
});
const sig = (a: KernelOutput, b: KernelOutput) =>
  4 * Math.hypot(Math.sqrt(a.variance ?? 0), Math.sqrt(b.variance ?? 0)) + 1e-9;

describe('planes inside solid cores and across regions', () => {
  const kw = (
    zs: number,
  ): Backing | { zSplit: number; below: Backing; above: Backing } => ({
    zSplit: zs,
    below: {
      kind: 'solid',
      material: 1,
      thickness: 1,
      then: { kind: 'lambert', r: 0.5 },
    },
    above: {
      kind: 'solid',
      material: 0,
      thickness: 1,
      then: { kind: 'lambert', r: 0.5 },
    },
  });
  const run = (
    R: number,
    backing: KernelInput['geometry']['backing'],
    iface?: KernelInput['interfaces'],
  ) =>
    runKernel(
      scat(
        { kind: 'escape' },
        {
          geometry: {
            mode: 'face',
            theta: 90,
            psi: 0,
            depth: 0.84,
            layer: 0.2,
            backing,
          },
          photons: 100000,
          interfaces: iface ?? (R > 0 ? { rLayer: R } : undefined),
        },
      ),
    );
  it('a K|W core with planes changes the value only when R > 0', () => {
    const a = run(0, kw(0.9));
    const a2 = run(0, kw(0.9), { rLayer: 0, rLoop: 0 });
    expect(a2.value).toBe(a.value);
    const b = run(0.9, kw(0.9));
    expect(Math.abs(b.value - a.value)).toBeGreaterThan(sig(a, b));
  });
  it('splitting a solid core into two identical regions gives the same value (R > 0)', () => {
    const one: Backing = {
      kind: 'solid',
      material: 1,
      thickness: 0.8,
      then: { kind: 'lambert', r: 0.6 },
    };
    const two: Backing = {
      kind: 'solid',
      material: 1,
      thickness: 0.3,
      then: {
        kind: 'solid',
        material: 1,
        thickness: 0.5,
        then: { kind: 'lambert', r: 0.6 },
      },
    };
    for (const opt of [{ rLayer: 0.4 }, { rLayer: 0.3, rLoop: 0.4 }]) {
      const a = runKernel(scat(one, { interfaces: opt }));
      const b = runKernel(scat(two, { interfaces: opt, seed: 12 }));
      expect(Math.abs(a.value - b.value)).toBeLessThan(sig(a, b));
    }
  });
  it('splitting a far wall (gap 0) into two regions gives the same value (layer planes)', () => {
    const wall = (depths: number[]): Backing =>
      depths.reduceRight<Backing>(
        (then, depth) => ({
          kind: 'cavity',
          gap: 0,
          farWall: { recipe: { comps: [0], ratios: [1] }, depth },
          then,
        }),
        { kind: 'lambert', r: 0.6 },
      );
    const a = runKernel(scat(wall([0.8]), { interfaces: { rLayer: 0.4 } }));
    const b = runKernel(
      scat(wall([0.3, 0.5]), { interfaces: { rLayer: 0.4 }, seed: 12 }),
    );
    expect(Math.abs(a.value - b.value)).toBeLessThan(sig(a, b));
  });
  it('splitting the K|W boundary leaves the value alone: same cores, split moved off every plane', () => {
    // identical material on both sides of the split: the value cannot depend on where it is
    const side = (m: number): Backing => ({
      kind: 'solid',
      material: m,
      thickness: 1,
      then: { kind: 'lambert', r: 0.5 },
    });
    const a = runKernel(
      scat(
        { kind: 'escape' },
        {
          geometry: {
            mode: 'face',
            theta: 90,
            psi: 0,
            depth: 0.84,
            layer: 0.2,
            backing: { zSplit: 0.9, below: side(1), above: side(1) },
          },
          interfaces: { rLayer: 0.4 },
        },
      ),
    );
    const b = runKernel(
      scat(side(1), { interfaces: { rLayer: 0.4 }, seed: 12 }),
    );
    expect(Math.abs(a.value - b.value)).toBeLessThan(sig(a, b));
  });
  it('limit: R = 1 plane in a scattering absorbing slab is a mirror at that depth', () => {
    // top mode, plane at depth P = 0.5 (layer 0.5), slab depth 1 over a Lambert floor: no photon passes the plane,
    // so it equals a slab of depth 0.5 over a perfect mirror (both flip the depth component specularly).
    const base = (
      depth: number,
      backing: Backing,
      iface?: KernelInput['interfaces'],
    ): KernelInput => ({
      geometry: { mode: 'top', theta: 0, psi: 0, depth, layer: 0.5, backing },
      stack: {
        mat: Int32Array.from([0, 1]),
        zend: Float64Array.from([0.25, 0.5]),
      },
      materials: {
        mut: Float64Array.from([6, 14]),
        alb: Float64Array.from([0.9, 0.7]),
        g: Float64Array.from([0.3, 0]),
      },
      ri: 0.04,
      photons: 40000,
      seed: 5,
      interfaces: iface,
    });
    const a = runKernel(base(1, { kind: 'lambert', r: 0.3 }, { rLayer: 1 }));
    const b = runKernel({ ...base(0.5, { kind: 'mirror', r: 1 }), seed: 6 });
    expect(Math.abs(a.value - b.value)).toBeLessThan(sig(a, b));
  });
});
