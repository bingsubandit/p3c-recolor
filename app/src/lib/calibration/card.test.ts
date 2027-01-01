import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';
import { deltaE00, linToLab } from '../color';
import {
  recipeKey,
  minFractionAt,
  predictedLin,
  DEFAULT_LAYER_HEIGHT_MM,
} from '../optimizer';
import { MAX_PIECE_MM } from '../strip';
import {
  CARD,
  CARD_MIXES,
  CARD_MIN_FRACTION,
  arrangeGrid,
  arrangeRows,
  buildCardMesh,
  buildCardPrint,
  cardGenericCells,
  cardLegendMarkdown,
  planCard,
  planCardGrid,
} from './card';
import {
  measureCard,
  cardQuality,
  cardHomography,
  cornerCovOf,
  whiteAt,
  whiteWeights,
  project,
} from './cardMeasure';
import { SNAPPED_CLICK_SIGMA_PX } from './guards';
import { buildObservations } from './observations';
import { planSwatch } from './swatch';
import { genericInterior, newFilamentsInterior, pct } from './print';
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
  it('has the 3 solos and 13 mixes (16 cells), every component at least 15 % (the minimum sub-layer rule)', () => {
    expect(plan.cells).toBe(16);
    expect(CARD.maxCells).toBe(16);
    expect(CARD_MIXES).toHaveLength(16);
    expect(CARD_MIN_FRACTION).toBeGreaterThanOrEqual(
      minFractionAt(DEFAULT_LAYER_HEIGHT_MM),
    );
    for (const n of plan.nubs.slice(0, 16))
      for (const r of n.recipe.ratios)
        expect(r).toBeGreaterThanOrEqual(CARD_MIN_FRACTION - 1e-9);
    expect(
      plan.nubs.slice(0, 16).filter((n) => n.recipe.slots.length === 1),
    ).toHaveLength(3);
    // K and W strips are the references
    expect(plan.nubs.slice(16).map((n) => n.kind)).toEqual(['black', 'white']);
    // the four picks added on top of the Dec 12 twelve are on the card
    const have = new Set(plan.nubs.slice(0, 16).map((n) => n.key));
    for (const mix of CARD_MIXES.slice(12))
      expect(have.has(recipeKey(pct(...mix).recipe))).toBe(true);
    expect(
      CARD_MIXES.slice(12).map((m) => m.map((p) => p.join(':')).join(' ')),
    ).toEqual(['2:85 4:15', '4:45 5:55', '1:25 2:35 5:40', '1:60 2:25 3:15']);
  });
  it('arranges 2 rows of 8; row 1 needs no cyan, so its layers have fewer tools', () => {
    expect(plan.cols).toBe(8);
    expect(plan.rows).toBe(2);
    expect(plan.nubs.slice(0, 8).every((n) => n.row === 0)).toBe(true);
    expect(
      plan.nubs.slice(0, 8).every((n) => !n.recipe.slots.includes(1)),
    ).toBe(true);
    expect(
      plan.nubs.slice(8, 16).every((n) => n.recipe.slots.includes(1)),
    ).toBe(true);
  });
  it('is the slim card: 10 x 10 mm cells, 119 x 20 mm face, 3 mm patch, windows inside their strips', () => {
    expect([CARD.cellW, CARD.cellH, CARD.patch]).toEqual([10, 10, 3]);
    expect([CARD.kStripW, CARD.wStripW]).toEqual([3, 6]);
    expect(plan.width).toBe(119);
    expect(plan.height).toBe(20);
    // 8 cells + 9 strips per row: K W K W K W K W K
    expect(plan.strips).toHaveLength(9);
    // sample windows keep their margin from the strip edges (K 0.9 mm: the detector tolerance; W 2 mm)
    expect((CARD.kStripW - CARD.kWindowW) / 2).toBeCloseTo(0.9);
    expect((CARD.wStripW - CARD.wWindowW) / 2).toBeGreaterThanOrEqual(2);
    expect(CARD.wWindowW).toBeLessThanOrEqual(CARD.patch);
  });
  it('fits one photo: foot within 130 mm, strips alternate K W, every cell has a K and a W strip beside it', () => {
    expect(plan.footWidth).toBeLessThanOrEqual(MAX_PIECE_MM);
    expect(plan.width).toBe(
      8 * CARD.cellW + 5 * CARD.kStripW + 4 * CARD.wStripW,
    );
    expect(plan.strips.map((s) => s.kind[0]).join('')).toBe('bwbwbwbwb');
    for (const n of plan.nubs.slice(0, 16)) {
      const l = plan.strips[n.col],
        r = plan.strips[n.col + 1];
      expect([l.kind, r.kind].sort()).toEqual(['black', 'white']);
      expect(l.u1).toBe(n.u0);
      expect(r.u0).toBe(n.u1);
    }
    // the measured patch stays 3.5 mm or more from the cell edge (the slim card's margin, bleed study Dec 13)
    expect((CARD.cellW - CARD.patch) / 2).toBeGreaterThanOrEqual(3.5);
  });
  it('arrangeRows keeps every cell and balances rows', () => {
    const items = cardGenericCells([1, 2, 3, 4, 5], 4, 5);
    const { rows } = arrangeRows(items);
    expect(rows.flat()).toHaveLength(items.length);
    expect(rows[0].length).toBeLessThanOrEqual(Math.ceil(items.length / 2));
  });
  it('arrangeGrid keeps every cell, fills rows to the column count and keeps filament-sharing rows', () => {
    const items = CARD_MIXES.map((m) => pct(...m));
    for (const [rows, cols] of [
      [3, 6],
      [2, 8],
      [1, 16],
      [4, 4],
    ] as const) {
      const g = arrangeGrid(items, rows, cols);
      expect(g).toHaveLength(rows);
      expect(g.flat()).toHaveLength(items.length);
      expect(new Set(g.flat())).toEqual(new Set(items));
      for (const row of g) expect(row.length).toBeLessThanOrEqual(cols);
    }
    // 3 rows: the top row misses at least one filament that other rows use
    const used = (l: typeof items) =>
      new Set(l.flatMap((it) => it.recipe.slots));
    const g3 = arrangeGrid(items, 3, 6);
    expect(used(g3[0]).size).toBeLessThan(used(items).size);
  });
  it('a short last row leaves blank cells (printed in the base filament, not measured), 1 to 3 rows are planned', () => {
    const items = CARD_MIXES.slice(0, 7).map((m) => pct(...m));
    const p = planCardGrid([1, 2, 3, 4, 5], arrangeGrid(items, 2, 4), 4);
    expect(p.cells).toBe(7);
    expect(p.rows).toBe(2);
    expect(p.blanks).toHaveLength(1);
    expect(p.height).toBe(2 * CARD.cellH);
    const m = buildCardMesh(p, [0, 0]);
    expect(m.parts).toHaveLength(1 + p.strips.length + p.cells + 1);
    const p3 = planCardGrid([1, 2, 3, 4, 5], arrangeGrid(items, 3, 3), 3);
    expect(p3.height).toBe(3 * CARD.cellH);
    expect(p3.blanks).toHaveLength(2);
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
      CARD.maxCells,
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
  it('legend names the corners and lists the 16 cells', () => {
    const md = cardLegendMarkdown(plan);
    expect(md).toMatch(/four OUTER corners/);
    expect(md.split('\n').filter((l) => /^\| \d+ \|/.test(l))).toHaveLength(16);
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
  // the render's corners are exact: as precise as a snapped click (guard G3 needs a covariance)
  const cornerCov = cornerCovOf(SNAPPED_CLICK_SIGMA_PX);
  it('reads every cell against its own strips: the lighting gradient cancels', () => {
    const { png, corners } = renderCardPhoto(plan, {
      gradientX: 0.3,
      gradientY: 0.12,
    });
    const m = measureCard({ image: toImage(png), corners, cornerCov }, plan);
    expect(m.method).toBe('kw');
    expect([...m.unreadable]).toEqual([]);
    expect(m.nubs).toHaveLength(plan.nubs.length);
    expect(m.nubs.slice(0, 16).every((n) => n.perNub)).toBe(true);
    // the render holds the predicted colours: measured within 3 dE00 (8-bit and window noise)
    const worst = Math.max(
      ...m.nubs
        .slice(0, 16)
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
  it('flat-fields along the row: with a steep left-right light gradient every cell, near or far from the ends, reads true', () => {
    const { png, corners } = renderCardPhoto(plan, { gradientX: 0.4 });
    const m = measureCard({ image: toImage(png), corners, cornerCov }, plan);
    expect(m.method).toBe('kw');
    expect([...m.unreadable]).toEqual([]);
    const err = (i: number) =>
      deltaE00(
        linToLab(m.nubs[i].lin),
        linToLab(predictedLin(plan.nubs[i].recipe, 90)),
      );
    // the first and last column of each row, and the middle ones
    for (const n of plan.nubs.slice(0, plan.cells))
      expect(err(n.index)).toBeLessThan(3);
  });
  it('gives the fit the same observations as the nub plate: 90 degree wall colour per recipe, K and W included', () => {
    const { png, corners } = renderCardPhoto(plan);
    const m = measureCard({ image: toImage(png), corners, cornerCov }, plan);
    const obs = buildObservations(plan, m.nubs);
    expect(obs).toHaveLength(18);
    expect(obs.every((o) => o.angle === 90)).toBe(true);
    expect(obs[0].slots).toEqual([plan.nubs[0].recipe.slots[0] - 1]);
  });
  it('a glared black strip makes its cells unreadable: no fallback to the card-wide strips (Dec 13 rule)', () => {
    const { png, corners } = renderCardPhoto(plan);
    const p = PNG.sync.read(png);
    // brighten the first black strip (left edge of the card) over its whole height
    const img: ImageLike = { width: p.width, height: p.height, data: p.data };
    for (let y = 0; y < p.height; y++)
      for (let x = 100; x < 140; x++) {
        const i = (y * p.width + x) * 4;
        for (let k = 0; k < 3; k++) p.data[i + k] = 200;
      }
    const m = measureCard({ image: img, corners, cornerCov }, plan);
    expect(m.unreadable.has(0)).toBe(true);
    // the cell is left out, not read with other references
    expect(m.nubs.some((n) => n.index === 0)).toBe(false);
    expect(m.nubs.every((n) => !n.warning)).toBe(true);
    const issue = cardQuality(m, plan).find(
      (i) => i.code === 'cell-unreadable',
    );
    expect(issue?.nubs).toContain(0);
    expect(issue?.message).toMatch(/left out/);
    expect(issue?.retake).toMatch(/Retake/);
  });
  it('guards: corners without a covariance count as hand clicks (1.5 px), too imprecise for the 1.2 mm strip windows at this resolution', () => {
    const { png, corners } = renderCardPhoto(plan);
    const m = measureCard({ image: toImage(png), corners }, plan);
    expect(m.guards.cov).toBe('hand');
    expect(m.guards.failedG3).toBeGreaterThan(0);
    expect(m.unreadable.size).toBeGreaterThan(0);
    expect([...m.unreadable.values()].join(' ')).toMatch(/off its patch/);
    const issue = cardQuality(m, plan).find(
      (i) => i.code === 'cell-unreadable',
    );
    expect(issue?.message).toMatch(/left out/);
    // the precise corners of the same photo read every cell
    const p = measureCard({ image: toImage(png), corners, cornerCov }, plan);
    expect(p.unreadable.size).toBe(0);
    expect(p.guards.cov).toBe('detector');
    expect(p.guards.maxU).toBeLessThan(m.guards.maxU);
  });
  it('guards: corners 5 mm off put the windows over the wrong patches: the measurement fails, nothing is read', () => {
    const { png, corners } = renderCardPhoto(plan);
    const H = cardHomography(plan.width, plan.height, corners)!;
    const a = project(H, 0, 0),
      b = project(H, 5, 0);
    const dx = b.x - a.x,
      dy = b.y - a.y;
    const off = corners.map((c) => ({
      x: c.x + dx,
      y: c.y + dy,
    })) as typeof corners;
    // the strips' windows now sit on cells or edges: no usable black or white reference is left
    expect(() =>
      measureCard({ image: toImage(png), corners: off, cornerCov }, plan),
    ).toThrow(/No usable reference/);
  });
  it('guards: a clipped patch (G5) is unreadable', () => {
    const { png, corners } = renderCardPhoto(plan);
    const p = PNG.sync.read(png);
    const H = cardHomography(plan.width, plan.height, corners)!;
    const n = plan.nubs.find((q) => q.kind === 'recipe' && q.index === 3)!;
    const c = project(H, (n.u0 + n.u1) / 2, (n.v0 + n.v1) / 2);
    for (let y = Math.round(c.y) - 40; y <= Math.round(c.y) + 40; y++)
      for (let x = Math.round(c.x) - 40; x <= Math.round(c.x) + 40; x++) {
        const i = (y * p.width + x) * 4;
        p.data[i] = p.data[i + 1] = p.data[i + 2] = 255;
      }
    const img: ImageLike = { width: p.width, height: p.height, data: p.data };
    const m = measureCard({ image: img, corners, cornerCov }, plan);
    expect(m.unreadable.get(3)).toMatch(/over-exposed/);
    expect(m.guards.failedG5).toBeGreaterThan(0);
  });
  it('an over-exposed photo says once that the white is too bright and asks for a new one', () => {
    const { png, corners } = renderCardPhoto(plan);
    const p = PNG.sync.read(png);
    // the exposure up by a third: the white strips pass the clip level, the cells stay below it
    for (let i = 0; i < p.data.length; i += 4)
      for (let k = 0; k < 3; k++)
        p.data[i + k] = Math.min(255, Math.round(p.data[i + k] * 1.35));
    const img: ImageLike = { width: p.width, height: p.height, data: p.data };
    const issues = cardQuality(
      measureCard({ image: img, corners, cornerCov }, plan),
      plan,
    );
    const bright = issues.filter((i) => i.code === 'clipped-highlights');
    expect(bright).toHaveLength(1);
    expect(bright[0].severity).toBe('block');
    expect(bright[0].message).toBe(
      'White too bright: retake with brightness down.',
    );
    expect(bright[0].retake).toMatch(/slide the brightness/);
    expect(issues.some((i) => i.code === 'no-reference')).toBe(false);
    expect(issues.some((i) => /clipped/.test(i.message))).toBe(false);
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
      // a second photo of the same card under other light (same corners), for the two-photo e2e
      writeFileSync(
        new URL('synth_card_b.png', dir),
        renderCardPhoto(plan, { shift: true, gradientX: -0.15, gradientY: 0.3 })
          .png,
      );
      expect(png.length).toBeGreaterThan(0);
    });
    it('writes the e2e swatch photo (3 palette mixes, one row) and clicks', () => {
      const sw = planSwatch([
        {
          id: 1,
          target: '#336699',
          recipe: { slots: [1, 5], ratios: [0.3, 0.7] },
        },
        {
          id: 2,
          target: '#993366',
          recipe: { slots: [2, 5], ratios: [0.2, 0.8] },
        },
        {
          id: 3,
          target: '#669933',
          recipe: { slots: [3, 5], ratios: [0.4, 0.6] },
        },
      ])!;
      const { png, corners } = renderCardPhoto(sw.cards[0].plan, {
        shift: true,
      });
      const dir = new URL('../../../tests/fixtures/files/', import.meta.url);
      writeFileSync(new URL('synth_swatch.png', dir), png);
      writeFileSync(
        new URL('synth_swatch_clicks.json', dir),
        JSON.stringify({
          corners,
          w: PNG.sync.read(png).width,
          h: PNG.sync.read(png).height,
        }),
      );
      expect(sw.cards[0].plan.cells).toBe(3);
    });
  });
}

describe('whiteAt (the white of a row between its white strips)', () => {
  const pts = [16, 45, 74, 103].map((u) => ({ u, y: 0.9 - 0.002 * u }));

  it('is exact on a straight gradient, between the strips, beyond them and across a missing one', () => {
    for (const at of [1, 30, 59.5, 90, 118]) {
      expect(whiteAt(pts, at)).toBeCloseTo(0.9 - 0.002 * at, 12);
      expect(whiteAt([pts[0], pts[3]], at)).toBeCloseTo(0.9 - 0.002 * at, 12);
    }
    expect(whiteAt([{ u: 3, y: 0.7 }], 50)).toBe(0.7);
    expect(whiteAt([], 1)).toBeNaN();
  });

  it('takes only the two strips around a point, and the two nearest beyond an end', () => {
    // a reflection on the last strip leaves every point up to the strip before it as it was
    const lit = pts.map((p, i) => (i === 3 ? { ...p, y: p.y * 1.2 } : p));
    for (const at of [1, 30, 59.5, 74])
      expect(whiteAt(lit, at)).toBeCloseTo(whiteAt(pts, at), 12);
    for (const [at, want] of [
      [30, [15 / 29, 14 / 29, 0, 0]],
      [118, [0, 0, -15 / 29, 44 / 29]],
    ] as const)
      whiteWeights(pts, at).forEach((w, i) =>
        expect(w).toBeCloseTo(want[i], 12),
      );
  });
});
