import { afterEach, describe, expect, it } from 'vitest';
import {
  buildCardMesh,
  cardLegendMarkdown,
  planCard,
  planCardGrid,
  rebuildCardPlan,
  serializeCardPlan,
} from './card';
import {
  CARD_DESIGNS,
  cardSizes,
  NEWER_CARD,
  type CardSizes,
} from './cardDesigns';
import { resolveCardPlan } from './cardPlanStore';
import { CARD } from './cardGeometry';
import { measureCard, type Corners } from './cardMeasure';
import { planSwatch, rebuildSwatchPlan, serializeSwatchPlan } from './swatch';
import { pct } from './print';

const TEST = 'card-test-v9';
const add = (sizes: Partial<CardSizes>) => {
  CARD_DESIGNS[TEST] = { ...CARD_DESIGNS['card-material-v2'], ...sizes };
};
afterEach(() => {
  delete CARD_DESIGNS[TEST];
});

const zRange = (v: Float32Array) => {
  const z = v.filter((_, i) => i % 3 === 2);
  return Math.max(...z) - Math.min(...z);
};

describe('card designs', () => {
  it('a new design with other sizes leaves an old card as it was printed', () => {
    const old = planCard();
    const text = serializeCardPlan(old);
    const mesh = buildCardMesh(old, [128, 128], true).verts;
    const legend = cardLegendMarkdown(old);
    add({ cellW: 12, cellH: 13, wStripW: 7, depth: 8, footThickness: 2 });
    const next = planCardGrid(old.available, [[pct([1, 100])]], 1, {
      design: TEST,
    });
    expect([next.width, next.height]).toEqual([3 + 12 + 7, 13]);
    const again = rebuildCardPlan(text);
    expect(again).toEqual({ ...old, candidates: again.candidates });
    expect(buildCardMesh(again, [128, 128], true).verts).toEqual(mesh);
    expect(cardLegendMarkdown(again)).toBe(legend);
    // the new design's card is rebuilt with its own sizes
    const rebuilt = rebuildCardPlan(serializeCardPlan(next));
    expect(rebuilt.height).toBe(13);
    expect(zRange(buildCardMesh(rebuilt).verts)).toBe(2 + 13);
  });

  it('a plan without a design name is of the first design', () => {
    const old = planCard(undefined, 'card-slot-v1');
    const { design: _, ...bare } = JSON.parse(serializeCardPlan(old));
    expect(rebuildCardPlan(JSON.stringify(bare)).planId).toBe(old.planId);
    expect(cardSizes()).toBe(CARD_DESIGNS['card-slot-v1']);
  });

  it('a newer card is refused in plain words', () => {
    const o = JSON.parse(serializeCardPlan(planCard()));
    for (const newer of [
      { version: 2 },
      { design: TEST },
      { design: 'toString' },
    ])
      expect(() => rebuildCardPlan(JSON.stringify({ ...o, ...newer }))).toThrow(
        NEWER_CARD,
      );
    const swatch = planSwatch(
      planCard()
        .nubs.slice(0, 3)
        .map((n, i) => ({ id: i + 1, target: n.hex, recipe: n.recipe })),
    )!;
    const s = JSON.parse(serializeSwatchPlan(swatch));
    expect(() =>
      rebuildSwatchPlan(JSON.stringify({ ...s, version: 2 })),
    ).toThrow(NEWER_CARD);
    const card = JSON.parse(s.cards[0].plan);
    s.cards[0].plan = JSON.stringify({ ...card, design: TEST });
    expect(() => rebuildSwatchPlan(JSON.stringify(s))).toThrow(NEWER_CARD);
  });

  it('a stored plan of a design this build does not know is not read against', () => {
    const plan = planCard();
    const record = {
      planId: plan.planId,
      design: TEST,
      savedAt: '2027-01-01T00:00:00.000Z',
      plan: { ...plan, design: TEST },
    };
    expect(resolveCardPlan(undefined, false, [record]).source).toBe('current');
  });
});

// The photo reader takes its window sizes from today's CARD, not from the plan's design: cardMeasure.ts is pinned
// until job 1 is scored (tracker U.18). Until then no design may differ in what the reader uses.
describe('window sizes of the reader (open: after job 1)', () => {
  it('every design has the sizes the reader reads with', () => {
    for (const s of Object.values(CARD_DESIGNS))
      expect([s.cellH, s.patch, s.kWindowW, s.wWindowW]).toEqual([
        CARD.cellH,
        CARD.patch,
        CARD.kWindowW,
        CARD.wWindowW,
      ]);
  });

  // One cell between a black and a white strip, 10 px per mm. The white strip is bright only beside the middle of
  // the cell (the patch's height), which is the band a reading of this cell has to use.
  const whiteBeside = (design: string) => {
    const plan = planCardGrid(planCard().available, [[pct([1, 100])]], 1, {
      design,
    });
    const k = 10,
      width = plan.width * k,
      height = plan.height * k;
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const strip = plan.strips.find((t) => x / k >= t.u0 && x / k < t.u1);
        const v = !strip
          ? 160
          : strip.kind === 'black'
            ? 20
            : Math.abs(y / k - plan.height / 2) <= CARD.patch / 2
              ? 230
              : 120;
        data.set([v, v + 1, v + 2, 255], (y * width + x) * 4);
      }
    const corners: Corners = [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ];
    const got = measureCard({ image: { width, height, data }, corners }, plan);
    return got.nubs.find((n) => n.index === 0)!.refW![0];
  };
  // linear light of 230 of 255 is 0.79, of 120 it is 0.19
  it('reads the strip beside the middle of a cell of today', () => {
    expect(whiteBeside('card-material-v2')).toBeGreaterThan(0.6);
  });
  it.fails(
    'reads the strip beside the middle of a cell of a design with taller cells',
    () => {
      add({ cellH: 20 });
      expect(whiteBeside(TEST)).toBeGreaterThan(0.6);
    },
  );
});
