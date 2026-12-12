import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { deltaE00, linToLab } from '../color';
import {
  minFractionAt,
  predictedLin,
  DEFAULT_LAYER_HEIGHT_MM,
} from '../optimizer';
import { MAX_PIECE_MM } from '../strip';
import {
  CARD,
  CARD_MIXES,
  CARD_MIN_FRACTION,
  arrangeRows,
  buildCardMesh,
  buildCardPrint,
  cardGenericCells,
  cardLegendMarkdown,
  planCard,
} from './card';
import { measureCard, cardQuality } from './cardMeasure';
import { buildObservations } from './observations';
import { genericInterior, newFilamentsInterior } from './print';
import { hasBlocking } from './photoQuality';
import { bedCenter } from '../textured';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import type { ImageLike } from './measure';

const toImage = (png: Buffer): ImageLike => {
  const p = PNG.sync.read(png);
  return { width: p.width, height: p.height, data: p.data };
};

describe('card plan', () => {
  const plan = planCard();
  it('has the 3 solos and 9 mixes, every component at least 15 % (the minimum sub-layer rule)', () => {
    expect(plan.cells).toBe(12);
    expect(CARD_MIXES).toHaveLength(12);
    expect(CARD_MIN_FRACTION).toBeGreaterThanOrEqual(
      minFractionAt(DEFAULT_LAYER_HEIGHT_MM),
    );
    for (const n of plan.nubs.slice(0, 12))
      for (const r of n.recipe.ratios)
        expect(r).toBeGreaterThanOrEqual(CARD_MIN_FRACTION - 1e-9);
    expect(
      plan.nubs.slice(0, 12).filter((n) => n.recipe.slots.length === 1),
    ).toHaveLength(3);
    // K and W strips are the references
    expect(plan.nubs.slice(12).map((n) => n.kind)).toEqual(['black', 'white']);
  });
  it('arranges 2 rows of 6; row 1 needs no cyan, so its layers have fewer tools', () => {
    expect(plan.nubs.slice(0, 6).every((n) => n.row === 0)).toBe(true);
    expect(
      plan.nubs.slice(0, 6).every((n) => !n.recipe.slots.includes(1)),
    ).toBe(true);
    expect(
      plan.nubs.slice(6, 12).every((n) => n.recipe.slots.includes(1)),
    ).toBe(true);
  });
  it('fits one photo: foot within 130 mm, strips alternate K W, every cell has a K and a W strip beside it', () => {
    expect(plan.footWidth).toBeLessThanOrEqual(MAX_PIECE_MM);
    expect(plan.width).toBe(
      6 * CARD.cellW + 4 * CARD.kStripW + 3 * CARD.wStripW,
    );
    expect(plan.strips.map((s) => s.kind[0])).toEqual([
      'b',
      'w',
      'b',
      'w',
      'b',
      'w',
      'b',
    ]);
    for (const n of plan.nubs.slice(0, 12)) {
      const l = plan.strips[n.col],
        r = plan.strips[n.col + 1];
      expect([l.kind, r.kind].sort()).toEqual(['black', 'white']);
      expect(l.u1).toBe(n.u0);
      expect(r.u0).toBe(n.u1);
    }
    // the measured patch stays 4.5 mm or more from the cell edge
    expect((CARD.cellW - CARD.patch) / 2).toBeGreaterThanOrEqual(4.5);
  });
  it('arrangeRows keeps every cell and balances rows', () => {
    const items = cardGenericCells([1, 2, 3, 4, 5], 4, 5);
    const { rows } = arrangeRows(items);
    expect(rows.flat()).toHaveLength(items.length);
    expect(rows[0].length).toBeLessThanOrEqual(Math.ceil(items.length / 2));
  });
  it('generic cells and the generic plate interiors obey the minimum sub-layer rule', () => {
    const lists = [
      cardGenericCells([1, 2, 3, 4, 5], 4, 5),
      cardGenericCells([1, 2, 4, 5], 4, 5),
      cardGenericCells([1, 2, 3], undefined, undefined),
      genericInterior([1, 2, 3, 4, 5], 4, 5),
      newFilamentsInterior([1, 2, 3, 4, 5], [2], 4, 5),
    ];
    for (const l of lists)
      for (const it of l)
        for (const r of it.recipe.ratios)
          expect(r).toBeGreaterThanOrEqual(
            minFractionAt(DEFAULT_LAYER_HEIGHT_MM) - 1e-9,
          );
    expect(cardGenericCells([1, 2, 3, 4, 5], 4, 5).length).toBeLessThanOrEqual(
      12,
    );
  });
  it('mesh: one part per cell and strip plus the foot, cells and strips share the face plane', () => {
    const m = buildCardMesh(plan, [0, 0]);
    expect(m.parts).toHaveLength(1 + plan.strips.length + plan.cells);
    expect(m.parts.reduce((a, p) => a + p.count, 0)).toBe(m.tris.length / 3);
    let ymin = Infinity,
      zmax = 0;
    for (let i = 0; i < m.verts.length; i += 3) {
      zmax = Math.max(zmax, m.verts[i + 2]);
    }
    for (const p of m.parts.slice(1))
      for (let t = p.first; t < p.first + p.count; t++)
        for (let k = 0; k < 3; k++)
          ymin = Math.min(ymin, m.verts[m.tris[t * 3 + k] * 3 + 1]);
    expect(ymin).toBeCloseTo(-CARD.depth / 2);
    expect(zmax).toBeCloseTo(CARD.footThickness + plan.height);
  });
  it('legend names the corners and lists the 12 cells', () => {
    const md = cardLegendMarkdown(plan);
    expect(md).toMatch(/four OUTER corners/);
    expect(md.split('\n').filter((l) => /^\| \d+ \|/.test(l))).toHaveLength(12);
  });
  it('exports a 3MF', async () => {
    const { bytes } = await buildCardPrint(plan);
    expect(bytes.length).toBeGreaterThan(1000);
    if (process.env.CARD_OUT) {
      mkdirSync(process.env.CARD_OUT, { recursive: true });
      writeFileSync(`${process.env.CARD_OUT}/p3c_calibration_card.3mf`, bytes);
      // layout for project/test-prints/card/card_slice_check.py (absolute bed mm, tools 0-based)
      const [bx, by] = bedCenter();
      const zTop = CARD.footThickness + plan.height;
      writeFileSync(
        `${process.env.CARD_OUT}/layout.json`,
        JSON.stringify({
          yFace: by - CARD.depth / 2,
          cells: plan.nubs.slice(0, plan.cells).map((n) => ({
            index: n.index + 1,
            label: n.label,
            tools: n.recipe.slots.map((x) => x - 1),
            hex: n.hex,
            x0: bx - plan.width / 2 + n.u0,
            x1: bx - plan.width / 2 + n.u1,
            z0: zTop - n.v1,
            z1: zTop - n.v0,
          })),
          strips: plan.strips.map((st) => ({
            kind: st.kind,
            x0: bx - plan.width / 2 + st.u0,
            x1: bx - plan.width / 2 + st.u1,
          })),
        }),
      );
    }
  });
});

describe('card measurement (synthetic photo)', () => {
  const plan = planCard();
  it('reads every cell against its own strips: the lighting gradient cancels', () => {
    const { png, corners } = renderCardPhoto(plan, {
      gradientX: 0.3,
      gradientY: 0.12,
    });
    const m = measureCard({ image: toImage(png), corners }, plan);
    expect(m.method).toBe('kw');
    expect([...m.flaws]).toEqual([]);
    expect(m.fallback).toEqual([]);
    expect(m.nubs).toHaveLength(plan.nubs.length);
    expect(m.nubs.slice(0, 12).every((n) => n.perNub)).toBe(true);
    // the render holds the predicted colours: measured within 3 dE00 (8-bit and window noise)
    const worst = Math.max(
      ...m.nubs
        .slice(0, 12)
        .map((n) =>
          deltaE00(
            linToLab(n.lin),
            linToLab(predictedLin(plan.nubs[n.index].recipe, 90)),
          ),
        ),
    );
    expect(worst).toBeLessThan(3);
    expect(hasBlocking(cardQuality(m, plan))).toBe(false);
  });
  it('gives the fit the same observations as the nub plate: 90 degree wall colour per recipe, K and W included', () => {
    const { png, corners } = renderCardPhoto(plan);
    const m = measureCard({ image: toImage(png), corners }, plan);
    const obs = buildObservations(plan, m.nubs);
    expect(obs).toHaveLength(14);
    expect(obs.every((o) => o.angle === 90)).toBe(true);
    expect(obs[0].slots).toEqual([plan.nubs[0].recipe.slots[0] - 1]);
  });
  it('a glared black strip makes its cells fall back to the card-wide strips, with a warning', () => {
    const { png, corners } = renderCardPhoto(plan);
    const p = PNG.sync.read(png);
    // brighten the first black strip (left edge of the card) over its whole height
    const img: ImageLike = { width: p.width, height: p.height, data: p.data };
    for (let y = 0; y < p.height; y++)
      for (let x = 100; x < 140; x++) {
        const i = (y * p.width + x) * 4;
        for (let k = 0; k < 3; k++) p.data[i + k] = 200;
      }
    const m = measureCard({ image: img, corners }, plan);
    expect(m.fallback).toContain(0);
    expect(m.nubs[0].warning).toMatch(/card's other strips/);
    expect(
      cardQuality(m, plan).some((i) => i.code === 'reference-fallback'),
    ).toBe(true);
  });
  it('a corner outside the photo is flagged as blocking', () => {
    const { png, corners } = renderCardPhoto(plan);
    const bad = [...corners] as typeof corners;
    bad[0] = { x: -50, y: 60 };
    const m = measureCard({ image: toImage(png), corners: bad }, plan);
    expect(
      cardQuality(m, plan).some(
        (i) => i.code === 'cut-off' && i.severity === 'block',
      ),
    ).toBe(true);
  });
});

if (process.env.UPDATE_FIXTURES) {
  describe('fixture', () => {
    it('writes the e2e photo and clicks', () => {
      const plan = planCard();
      const { png, corners } = renderCardPhoto(plan, { shift: true });
      const dir = new URL('../../../tests/fixtures/files/', import.meta.url);
      writeFileSync(new URL('synth_card.png', dir), png);
      writeFileSync(
        new URL('synth_card_clicks.json', dir),
        JSON.stringify(corners),
      );
      expect(png.length).toBeGreaterThan(0);
    });
  });
}
