// Back light and glare diagnostic of combine.ts (Dec 15): synthetic cards with known errors, the false-alarm rate,
// and a replay of the four accepted Dec 13 photos as a DIAGNOSTIC (not a score: that diagnosis was made after looking
// at these colours, so nothing here may feed a score file; honest-evaluation rule).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { RGB } from '../color';
import { combineMeasurements } from './combine';
import { GUARD_ALPHA, SIGMA_B_PRIOR } from './guards';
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

/** the 16 cells of a card: cell 0 magenta, 1 yellow, 8 cyan (the translucent solos), the rest mixes with black or white */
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

/** one photo: every cell times exp(sigma e) per channel, plus an optional linear offset per cell; se as the card pipeline reports it */
function photo(
  z: () => number,
  sigma: number,
  add: Map<number, RGB> = new Map(),
): MeasuredNub[] {
  return T0.map((t, index) => {
    const a = add.get(index) ?? [0, 0, 0];
    // lighting error (multiplicative, sigma) and the pixel sampling error the reported se describes
    const lin = t.map(
      (v, c) => v * Math.exp(sigma * z()) + a[c] + SE * z(),
    ) as RGB;
    return { index, raw: lin, lin, perNub: true, se: [SE, SE, SE] as RGB };
  });
}
const ALL = T0.map((_, i) => i);
// Offsets in t of 0057's solo cells on Dec 13 (magenta, yellow, cyan), doubled in the synthetic cards: at 1 x the
// magenta cell's z (4.5) is only just above its limit (3.3) when sigma_b is estimated at its true value, so which
// of three cells fires would depend on the seed
const DEC13_BACK: [number, RGB][] = [
  [0, [0.07, -0.002, 0.019]],
  [1, [0.144, 0.097, -0.027]],
  [8, [0.002, 0.059, 0.157]],
];
const BACK = new Map<number, RGB>(
  DEC13_BACK.map(([i, a]) => [i, a.map((v) => 2 * v) as RGB]),
);

describe('back light and glare (synthetic)', () => {
  it('light added to the solo cells in their own colours is flagged as back light, in that photo only', () => {
    const z = rng(1);
    const c = combineMeasurements(
      [photo(z, 0.02), photo(z, 0.02, BACK), photo(z, 0.02)],
      ALL,
    );
    expect(c.dropped.filter((d) => d.kind === 'back')).toEqual(
      [0, 1, 8].map((cell) => ({ cell, photo: 2, kind: 'back' })),
    );
    // nothing else was set aside, no cell is unreadable, every cell has a value
    expect(c.dropped).toHaveLength(3);
    expect(c.unreadable).toEqual([]);
    expect(c.nubs).toHaveLength(16);
    // the back-lit reading did not move the value of its cell (within the lighting scatter)
    for (const i of [0, 1, 8])
      for (let k = 0; k < 3; k++)
        expect(
          Math.abs(
            Math.log(c.nubs.find((n) => n.index === i)!.lin[k] / T0[i][k]),
          ),
        ).toBeLessThan(0.06);
    expect(c.notes[0]).toBe(
      'Light from behind shone through cells 1, 2 and 9 in photo 2 and made them read lighter; those cells were read from your other photos.',
    );
  });
  it('works with 2 photos (prior sigma_b) when the added light is large, and drops the lighter photo only', () => {
    const z = rng(2);
    const big = new Map<number, RGB>([[8, [0.05, 0.3, 0.6]]]);
    const c = combineMeasurements([photo(z, 0.02, big), photo(z, 0.02)], ALL);
    expect(c.dropped).toEqual([{ cell: 8, photo: 1, kind: 'back' }]);
    expect(c.sigmaB).toBe(SIGMA_B_PRIOR);
  });
  it('a colourless offset on a cell is flagged as glare (3 photos), not as back light, and that photo only', () => {
    const z = rng(3);
    const sheen = new Map<number, RGB>([
      [7, [0.04, 0.04, 0.04]],
      [15, [0.04, 0.04, 0.04]],
    ]);
    const c = combineMeasurements(
      [photo(z, 0.02), photo(z, 0.02), photo(z, 0.02, sheen)],
      ALL,
    );
    expect(c.dropped).toEqual([
      { cell: 7, photo: 3, kind: 'glare' },
      { cell: 15, photo: 3, kind: 'glare' },
    ]);
    expect(c.notes[0]).toBe(
      'Glare near cells 8 and 16 in photo 3 changed how they read; those cells were read from your other photos.',
    );
  });
  it('a colourless offset seen by 2 photos cannot be attributed: nothing is dropped, the disagreement is reported', () => {
    const z = rng(4);
    const sheen = new Map<number, RGB>([[7, [0.2, 0.2, 0.2]]]);
    const c = combineMeasurements([photo(z, 0.02), photo(z, 0.02, sheen)], ALL);
    expect(c.dropped).toEqual([]);
    expect(c.disagree.has(7)).toBe(true);
  });
  it('4 photos: two back-lit photos are both found, each in its own cells; all four are used (no cap)', () => {
    const z = rng(5);
    const other = new Map<number, RGB>([[1, [0.144, 0.097, -0.027]]]);
    const ph = [
      photo(z, 0.02),
      photo(z, 0.02, BACK),
      photo(z, 0.02, other),
      photo(z, 0.02),
    ];
    const c = combineMeasurements(ph, ALL);
    expect(c.dropped.filter((d) => d.photo === 3)).toEqual([
      { cell: 1, photo: 3, kind: 'back' },
    ]);
    expect(c.dropped.filter((d) => d.photo === 2).map((d) => d.cell)).toEqual([
      0, 1, 8,
    ]);
    // the fourth photo counts: sigma_b is estimated from four readings per cell, not from the first three
    expect(combineMeasurements(ph.slice(0, 3), ALL).sigmaB).not.toBe(c.sigmaB);
  });
  it('a cell that only one photo read is kept as read (nothing to test it against)', () => {
    const z = rng(6);
    const a = photo(z, 0.02);
    const only3 = (p: MeasuredNub[]) => p.filter((n) => n.index !== 3);
    const c = combineMeasurements(
      [a, only3(photo(z, 0.02)), only3(photo(z, 0.02, BACK))],
      ALL,
    );
    expect(c.nubs.find((n) => n.index === 3)!.lin).toEqual(
      a.find((n) => n.index === 3)!.lin,
    );
  });
});

describe('false alarms (plain lighting noise, no back light or glare)', () => {
  // each family (back light and glare tests; G6) has a family-wise error of GUARD_ALPHA per card: over N cards the
  // number of cards with a flag is Binomial(N, <= alpha); the limit is its upper 99.9 % normal quantile
  const N = 400;
  const limit =
    N * GUARD_ALPHA + 3.09 * Math.sqrt(N * GUARD_ALPHA * (1 - GUARD_ALPHA));
  for (const [K, sigma] of [
    [2, SIGMA_B_PRIOR],
    [3, 0.03],
    [4, 0.03],
    [3, 0.08],
    [4, 0.08],
  ] as const)
    it(`${K} photos, lighting scatter ${sigma}: cards with any set-aside reading, and with a G6 flag, are within the binomial interval of ${GUARD_ALPHA}`, () => {
      const z = rng(100 + K);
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
      // eslint-disable-next-line no-console
      console.log(
        `K=${K} sigma=${sigma}: set aside ${setAside}/${N}, G6 ${g6}/${N}, limit ${limit.toFixed(1)}`,
      );
      expect(setAside).toBeLessThanOrEqual(limit);
      expect(g6).toBeLessThanOrEqual(limit);
    });
});

// ---- replay of the four Dec 13 photos (DIAGNOSTIC ONLY) --------------------------------------------------------
const DEC13 = '../project/test-prints/card-2026-12-13/intake/measured-dll.json';
describe.skipIf(!existsSync(DEC13))(
  'Dec 13 card photos, diagnostic replay',
  () => {
    const files = JSON.parse(readFileSync(DEC13, 'utf8')) as {
      photo: string;
      nubs: MeasuredNub[];
    }[];
    const names = files.map((f) => f.photo.slice(4, 8));
    const c = combineMeasurements(
      files.map((f) => f.nubs),
      ALL,
    );
    const at = (name: string, kind: string) =>
      c.dropped
        .filter((d) => names[d.photo - 1] === name && d.kind === kind)
        .map((d) => d.cell + 1);
    it('0057: the solo cells 1, 2 and 9 are back light', () => {
      // eslint-disable-next-line no-console
      console.log(
        'Dec 13 replay',
        JSON.stringify(
          c.dropped.map((d) => [names[d.photo - 1], d.cell + 1, d.kind]),
        ),
        `sigma_b ${c.sigmaB.toFixed(4)}`,
        `G6 flags ${[...c.disagree].map((i) => i + 1)}`,
      );
      expect(at('0057', 'back')).toEqual(expect.arrayContaining([1, 2, 9]));
    });
    it('the right-end black strip (column 8): its cells are glare where present', () => {
      const glare = c.dropped.filter((d) => d.kind === 'glare');
      for (const cell of [7, 15])
        expect(glare.some((d) => d.cell === cell)).toBe(true);
    });
    it('any two photos (sigma_b from the prior): nothing is lost, only back light that stands out against the prior is set aside', () => {
      const pair = combineMeasurements([files[3].nubs, files[1].nubs], ALL);
      // eslint-disable-next-line no-console
      console.log(
        'Dec 13 replay, 0060 + 0057 only',
        JSON.stringify(pair.dropped.map((d) => [d.photo, d.cell + 1, d.kind])),
      );
      expect(pair.unreadable).toEqual([]);
      expect(pair.sigmaB).toBe(SIGMA_B_PRIOR);
    });
    it('no cell is left without a reading, and the other cells of 0057 stay', () => {
      expect(c.unreadable).toEqual([]);
      expect(c.nubs.filter((n) => n.index < 16)).toHaveLength(16);
      expect(at('0057', 'back').length).toBeLessThan(8);
    });
  },
);
