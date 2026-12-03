import { describe, expect, it } from 'vitest';
import { COSC } from '../mc';
import { type BackingSpec, defaultQuad, interp, solveSlab } from './ad';
import { type Case, type CaseBacking, slabCase, v1Run, v2Run } from './harness';
import {
  absorberOverMirror,
  beer,
  coneAverage,
  emptyOverLambert,
  semiInfiniteAlbedo,
  singleScatterReflect,
} from './refs';
import {
  ALPHA_CASE,
  ALPHA_COMBINED,
  SLOW,
  compareToValue,
  fisherCombine,
  seedList,
} from './stats';

/**
 * Exact references: closed forms (Beer-Lambert, Fresnel/Ri-only series, first-order scattering) and an
 * independent adding-doubling solution (verify/ad.ts) with boundary conditions matched to the kernels
 * (full entry transmission, constant specular internal reflectance Ri at the top surface).
 */
const SEEDS = seedList(SLOW ? 16 : 6);
const N = SLOW ? 80000 : 12000;
/**
 * Depth of the reference slabs. The Woodcock majorant is at least 60/mm and a back-reflector fold only
 * handles an overshoot smaller than the slab, so D * mumax must be large (here 30) for the kernels to be
 * exact; thinner slabs are exercised separately (see the thin-slab test). Optical thickness is set
 * through mu_t.
 */
const D = 0.5;
/** Top-down slab of optical thickness tau; thin and cheap when nothing folds back (escape backing). */
const slabFor = (
  tau: number,
  alb: number,
  ri: number,
  backing: CaseBacking,
  mode: 'top' | 'face' = 'top',
) =>
  backing.kind === 'lambert'
    ? // Lambert returns carry an O(mu_t / mumax) bias at the default majorant (knownIssues.test.ts), so
      // compare at a majorant well above mu_t.
      slabCase({
        mode,
        theta: 0,
        depth: tau / 40,
        mut: 40,
        alb,
        ri,
        backing,
        mumax: 1500,
      })
    : backing.kind === 'escape'
      ? slabCase({
          mode,
          theta: mode === 'top' ? 0 : 90,
          depth: tau / 40,
          mut: 40,
          alb,
          ri,
          backing,
        })
      : slabCase({
          mode,
          theta: mode === 'top' ? 0 : 90,
          depth: D,
          mut: tau / D,
          alb,
          ri,
          backing,
        });

const fmt = (c: ReturnType<typeof compareToValue>) =>
  `${c.a.mean.toFixed(5)}+-${c.a.se.toFixed(5)} vs ref ${c.b.mean.toFixed(5)} t=${c.t.toFixed(2)} p=${c.p.toExponential(2)}`;

interface Check {
  name: string;
  run: (seed: number) => number;
  ref: number;
  /** Relative uncertainty of the reference (adding-doubling discretisation). */
  refErr?: number;
}

/** Each estimate must match its exact reference (Student t per check, Fisher over the group). */
function verify(checks: Check[]) {
  const ps: number[] = [];
  const fails: string[] = [];
  for (const c of checks) {
    const r = compareToValue(SEEDS.map(c.run), c.ref, c.refErr);
    ps.push(r.p);
    if (process.env.VERIFY_VERBOSE) console.log(c.name, fmt(r));
    if (r.p < ALPHA_CASE) fails.push(`${c.name}: ${fmt(r)}`);
  }
  expect(fails, 'estimates that disagree with the reference').toEqual([]);
  expect(fisherCombine(ps)).toBeGreaterThan(ALPHA_COMBINED);
}

describe('pure absorber (albedo 0): Beer-Lambert and Ri-only values', () => {
  it('transmission of a purely absorbing slab is the cone average of exp(-tau / mu)', () => {
    const checks: Check[] = [];
    for (const [mode, theta] of [
      ['top', 0],
      ['face', 90],
    ] as const)
      for (const tau of [0.4, 2])
        for (const psi of [0, 35]) {
          const c: Case = {
            ...slabCase({
              mode,
              theta,
              depth: D,
              mut: tau / D,
              alb: 0,
              ri: 0,
              backing: { kind: 'escape' },
              psi,
            }),
          };
          const kin = { ...c };
          checks.push({
            name: `${mode} tau ${tau} psi ${psi}`,
            run: (s) => v2TransmitRun(kin, N, s),
            ref: coneAverage((mu) => beer(tau, mu), psi),
          });
        }
    verify(checks);
  });

  it('an escaping absorber reflects nothing at all (no stray reflection, Ri or not)', () => {
    for (const ri of [0, 0.6])
      for (const [mode, theta] of [
        ['top', 0],
        ['face', 90],
        ['face', 45],
      ] as const) {
        const c = slabCase({
          mode,
          theta,
          depth: 5,
          mut: 40,
          alb: 0,
          ri,
          backing: { kind: 'escape' },
        });
        expect(v2Run(c, 5000, 1)).toBe(0);
        if (mode === 'face') expect(v1Run(c, 20000, 1)).toBe(0);
      }
  });

  it('absorber over a mirror reflects only the Ri-geometric series of round trips', () => {
    const checks: Check[] = [];
    for (const [mode, theta] of SLOW
      ? ([
          ['top', 0],
          ['face', 90],
        ] as const)
      : ([['top', 0]] as const))
      for (const ri of [0, 0.6, 0.9])
        for (const [tau, r] of [
          [0.3, 1],
          [1.5, 1],
          [0.8, 0.8],
        ])
          for (const psi of [0, 35]) {
            const c = slabCase({
              mode,
              theta,
              depth: D,
              mut: tau / D,
              alb: 0,
              ri,
              backing: { kind: 'mirror', r },
              psi,
            });
            checks.push({
              name: `${mode} Ri ${ri} tau ${tau} r ${r} psi ${psi}`,
              run: (s) => v2Run(c, N, s),
              ref: coneAverage((mu) => absorberOverMirror(tau, mu, ri, r), psi),
            });
          }
    verify(checks);
  });

  it('v1 forward walk obeys the same absorber-over-mirror law on a wall', () => {
    const checks: Check[] = [];
    for (const ri of [0, 0.6])
      for (const tau of [0.3, 1.5]) {
        const c = slabCase({
          mode: 'face',
          theta: 90,
          depth: D,
          mut: tau / D,
          alb: 0,
          ri,
          backing: { kind: 'mirror', r: 1 },
        });
        checks.push({
          name: `v1 Ri ${ri} tau ${tau}`,
          run: (s) => v1Run(c, 4 * N, s),
          ref: coneAverage((mu) => absorberOverMirror(tau, mu, ri)),
        });
      }
    verify(checks);
  });

  it('medium-free slab: mirror returns everything, escape nothing, Lambert r(1-Ri)/(1-Ri r)', () => {
    const checks: Check[] = [];
    for (const ri of [0, 0.3, 0.6])
      for (const [mode, theta] of [
        ['top', 0],
        ['face', 90],
      ] as const) {
        const mk = (backing: CaseBacking) =>
          slabCase({ mode, theta, depth: 0.5, mut: 0, alb: 0.5, ri, backing });
        checks.push(
          {
            name: `${mode} mirror Ri ${ri}`,
            run: (s) => v2Run(mk({ kind: 'mirror', r: 1 }), N, s),
            ref: 1,
          },
          {
            name: `${mode} escape Ri ${ri}`,
            run: (s) => v2Run(mk({ kind: 'escape' }), 4000, s),
            ref: 0,
          },
        );
        if (mode === 'top')
          checks.push({
            name: `top lambert 0.6 Ri ${ri}`,
            run: (s) => v2Run(mk({ kind: 'lambert', r: 0.6 }), N, s),
            ref: emptyOverLambert(ri, 0.6),
          });
      }
    // Deterministic references (variance 0) cannot go through a t test.
    const exact = checks.filter(
      (c) => c.ref === 0 || c.name.includes('mirror'),
    );
    exact.forEach((c) =>
      SEEDS.forEach((s) => expect(c.run(s)).toBeCloseTo(c.ref, 9)),
    );
    verify(checks.filter((c) => !exact.includes(c)));
  });
});

describe('single-scattering limit (first-order analytic term)', () => {
  // Reflected fraction at low albedo, escaping slab, Ri 0: omega/2 int mu/(mu+mu0) (1 - e^{-tau(1/mu0+1/mu)}).
  // v2 keeps (roulette-unbiased) higher orders, an O(omega) relative bias, so omega is kept tiny.
  // v1 drops weights below 1e-4, i.e. everything after the second collision, at omega = 0.005.
  it('v2 reciprocal estimator: value/omega -> first-order term', () => {
    const omega = 0.004;
    const checks: Check[] = [];
    for (const [tau, psi] of [
      [0.5, 0],
      [2, 40],
      [8, 0],
    ]) {
      const c = slabCase({
        mode: 'top',
        depth: tau / 60,
        mut: 60,
        alb: omega,
        ri: 0,
        backing: { kind: 'escape' },
        psi,
      });
      checks.push({
        name: `top tau ${tau} psi ${psi}`,
        run: (s) => v2Run(c, 2 * N, s) / omega,
        ref: coneAverage((mu0) => singleScatterReflect(1, tau, mu0), psi),
      });
    }
    verifyRel(checks, 0.006);
  });
  it('v1 forward estimator on a wall', () => {
    const omega = 0.005;
    const checks: Check[] = [];
    for (const tau of [0.5, 2, 8]) {
      const c = slabCase({
        mode: 'face',
        theta: 90,
        depth: tau / 60,
        mut: 60,
        alb: omega,
        ri: 0,
        backing: { kind: 'escape' },
      });
      checks.push({
        name: `v1 wall tau ${tau}`,
        run: (s) => v1Run(c, 3 * N, s) / omega,
        ref: coneAverage((mu0) => singleScatterReflect(1, tau, mu0)),
      });
    }
    verifyRel(checks, 0.006);
  });
});

/**
 * Like verify, but each estimate may sit above the first-order value by up to `bias` (relative): the
 * allowed multiple-scattering contribution. Never below it.
 */
function verifyRel(checks: Check[], bias: number) {
  const fails: string[] = [];
  for (const c of checks) {
    const runs = SEEDS.map(c.run);
    const lo = compareToValue(runs, c.ref);
    const hi = compareToValue(runs, c.ref * (1 + bias));
    if (process.env.VERIFY_VERBOSE) console.log(c.name, fmt(lo));
    // Must not be below the exact first-order value, nor above first order plus the allowed bias.
    if (lo.t < 0 && lo.p < ALPHA_CASE)
      fails.push(`${c.name} below first order: ${fmt(lo)}`);
    if (hi.t > 0 && hi.p < ALPHA_CASE)
      fails.push(`${c.name} above first order + ${bias}: ${fmt(hi)}`);
  }
  expect(fails).toEqual([]);
}

function v2TransmitRun(c: Case, n: number, seed: number): number {
  return v2RunMode(c, n, seed, 'transmit');
}

import { runKernel } from '../v2/kernel';
import { v2Input } from './harness';
function v2RunMode(c: Case, n: number, seed: number, mode: 'transmit'): number {
  const inp = v2Input(c, n, seed);
  inp.geometry = { ...inp.geometry, mode };
  return runKernel(inp).value;
}

/** Adding-doubling reference value for the cone-in / all-out reflectance (or transmittance). */
const QUAD = defaultQuad(COSC);
function adValue(
  tau: number,
  omega: number,
  ri: number,
  b: BackingSpec,
  what: 'refl' | 'trans',
  psi = 0,
) {
  const res = solveSlab({ tau, omega, ri, backing: b }, QUAD);
  return coneAverage((mu) => interp(QUAD, res[what], mu), psi);
}

describe('slab diffuse reflectance and transmittance vs adding-doubling', () => {
  const backs: [string, CaseBacking, BackingSpec][] = [
    ['escape', { kind: 'escape' }, { kind: 'escape' }],
    ['mirror', { kind: 'mirror', r: 1 }, { kind: 'mirror', r: 1 }],
    ['mirror 0.6', { kind: 'mirror', r: 0.6 }, { kind: 'mirror', r: 0.6 }],
    ['lambert 0.8', { kind: 'lambert', r: 0.8 }, { kind: 'lambert', r: 0.8 }],
  ];
  const grid: [number, number][] = SLOW
    ? [
        [0.2, 0.5],
        [1, 0.9],
        [4, 0.99],
        [20, 0.9],
        [40, 0.999],
        [8, 0.2],
      ]
    : [
        [0.5, 0.9],
        [4, 0.99],
        [20, 0.9],
      ];
  it('reflectance R (cone in, all out), top-down slab, all backings, Ri 0 and 0.6', () => {
    const checks: Check[] = [];
    for (const [bn, kb, ab] of backs)
      for (const ri of [0, 0.6])
        for (const [tau, omega] of grid) {
          if (!SLOW && bn === 'mirror 0.6') continue;
          const c = slabFor(tau, omega, ri, kb);
          checks.push({
            name: `R ${bn} Ri ${ri} tau ${tau} omega ${omega}`,
            run: (s) => v2Run(c, N, s),
            ref: adValue(tau, omega, ri, ab, 'refl'),
            refErr: 2e-3,
          });
        }
    verify(checks);
  }, 3_600_000);

  it('transmittance T (bottom escapes of the transmit mode), Ri 0 and 0.6', () => {
    const checks: Check[] = [];
    for (const ri of [0, 0.6])
      for (const [tau, omega] of [
        [0.5, 0.9],
        [4, 0.99],
        [10, 0.8],
      ]) {
        const c = slabFor(tau, omega, ri, { kind: 'escape' });
        checks.push({
          name: `T Ri ${ri} tau ${tau} omega ${omega}`,
          run: (s) => v2TransmitRun(c, N, s),
          ref: adValue(tau, omega, ri, { kind: 'escape' }, 'trans'),
          refErr: 2e-3,
        });
      }
    verify(checks);
  }, 3_600_000);

  it('v1 forward walk on a wall matches the same AD values (mirror and escape)', () => {
    const checks: Check[] = [];
    for (const [bn, kb, ab] of backs.slice(0, 3))
      for (const ri of [0, 0.6])
        for (const [tau, omega] of [
          [0.5, 0.9],
          [4, 0.99],
        ]) {
          const c = slabFor(tau, omega, ri, kb, 'face');
          checks.push({
            name: `v1 wall R ${bn} Ri ${ri} tau ${tau} omega ${omega}`,
            run: (s) => v1Run(c, 4 * N, s),
            ref: adValue(tau, omega, ri, ab, 'refl'),
            refErr: 2e-3,
          });
        }
    verify(checks);
  }, 3_600_000);

  it('adding-doubling itself reproduces the Chandrasekhar semi-infinite albedo (reference self-check)', () => {
    const A = semiInfiniteAlbedo(0.9);
    const res = solveSlab(
      { tau: 80, omega: 0.9, ri: 0, backing: { kind: 'escape' } },
      QUAD,
    );
    for (const mu of [0.1, 0.3, 0.6, 0.95])
      expect(interp(QUAD, res.refl, mu)).toBeCloseTo(A(mu), 4);
    const cons = solveSlab(
      { tau: 20, omega: 1, ri: 0.6, backing: { kind: 'mirror', r: 1 } },
      QUAD,
    );
    cons.refl.forEach((v) => expect(v).toBeCloseTo(1, 3));
  });
});
