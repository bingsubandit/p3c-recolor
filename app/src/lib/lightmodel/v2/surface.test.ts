// Stage 3C G3 (refracting surface, air gap) and G7 (diffuser terminal) of the kernel, and their adding-doubling
// oracle. Tolerances are the Monte Carlo sd with a Bonferroni z over the family of comparisons below (testStats.ts),
// plus, where adding-doubling is compared, its own discretisation error read from its convergence in the node count.
import { describe, expect, it } from 'vitest';
import {
  externalDiffuseReflectance,
  fresnelAir,
  fresnelInside,
  fresnelUnpolarised,
  internalDiffuseReflectance,
  refractCosine,
} from '../../internalReflectance';
import { COSC } from '../mc';
import { adDiffuseTransmittance, adValue } from './ad';
import { runKernel } from './kernel';
import { Family } from './testStats';
import type { Backing, KernelInput, KernelOutput } from './types';
import {
  effectiveDiffuser,
  fHowellB3,
  fPointToRect,
  fPointToWindow,
  lateralSubset,
} from './viewFactor';

const SIN2 = 1 - COSC * COSC;
const N_PETG_LIKE = 1.57;
/** the number of Monte Carlo comparisons made below (each `fam.agree`); the family z follows from it */
const FAMILY = 64;
const fam = new Family(FAMILY);

function slab(o: {
  mode?: 'top' | 'transmit';
  backing: Backing;
  mut?: number;
  alb?: number;
  g?: number;
  depth?: number;
  n?: number;
  ri?: number;
  psi?: number;
  photons?: number;
  seed?: number;
  lambertWeight?: boolean;
}): KernelInput {
  return {
    geometry: {
      mode: o.mode ?? 'top',
      theta: 0,
      psi: o.psi ?? 0,
      depth: o.depth ?? 0.6,
      layer: 0.2,
      backing: o.backing,
    },
    stack: { mat: Int32Array.of(0), zend: Float64Array.of(0.2) },
    materials: {
      mut: Float64Array.of(o.mut ?? 3),
      alb: Float64Array.of(o.alb ?? 0.9),
      g: Float64Array.of(o.g ?? 0),
    },
    ri: o.ri ?? 0.5,
    photons: o.photons ?? 400_000,
    seed: o.seed ?? 5,
    lambertWeight: o.lambertWeight ?? true,
    ...(o.n === undefined ? {} : { surface: { n: o.n } }),
  };
}

const same = (a: KernelOutput, b: KernelOutput) =>
  JSON.stringify({ ...a, diffuser: undefined }) ===
  JSON.stringify({ ...b, diffuser: undefined });

/** Average of f(cosine outside) over the camera cone as the kernel samples it (weight uz / c0), tilted by psi degrees. */
function coneAverage(psiDeg: number, f: (muOutside: number) => number) {
  const cps = Math.cos((psiDeg * Math.PI) / 180);
  const sps = Math.sin((psiDeg * Math.PI) / 180);
  const NS = 600;
  const NP = psiDeg === 0 ? 1 : 360;
  let num = 0;
  let den = 0;
  for (let a = 0; a < NS; a++) {
    const s2 = (SIN2 * (a + 0.5)) / NS;
    const c0 = Math.sqrt(1 - s2);
    const r0 = Math.sqrt(s2);
    for (let b = 0; b < NP; b++) {
      const ph = ((b + 0.5) * 2 * Math.PI) / NP;
      const uz = -r0 * Math.cos(ph) * sps + c0 * cps;
      if (uz <= 1e-6) continue;
      const wgt = uz / c0;
      num += wgt * f(uz);
      den += wgt;
    }
  }
  return num / den;
}

describe('Fresnel law of the refracting surface', () => {
  it('matches the external law and total internal reflection', () => {
    const n = N_PETG_LIKE;
    // light inside at the inside cosine c leaves at the air-side angle with sin = n sin(inside)
    for (const c of [1, 0.95, 0.85, 0.7, 0.5]) {
      const s = n * Math.sqrt(1 - c * c);
      const want = s >= 1 ? 1 : fresnelUnpolarised(n, Math.asin(s));
      expect(fresnelInside(n, c)).toBeCloseTo(want, 12);
    }
    // the same value from air at the refracted angle (reciprocity), at normal incidence ((n-1)/(n+1))^2
    for (const ca of [1, 0.9, 0.7, 0.4])
      expect(fresnelAir(n, ca)).toBeCloseTo(
        fresnelInside(n, refractCosine(n, ca)),
        12,
      );
    expect(fresnelAir(n, 1)).toBeCloseTo(((n - 1) / (n + 1)) ** 2, 12);
    expect(fresnelInside(n, Math.sqrt(1 - 1 / (n * n)) - 1e-6)).toBe(1);
    expect(fresnelInside(1, 0.3)).toBe(0);
  });

  it('has the cosine-weighted mean internalDiffuseReflectance(n)', () => {
    for (const n of [1.2, 1.45, 1.57, 1.8]) {
      // integral_0^1 2 mu R(mu) dmu with the step at the critical cosine split out (Gauss-Legendre per piece)
      const muC = Math.sqrt(1 - 1 / (n * n));
      const piece = (a: number, b: number) => {
        const K = 4000;
        let s = 0;
        for (let i = 0; i < K; i++) {
          // substitution mu = a + (b - a) u^2 removes the square-root singularity at the critical cosine
          const u = (i + 0.5) / K;
          const mu = a + (b - a) * u * u;
          s += 2 * mu * fresnelInside(n, mu) * (b - a) * 2 * u;
        }
        return s / K;
      };
      const mean = piece(0, muC) + piece(muC, 1);
      expect(mean).toBeCloseTo(internalDiffuseReflectance(n), 5);
    }
  });
});

describe('opt-in and identities, bit for bit', () => {
  it('without the flag, the legacy kernel (numbers recorded from the kernel before this change)', () => {
    const stack = {
      mat: Int32Array.of(0, 1),
      zend: Float64Array.of(0.1, 0.2),
    };
    const materials = {
      mut: Float64Array.of(4, 12),
      alb: Float64Array.of(0.9, 0.5),
      g: Float64Array.of(0.2, 0),
    };
    const run = (mode: 'top' | 'transmit', backing: Backing): KernelOutput =>
      runKernel({
        geometry: { mode, theta: 0, psi: 5, depth: 0.8, layer: 0.2, backing },
        stack,
        materials,
        ri: 0.55,
        photons: 20000,
        seed: 3,
        lambertWeight: true,
      });
    const a = run('top', { kind: 'lambert', r: 0.7 });
    expect(a.value).toBe(0.06137543543841262);
    expect(a.variance).toBe(0.0000010008141500772578);
    expect(a.steps).toBe(1435748);
    expect(run('top', { kind: 'escape' }).value).toBe(0.06137340360023388);
    expect(run('transmit', { kind: 'escape' }).value).toBe(
      0.005529833414360952,
    );
  });

  it('n = 1 is the legacy kernel with ri = 0', () => {
    for (const mode of ['top', 'transmit'] as const)
      for (const backing of [
        { kind: 'escape' },
        { kind: 'lambert', r: 0.7 },
        { kind: 'mirror', r: 0.8 },
      ] as Backing[])
        for (const lw of [true, false]) {
          const base = {
            mode,
            backing,
            lambertWeight: lw,
            ri: 0,
            photons: 20000,
          };
          const legacy = runKernel(slab(base));
          const surf = runKernel(slab({ ...base, n: 1 }));
          expect(same(surf, legacy), `${mode} ${backing.kind} ${lw}`).toBe(
            true,
          );
        }
  });

  it('an air gap at n = 1 is the bonded Lambert backing', () => {
    for (const lw of [true, false]) {
      const base = { lambertWeight: lw, ri: 0, photons: 20000 };
      const bonded = runKernel(
        slab({ ...base, backing: { kind: 'lambert', r: 0.8 } }),
      );
      const air = runKernel(
        slab({
          ...base,
          n: 1,
          backing: { kind: 'air', then: { kind: 'lambert', r: 0.8 } },
        }),
      );
      expect(same(air, bonded)).toBe(true);
    }
  });

  it('the diffuser at r = 0 is `escape`, exactly', () => {
    for (const n of [undefined, N_PETG_LIKE]) {
      const base = { mode: 'transmit' as const, n, photons: 20000 };
      const esc = runKernel(slab({ ...base, backing: { kind: 'escape' } }));
      const d0 = runKernel(
        slab({ ...base, backing: { kind: 'diffuser', r: 0 } }),
      );
      expect(same(d0, esc)).toBe(true);
      expect(d0.diffuser?.ts).toBe(esc.value);
    }
  });

  it('a surface with the anchor, in a face, or an air gap without it is refused', () => {
    const inp = slab({ backing: { kind: 'escape' }, n: 1.5 });
    expect(() =>
      runKernel({
        ...inp,
        geometry: { ...inp.geometry, mode: 'face', theta: 90 },
      }),
    ).toThrow(/surface/);
    expect(() =>
      runKernel({
        ...inp,
        anchor: { mut: Float64Array.of(3), ri: 0.5, rLayer: 0, rLoop: 0 },
      }),
    ).toThrow(/surface/);
    expect(() =>
      runKernel(
        slab({ backing: { kind: 'air', then: { kind: 'lambert', r: 1 } } }),
      ),
    ).toThrow(/surface/);
  });
});

describe('physical identities of the refracting slab (Monte Carlo against closed forms)', () => {
  // Beer-Lambert and Stokes (multiple reflections between two faces): per direction T = (1-R)^2 tau / (1 - R^2 tau^2),
  // tau = exp(-mu_a t / mu_inside); both faces see the same R(theta) (Fresnel is symmetric), averaged over the cone.
  const stokes = (n: number, mua: number, t: number, psi = 0) =>
    coneAverage(psi, (mo) => {
      const R = fresnelAir(n, mo);
      const tau = Math.exp((-mua * t) / refractCosine(n, mo));
      return ((1 - R) * (1 - R) * tau) / (1 - R * R * tau * tau);
    });

  for (const [n, mua, t, psi] of [
    [1.5, 0.4, 1, 0],
    [N_PETG_LIKE, 0.15, 2, 0],
    [N_PETG_LIKE, 0.3, 2, 30],
    [1.3, 0.6, 0.8, 40],
  ]) {
    it(`absorbing slab, n ${n}, mu_a ${mua}, t ${t}, psi ${psi}: Beer-Lambert and Stokes`, () => {
      const out = runKernel(
        slab({
          mode: 'transmit',
          backing: { kind: 'escape' },
          mut: mua,
          alb: 0,
          depth: t,
          n,
          psi,
        }),
      );
      const r = fam.agree(
        'stokes',
        out.value,
        out.variance!,
        stokes(n, mua, t, psi),
      );
      expect(r.ok, r.msg).toBe(true);
    });
  }

  it('without absorption the transmittance is (1 - R0) / (1 + R0) per direction, cone averaged', () => {
    const n = N_PETG_LIKE;
    // closed form at normal incidence (the formula of the design note), then the cone average
    const R0 = ((n - 1) / (n + 1)) ** 2;
    expect((1 - R0) / (1 + R0)).toBeCloseTo(0.906, 3);
    const want = coneAverage(0, (mo) => {
      const R = fresnelAir(n, mo);
      return (1 - R) / (1 + R);
    });
    const out = runKernel(
      slab({
        mode: 'transmit',
        backing: { kind: 'escape' },
        mut: 0,
        alb: 0,
        n,
      }),
    );
    const r = fam.agree('(1-R)/(1+R)', out.value, out.variance!, want);
    expect(r.ok, r.msg).toBe(true);
  });

  it('albedo 1 with escape: reflected + transmitted + the specular entry reflection = 1', () => {
    for (const n of [1.3, N_PETG_LIKE]) {
      const base = { n, alb: 1, mut: 3, depth: 0.6, photons: 150_000 };
      const refl = runKernel(
        slab({ ...base, backing: { kind: 'escape' }, seed: 1 }),
      );
      const trans = runKernel(
        slab({
          ...base,
          mode: 'transmit',
          backing: { kind: 'escape' },
          seed: 2,
        }),
      );
      // the value excludes the specular reflection of the source at the top face (the rig keeps the mirror dark)
      const spec = coneAverage(0, (mo) => fresnelAir(n, mo));
      const r = fam.agree(
        `R+T+spec n=${n}`,
        refl.value + trans.value + spec,
        refl.variance! + trans.variance!,
        1,
      );
      expect(r.ok, r.msg).toBe(true);
    }
  });

  it('an air gap over a perfect paper returns all the light that entered', () => {
    for (const n of [1.3, N_PETG_LIKE]) {
      const out = runKernel(
        slab({
          n,
          alb: 1,
          mut: 3,
          depth: 0.6,
          photons: 150_000,
          lambertWeight: true,
          backing: { kind: 'air', then: { kind: 'lambert', r: 1 } },
        }),
      );
      const spec = coneAverage(0, (mo) => fresnelAir(n, mo));
      const r = fam.agree(
        `air r_b=1 n=${n}`,
        out.value + spec,
        out.variance!,
        1,
      );
      expect(r.ok, r.msg).toBe(true);
    }
  });

  it('the external diffuse reflectance closes the series of the air gap (r_e from the cone-free quadrature)', () => {
    const n = N_PETG_LIKE;
    // Lambert light in air meets the underside with the mean R = r_e, so a paper of r_b = 1 returns it all:
    // sum over the series (1 - r_e) / (1 - r_e) = 1; here only that r_e is the cosine-weighted mean of R
    expect(externalDiffuseReflectance(n)).toBeCloseTo(
      1 - (1 - internalDiffuseReflectance(n)) * n * n,
      6,
    );
  });
});

describe('the diffuser terminal: T(r) = T_s / (1 - r R_s)', () => {
  const base = { mode: 'transmit' as const, n: N_PETG_LIKE, photons: 250_000 };
  const probe = runKernel(
    slab({ ...base, seed: 7, backing: { kind: 'diffuser', r: 0.5 } }),
  );

  it('reports (T_s, R_s) and the curve follows from them', () => {
    const d = probe.diffuser!;
    expect(d.ts).toBeGreaterThan(0);
    expect(d.rs).toBeGreaterThan(0);
    const curve = [0, 0.25, 0.5, 0.75, 1].map((r) =>
      runKernel(
        slab({
          ...base,
          seed: 100 + Math.round(10 * r),
          backing: { kind: 'diffuser', r },
        }),
      ),
    );
    curve.forEach((o, i) => {
      const r = [0, 0.25, 0.5, 0.75, 1][i];
      const pred = d.ts / (1 - r * d.rs);
      // delta method for ts / (1 - r rs), the probe's own variances (independent seeds)
      const dTs = 1 / (1 - r * d.rs);
      const dRs = (d.ts * r) / (1 - r * d.rs) ** 2;
      const vp = dTs * dTs * d.tsVar + dRs * dRs * d.rsVar;
      const c = fam.agree(`curve r=${r}`, o.value, o.variance!, pred, vp);
      expect(c.ok, c.msg).toBe(true);
    });
    // T rises with r (each step must be at least minus its own noise)
    for (let i = 1; i < curve.length; i++) {
      const dv = curve[i].value - curve[i - 1].value;
      const sd = Math.sqrt(curve[i].variance! + curve[i - 1].variance!);
      expect(dv, `step ${i}`).toBeGreaterThan(-fam.z * sd);
    }
    expect(curve[4].value).toBeGreaterThan(curve[0].value);
  });

  it('the pair is the same when measured at another r', () => {
    const other = runKernel(
      slab({ ...base, seed: 8, backing: { kind: 'diffuser', r: 1 } }),
    ).diffuser!;
    const a = fam.agree(
      'ts',
      other.ts,
      other.tsVar,
      probe.diffuser!.ts,
      probe.diffuser!.tsVar,
    );
    const b = fam.agree(
      'rs',
      other.rs,
      other.rsVar,
      probe.diffuser!.rs,
      probe.diffuser!.rsVar,
    );
    expect(a.ok, a.msg).toBe(true);
    expect(b.ok, b.msg).toBe(true);
  });

  it('without a surface the return enters directly (no air gap)', () => {
    const o = runKernel(
      slab({
        mode: 'transmit',
        photons: 400_000,
        backing: { kind: 'diffuser', r: 0.6 },
      }),
    );
    const d = o.diffuser!;
    const pred = d.ts / (1 - 0.6 * d.rs);
    const c = fam.agree('legacy diffuser', o.value, o.variance!, pred, 0);
    // the ratio estimator is the same photons: it must be exact up to the roulette-free weights
    expect(c.ok, c.msg).toBe(true);
  });
});

describe('adding-doubling oracle of the same configurations', () => {
  /** AD at 32 nodes and its distance to 16 nodes: the discretisation error that Monte Carlo is allowed on top */
  const ad = (inp: KernelInput) => {
    const hi = adValue(inp, { n: 32 });
    const lo = adValue(inp, { n: 16 });
    return { value: hi.value, slack: Math.abs(hi.value - lo.value), hi };
  };
  const cases: [string, Parameters<typeof slab>[0]][] = [
    [
      'transmit escape',
      { mode: 'transmit', backing: { kind: 'escape' }, n: 1.57 },
    ],
    ['reflect escape', { backing: { kind: 'escape' }, n: 1.57 }],
    [
      'reflect bonded lambert',
      { backing: { kind: 'lambert', r: 0.8 }, n: 1.57 },
    ],
    [
      'air gap over lambert',
      { backing: { kind: 'air', then: { kind: 'lambert', r: 0.8 } }, n: 1.57 },
    ],
    [
      'air gap, tilted cone',
      {
        backing: { kind: 'air', then: { kind: 'lambert', r: 0.9 } },
        n: 1.45,
        psi: 25,
        mut: 2,
        alb: 0.8,
        depth: 0.8,
      },
    ],
    [
      'scattering with g',
      {
        backing: { kind: 'air', then: { kind: 'lambert', r: 0.8 } },
        n: 1.57,
        g: 0.3,
      },
    ],
    [
      'transmit n 1.3 thin',
      { mode: 'transmit', backing: { kind: 'escape' }, n: 1.3, depth: 0.3 },
    ],
    [
      'diffuser r 0.6',
      { mode: 'transmit', backing: { kind: 'diffuser', r: 0.6 }, n: 1.57 },
    ],
    [
      'diffuser, specular share 0.8',
      {
        mode: 'transmit',
        backing: { kind: 'diffuser', r: 0.7, specular: 0.8 },
        n: 1.57,
      },
    ],
    [
      'diffuser without a surface',
      { mode: 'transmit', backing: { kind: 'diffuser', r: 0.6 } },
    ],
    [
      'transmit without a surface (legacy)',
      { mode: 'transmit', backing: { kind: 'escape' }, ri: 0.6 },
    ],
  ];
  for (const [name, o] of cases)
    it(`${name}: Monte Carlo agrees with AD`, () => {
      const inp = slab({ ...o, photons: 300_000, seed: 21 });
      const out = runKernel(inp);
      const a = ad(inp);
      const r = fam.agree(name, out.value, out.variance!, a.value, 0, a.slack);
      expect(r.ok, r.msg).toBe(true);
      if (out.diffuser && a.hi.diffuser) {
        const t = fam.agree(
          `${name} ts`,
          out.diffuser.ts,
          out.diffuser.tsVar,
          a.hi.diffuser.ts,
          0,
          a.slack,
        );
        expect(t.ok, t.msg).toBe(true);
        const s = fam.agree(
          `${name} rs`,
          out.diffuser.rs,
          out.diffuser.rsVar,
          a.hi.diffuser.rs,
          0,
          a.slack,
        );
        expect(s.ok, s.msg).toBe(true);
      }
    });
});

describe('turning the slab over', () => {
  it('gives the same diffuse transmittance (two materials, the order of the layers swapped)', () => {
    const materials = {
      mut: Float64Array.of(3, 9),
      alb: Float64Array.of(0.9, 0.5),
      g: Float64Array.of(0, 0),
    };
    const mk = (
      first: number,
      second: number,
      tFirst: number,
      tSecond: number,
    ) =>
      ({
        geometry: {
          mode: 'transmit',
          theta: 0,
          psi: 0,
          depth: tFirst,
          layer: 0.2,
          backing: {
            kind: 'solid',
            material: second,
            thickness: tSecond,
            then: { kind: 'escape' },
          },
        },
        stack: { mat: Int32Array.of(first), zend: Float64Array.of(0.2) },
        materials,
        ri: 0.5,
        photons: 300_000,
        seed: first + 31,
        surface: { n: N_PETG_LIKE },
      }) satisfies KernelInput;
    const up = mk(0, 1, 0.5, 0.3);
    const down = mk(1, 0, 0.3, 0.5);
    // reciprocity: for diffuse light from the front (cosine weighted, to everything behind) the slab and the slab
    // turned over transmit the same; adding-doubling gives it to its own precision (the node count's convergence)
    const dd = (inp: KernelInput, n: number) =>
      adDiffuseTransmittance(inp, { n });
    const slack = Math.abs(dd(up, 32) - dd(up, 16));
    expect(Math.abs(dd(up, 32) - dd(down, 32))).toBeLessThanOrEqual(
      2 * slack + 1e-9,
    );
    // and the Monte Carlo of each orientation (the 19.5 degree camera cone is not diffuse, so the two cone values
    // differ) agrees with adding-doubling in its own orientation
    for (const inp of [up, down]) {
      const o = runKernel(inp);
      const a = adValue(inp, { n: 32 }).value;
      const s2 = Math.abs(a - adValue(inp, { n: 16 }).value);
      const r = fam.agree('flip cone', o.value, o.variance!, a, 0, s2);
      expect(r.ok, r.msg).toBe(true);
    }
  });
});

describe('view factors of the diffuser aperture (Howell B-3)', () => {
  it('equals a direct quadrature of the differential element to a rectangle', () => {
    // dF = cos t1 cos t2 / (pi s^2) dA2, the element and the rectangle parallel at the distance c
    const direct = (a: number, b: number, c: number) => {
      const K = 1500;
      let sum = 0;
      for (let i = 0; i < K; i++)
        for (let j = 0; j < K; j++) {
          const x = ((i + 0.5) * a) / K;
          const y = ((j + 0.5) * b) / K;
          const s2 = x * x + y * y + c * c;
          sum += (c * c) / (Math.PI * s2 * s2);
        }
      return (sum * a * b) / (K * K);
    };
    for (const [a, b, c] of [
      [6, 6, 1.2],
      [3, 8, 1.2],
      [6, 6, 2.4],
      [1, 1, 5],
    ])
      expect(fHowellB3(a, b, c)).toBeCloseTo(direct(a, b, c), 5);
  });

  it('the factor algebra: the whole plane is 1, parts add up, offset points are symmetric', () => {
    expect(fPointToRect(-1e4, 1e4, -1e4, 1e4, 1)).toBeCloseTo(1, 3);
    expect(fPointToRect(-2, 3, -1, 4, 1.2)).toBeCloseTo(
      fPointToRect(-2, 0.5, -1, 4, 1.2) + fPointToRect(0.5, 3, -1, 4, 1.2),
      12,
    );
    expect(fPointToWindow(12, 1.2, 2, 3)).toBeCloseTo(
      fPointToWindow(12, 1.2, -2, -3),
      12,
    );
    // a point under the window's edge sees less of it than the centre does
    expect(fPointToWindow(12, 1.2, 5, 0)).toBeLessThan(fPointToWindow(12, 1.2));
  });

  it('is the effective r of a tile on the 1.2 mm mask over a 12 mm window', () => {
    const e = effectiveDiffuser(0.8, { window: 12, gap: 1.2 });
    expect(e.f).toBeGreaterThan(0.9);
    expect(e.f).toBeLessThan(1);
    expect(e.r).toBeCloseTo(0.8 * e.f, 12);
    // the image at twice the distance is seen less completely
    expect(e.specular).toBeLessThan(e.f);
    expect(e.specular).toBeGreaterThan(0.8);
  });

  it('the TIR lateral step 2 t tan(theta_c) against half the window', () => {
    const n = N_PETG_LIKE;
    const a = lateralSubset(1, n, 12);
    expect(a.step).toBeCloseTo(2 * Math.tan(Math.asin(1 / n)), 12);
    expect(a.inSubset).toBe(true);
    expect(lateralSubset(6, n, 12).inSubset).toBe(false);
  });
});

describe('the Bonferroni family', () => {
  it('did not exceed the family size declared for z', () => {
    expect(fam.count).toBeLessThanOrEqual(FAMILY);
  });
});
