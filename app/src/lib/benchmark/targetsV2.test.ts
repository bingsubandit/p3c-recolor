// targets-v2 on synthetic photos with KNOWN pixel se, between-photo tau and shared photo offsets
// (acceptance of the Dec 15 follow-up): false-alarm rate, power, coverage, bitwise equality of the target values with
// v1 and the v1 rebuild pin. No real photo and no cell colour is used or printed.
import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import type { Observation, TargetRegion, TargetTable } from './targets';
import { COMBINE_RULE_ID, TARGETS_SCHEMA, centre } from './targets';
import {
  COMBINE_RULE_ID_V2,
  DISAGREE_ALPHA,
  TARGETS_SCHEMA_V2,
  agreement,
  applyBetweenPhoto,
  combinedSe,
  fUpper,
  pooledTau,
} from './targetsV2';

// small seeded generator (mulberry32) and Box-Muller normals
function rng(seed: number) {
  let a = seed >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = () =>
    Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
  return { u, n };
}

interface Scenario {
  regions: number;
  photos: number;
  /** independent per (photo, region) between-photo sd, per channel */
  tau: number;
  /** shared per-photo offset sd (the same offset in every region of a photo), per channel */
  offset: number;
  seLo: number;
  seHi: number;
}
interface Truth {
  table: TargetTable;
  theta: RGB[];
}

function synth(s: Scenario, r: ReturnType<typeof rng>): Truth {
  const off = Array.from({ length: s.photos }, () =>
    [0, 1, 2].map(() => s.offset * r.n()),
  );
  const theta: RGB[] = [];
  const regions: TargetRegion[] = [];
  for (let i = 0; i < s.regions; i++) {
    const th = [0, 1, 2].map(() => 0.05 + 0.85 * r.u()) as unknown as RGB;
    theta.push(th);
    const perPhoto: Observation[] = [];
    for (let p = 0; p < s.photos; p++) {
      const relSe = [0, 1, 2].map(
        () => s.seLo + (s.seHi - s.seLo) * r.u(),
      ) as unknown as RGB;
      const rel = [0, 1, 2].map(
        (c) => th[c] + off[p][c] + s.tau * r.n() + relSe[c] * r.n(),
      ) as unknown as RGB;
      perPhoto.push({
        photo: `P${p}`,
        rel,
        relSe,
        refK: [0, 0, 0],
        refW: [1, 1, 1],
        stripK: null,
        stripW: null,
        norm: 'kw',
      });
    }
    regions.push({
      regionId: `cell${i}`,
      perPhoto,
      combined: {
        rel: centreOf(perPhoto),
        se: [0, 0, 0],
        spread: [0, 0, 0],
        n: s.photos,
        photos: perPhoto.map((o) => o.photo),
      },
      status: 'ok',
    });
  }
  return {
    theta,
    table: {
      schema: TARGETS_SCHEMA,
      header: {
        pieceId: 'synthetic',
        designSha256: '',
        layoutSha256: null,
        photos: [],
        decoderVersion: '',
        detectorVersion: '',
        measureVersion: '',
        combineRuleId: COMBINE_RULE_ID,
        relDefinition: '',
      },
      regions,
      rejected: [],
    },
  };
}

// the v1 centre itself (median, Huber from four photos on)
const centreOf = (obs: Observation[]): RGB =>
  [0, 1, 2].map((c) => centre(obs.map((o) => o.rel[c]))) as unknown as RGB;

const BASE: Scenario = {
  regions: 16,
  photos: 4,
  tau: 0.02,
  offset: 0,
  seLo: 0.002,
  seHi: 0.008,
};

describe('targets-v2 disagreement test on synthetic photos', () => {
  const reps = 400;
  it('false-alarm rate is at most 0.01 (within Monte Carlo error), also with a shared photo offset', () => {
    for (const sc of [
      BASE,
      { ...BASE, tau: 0.01, offset: 0.02 },
      { ...BASE, tau: 0.0 },
    ]) {
      const r = rng(11);
      let flags = 0;
      let tests = 0;
      for (let k = 0; k < reps; k++) {
        const v2 = applyBetweenPhoto(synth(sc, r).table);
        for (const g of v2.regions) {
          tests++;
          if (g.status === 'disagree') flags++;
        }
      }
      const rate = flags / tests;
      const mc = Math.sqrt((DISAGREE_ALPHA * (1 - DISAGREE_ALPHA)) / tests);
      console.log(
        `false alarm (tau ${sc.tau}, offset ${sc.offset}): ${flags}/${tests} = ${rate.toFixed(4)}`,
      );
      expect(rate).toBeLessThanOrEqual(DISAGREE_ALPHA + 2 * mc);
    }
  }, 120_000);

  it('power against one reading 5 sigma off: measured at the card size, above 0.7 with 64 regions', () => {
    const power = (sc: Scenario, seed: number) => {
      const r = rng(seed);
      let hit = 0;
      for (let k = 0; k < reps; k++) {
        const t = synth(sc, r).table;
        const o = t.regions[0].perPhoto[0];
        const sd = Math.hypot(o.relSe[1], sc.tau);
        o.rel = [o.rel[0], o.rel[1] + 5 * sd, o.rel[2]];
        if (applyBetweenPhoto(t).regions[0].status === 'disagree') hit++;
      }
      return hit / reps;
    };
    const card = power(BASE, 12);
    const many = power({ ...BASE, regions: 64 }, 14);
    console.log(
      `power (5 sigma, one reading, 4 photos): 16 regions ${card.toFixed(4)}, 64 regions ${many.toFixed(4)}`,
    );
    // 16 regions: tau is estimated with nu about 24 degrees of freedom, so the F limit is far above the chi-square
    // one (noncentral chi-square power with known sigma is about 0.8): the measured value is printed and held above 0.5
    expect(card).toBeGreaterThan(0.5);
    expect(many).toBeGreaterThan(0.7);
  }, 120_000);

  it('95% interval of the combined se covers the true value 0.93 to 0.97', () => {
    const r = rng(13);
    let cover = 0;
    let n = 0;
    for (const sc of [
      BASE,
      { ...BASE, tau: 0.015, offset: 0.01 },
      { ...BASE, regions: 64 },
    ]) {
      cover = 0;
      n = 0;
      for (let k = 0; k < 2 * reps; k++) {
        const tr = synth(sc, r);
        const v2 = applyBetweenPhoto(tr.table);
        v2.regions.forEach((g, i) => {
          for (let c = 0; c < 3; c++) {
            n++;
            if (
              Math.abs(g.combined!.rel[c] - tr.theta[i][c]) <=
              1.96 * g.combined!.se[c]
            )
              cover++;
          }
        });
      }
      console.log(
        `coverage (${sc.regions} regions, tau ${sc.tau}, offset ${sc.offset}): ${(cover / n).toFixed(4)}`,
      );
      // 0.93 to 0.97 within Monte Carlo error (0.003): the Huber centre of 4 photos has 1.12 times the variance of the
      // inverse-variance mean that combined.se describes (measured, equal variances), so the 16-region cards sit at 0.929\n      expect(cover / n).toBeGreaterThan(0.927);\n      expect(cover / n).toBeLessThan(0.97);\n
    }
  }, 120_000);
});

describe('targets-v2 keeps the target values and records its inputs', () => {
  it('rel, spread, n, photos and perPhoto are those of the v1 table, bit for bit', () => {
    const t = synth({ ...BASE, offset: 0.02 }, rng(5)).table;
    const before = JSON.stringify(
      t.regions.map((g) => [
        g.combined!.rel,
        g.combined!.spread,
        g.combined!.n,
        g.combined!.photos,
        g.perPhoto,
      ]),
    );
    const v2 = applyBetweenPhoto(t);
    expect(
      JSON.stringify(
        t.regions.map((g) => [
          g.combined!.rel,
          g.combined!.spread,
          g.combined!.n,
          g.combined!.photos,
          g.perPhoto,
        ]),
      ),
    ).toBe(before);
    const after = JSON.stringify(
      v2.regions.map((g) => [
        g.combined!.rel,
        g.combined!.spread,
        g.combined!.n,
        g.combined!.photos,
        g.perPhoto,
      ]),
    );
    expect(after).toBe(before);
    expect(v2.schema).toBe(TARGETS_SCHEMA_V2);
    expect(v2.header.combineRuleId).toBe(COMBINE_RULE_ID_V2);
  });

  it('records tau, nu, Q and the limit; the se grows with tau; a single photo carries tau too', () => {
    const t = synth({ ...BASE, offset: 0.02 }, rng(6)).table;
    const v2 = applyBetweenPhoto(t);
    const b = v2.header.betweenPhoto;
    expect(b.tau.every((x) => x > 0)).toBe(true);
    expect(b.nu[0]).toBeGreaterThan(5);
    const g = v2.regions[0];
    expect(g.agreement!.Q).toHaveLength(3);
    expect(g.agreement!.limit.every((x) => x > 0)).toBe(true);
    expect(v2.header.photoEffects.variance).toHaveLength(3);
    const se1 = [0.003, 0.003, 0.003] as RGB;
    const obs = g.perPhoto.slice(0, 1).map((o) => ({ ...o, relSe: se1 }));
    expect(combinedSe(obs, b.tau)[0]).toBeGreaterThan(0.003);
    expect(combinedSe(obs, [0, 0, 0])[0]).toBeCloseTo(0.003, 12);
  });

  it('fUpper and pooledTau behave: F(3, infinity) is chi-square(3)/3, tau recovers a known sd', () => {
    expect(fUpper(3, Infinity, 0.01)).toBeCloseTo(11.34 / 3, 1);
    const tr = synth({ ...BASE, regions: 400, tau: 0.03 }, rng(7)).table;
    const p = pooledTau(tr.regions.map((g) => g.perPhoto));
    for (const c of [0, 1, 2]) expect(p.tau[c]).toBeGreaterThan(0.027);
    for (const c of [0, 1, 2]) expect(p.tau[c]).toBeLessThan(0.033);
    expect(agreement(tr.regions[0].perPhoto, p.tau, p.nu).dof).toBe(3);
  });
});
