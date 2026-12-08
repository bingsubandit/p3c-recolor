import { describe, expect, it } from 'vitest';
import fixture from '../../../../tests/fixtures/kernel_v2_ref.json';
import { runKernel } from './kernel';
import type {
  Backing,
  KernelGradFlags,
  KernelInput,
  KernelStack,
  ObsGeometry,
} from './types';

// MC tests for the v2 kernel (WS2). Photon counts are chosen so each test runs in a few seconds.

interface Mats {
  mut: number[];
  alb: number[];
  g: number[];
}
interface Stack {
  mat: number[];
  zend: number[];
}
const stk = (s: Stack): KernelStack => ({
  mat: Int32Array.from(s.mat),
  zend: Float64Array.from(s.zend),
});
const mats = (m: Mats) => ({
  mut: Float64Array.from(m.mut),
  alb: Float64Array.from(m.alb),
  g: Float64Array.from(m.g),
});

const MIRROR1: Backing = { kind: 'mirror', r: 1 };
const lossless = (
  mode: ObsGeometry['mode'],
  theta: number,
  psi: number,
  backing: Backing,
  depth = 1.2,
): KernelInput => ({
  geometry: { mode, theta, psi, depth, layer: 0.2, backing },
  stack: stk({ mat: [0, 1], zend: [0.1, 0.2] }),
  materials: mats({ mut: [60, 25], alb: [1, 1], g: [0, 0.3] }),
  ri: 0,
  photons: 20000,
  seed: 1,
});

describe('energy conservation (lossless slab: albedo 1, perfect back reflector)', () => {
  // Reciprocal estimator: every photon that enters leaves through the macro surface with its full weight,
  // so the read is 1.00 for every geometry that has no absorbing or escaping backing, with Ri 0 and 0.6.
  // (An escaping backing is checked below: reflected + transmitted = 1.)
  const geos: [string, ObsGeometry['mode'], number, number][] = [
    ['wall 90', 'face', 90, 0],
    ['roof 45', 'face', 45, 0],
    ['roof 45 psi 45', 'face', 45, 45],
    ['wall 90 psi 20', 'face', 90, 20],
    ['top', 'top', 0, 0],
    ['top psi 45', 'top', 0, 45],
  ];
  for (const ri of [0, 0.6])
    for (const [name, mode, theta, psi] of geos)
      it(`${name}, Ri ${ri} reads 1.00`, () => {
        const inp = lossless(mode, theta, psi, MIRROR1);
        inp.ri = ri;
        inp.photons = 4000;
        const v = runKernel(inp).value;
        expect(v).toBeGreaterThan(0.995);
        expect(v).toBeLessThan(1.005);
      });
  for (const ri of [0, 0.6])
    it(`cavity and lambert backings stay lossless, Ri ${ri}`, () => {
      const far = { recipe: { comps: [0], ratios: [1] }, depth: 1.2 };
      for (const [mode, theta, back] of [
        [
          'face',
          90,
          {
            kind: 'cavity',
            gap: 4,
            farWall: far,
            then: { kind: 'mirror', r: 1 },
          },
        ],
        [
          'top',
          0,
          {
            kind: 'cavity',
            gap: 4,
            farWall: far,
            then: { kind: 'lambert', r: 1 },
          },
        ],
        [
          'top',
          0,
          {
            kind: 'solid',
            material: 1,
            thickness: 2,
            then: { kind: 'lambert', r: 1 },
          },
        ],
      ] as [ObsGeometry['mode'], number, Backing][]) {
        const inp = lossless(mode, theta, 10, back);
        inp.ri = ri;
        inp.photons = 3000;
        const v = runKernel(inp).value;
        expect(v).toBeGreaterThan(0.995);
        expect(v).toBeLessThan(1.005);
      }
    });
  it('reflected + transmitted = 1 for a slab with an escaping bottom', () => {
    for (const ri of [0, 0.6]) {
      const r = lossless('top', 0, 0, { kind: 'escape' }, 0.8);
      r.ri = ri;
      r.photons = 4000;
      const t = {
        ...r,
        geometry: { ...r.geometry, mode: 'transmit' as const },
      };
      const sum = runKernel(r).value + runKernel(t).value;
      expect(sum).toBeGreaterThan(0.999);
      expect(sum).toBeLessThan(1.001);
    }
  });
  it('absorption lowers the result and is monotone in albedo', () => {
    const v = (a: number) => {
      const inp = lossless('face', 90, 0, MIRROR1);
      inp.ri = 0.6;
      inp.materials.alb.fill(a);
      inp.photons = 8000;
      return runKernel(inp).value;
    };
    expect(v(0.9)).toBeLessThan(v(0.99));
    expect(v(0.99)).toBeLessThan(1);
  });
});

describe('orientation', () => {
  it('a homogeneous thick solo reads the same at theta 90 and theta 0', () => {
    const m = mats({ mut: [30], alb: [0.9], g: [0] });
    const stack = stk({ mat: [0], zend: [0.2] });
    const thick: Backing = {
      kind: 'solid',
      material: 0,
      thickness: 30,
      then: { kind: 'escape' },
    };
    const run = (mode: 'face' | 'top', theta: number, seed: number) =>
      runKernel({
        geometry: {
          mode,
          theta,
          psi: 0,
          depth: 1.2,
          layer: 0.2,
          backing: thick,
        },
        stack,
        materials: m,
        ri: 0.6,
        photons: 60000,
        seed,
      }).value;
    const wall = run('face', 90, 3);
    const top = run('top', 0, 4);
    expect(Math.abs(wall - top) / top).toBeLessThan(0.02);
  });
});

// ---- parity with the Python reference (tools/kernel_ref.py) ----
interface RefCase {
  name: string;
  geometry: ObsGeometry;
  stack: Stack;
  farStack?: Stack;
  materials: Mats;
  ri: number;
  ref: { value: number; se: number };
}

describe('parity with the Python reference (fixed cpk.py / kern.py::top)', () => {
  for (const c of fixture.cases as unknown as RefCase[])
    it(c.name, () => {
      const seeds = 8;
      const n = 25000;
      const vals: number[] = [];
      for (let s = 0; s < seeds; s++)
        vals.push(
          runKernel({
            geometry: c.geometry,
            stack: stk(c.stack),
            farStack: c.farStack ? stk(c.farStack) : undefined,
            materials: mats(c.materials),
            ri: c.ri,
            photons: n,
            seed: 7000 + s,
          }).value,
        );
      const mean = vals.reduce((a, b) => a + b, 0) / seeds;
      const sd = Math.sqrt(
        vals.reduce((a, b) => a + (b - mean) ** 2, 0) / (seeds - 1),
      );
      const se = Math.sqrt((sd * sd) / seeds + c.ref.se * c.ref.se);
      // 3 sigma of the combined MC error (plus a floor of 0.4 % against an underestimated sd from 8 seeds)
      expect(Math.abs(mean - c.ref.value)).toBeLessThan(
        3 * se + 0.004 * c.ref.value,
      );
    });
});

// ---- likelihood-ratio gradients vs central finite differences with common random numbers ----
const FARW = { recipe: { comps: [0], ratios: [1] }, depth: 1.2 };
const GMATS: Mats = {
  mut: [22, 40, 9],
  alb: [0.96, 0.5, 0.85],
  g: [0.1, 0, 0.3],
};
const GSTACK = stk({ mat: [0, 2, 1], zend: [0.07, 0.14, 0.2] });
const TMATS: Mats = {
  mut: [10, 16, 6],
  alb: [0.97, 0.8, 0.93],
  g: [0.1, 0, 0.3],
};
// geometries whose gradients are checked with the translucent materials (the others use GMATS)
const translucent = new Set(['translucent wall over mirror']);
const gradGeos: Record<string, ObsGeometry> = {
  'translucent wall over mirror': {
    mode: 'face',
    theta: 90,
    psi: 0,
    depth: 0.3,
    layer: 0.2,
    backing: { kind: 'mirror' },
  },
  'wall over cavity with far wall': {
    mode: 'face',
    theta: 90,
    psi: 0,
    depth: 1.0,
    layer: 0.2,
    backing: {
      kind: 'cavity',
      gap: 3,
      farWall: FARW,
      then: { kind: 'mirror' },
    },
  },
  'roof 45 psi 20 over solid core': {
    mode: 'face',
    theta: 45,
    psi: 20,
    depth: 0.8,
    layer: 0.2,
    backing: {
      kind: 'solid',
      material: 1,
      thickness: 4,
      then: { kind: 'mirror' },
    },
  },
  'top tile over K|W base': {
    mode: 'top',
    theta: 0,
    psi: 5,
    depth: 0.6,
    layer: 0.2,
    backing: { kind: 'escape' },
    window: {
      x0: -3,
      x1: 3,
      xEdge: 0,
      left: {
        kind: 'solid',
        material: 1,
        thickness: 3,
        then: { kind: 'lambert', r: 0.9 },
      },
      right: {
        kind: 'solid',
        material: 0,
        thickness: 3,
        then: { kind: 'lambert', r: 0.9 },
      },
    },
  },
};

type Param = { key: string; h: number; mat?: number };
const params: Param[] = [
  { key: 'mut', mat: 0, h: 1.5 },
  { key: 'mut', mat: 1, h: 2.5 },
  { key: 'mut', mat: 2, h: 1 },
  { key: 'alb', mat: 0, h: 0.015 },
  { key: 'alb', mat: 1, h: 0.05 },
  { key: 'alb', mat: 2, h: 0.03 },
  { key: 'g', mat: 0, h: 0.1 },
  { key: 'g', mat: 2, h: 0.1 },
  { key: 'ri', h: 0.08 },
  { key: 'rback', h: 0.03 },
];

function lr(inp: KernelInput, p: Param): { value: number; grad: number } {
  const flags: KernelGradFlags = {
    mut: p.key === 'mut',
    alb: p.key === 'alb',
    g: p.key === 'g',
    ri: p.key === 'ri',
    rback: p.key === 'rback',
  };
  const o = runKernel({ ...inp, grad: flags });
  const grad =
    p.key === 'mut'
      ? o.dMut![p.mat!]
      : p.key === 'alb'
        ? o.dAlb![p.mat!]
        : p.key === 'g'
          ? o.dG![p.mat!]
          : p.key === 'ri'
            ? o.dRi!
            : o.dRback!;
  return { value: o.value, grad };
}

function shifted(inp: KernelInput, p: Param, delta: number): KernelInput {
  const m = {
    mut: Float64Array.from(inp.materials.mut),
    alb: Float64Array.from(inp.materials.alb),
    g: Float64Array.from(inp.materials.g),
  };
  let ri = inp.ri;
  let rback = inp.rback ?? 0.9;
  if (p.key === 'mut') m.mut[p.mat!] += delta;
  else if (p.key === 'alb') m.alb[p.mat!] += delta;
  else if (p.key === 'g') m.g[p.mat!] += delta;
  else if (p.key === 'ri') ri += delta;
  else rback += delta;
  return { ...inp, materials: m, ri, rback };
}

describe('likelihood-ratio gradients vs central finite differences (CRN)', () => {
  const seeds = 8;
  for (const [name, geometry] of Object.entries(gradGeos)) {
    it(
      name,
      () => {
        const base: KernelInput = {
          geometry,
          stack: GSTACK,
          farStack: GSTACK,
          materials: mats(translucent.has(name) ? TMATS : GMATS),
          ri: 0.5,
          rback: 0.9,
          photons: 12000,
          seed: 0,
          // fixed majorant so a shifted mu_t does not change the flight-length sampling
          mumax: 70,
        };
        for (const p of params) {
          // skip parameters this geometry does not use
          if (p.key === 'rback' && !translucent.has(name)) continue;
          const d: number[] = [];
          const fds: number[] = [];
          const lrs: number[] = [];
          for (let s = 0; s < seeds; s++) {
            const inp = { ...base, seed: 100 + s };
            const a = lr(inp, p).grad;
            const hi = runKernel(shifted(inp, p, p.h)).value;
            const lo = runKernel(shifted(inp, p, -p.h)).value;
            const fd = (hi - lo) / (2 * p.h);
            lrs.push(a);
            fds.push(fd);
            d.push(a - fd);
          }
          const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
          const md = mean(d);
          const sd = Math.sqrt(
            d.reduce((a, b) => a + (b - md) ** 2, 0) / (seeds - 1),
          );
          const se = sd / Math.sqrt(seeds);
          const scale = Math.abs(mean(fds));
          // 3 sigma of the 8-seed difference, plus 3 % of the gradient for the FD truncation error
          const tol = 3 * se + 0.03 * scale + 1e-4;
          expect(
            Math.abs(md),
            `${p.key}${p.mat ?? ''}: LR ${mean(lrs).toFixed(5)} FD ${mean(fds).toFixed(5)} se ${se.toFixed(5)}`,
          ).toBeLessThan(tol);
        }
      },
      120_000,
    );
  }
});

describe('throughput', () => {
  it('logs microseconds per photon per geometry', () => {
    const rows: string[] = [];
    const cases: [string, ObsGeometry][] = [
      ['wall/cavity', gradGeos['wall over cavity with far wall']],
      ['roof 45', gradGeos['roof 45 psi 20 over solid core']],
      ['top/wedge', gradGeos['top tile over K|W base']],
      [
        'skin/K core',
        {
          mode: 'face',
          theta: 90,
          psi: 0,
          depth: 0.42,
          layer: 0.2,
          backing: {
            kind: 'solid',
            material: 1,
            thickness: 10,
            then: { kind: 'escape' },
          },
        },
      ],
    ];
    for (const [name, geometry] of cases) {
      const n = 20000;
      const t0 = performance.now();
      const o = runKernel({
        geometry,
        stack: GSTACK,
        farStack: GSTACK,
        materials: mats(GMATS),
        ri: 0.5,
        rback: 0.9,
        photons: n,
        seed: 9,
      });
      const dt = performance.now() - t0;
      rows.push(
        `${name}: ${((dt * 1000) / n).toFixed(2)} us/photon, ${(n / (dt / 1000)).toFixed(0)} photons/s, ${(o.steps / n).toFixed(0)} steps/photon`,
      );
    }
    console.log(`kernel throughput\n${rows.join('\n')}`);
    expect(rows.length).toBe(4);
  });
});

describe('estimator variance', () => {
  const inp = (seed: number, baseline?: boolean): KernelInput => ({
    geometry: gradGeos['roof 45 psi 20 over solid core'],
    stack: GSTACK,
    farStack: GSTACK,
    materials: mats(GMATS),
    ri: 0.5,
    photons: 1500,
    seed,
    grad: { mut: true, alb: false, g: false, ri: true, rback: false },
    ...(baseline === undefined ? {} : { baseline }),
  });
  const stats = (v: number[]) => {
    const m = v.reduce((a, b) => a + b) / v.length;
    return {
      m,
      var: v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1),
    };
  };

  it('reports the Monte Carlo variance of its value', () => {
    const outs = Array.from({ length: 30 }, (_, s) => runKernel(inp(500 + s)));
    const across = stats(outs.map((o) => o.value)).var;
    const own = stats(outs.map((o) => o.variance!)).m;
    // 30 seeds: the sample variance is within about +-50 % of the truth
    expect(own / across).toBeGreaterThan(0.6);
    expect(own / across).toBeLessThan(1.6);
  });

  it('the control variate keeps the gradient and does not raise its variance', () => {
    const on = Array.from({ length: 30 }, (_, s) => runKernel(inp(700 + s)));
    const off = Array.from({ length: 30 }, (_, s) =>
      runKernel(inp(700 + s, false)),
    );
    for (const pick of [
      (o: (typeof on)[0]) => o.dRi!,
      (o: (typeof on)[0]) => o.dMut![0],
    ]) {
      const a = stats(on.map(pick)),
        b = stats(off.map(pick));
      // same expectation (within 3 standard errors of the difference)
      expect(Math.abs(a.m - b.m)).toBeLessThan(
        3 * Math.sqrt((a.var + b.var) / 30),
      );
      expect(a.var).toBeLessThan(1.2 * b.var);
    }
  });
});

describe('staircase outer surface', () => {
  // a flight that crosses a layer and then leaves through the top of a step must really get out: with long flights
  // (majorant at mu_t) and short ones (30 times it) the same surface must reflect the same
  it('does not depend on the majorant', () => {
    const value = (mumax: number) =>
      [7, 8, 9].reduce(
        (sum, seed) =>
          sum +
          runKernel({
            geometry: {
              mode: 'face',
              theta: 45,
              psi: -30,
              depth: 1.26,
              layer: 0.2,
              backing: { kind: 'escape' },
            },
            stack: { mat: Int32Array.of(0), zend: Float64Array.of(0.2) },
            materials: {
              mut: Float64Array.of(2),
              alb: Float64Array.of(0.95),
              g: Float64Array.of(0),
            },
            ri: 0.6,
            photons: 200000,
            seed,
            mumax,
          }).value,
        0,
      );
    expect(Math.abs(value(2) / value(60) - 1)).toBeLessThan(0.012);
  });
});
