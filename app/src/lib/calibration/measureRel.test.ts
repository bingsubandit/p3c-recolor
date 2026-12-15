import { describe, expect, it } from 'vitest';
import { PNG } from 'pngjs';
import { planCard } from './card';
import { cardHomography, cornerCovOf, measureCard } from './cardMeasure';
import {
  isRelative,
  normalizeLin,
  relativeToRefs,
  toModelScale,
  type ImageLike,
  type NormMode,
} from './measure';
import type { RGB } from '../color';
import { SNAPPED_CLICK_SIGMA_PX } from './guards';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';

const toImage = (png: Buffer): ImageLike => {
  const p = PNG.sync.read(png);
  return { width: p.width, height: p.height, data: p.data };
};

const A: RGB = [0.85, 0.85, 0.85];
const B: RGB = [0.02, 0.02, 0.02];
// three base sets: the app's, a generic estimate, and a sentinel far from both
const BASES = [
  { whiteBase: A, blackBase: B },
  { whiteBase: [0.9, 0.8, 0.7] as RGB, blackBase: [0.03, 0.02, 0.01] as RGB },
  { whiteBase: [0.4, 0.45, 0.5] as RGB, blackBase: [0.05, 0.06, 0.07] as RGB },
];

describe('relativeToRefs / toModelScale', () => {
  const anchors = {
    paper: [0.8, 0.7, 0.6] as RGB,
    white: [0.6, 0.55, 0.5] as RGB,
    black: [0.02, 0.03, 0.04] as RGB,
  };
  const modes: NormMode[] = ['kw', 'white', 'paper', 'black'];
  it('normalizeLin is exactly the floored composition, in every mode', () => {
    for (const mode of modes)
      for (const b of BASES)
        for (const raw of [
          [0.31, 0.2, 0.1],
          [0, 0, 0],
          [0.9, 0.5, 0.3],
        ] as RGB[]) {
          const a = { ...anchors, ...b };
          expect(normalizeLin(raw, mode, a)).toEqual(
            toModelScale(relativeToRefs(raw, mode, a), mode, a),
          );
        }
  });
  it('rel does not depend on the bases; lin does', () => {
    for (const mode of modes) {
      const raw: RGB = [0.31, 0.2, 0.1];
      const rels = BASES.map((b) =>
        relativeToRefs(raw, mode, { ...anchors, ...b }),
      );
      expect(rels[1]).toEqual(rels[0]);
      expect(rels[2]).toEqual(rels[0]);
      const l0 = toModelScale(rels[0], mode, BASES[0]);
      const l2 = toModelScale(rels[0], mode, BASES[2]);
      expect(l2).not.toEqual(l0);
    }
  });
  it('known values and the floor lives only in toModelScale', () => {
    expect(
      relativeToRefs([0.31, 0.31, 0.31], 'kw', {
        white: [0.6, 0.6, 0.6],
        black: [0.02, 0.02, 0.02],
      })[0],
    ).toBeCloseTo(0.29 / 0.58, 12);
    const neg = relativeToRefs([0, 0, 0], 'kw', {
      white: [0.6, 0.6, 0.6],
      black: [0.1, 0.1, 0.1],
    });
    expect(neg[0]).toBeLessThan(0);
    expect(toModelScale(neg, 'kw', BASES[0])[0]).toBe(1e-5);
    expect(isRelative('black')).toBe(false);
    expect(isRelative('paper')).toBe(true);
    expect(() =>
      relativeToRefs([0, 0, 0], 'kw', {
        white: [0.1, 0.1, 0.1],
        black: [0.1, 0.1, 0.1],
      }),
    ).toThrow();
  });
});

describe('measureCard: rel, refs and strip ids', () => {
  const plan = planCard();
  const cornerCov = cornerCovOf(SNAPPED_CLICK_SIGMA_PX);
  const { png, corners } = renderCardPhoto(plan, { gradientX: 0.2 });
  const image = toImage(png);
  const floor = (v: number) => Math.max(1e-5, v);

  const cases: {
    name: string;
    shot: Partial<Parameters<typeof measureCard>[0]>;
    method: NormMode;
  }[] = [
    { name: 'kw (per-nub strips)', shot: {}, method: 'kw' },
    {
      name: 'white only (black marked missing)',
      shot: { missing: { black: true } },
      method: 'white',
    },
    {
      name: 'paper (both references marked missing)',
      shot: { missing: { black: true, white: true }, paper: { x: 5, y: 5 } },
      method: 'paper',
    },
    {
      name: 'black only (white marked missing, no paper)',
      shot: { missing: { white: true } },
      method: 'black',
    },
  ];
  for (const c of cases)
    it(`${c.name}: lin = floor(toModelScale(rel)) exactly and rel is the same for every set of bases`, () => {
      const runs = BASES.map((b) =>
        measureCard({ image, corners, cornerCov, ...c.shot }, plan, b),
      );
      for (const m of runs) expect(m.method).toBe(c.method);
      const n0 = runs[0].nubs;
      expect(n0.length).toBeGreaterThan(10);
      for (const [i, m] of runs.entries())
        for (const [j, n] of m.nubs.entries()) {
          expect(n.rel).toBeDefined();
          // identical rel, raw and references whatever the bases
          expect(n.rel).toEqual(n0[j].rel);
          expect(n.refK).toEqual(n0[j].refK);
          expect(n.refW).toEqual(n0[j].refW);
          expect(n.stripK).toBe(n0[j].stripK);
          expect(n.relSe ?? null).toEqual(n0[j].relSe ?? null);
          // lin is the customer-scale image of rel
          const exact = toModelScale(n.rel!, n.norm!, BASES[i]);
          expect(n.lin).toEqual(exact);
          expect(n.lin).toEqual(
            n.rel!.map((v, k) =>
              floor(
                n.norm === 'kw'
                  ? v * (BASES[i].whiteBase[k] - BASES[i].blackBase[k]) +
                      BASES[i].blackBase[k]
                  : n.norm === 'black'
                    ? v + BASES[i].blackBase[k]
                    : v * BASES[i].whiteBase[k],
              ),
            ),
          );
        }
      // lin itself does change with the bases
      expect(runs[2].nubs[0].lin).not.toEqual(n0[0].lin);
    });

  it('kw: refs and strips of every cell are the ones its rel was made against', () => {
    const m = measureCard({ image, corners, cornerCov }, plan);
    const H = cardHomography(plan.width, plan.height, corners);
    expect(H).not.toBeNull();
    for (const n of m.nubs.slice(0, plan.cells)) {
      expect(n.perNub).toBe(true);
      const ks = plan.strips[n.stripK!],
        ws = plan.strips[n.stripW!];
      expect(ks.kind).toBe('black');
      expect(ws.kind).toBe('white');
      expect(Math.abs(n.stripK! - n.stripW!)).toBe(1);
      expect(n.bands!.k).toEqual(n.refK);
      expect(n.refW!.every((v, c) => v > n.refK![c])).toBe(true);
      expect(n.relSe!.every((v) => v >= 0 && Number.isFinite(v))).toBe(true);
      expect(n.rel).toEqual(
        relativeToRefs(n.raw, 'kw', { white: n.refW, black: n.refK }),
      );
    }
  });
  it('card-wide modes carry no strip ids', () => {
    const m = measureCard(
      { image, corners, cornerCov, missing: { black: true } },
      plan,
    );
    expect(m.nubs.every((n) => n.stripK === null && n.stripW === null)).toBe(
      true,
    );
  });
});
