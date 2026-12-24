import { describe, expect, it } from 'vitest';
import modelJson from '../../../../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import { modelFromJson, stack, type ModelJson } from '../model';
import { type Case, slabCase, v2Run } from './harness';
import { oracleStaircase } from './oracle';
import {
  ALPHA_CASE,
  compare,
  compareToValue,
  seedList,
  summarise,
} from './stats';

/**
 * The sloped, mirror-backed face against an independent tracer (oracle.ts, no shared code with either kernel).
 * With the geometric (sawtooth) mirror the problem is reciprocal: the forward walk and the adjoint walk of the oracle
 * estimate one number, and the engine (adjoint) must read it. With the per-layer fold of the shipped v1 kernel it is not
 * reciprocal (control below). Tolerances are Welch tests over seeds, so they come from the Monte Carlo standard errors.
 */
const SEEDS = seedList(6);
const N_ORACLE = 150_000;
const N_ENGINE = 20_000;
// the single material of the reciprocity test (mu_t 1.35, albedo 0.966), the printed wall geometry
const MAT = { mut: 1.35, alb: 0.966 };
const GEOM = { layer: 0.2, depth: 1.2, ri: 0.6, rback: 0.935 };

const oracle = (
  theta: number,
  dir: 'forward' | 'adjoint',
  backing: 'sawtooth' | 'fold',
  n = N_ORACLE,
) =>
  SEEDS.map(
    (seed) =>
      oracleStaircase({
        theta,
        layer: GEOM.layer,
        depth: GEOM.depth,
        ri: GEOM.ri,
        rback: GEOM.rback,
        backing,
        direction: dir,
        mut: [MAT.mut],
        alb: [MAT.alb],
        zend: [GEOM.layer],
        photons: n,
        seed,
      }).value,
  );
const engineCase = (theta: number): Case =>
  slabCase({
    mode: 'face',
    theta,
    layer: GEOM.layer,
    depth: GEOM.depth,
    ri: GEOM.ri,
    ...MAT,
    backing: { kind: 'mirror', r: GEOM.rback },
  });
const engine = (c: Case, mumax?: number) =>
  SEEDS.map((s) => v2Run({ ...c, mumax }, N_ENGINE, 100 + s));

describe('sloped face with a mirror behind: reciprocity and the oracle', () => {
  for (const theta of [10, 30, 60]) {
    it(`theta ${theta}: oracle forward = oracle adjoint = engine (geometric mirror)`, () => {
      const f = oracle(theta, 'forward', 'sawtooth');
      const a = oracle(theta, 'adjoint', 'sawtooth');
      const e = engine(engineCase(theta));
      const fa = compare(f, a);
      const ea = compare(e, a);
      expect(fa.p, `forward ${fa.a.mean} adjoint ${fa.b.mean}`).toBeGreaterThan(
        ALPHA_CASE,
      );
      expect(ea.p, `engine ${ea.a.mean} oracle ${ea.b.mean}`).toBeGreaterThan(
        ALPHA_CASE,
      );
    }, 600_000);
  }

  it('the engine does not move with the majorant (the fold did)', () => {
    const c = engineCase(30);
    const lo = compare(engine(c, 20), engine(c, 300));
    expect(lo.p, `${lo.a.mean} vs ${lo.b.mean}`).toBeGreaterThan(ALPHA_CASE);
  }, 600_000);

  it('control: the per-layer fold is not reciprocal at 30 degrees', () => {
    const r = compare(
      oracle(30, 'forward', 'fold'),
      oracle(30, 'adjoint', 'fold'),
    );
    expect(r.p, `forward ${r.a.mean} adjoint ${r.b.mean}`).toBeLessThan(
      ALPHA_CASE,
    );
  }, 600_000);

  it('M80/Y20, red, 30 degrees reads 0.678 +- 0.001 in the engine and in the oracle', () => {
    const m = modelFromJson(modelJson as unknown as ModelJson);
    const { fil, zend } = stack([1, 2], [0.8, 0.2], m.layer);
    const mut = m.filaments.map((f) => f.mut[0]);
    const alb = m.filaments.map((f) => f.alb[0]);
    const c: Case = {
      name: 'M80/Y20 red 30',
      mode: 'face',
      theta: 30,
      layer: m.layer,
      depth: 1.2,
      fil,
      zend,
      mut,
      alb,
      ri: m.ri,
      backing: { kind: 'mirror', r: m.rback },
    };
    // 0.678 is quoted to the third digit with +- 0.001: that is the reference's own uncertainty
    const ref = 0.678;
    const refRelErr = 0.001 / ref;
    const e = compareToValue(
      SEEDS.map((s) => v2Run(c, 60_000, 200 + s)),
      ref,
      refRelErr,
    );
    expect(e.p, `engine ${e.a.mean} +- ${e.a.se}`).toBeGreaterThan(ALPHA_CASE);
    expect(Math.abs(e.diff), 'within the quoted 0.001 plus 3 se').toBeLessThan(
      0.001 + 3 * e.a.se,
    );
    const o = compareToValue(
      SEEDS.map(
        (seed) =>
          oracleStaircase({
            theta: 30,
            layer: m.layer,
            depth: 1.2,
            ri: m.ri,
            rback: m.rback,
            backing: 'sawtooth',
            direction: 'adjoint',
            mut: fil.map((k) => mut[k]),
            alb: fil.map((k) => alb[k]),
            zend,
            photons: 200_000,
            seed,
          }).value,
      ),
      ref,
      refRelErr,
    );
    expect(o.p, `oracle ${o.a.mean} +- ${o.a.se}`).toBeGreaterThan(ALPHA_CASE);
  }, 600_000);
});

/**
 * A sloped wall thinner than one riser run (D < w = P / tan(theta)) with a mirror behind: the back planes of
 * neighbouring layers no longer overlap, so part of every back tread is open to the air and a photon from the outside can
 * meet the mirror. D = 0.1 mm at 0.2 mm layers is thinner than w at 30 and 45 degrees (0.346 and 0.200 mm).
 */
describe('thin sloped wall (D < w) with a mirror behind', () => {
  const D_THIN = 0.1;
  const thinOracle = (
    theta: number,
    direction: 'forward' | 'adjoint',
    over: { alb?: number; rback?: number; depth?: number } = {},
  ) =>
    SEEDS.map(
      (seed) =>
        oracleStaircase({
          theta,
          layer: GEOM.layer,
          depth: over.depth ?? D_THIN,
          ri: GEOM.ri,
          rback: over.rback ?? GEOM.rback,
          backing: 'sawtooth',
          direction,
          mut: [MAT.mut],
          alb: [over.alb ?? MAT.alb],
          zend: [GEOM.layer],
          photons: N_ORACLE,
          seed,
        }).value,
    );
  const thinEngine = (
    theta: number,
    over: { alb?: number; rback?: number; depth?: number } = {},
  ) =>
    engine(
      slabCase({
        mode: 'face',
        theta,
        layer: GEOM.layer,
        depth: over.depth ?? D_THIN,
        ri: GEOM.ri,
        mut: MAT.mut,
        alb: over.alb ?? MAT.alb,
        backing: { kind: 'mirror', r: over.rback ?? GEOM.rback },
      }),
    );

  for (const theta of [30, 45]) {
    it(`theta ${theta}: oracle forward = oracle adjoint = engine`, () => {
      expect(D_THIN).toBeLessThan(
        GEOM.layer / Math.tan((theta * Math.PI) / 180),
      );
      const f = thinOracle(theta, 'forward');
      const a = thinOracle(theta, 'adjoint');
      const e = thinEngine(theta);
      const fa = compare(f, a);
      const ea = compare(e, a);
      expect(fa.p, `forward ${fa.a.mean} adjoint ${fa.b.mean}`).toBeGreaterThan(
        ALPHA_CASE,
      );
      expect(ea.p, `engine ${ea.a.mean} oracle ${ea.b.mean}`).toBeGreaterThan(
        ALPHA_CASE,
      );
    }, 600_000);

    it(`theta ${theta}: albedo 1 and a perfect mirror lose no light`, () => {
      const lossless = { alb: 1, rback: 1 };
      for (const [name, runs] of [
        ['oracle adjoint', thinOracle(theta, 'adjoint', lossless)],
        ['engine', thinEngine(theta, lossless)],
      ] as const) {
        const c = compareToValue(runs, 1);
        expect(c.p, `${name} ${c.a.mean} +- ${c.a.se}`).toBeGreaterThan(
          ALPHA_CASE,
        );
      }
    }, 600_000);

    it(`theta ${theta}: D to 0 with albedo 0 and a perfect mirror returns the light`, () => {
      // Nothing scatters, so the only loss is the extinction along the film's paths: it is first order in mu_t D. The
      // loss at D is therefore ten times the loss at D / 10, and it goes to 0 with D.
      const mirror = { alb: 0, rback: 1 };
      const D_SMALL = 1e-4;
      const D_LARGE = 1e-3;
      const lossOf = (runs: number[]) => runs.map((v) => 1 - v);
      for (const [name, small, large] of [
        [
          'oracle',
          thinOracle(theta, 'adjoint', { ...mirror, depth: D_SMALL }),
          thinOracle(theta, 'adjoint', { ...mirror, depth: D_LARGE }),
        ],
        [
          'engine',
          thinEngine(theta, { ...mirror, depth: D_SMALL }),
          thinEngine(theta, { ...mirror, depth: D_LARGE }),
        ],
      ] as const) {
        const ratio = compare(
          lossOf(small).map((l) => (l * D_LARGE) / D_SMALL),
          lossOf(large),
        );
        expect(
          ratio.p,
          `${name} loss ${ratio.a.mean} at ${D_SMALL} (scaled) vs ${ratio.b.mean} at ${D_LARGE}`,
        ).toBeGreaterThan(ALPHA_CASE);
        expect(
          summarise(small).mean,
          `${name} value at ${D_SMALL}`,
        ).toBeGreaterThan(0.99);
      }
    }, 600_000);
  }
});
