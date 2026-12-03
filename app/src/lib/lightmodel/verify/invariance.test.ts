import { describe, expect, it } from 'vitest';
import { COSC } from '../mc';
import { runKernel } from '../v2/kernel';
import type { Backing, KernelInput } from '../v2/types';
import { defaultQuad, interp, solveSlab } from './ad';
import {
  type Case,
  type CaseBacking,
  slabCase,
  v2Input,
  v2Run,
} from './harness';
import { coneAverage } from './refs';
import { ALPHA_CASE, SLOW, compare, compareToValue, seedList } from './stats';

/**
 * Invariances: transformations that must not change the answer. Each is compared with a Welch test over
 * independent seeds (or exactly, where the transformation leaves the random stream untouched).
 */
const SEEDS = seedList(SLOW ? 16 : 6);
const N = SLOW ? 60000 : 6000;

const val = (inp: KernelInput, seed: number) =>
  runKernel({ ...inp, seed }).value;
const withN = (inp: KernelInput): KernelInput => ({ ...inp, photons: N });

function same(name: string, a: KernelInput, b: KernelInput) {
  const r = compare(
    SEEDS.map((s) => val(a, 100 + s)),
    SEEDS.map((s) => val(b, 500 + s)),
  );
  if (process.env.VERIFY_VERBOSE)
    console.log(
      name,
      r.a.mean.toFixed(5),
      r.b.mean.toFixed(5),
      't',
      r.t.toFixed(2),
      'p',
      r.p.toExponential(2),
    );
  expect(r.p, `${name}: ${r.a.mean} vs ${r.b.mean}`).toBeGreaterThan(
    ALPHA_CASE,
  );
}

const GEOS: [string, 'face' | 'top', number][] = [
  ['wall', 'face', 90],
  ['roof 45', 'face', 45],
  ['slope 30', 'face', 30],
  ['top', 'top', 0],
];
const mk = (
  mode: 'face' | 'top',
  theta: number,
  extra: Partial<Parameters<typeof slabCase>[0]> = {},
): Case =>
  slabCase({
    mode,
    theta,
    depth: 1,
    mut: 30,
    alb: 0.9,
    ri: 0.3,
    backing: { kind: 'escape' },
    ...extra,
  });

describe('splitting a layer into identical sub-layers', () => {
  it('two identical sub-layers per layer reproduce the single sub-layer exactly', () => {
    for (const [, mode, theta] of GEOS)
      for (const ri of [0, 0.6]) {
        const a = mk(mode, theta, { ri, backing: { kind: 'mirror', r: 1 } });
        const b: Case = {
          ...a,
          fil: [0, 0, 0],
          zend: [0.2 / 3, (2 * 0.2) / 3, 0.2],
        };
        const ia = withN(v2Input(a, N, 7));
        const ib = withN(v2Input(b, N, 7));
        expect(runKernel(ib).value).toBeCloseTo(runKernel(ia).value, 12);
      }
  });
  it('splitting the depth into main region + solid backing of the same material agrees statistically', () => {
    for (const [name, mode, theta] of GEOS)
      for (const back of ['mirror', 'escape'] as const) {
        const tail: Backing =
          back === 'mirror' ? { kind: 'mirror', r: 1 } : { kind: 'escape' };
        const whole = mk(mode, theta, {
          depth: 1.2,
          ri: 0.3,
          backing: tail as CaseBacking,
        });
        const a = v2Input(whole, N, 1);
        const b = v2Input({ ...whole, depth: 0.5 }, N, 1);
        b.geometry = {
          ...b.geometry,
          backing: { kind: 'solid', material: 0, thickness: 0.7, then: tail },
        };
        same(`split ${name} ${back}`, a, b);
      }
  });
});

describe('method of images: mirror slab D = escaping slab 2D, reflected + transmitted', () => {
  // Unfolding the mirror gives a slab of thickness 2D lit from one side whose top-escapes plus
  // bottom-escapes equal the mirror slab's top-escapes. The transmit mode has no Ri at the bottom face, so
  // the equivalence holds for Ri = 0 only (not testable at Ri > 0 with this kernel).
  it('holds for top and wall geometries across albedo and thickness', () => {
    for (const [name, mode, theta] of [GEOS[0], GEOS[3]] as const)
      for (const [D, mut, alb] of [
        [0.4, 15, 0.9],
        [0.8, 40, 0.97],
        [0.3, 60, 0.5],
      ]) {
        const mirror = mk(mode, theta, {
          depth: D,
          mut,
          alb,
          ri: 0,
          backing: { kind: 'mirror', r: 1 },
        });
        const esc = mk(mode, theta, {
          depth: 2 * D,
          mut,
          alb,
          ri: 0,
          backing: { kind: 'escape' },
        });
        const m = SEEDS.map((s) => val(withN(v2Input(mirror, N, 1)), s));
        const r2 = SEEDS.map((s) => val(withN(v2Input(esc, N, 1)), 50 + s));
        const t2 = SEEDS.map((s) => {
          const i = withN(v2Input(esc, N, 1));
          i.geometry = { ...i.geometry, mode: 'transmit' };
          return val(i, 90 + s);
        });
        const both = r2.map((x, k) => x + t2[k]);
        const r = compare(m, both);
        if (process.env.VERIFY_VERBOSE)
          console.log(
            'images',
            name,
            D,
            r.a.mean.toFixed(5),
            r.b.mean.toFixed(5),
            r.p.toExponential(2),
          );
        expect(
          r.p,
          `${name} D ${D}: mirror ${r.a.mean} vs R+T ${r.b.mean}`,
        ).toBeGreaterThan(ALPHA_CASE);
      }
  });
});

describe('reciprocity: illumination and view directions swapped', () => {
  // v2 reads the radiance leaving at view tilt psi under diffuse light. Reciprocity says that equals the
  // reflected fraction of a collimated beam arriving from psi, which adding-doubling computes directly.
  // (v1 forward vs v2 reciprocal, the cone-in/cone-out swap, is covered in estimator.test.ts.)
  it('view at psi under diffuse light = collimated incidence at psi (AD), three backings', () => {
    const quad = defaultQuad(COSC);
    const backs: [CaseBacking, Parameters<typeof solveSlab>[0]['backing']][] = [
      [{ kind: 'escape' }, { kind: 'escape' }],
      [
        { kind: 'mirror', r: 0.8 },
        { kind: 'mirror', r: 0.8 },
      ],
      [
        { kind: 'lambert', r: 0.7 },
        { kind: 'lambert', r: 0.7 },
      ],
    ];
    for (const [kb, ab] of backs)
      for (const psi of [20, 50]) {
        const res = solveSlab(
          { tau: 3, omega: 0.9, ri: 0.4, backing: ab },
          quad,
        );
        const c = slabCase({
          mode: 'top',
          depth: 0.5,
          mut: 6,
          alb: 0.9,
          ri: 0.4,
          backing: kb,
          psi,
        });
        const r = compareToValue(
          SEEDS.map((s) => v2Run(c, N, s)),
          coneAverage((mu) => interp(quad, res.refl, mu), psi),
        );
        if (process.env.VERIFY_VERBOSE)
          console.log(
            'recip',
            kb.kind,
            psi,
            r.a.mean.toFixed(5),
            r.b.mean.toFixed(5),
            r.p.toExponential(2),
          );
        expect(
          r.p,
          `${kb.kind} psi ${psi}: ${r.a.mean} vs ${r.b.mean}`,
        ).toBeGreaterThan(ALPHA_CASE);
      }
  });
});

describe('translation and rotation', () => {
  it('face: sliding the illuminated window by whole layers changes nothing (staircase is periodic)', () => {
    for (const [name, mode, theta] of GEOS.slice(0, 3)) {
      const c = mk(mode, theta, { backing: { kind: 'mirror', r: 1 }, ri: 0.3 });
      const a = withN(v2Input(c, N, 1));
      a.geometry = { ...a.geometry, window: { z0: 0.2, z1: 0.4 } };
      const b = withN(v2Input(c, N, 1));
      b.geometry = { ...b.geometry, window: { z0: 3.0, z1: 3.2 } };
      same(`translate ${name}`, a, b);
    }
  });
  it('top: shifting a lateral window and its K|W edge by an arbitrary x changes nothing', () => {
    const e: Backing = { kind: 'escape' };
    const c = mk('top', 0, { ri: 0.3 });
    const mkw = (dx: number) => {
      const i = withN(v2Input(c, N, 1));
      i.geometry = {
        ...i.geometry,
        window: { x0: 1 + dx, x1: 3 + dx, xEdge: 2 + dx, left: e, right: e },
      };
      return i;
    };
    expect(val(mkw(7.31), 3)).toBeCloseTo(val(mkw(0), 3), 12);
  });
  it('rotation: wall (face, theta 90) equals flat slab (top, theta 0) for every backing, Ri and view tilt', () => {
    const backs: CaseBacking[] = [
      { kind: 'escape' },
      { kind: 'mirror', r: 1 },
      { kind: 'mirror', r: 0.6 },
      { kind: 'lambert', r: 0.8 },
    ];
    for (const backing of backs)
      for (const ri of SLOW ? [0, 0.6] : [0.6])
        for (const psi of [0, 40]) {
          const o = { depth: 0.3, mut: 10, alb: 0.9, ri, backing, psi };
          same(
            `rotate ${backing.kind} Ri ${ri} psi ${psi}`,
            withN(v2Input(slabCase({ mode: 'face', theta: 90, ...o }), N, 1)),
            withN(v2Input(slabCase({ mode: 'top', ...o }), N, 1)),
          );
        }
  });
  it('mirror image: view tilt +psi and -psi agree', () => {
    for (const [, mode, theta] of [GEOS[0], GEOS[3]])
      same(
        `psi sign ${mode}`,
        withN(v2Input(mk(mode, theta, { psi: 45 }), N, 1)),
        withN(v2Input(mk(mode, theta, { psi: -45 }), N, 1)),
      );
  });
});

describe('Henyey-Greenstein g = 0 is isotropic', () => {
  it('g = 0 equals the near-isotropic HG branch (g = 1.5e-3) and differs from g = 0.6', () => {
    for (const [name, mode, theta] of [GEOS[0], GEOS[1], GEOS[3]]) {
      const base = {
        depth: 0.5,
        mut: 30,
        alb: 0.95,
        ri: 0.3,
        backing: { kind: 'escape' } as CaseBacking,
      };
      const g0 = withN(v2Input(slabCase({ mode, theta, ...base, g: 0 }), N, 1));
      same(
        `g0 vs g~0 ${name}`,
        g0,
        withN(v2Input(slabCase({ mode, theta, ...base, g: 1.5e-3 }), N, 1)),
      );
      const forward = compare(
        SEEDS.map((s) => val(g0, s)),
        SEEDS.map((s) =>
          val(
            withN(v2Input(slabCase({ mode, theta, ...base, g: 0.6 }), N, 1)),
            s,
          ),
        ),
      );
      // Forward scattering lets more light through a thin slab: reflectance must drop clearly.
      expect(forward.diff).toBeGreaterThan(0);
      expect(forward.p).toBeLessThan(1e-6);
    }
  });
});
