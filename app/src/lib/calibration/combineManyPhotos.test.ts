// combineMeasurements with many photos (Dec 15: the cap of three was removed). Synthetic cards with known errors: a
// single bad photo among 4, 6 and 10 is found in its own cells only, plain lighting noise does not raise more false
// alarms as photos are added (the Bonferroni family grows with the readings, the leave-one-out centre gets better), and
// any number of photos is accepted.
import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import { combineMeasurements } from './combine';
import { GUARD_ALPHA } from './guards';
import type { MeasuredNub } from './measure';

function rng(seed: number) {
  let s = seed >>> 0;
  const u = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}
const T0: RGB[] = [
  [0.62, 0.07, 0.3],
  [0.8, 0.78, 0.1],
  [0.4, 0.4, 0.45],
  [0.1, 0.09, 0.1],
  [0.8, 0.55, 0.45],
  [0.12, 0.13, 0.11],
  [0.1, 0.07, 0.12],
  [0.25, 0.27, 0.35],
  [0.1, 0.45, 0.8],
  [0.3, 0.3, 0.25],
  [0.05, 0.2, 0.3],
  [0.2, 0.08, 0.2],
  [0.12, 0.22, 0.3],
  [0.25, 0.35, 0.15],
  [0.4, 0.4, 0.55],
  [0.2, 0.3, 0.2],
];
const SE = 0.003;
const ALL = T0.map((_, i) => i);
function photo(
  z: () => number,
  sigma: number,
  add: Map<number, RGB> = new Map(),
): MeasuredNub[] {
  return T0.map((t, index) => {
    const a = add.get(index) ?? [0, 0, 0];
    const lin = t.map(
      (v, c) => v * Math.exp(sigma * z()) + a[c] + SE * z(),
    ) as RGB;
    return { index, raw: lin, lin, perNub: true, se: [SE, SE, SE] as RGB };
  });
}
// back light on the three translucent solo cells (twice the Dec 13 offsets of photo 0057, as in combineDiagnostic.test.ts)
const BACK = new Map<number, RGB>([
  [0, [0.14, -0.004, 0.038]],
  [1, [0.288, 0.194, -0.054]],
  [8, [0.004, 0.118, 0.314]],
]);

describe('many photos', () => {
  for (const K of [4, 6, 10])
    it(`${K} photos, one of them back-lit: found in its own three cells, no other reading set aside`, () => {
      const z = rng(7000 + K);
      const bad = K - 2;
      const ph = Array.from({ length: K }, (_, k) =>
        photo(z, 0.03, k === bad ? BACK : undefined),
      );
      const c = combineMeasurements(ph, ALL);
      expect(c.dropped).toEqual(
        [0, 1, 8].map((cell) => ({ cell, photo: bad + 1, kind: 'back' })),
      );
      expect(c.unreadable).toEqual([]);
      expect(c.nubs).toHaveLength(16);
      // (the back light itself would be +0.3 to +1.5 in log; what is left is the noise of the dark channels)
      for (const i of [0, 1, 8])
        for (let k = 0; k < 3; k++)
          expect(
            Math.abs(
              Math.log(c.nubs.find((n) => n.index === i)!.lin[k] / T0[i][k]),
            ),
          ).toBeLessThan(0.1);
      expect(c.notes[0]).toContain(`in photo ${bad + 1}`);
      // the pooled sigma_b is the lighting scatter, not inflated by the bad photo
      expect(c.sigmaB).toBeGreaterThan(0.015);
      expect(c.sigmaB).toBeLessThan(0.045);
    });
  for (const K of [4, 6, 10])
    it(`${K} photos, one with sheen (glare) on two cells: set aside as glare in that photo only`, () => {
      const z = rng(7100 + K);
      const sheen = new Map<number, RGB>([
        [7, [0.06, 0.06, 0.06]],
        [15, [0.06, 0.06, 0.06]],
      ]);
      const ph = Array.from({ length: K }, (_, k) =>
        photo(z, 0.03, k === 0 ? sheen : undefined),
      );
      const c = combineMeasurements(ph, ALL);
      expect(c.dropped).toEqual([
        { cell: 7, photo: 1, kind: 'glare' },
        { cell: 15, photo: 1, kind: 'glare' },
      ]);
    });
  it('10 photos with three of them back-lit (a minority): all three are found, each in its own cells', () => {
    const z = rng(7200);
    const bad = new Set([1, 4, 8]);
    const ph = Array.from({ length: 10 }, (_, k) =>
      photo(z, 0.03, bad.has(k) ? BACK : undefined),
    );
    const c = combineMeasurements(ph, ALL);
    expect(
      c.dropped.filter((d) => d.kind === 'back' && bad.has(d.photo - 1)),
    ).toHaveLength(9);
    expect(c.dropped).toHaveLength(9);
  });
  it('any number of photos is accepted, with or without empty ones, and one photo is returned as read', () => {
    const z = rng(7300);
    const ph = Array.from({ length: 25 }, () => photo(z, 0.03));
    const c = combineMeasurements([...ph, []], ALL);
    expect(c.nubs).toHaveLength(16);
    expect(c.unreadable).toEqual([]);
    const one = combineMeasurements([ph[0]], ALL);
    expect(one.nubs.map((n) => n.lin)).toEqual(ph[0].map((n) => n.lin));
  });
  it('accuracy improves with the photos: the combined value is closer to the truth at 10 photos than at 2', () => {
    const err = (K: number, seed: number) => {
      const z = rng(seed);
      let s = 0;
      for (let r = 0; r < 20; r++) {
        const c = combineMeasurements(
          Array.from({ length: K }, () => photo(z, 0.06)),
          ALL,
        );
        for (const n of c.nubs)
          for (let k = 0; k < 3; k++)
            s += Math.log(n.lin[k] / T0[n.index][k]) ** 2;
      }
      return Math.sqrt(s / (20 * 16 * 3));
    };
    expect(err(10, 7400)).toBeLessThan(0.6 * err(2, 7401));
  });
});

describe('false alarms do not grow with the number of photos', () => {
  const N = 150;
  // per family a family-wise error of GUARD_ALPHA per card; the number of cards with a flag is Binomial(N, <= alpha);
  // the limit is its upper 99.9 % normal quantile
  const limit =
    N * GUARD_ALPHA + 3.09 * Math.sqrt(N * GUARD_ALPHA * (1 - GUARD_ALPHA));
  for (const [K, sigma] of [
    [6, 0.03],
    [6, 0.08],
    [10, 0.03],
    [10, 0.08],
  ] as const)
    it(`${K} photos, lighting scatter ${sigma}: cards with a set-aside reading or a G6 flag within the binomial limit ${limit.toFixed(1)} of ${N}`, () => {
      const z = rng(8000 + K);
      let setAside = 0;
      let g6 = 0;
      for (let r = 0; r < N; r++) {
        const c = combineMeasurements(
          Array.from({ length: K }, () => photo(z, sigma)),
          ALL,
        );
        if (c.dropped.length) setAside++;
        if (c.disagree.size) g6++;
      }
      expect(setAside).toBeLessThanOrEqual(limit);
      expect(g6).toBeLessThanOrEqual(limit);
    });
});
