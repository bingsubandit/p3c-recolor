import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as Sets from '../sets';
import type { SetFilament } from '../filaments';
import { BUILTIN_SET } from '../filaments';
import {
  cardLegendMarkdown,
  cardPlanId,
  planCard,
  planCardSlotV1,
} from './card';
import { CARD_DESIGN_MATERIAL_V2, CARD_DESIGN_SLOT_V1 } from './cardCanon';
import {
  printedCards,
  recordPrintedCard,
  resolveCardPlan,
  samePlanContent,
} from './cardPlanStore';

const mem = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
};
beforeEach(() => mem.clear());
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests();
});

/** The Dec 13 card as it was printed and photographed (default CMYKW set): [recipe key, row, col, slot] per nub. */
const DEC13: [string, number, number, number][] = [
  ['2@1.0000', 0, 0, 2],
  ['3@1.0000', 0, 1, 3],
  ['4+5@0.1500/0.8500', 0, 2, 6],
  ['2+3+4@0.3500/0.5000/0.1500', 0, 3, 7],
  ['2+3+5@0.1500/0.1500/0.7000', 0, 4, 8],
  ['3+4@0.8500/0.1500', 0, 5, 9],
  ['2+4@0.8500/0.1500', 0, 6, 10],
  ['4+5@0.4500/0.5500', 0, 7, 11],
  ['1@1.0000', 1, 0, 1],
  ['1+2+3@0.3500/0.3500/0.3000', 1, 1, 12],
  ['1+4@0.8500/0.1500', 1, 2, 13],
  ['1+2+3@0.1500/0.7000/0.1500', 1, 3, 14],
  ['1+2+3@0.5000/0.3500/0.1500', 1, 4, 15],
  ['1+2+3@0.1500/0.2000/0.6500', 1, 5, 16],
  ['1+2+5@0.2500/0.3500/0.4000', 1, 6, 17],
  ['1+2+3@0.6000/0.2500/0.1500', 1, 7, 18],
  ['4@1.0000', -1, 0, 4],
  ['5@1.0000', -1, 0, 5],
];
const swapped = (): SetFilament[] => {
  // white in slot 1, black in slot 2, then cyan, magenta, yellow
  const [c, m, y, k, w] = BUILTIN_SET.filaments;
  return [w, k, c, m, y].map((f, i) => ({ ...f, slot: i + 1 }));
};

describe('card design versions', () => {
  it('the Dec 13 design stays decodable: the same cells, rows, columns and filament slots as the printed card', () => {
    const v1 = planCardSlotV1();
    expect(v1.design).toBe(CARD_DESIGN_SLOT_V1);
    expect(v1.nubs.map((n) => [n.key, n.row, n.col, n.slot])).toEqual(DEC13);
    expect(planCard(undefined, CARD_DESIGN_SLOT_V1).planId).toBe(v1.planId);
  });
  it('the new design is the same card for the standard CMYKW set (the Dec 13 photos read against either)', () => {
    const v2 = planCard();
    expect(v2.design).toBe(CARD_DESIGN_MATERIAL_V2);
    expect(samePlanContent(v2, planCardSlotV1())).toBe(true);
    expect(v2.planId).not.toBe(planCardSlotV1().planId);
  });
  it('the plan id names the exact plan: any change of a cell changes it', () => {
    const p = planCard();
    expect(cardPlanId(p)).toBe(p.planId);
    const q = {
      ...p,
      nubs: p.nubs.map((n, i) => (i ? n : { ...n, key: 'x' })),
    };
    expect(cardPlanId(q)).not.toBe(p.planId);
  });
  it('the legend and the 3MF foot part carry the design and the plan id', () => {
    const p = planCard();
    expect(cardLegendMarkdown(p)).toContain(`id ${p.planId}`);
    expect(cardLegendMarkdown(p)).toContain(p.design);
  });
  it('a set whose slots differ: the old design gives another card, the new one the same materials', async () => {
    await Sets.saveSet({
      id: 'swapped',
      name: 'swapped',
      filaments: swapped(),
    });
    const v1 = planCardSlotV1();
    const v2 = planCard();
    expect(samePlanContent(v1, v2)).toBe(false);
    // the old plan is still reproducible for a photo of such a card
    expect(planCard(undefined, CARD_DESIGN_SLOT_V1).planId).toBe(v1.planId);
  });
});

describe('the plan a photo is read against', () => {
  it('is the newest exported card for the active materials, then the current design', async () => {
    await Sets.saveSet({
      id: 'swapped',
      name: 'swapped',
      filaments: swapped(),
    });
    const none = resolveCardPlan(undefined);
    expect(none.source).toBe('current');
    expect(none.alternative?.design).toBe(CARD_DESIGN_SLOT_V1);
    // a card exported earlier with the OLD design for this set is what the photo shows
    const old = planCardSlotV1();
    recordPrintedCard(old, new Date('2026-12-13T10:00:00Z'));
    const hit = resolveCardPlan(undefined);
    expect(hit.source).toBe('printed');
    expect(hit.plan.planId).toBe(old.planId);
    expect(hit.printedAt).toBe('2026-12-13T10:00:00.000Z');
    // exporting the current design later makes it the newest record
    const now = planCard();
    recordPrintedCard(now, new Date('2026-12-15T10:00:00Z'));
    expect(resolveCardPlan(undefined).plan.planId).toBe(now.planId);
    expect(printedCards().map((r) => r.planId)).toEqual([
      now.planId,
      old.planId,
    ]);
  });
  it('the user can say the card is older: then the Dec 13 design is used', async () => {
    await Sets.saveSet({
      id: 'swapped',
      name: 'swapped',
      filaments: swapped(),
    });
    const r = resolveCardPlan(undefined, true);
    expect(r.source).toBe('earlier-design');
    expect(r.plan.design).toBe(CARD_DESIGN_SLOT_V1);
    expect(r.alternative?.design).toBe(CARD_DESIGN_MATERIAL_V2);
  });
  it('a record of other filaments is not used, and a damaged record is dropped', async () => {
    recordPrintedCard(planCard());
    await Sets.saveSet({
      id: 'swapped',
      name: 'swapped',
      filaments: swapped(),
    });
    expect(resolveCardPlan(undefined).source).toBe('current');
    const key = [...mem.keys()].find((k) => k.includes('printed-cards'))!;
    const arr = JSON.parse(mem.get(key)!);
    arr[0].plan.nubs[0].key = 'tampered';
    mem.set(key, JSON.stringify(arr));
    expect(printedCards()).toHaveLength(0);
  });
  it('with no record and nothing to choose (standard set) there is no question for the user', () => {
    const r = resolveCardPlan(undefined);
    expect(r.source).toBe('current');
    expect(r.alternative).toBeUndefined();
  });
});
