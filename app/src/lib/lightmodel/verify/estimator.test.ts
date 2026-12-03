import { describe, expect, it } from 'vitest';
import { Rng } from '../mc';
import {
  type Case,
  type CaseBacking,
  slabCase,
  supportedByV1,
  v1Run,
  v2Run,
} from './harness';
import {
  ALPHA_CASE,
  ALPHA_COMBINED,
  SLOW,
  compare,
  fisherCombine,
  seedList,
} from './stats';

/**
 * Estimator agreement. v1 is a forward walk (Lambertian light in, radiance tallied in the camera cone);
 * v2 is reciprocal (camera-cone light in, every escape counted). By reciprocity they estimate the same
 * number in every geometry both support. Total flux is identical for a correct and for a direction-biased
 * kernel, so only this cross-check (and the angular checks) can see a wrong escape direction.
 */
const SEEDS = seedList(SLOW ? 16 : 6);
/** v1 tallies only the cone (about 1 photon in 10), so it gets more photons for a comparable error bar. */
const V1_BOOST = 3;
const N = SLOW ? 40000 : 10000;

const wall = (
  o: Partial<Parameters<typeof slabCase>[0]> & {
    depth: number;
    mut: number;
    alb: number;
    ri: number;
    backing: CaseBacking;
  },
) => slabCase({ mode: 'face', theta: 90, ...o });

function agree(c: Case, n = N, seeds = SEEDS) {
  const a = seeds.map((s) => v1Run(c, V1_BOOST * n, s));
  const b = seeds.map((s) => v2Run(c, n, 1000 + s));
  return compare(a, b);
}

const fmt = (c: ReturnType<typeof compare>) =>
  `v1 ${c.a.mean.toFixed(4)}+-${c.a.se.toFixed(4)} v2 ${c.b.mean.toFixed(4)}+-${c.b.se.toFixed(4)} t=${c.t.toFixed(2)} p=${c.p.toExponential(2)}`;

function checkAll(cases: Case[], n = N, seeds = SEEDS) {
  const ps: number[] = [];
  const fails: string[] = [];
  for (const c of cases) {
    const r = agree(c, n, seeds);
    ps.push(r.p);
    if (process.env.VERIFY_VERBOSE) console.log(c.name, fmt(r));
    if (r.p < ALPHA_CASE) fails.push(`${c.name}: ${fmt(r)}`);
  }
  expect(fails, 'cases where v1 and v2 disagree').toEqual([]);
  expect(
    fisherCombine(ps),
    'combined evidence of a small systematic offset',
  ).toBeGreaterThan(ALPHA_COMBINED);
}

const MIRROR: CaseBacking = { kind: 'mirror', r: 1 };
const ESCAPE: CaseBacking = { kind: 'escape' };

describe('v1 forward vs v2 reciprocal: curated geometries', () => {
  // Geometry axes: wall / 45 deg roof / 30 deg slope; backings mirror (r 1 and 0.7) / escape / filament
  // core; Ri 0 and 0.6; thin and thick; low to high albedo.
  const cases: Case[] = [];
  for (const ri of [0, 0.6]) {
    cases.push(
      wall({ depth: 1.2, mut: 30, alb: 0.9, ri, backing: MIRROR }),
      slabCase({
        mode: 'face',
        theta: 45,
        depth: 1.2,
        mut: 30,
        alb: 0.9,
        ri,
        backing: MIRROR,
      }),
      slabCase({
        mode: 'face',
        theta: 30,
        depth: 1.2,
        mut: 30,
        alb: 0.9,
        ri,
        backing: ESCAPE,
      }),
      wall({ depth: 0.15, mut: 20, alb: 0.8, ri, backing: ESCAPE }),
      wall({ depth: 3, mut: 40, alb: 0.99, ri, backing: ESCAPE }),
      slabCase({
        mode: 'face',
        theta: 45,
        depth: 0.6,
        mut: 80,
        alb: 0.5,
        ri,
        backing: { kind: 'mirror', r: 0.7 },
      }),
    );
  }
  const core: Case = {
    name: 'wall over a scattering core',
    mode: 'face',
    theta: 90,
    layer: 0.2,
    depth: 0.6,
    fil: [0, 1],
    zend: [0.1, 0.2],
    mut: [25, 70],
    alb: [0.7, 0.97],
    ri: 0.6,
    backing: { kind: 'core', material: 1 },
  };
  cases.push(core, {
    ...core,
    name: 'roof over a scattering core',
    theta: 45,
    ri: 0,
  });
  it('all supported geometries agree (Welch t per case, Fisher over the set)', () => {
    cases.forEach((c) => expect(supportedByV1(c)).toBe(true));
    checkAll(cases);
  }, 120_000);
});

/** Random geometries from a fixed seed list. */
function randomCase(seed: number): Case {
  const r = new Rng(seed);
  const u = (a: number, b: number) => a + (b - a) * r.random();
  const pick = <T,>(xs: T[]) => xs[Math.floor(r.random() * xs.length)];
  const nm = 1 + Math.floor(r.random() * 3);
  const layer = u(0.1, 0.3);
  const nsub = 1 + Math.floor(r.random() * 3);
  const zend = Array.from({ length: nsub }, (_, i) => (layer * (i + 1)) / nsub);
  const mut = Array.from({ length: nm }, () =>
    Math.exp(u(Math.log(8), Math.log(120))),
  );
  const alb = Array.from(
    { length: nm },
    () => 1 - Math.exp(u(Math.log(0.002), Math.log(0.6))),
  );
  const fil = zend.map(() => Math.floor(r.random() * nm));
  const bk = pick(['mirror', 'mirror1', 'escape', 'core']);
  const backing: CaseBacking =
    bk === 'mirror'
      ? { kind: 'mirror', r: u(0.3, 1) }
      : bk === 'mirror1'
        ? { kind: 'mirror', r: 1 }
        : bk === 'escape'
          ? { kind: 'escape' }
          : { kind: 'core', material: Math.floor(r.random() * nm) };
  const depth = Math.exp(u(Math.log(0.1), Math.log(3)));
  return {
    name: `random seed ${seed}: theta ${'x'}`,
    mode: 'face',
    theta: pick([90, 90, 75, 60, 45, 35, 25]),
    layer,
    depth,
    fil,
    zend,
    mut,
    alb,
    ri: pick([0, 0, 0.3, 0.6, u(0, 0.8)]),
    backing,
  };
}

describe.skipIf(!SLOW)('v1 vs v2 on random geometries (VERIFY_SLOW)', () => {
  const seeds = Array.from({ length: 60 }, (_, i) => 9001 + i);
  it('agree on 60 geometries drawn from a fixed seed list', () => {
    const cases = seeds.map((s) => {
      const c = randomCase(s);
      c.name = `seed ${s} theta ${c.theta} D ${c.depth.toFixed(2)} Ri ${c.ri.toFixed(2)} ${c.backing.kind} mut ${c.mut.map((m) => m.toFixed(0))} alb ${c.alb.map((a) => a.toFixed(3))}`;
      return c;
    });
    checkAll(cases, 60000, seedList(16));
  }, 3_600_000);
});

describe.skipIf(!SLOW)('v1 vs v2 on a full grid (VERIFY_SLOW)', () => {
  it('theta x backing x Ri x thickness x albedo', () => {
    const cases: Case[] = [];
    for (const theta of [90, 60, 45, 30])
      for (const backing of [
        MIRROR,
        ESCAPE,
        { kind: 'mirror', r: 0.5 } as CaseBacking,
      ])
        for (const ri of [0, 0.6])
          for (const [depth, mut] of [
            [0.1, 15],
            [1, 40],
            [3, 80],
          ])
            for (const alb of [0.3, 0.9, 0.995])
              cases.push(
                slabCase({
                  mode: 'face',
                  theta,
                  depth,
                  mut,
                  alb,
                  ri,
                  backing,
                  name: `theta ${theta} ${backing.kind} Ri ${ri} D ${depth} mut ${mut} alb ${alb}`,
                }),
              );
    checkAll(cases, 40000, seedList(12));
  }, 3_600_000);
});
