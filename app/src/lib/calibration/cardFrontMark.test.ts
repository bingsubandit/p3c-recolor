import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { describe, expect, it } from 'vitest';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import {
  buildCardMesh,
  buildCardPrint,
  buildCardsPrint,
  planCard,
  CARD,
  CARD_GAP,
} from './card';
import { detectCard } from './cardDetect';
import { measureCard } from './cardMeasure';
import { cardSide } from './cardSide';
import type { TexturedRaw } from '../textured/types';

describe('the front tab of a user card', () => {
  const plan = planCard();

  it('adds one closed part in the foot filament, centred on the front edge and as high as the foot, and changes no other', () => {
    const plain = buildCardMesh(plan, [0, 0]);
    const marked = buildCardMesh(plan, [0, 0], true);
    expect(marked.parts.slice(0, -1)).toEqual(plain.parts);
    expect([...marked.verts.slice(0, plain.verts.length)]).toEqual([
      ...plain.verts,
    ]);
    const mark = marked.parts.at(-1)!;
    expect(mark.name).toBe('front mark');
    expect(mark.state).toBe(plan.nubs.length + 1);
    const v = marked.verts.slice(plain.verts.length);
    const axis = (k: number) => [...v].filter((_, i) => i % 3 === k);
    const front = -CARD.depth / 2 - CARD.footFront;
    expect(Math.min(...axis(0))).toBeCloseTo(-CARD.tabWide / 2);
    expect(Math.max(...axis(0))).toBeCloseTo(CARD.tabWide / 2);
    expect(Math.max(...axis(1))).toBeCloseTo(front);
    expect(Math.min(...axis(1))).toBeCloseTo(front - CARD.tabDeep);
    expect(Math.min(...axis(2))).toBe(0);
    expect(Math.max(...axis(2))).toBe(CARD.footThickness);
    expect(CARD.tabDeep).toBeLessThan(CARD_GAP);
    // every edge once in each direction: watertight; a vertical prism on the bed needs no support
    const edges = new Map<string, number>();
    const at = (i: number) =>
      [0, 1, 2].map((k) => v[i * 3 + k].toFixed(4)).join();
    for (let t = 0; t < v.length / 9; t++)
      for (let e = 0; e < 3; e++) {
        const key = `${at(t * 3 + e)}>${at(t * 3 + ((e + 1) % 3))}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    for (const [key, n] of edges) {
      expect(n).toBe(1);
      expect(edges.get(key.split('>').reverse().join('>'))).toBe(1);
    }
  });

  it('is in the exported card, which passes check_3mf; a plate built without it has none', async () => {
    const { bytes, model } = await buildCardPrint(plan);
    expect((model.raw as TexturedRaw).parts!.at(-1)!.name).toBe('front mark');
    const file = join(mkdtempSync(join(tmpdir(), 'mark-')), 'card.3mf');
    writeFileSync(file, bytes);
    const out = execFileSync('python3', [
      new URL('../../../../tools/check_3mf.py', import.meta.url).pathname,
      file,
    ]).toString();
    expect(out).toMatch(/OK/);
    const bare = await buildCardsPrint([plan]);
    expect(
      (bare.model.raw as TexturedRaw).parts!.map((p) => p.name),
    ).not.toContain('front mark');
  });
});

describe('the detector with the front tab in the photo', () => {
  const plan = planCard();
  const read = (o: Parameters<typeof renderCardPhoto>[1], back = false) => {
    const png = PNG.sync.read(renderCardPhoto(plan, o).png);
    const { width, height, data } = png;
    // the back of an 8-column card is the front's photo, left and right exchanged
    if (back)
      for (let y = 0; y < height; y++) {
        const row = data.subarray(y * width * 4, (y + 1) * width * 4);
        const copy = Buffer.from(row);
        for (let x = 0; x < width; x++)
          copy.copy(row, x * 4, (width - 1 - x) * 4, (width - x) * 4);
      }
    const image = { width, height, data };
    const d = detectCard(image, plan);
    expect(d.reasons).toEqual([]);
    const m = measureCard(
      { image, corners: d.corners!, cornerCov: d.cov },
      plan,
    );
    return { corners: d.corners!, side: cardSide(m.nubs, plan).side };
  };
  // straight, turned both ways, and with the frame cutting through the tab
  const views = {
    straight: {},
    'turned left': { tilt: -6 },
    'turned right': { tilt: 6 },
    'tab cut off': { shiftY: 30 },
  };

  for (const [name, view] of Object.entries(views))
    for (const back of [false, true])
      it(`finds the same corners with and without the tab: ${name}, ${back ? 'back' : 'front'}`, () => {
        const without = read({ ...view, shift: true }, back);
        const tab = read({ ...view, shift: true, tab: true }, back);
        tab.corners.forEach((c, i) => {
          const d = Math.hypot(
            c.x - without.corners[i].x,
            c.y - without.corners[i].y,
          );
          expect(d).toBeLessThan(1);
        });
        expect(tab.side).toBe(back ? 'back' : 'front');
      }, 60_000);
});
