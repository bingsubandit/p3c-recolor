// Cards whose strips are not half-turn symmetric (an odd number of columns), the strip-order check of the
// measurement, and the two-column minimum of new plans. The roll and layout matrix is in cardDetect.slow.test.ts.
import { describe, expect, it } from 'vitest';
import {
  arrangeRows,
  CARD_MIXES,
  planCardGrid,
  planCardSlotV1,
  rebuildCardPlan,
  serializeCardPlan,
  type CardPlan,
} from './card';
import { detectCard, halfTurnSymmetric, minBoundaryShare } from './cardDetect';
import {
  cardHomography,
  cardQuality,
  cornerCovOf,
  measureCard,
  project,
  STRIPS_SWAPPED_TEXT,
  type Corners,
} from './cardMeasure';
import { SNAPPED_CLICK_SIGMA_PX } from './guards';
import { pct } from './print';
import { swatchShape } from './swatch';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import { renderScene } from '../../../tests/helpers/cardScene';
import type { ImageLike } from './measure';
import { PNG } from 'pngjs';

const items = (n: number) => CARD_MIXES.slice(0, n).map((m) => pct(...m));
const plan23 = planCardGrid([1, 2, 3, 4, 5], [items(3), items(6).slice(3)], 3);

const toImage = (png: Buffer): ImageLike => {
  const p = PNG.sync.read(png);
  return { width: p.width, height: p.height, data: p.data };
};

describe('card detection: an odd number of columns', () => {
  it('knows which layouts the strips can orient', () => {
    expect(halfTurnSymmetric(plan23)).toBe(false);
    for (const cols of [2, 4, 8])
      expect(
        halfTurnSymmetric(planCardGrid([1, 2, 3, 4, 5], [items(cols)], cols)),
      ).toBe(true);
    // the copy turned by half a turn and moved by a column matches more strip edges than any translated copy
    expect(minBoundaryShare(plan23)).toBe(0.875);
  });
  it('finds a 2x3 card turned by 270 degrees', () => {
    const sc = renderScene(plan23, { roll: 270, size: 0.5, seed: 3 });
    const d = detectCard(sc.image, plan23);
    expect(d.reasons).toEqual([]);
    d.corners!.forEach((p, i) =>
      expect(
        Math.hypot(p.x - sc.corners[i].x, p.y - sc.corners[i].y),
      ).toBeLessThan(1),
    );
  });
});

describe('card measurement: strips read in the wrong order', () => {
  const cov = cornerCovOf(SNAPPED_CLICK_SIGMA_PX);
  const paper = { x: 30, y: 25 };
  const photo = (render: CardPlan) => {
    const { png, corners } = renderCardPhoto(render);
    const H = cardHomography(render.width, render.height, corners)!;
    /** the card turned by half a turn (the click order starts at the opposite corner) */
    const turned = [2, 3, 0, 1].map((i) => corners[i]) as Corners;
    /** every corner `mm` to the card's right: the black strip windows fall on white strips */
    const shifted = (
      [
        [0, 0],
        [render.width, 0],
        [render.width, render.height],
        [0, render.height],
      ] as const
    ).map(([u, v]) => project(H, u + 14.5, v)) as Corners;
    return { image: toImage(png), corners, turned, shifted };
  };
  const codes = (
    plan: CardPlan,
    shot: Parameters<typeof measureCard>[0],
  ): string[] => cardQuality(measureCard(shot, plan), plan).map((i) => i.code);

  it('blocks turned and shifted corners with paper marked, with and without a corner covariance', () => {
    const s = photo(plan23);
    expect(
      codes(plan23, { image: s.image, corners: s.corners, paper }),
    ).not.toContain('strips-swapped');
    for (const corners of [s.turned, s.shifted])
      for (const cornerCov of [cov, undefined]) {
        const m = measureCard(
          { image: s.image, corners, paper, cornerCov },
          plan23,
        );
        const issue = cardQuality(m, plan23).find(
          (i) => i.code === 'strips-swapped',
        );
        expect(issue?.severity).toBe('block');
        expect(issue?.message).toBe(STRIPS_SWAPPED_TEXT);
      }
  });
  it('says the same without paper, where nothing is left to scale by', () => {
    const s = photo(plan23);
    expect(() =>
      measureCard(
        { image: s.image, corners: s.turned, cornerCov: cov },
        plan23,
      ),
    ).toThrow(STRIPS_SWAPPED_TEXT);
  });
  it('does not ask for an order where the set prints both strips dark (no white filament)', () => {
    const plan = planCardGrid(
      [1, 2, 3, 4],
      [
        [pct([1, 100]), pct([2, 100]), pct([3, 100])],
        [pct([1, 85], [4, 15]), pct([2, 85], [4, 15]), pct([3, 85], [4, 15])],
      ],
      3,
    );
    expect(plan.refs.white).toBeUndefined();
    const s = photo({
      ...plan,
      strips: plan.strips.map((t) => ({ ...t, kind: 'black' })),
    });
    for (const corners of [s.corners, s.turned, s.shifted])
      expect(
        codes(plan, { image: s.image, corners, paper, cornerCov: cov }),
      ).not.toContain('strips-swapped');
  });
});

describe('card plans have at least two columns', () => {
  it('arrangeRows and swatchShape: one or two cells make one row of two', () => {
    for (const n of [1, 2]) {
      expect(arrangeRows(items(n))).toEqual({ rows: [items(n)], cols: 2 });
    }
    expect(arrangeRows(items(3)).cols).toBe(2);
    expect(swatchShape(1)).toEqual({ rows: 1, cols: 2 });
    const one = planCardGrid([1, 2, 3, 4, 5], [items(1)], 2);
    expect(one.strips).toHaveLength(3);
    expect(one.blanks).toHaveLength(1);
  });
  it('the first design and a stored one-column plan are unchanged', () => {
    expect(planCardSlotV1([1]).cols).toBe(1);
    const stored = planCardGrid(
      [1, 2, 3, 4, 5],
      [[pct([1, 100])], [pct([2, 100])]],
      1,
    );
    expect(rebuildCardPlan(serializeCardPlan(stored)).planId).toBe(
      stored.planId,
    );
  });
});
