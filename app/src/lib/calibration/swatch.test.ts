import JSZip from 'jszip';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  basePredictedLin,
  predictedLin,
  recipeKey,
  displayHex,
  toDisplayHex,
} from '../optimizer';
import { MAX_PIECE_MM } from '../strip';
import type { Recipe } from '../types';
import { PNG } from 'pngjs';
import { deltaE00, linToLab } from '../color';
import { cardWithinLimit } from './card';
import { cardQuality, cornerCovOf, measureCard } from './cardMeasure';
import { SNAPPED_CLICK_SIGMA_PX } from './guards';
import { hasBlocking } from './photoQuality';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import {
  buildSwatchPrint,
  planSwatch,
  swatchCapacity,
  swatchCardSizes,
  swatchLegendMarkdown,
  swatchMeasurements,
  swatchOrderDoubt,
  swatchNub,
  swatchShape,
  type SwatchColor,
} from './swatch';

const r = (slots: number[], ratios: number[]): Recipe => ({ slots, ratios });
const col = (id: number, recipe: Recipe, area = 0.1): SwatchColor => ({
  id,
  target: '#112233',
  recipe,
  area,
});

/** Every mesh object closed and consistently oriented (same check as textured/export3mf.test.ts). */
async function meshProblems(bytes: Uint8Array): Promise<string[]> {
  const zip = await JSZip.loadAsync(bytes);
  const out: string[] = [];
  const ids = new Map<string, string>();
  for (const name of Object.keys(zip.files).filter((n) =>
    n.endsWith('.model'),
  )) {
    const xml = await zip.file(name)!.async('string');
    for (const m of xml.matchAll(
      /<object id="(\d+)"[^>]*>([\s\S]*?)<\/object>/g,
    )) {
      const [, id, body] = m;
      if (ids.has(id))
        out.push(`object id ${id} in ${ids.get(id)} and ${name}`);
      ids.set(id, name);
      if (!body.includes('<mesh>')) continue;
      const nv = [...body.matchAll(/<vertex /g)].length;
      const edges = new Map<string, number>();
      let bad = 0;
      for (const t of body.matchAll(
        /<triangle v1="(\d+)" v2="(\d+)" v3="(\d+)"/g,
      )) {
        const v = [+t[1], +t[2], +t[3]];
        if (v.some((i) => i >= nv) || new Set(v).size < 3) bad++;
        for (let k = 0; k < 3; k++) {
          const e = `${v[k]},${v[(k + 1) % 3]}`;
          edges.set(e, (edges.get(e) ?? 0) + 1);
        }
      }
      let open = 0;
      for (const [e, n] of edges) {
        const [a, b] = e.split(',');
        if (n !== 1 || edges.get(`${b},${a}`) !== 1) open++;
      }
      if (bad || open)
        out.push(`${name} object ${id}: ${bad} bad, ${open} open edges`);
    }
  }
  return out;
}

const palette: SwatchColor[] = [
  col(1, r([1, 5], [0.4, 0.6])),
  col(2, r([2, 3], [0.5, 0.5])),
  col(3, r([1, 5], [0.4, 0.6])), // same recipe as 1: shares a cell
  col(4, r([1], [1])), // coloured solo
  col(5, r([5], [1])), // white solo: a cell too (the user wants to see every recipe)
  col(6, r([1, 2, 4], [0.85, 0.1, 0.05])),
];

/** A palette of n distinct mixes (not solos). */
const manyColors = (n: number): SwatchColor[] =>
  [1, 2, 3]
    .flatMap((c) =>
      Array.from({ length: 19 }, (_, i) => {
        const f = (i + 1) * 5;
        return r([c, 5], [f / 100, (100 - f) / 100]);
      }),
    )
    .slice(0, n)
    .map((rc, i) => col(i + 1, rc));

describe('project swatch plan (grid card)', () => {
  it('dedupes recipes and gives every recipe a cell, black and white solos too', () => {
    const s = planSwatch(palette)!;
    expect(s.entries).toHaveLength(5);
    expect(s.cards).toHaveLength(1);
    const nubs = s.entries.map((e) => swatchNub(s, e.nub)!.nub);
    expect(new Set(nubs.map((n) => recipeKey(n.recipe)))).toEqual(
      new Set([0, 1, 3, 4, 5].map((i) => recipeKey(palette[i].recipe))),
    );
    const shared = s.entries.find((e) => e.colors.length === 2)!;
    expect(shared.colors.map((c) => c.id)).toEqual([1, 3]);
    expect(swatchNub(s, shared.nub)!.nub.usedBy).toEqual([1, 3]);
    expect(shared.predictedHex).toBe(displayHex(palette[0].recipe));
    // the card is the user card's kind: strips alternate K W, K and W reference nubs follow the cells
    const plan = s.cards[0].plan;
    expect(plan.cells).toBe(5);
    expect(plan.nubs).toHaveLength(5 + 2);
    expect(plan.strips.map((x) => x.kind)).toEqual(
      plan.strips.map((_, i) => (i % 2 ? 'white' : 'black')),
    );
    expect(plan.strips).toHaveLength(plan.cols + 1);
    expect(plan.refs.black).toBeDefined();
    expect(plan.refs.white).toBeDefined();
  });

  it('returns null with nothing to print', () => {
    expect(planSwatch([])).toBeNull();
  });

  it('grid rules: 1 row up to 3 cells, 2 up to 12, 3 up to 18, then more cards of at most 18, cells shared out evenly', () => {
    expect(swatchShape(3)).toEqual({ rows: 1, cols: 3 });
    expect(swatchShape(4)).toEqual({ rows: 2, cols: 2 });
    expect(swatchShape(12)).toEqual({ rows: 2, cols: 6 });
    expect(swatchShape(13)).toEqual({ rows: 3, cols: 5 });
    expect(swatchShape(18)).toEqual({ rows: 3, cols: 6 });
    expect(swatchCardSizes(18)).toEqual([18]);
    expect(swatchCardSizes(19)).toEqual([10, 9]);
    expect(swatchCardSizes(40)).toEqual([14, 13, 13]);
  });

  it('15 colours fit one card of 3 rows; 40 spread over 3 cards, each at most 130 mm', () => {
    const one = planSwatch(manyColors(15))!;
    expect(one.cards).toHaveLength(1);
    expect(one.cards[0].plan.rows).toBe(3);
    const s = planSwatch(manyColors(40))!;
    expect(s.cards).toHaveLength(3);
    expect(s.entries).toHaveLength(40);
    for (const c of s.cards) {
      expect(cardWithinLimit(c.plan)).toBe(true);
      expect(c.plan.footWidth).toBeLessThanOrEqual(MAX_PIECE_MM);
      expect(c.plan.rows).toBeLessThanOrEqual(3);
      expect(c.plan.cols).toBeLessThanOrEqual(6);
    }
    // global numbering: card offsets add up, every entry maps back to a cell on its card
    expect(s.cards.map((c) => c.offset)).toEqual([
      0,
      s.cards[0].plan.nubs.length,
      s.cards[0].plan.nubs.length + s.cards[1].plan.nubs.length,
    ]);
    for (const e of s.entries) {
      const f = swatchNub(s, e.nub)!;
      expect(f.card).toBe(s.cards[e.card]);
      expect(f.nub.kind).toBe('recipe');
    }
  });

  it('keeps the largest-area mixes when over capacity and says so', () => {
    const cap = swatchCapacity();
    const triples: Recipe[] = [];
    for (let a = 1; a <= 18; a++)
      for (let b = 1; a + b <= 19; b++)
        triples.push(r([1, 2, 3], [a / 20, b / 20, (20 - a - b) / 20]));
    const many = triples
      .slice(0, cap + 3)
      .map((rc, i) => col(i + 1, rc, i === 0 ? 0 : 0.5));
    const s = planSwatch(many)!;
    expect(s.entries).toHaveLength(cap);
    expect(s.dropped).toHaveLength(3);
    expect(s.dropped.map((c) => c.id)).toContain(1);
    expect(swatchLegendMarkdown(s)).toContain('Not on this plate');
  });

  it('rows share filaments: the top row of a 3-row card uses fewer filaments than the card', () => {
    const mixes = [1, 2, 3].flatMap((c, k) =>
      [1, 2, 3, 4, 5, 6].map((i) =>
        col(k * 6 + i, r([c, 5], [i / 10, 1 - i / 10])),
      ),
    );
    const s = planSwatch(mixes)!;
    const plan = s.cards[0].plan;
    const slotsOfRow = (row: number) =>
      new Set(
        plan.nubs
          .slice(0, plan.cells)
          .filter((n) => n.row === row)
          .flatMap((n) => n.recipe.slots),
      );
    // the 18 cells use cyan, magenta and yellow each with white; the top row stays off at least one of them
    expect(slotsOfRow(0).size).toBeLessThan(
      new Set([...slotsOfRow(0), ...slotsOfRow(1), ...slotsOfRow(2)]).size,
    );
  });

  it('legend lists card, palette colour, target and predicted hex, and the photo protocol', () => {
    const s = planSwatch(palette)!;
    const md = swatchLegendMarkdown(s);
    expect(md).toContain('| Palette colour | Target hex |');
    expect(md).toContain('Colour 1; Colour 3');
    expect(md).toContain('#112233');
    expect(md).toContain(s.entries[0].predictedHex);
    expect(md).toMatch(/four OUTER corners/);
    expect(md).toMatch(/white paper must be in the frame/);
    expect(md).not.toMatch(/opaque black/);
  });

  it('exports a valid 3mf (closed meshes, unique ids, check_3mf.py, no long-piece warning)', async () => {
    const s = planSwatch(palette)!;
    const { bytes } = await buildSwatchPrint(s);
    expect(await meshProblems(bytes)).toEqual([]);
    // SWATCH_OUT keeps the files; the checker always runs (on a temp dir otherwise)
    const dir =
      process.env.SWATCH_OUT ?? mkdtempSync(join(tmpdir(), 'swatch-'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/swatch.3mf`, bytes);
    writeFileSync(`${dir}/swatch_legend.md`, swatchLegendMarkdown(s));
    const out = execFileSync(
      'python3',
      ['../tools/check_3mf.py', `${dir}/swatch.3mf`],
      { encoding: 'utf8' },
    );
    expect(out).toContain('OK');
    expect(out).not.toMatch(/too long/i);
  });

  it('exports a valid 3mf for a 15-colour palette and for a multi-card one', async () => {
    for (const n of [15, 40]) {
      const s = planSwatch(manyColors(n))!;
      const { bytes } = await buildSwatchPrint(s);
      expect(await meshProblems(bytes)).toEqual([]);
      const dir = process.env.SWATCH_OUT
        ? `${process.env.SWATCH_OUT}/n${n}`
        : mkdtempSync(join(tmpdir(), `swatch-${n}-`));
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}/swatch.3mf`, bytes);
      const out = execFileSync(
        'python3',
        ['../tools/check_3mf.py', `${dir}/swatch.3mf`],
        { encoding: 'utf8' },
      );
      expect(out).toContain('OK');
      expect(out).not.toMatch(/too long/i);
    }
  });
});

describe('swatchMeasurements', () => {
  it('pairs measured cells (global numbers) with palette mixes, ignoring reference strips, predicted uncorrected', () => {
    const sw = planSwatch([
      col(1, r([1, 5], [0.3, 0.7])),
      col(2, r([2, 5], [0.2, 0.8])),
    ])!;
    const e = sw.entries[0];
    const n = swatchNub(sw, e.nub)!.nub;
    const pred = basePredictedLin(n.recipe, 90);
    const lin = pred.map((x) => x * 0.5) as [number, number, number];
    const ref = sw.cards[0].plan.refs.black!;
    const out = swatchMeasurements(sw, [
      { index: e.nub, lin },
      { index: sw.cards[0].offset + ref, lin: [0.01, 0.01, 0.01] },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].key).toBe(recipeKey(n.recipe));
    expect(out[0].lin).toEqual(lin);
    expect(out[0].predictedHex).toBe(toDisplayHex(pred));
    expect(out[0].delta[0]).toBeLessThan(0);
    expect(out[0].de).toBeGreaterThan(5);
  });
});

describe('swatchOrderDoubt', () => {
  const sw = planSwatch([
    col(1, r([1, 5], [0.3, 0.7])),
    col(2, r([2, 5], [0.3, 0.7])),
    col(3, r([3, 5], [0.3, 0.7])),
  ])!;
  const preview = sw.entries.map((e) =>
    basePredictedLin(swatchNub(sw, e.nub)!.nub.recipe, 90),
  );
  const read = (order: number[], scale = 1) =>
    sw.entries.map((e, i) => ({
      index: e.nub,
      lin: preview[order[i]].map((x) => x * scale) as [number, number, number],
    }));
  it('is quiet for a right reading, also a darker one', () => {
    expect(swatchOrderDoubt(sw, read([0, 1, 2]))).toBe(false);
    expect(swatchOrderDoubt(sw, read([0, 1, 2], 0.6))).toBe(false);
  });
  it('speaks up when the patches are read from the wrong end or are other colours', () => {
    expect(swatchOrderDoubt(sw, read([2, 1, 0]))).toBe(true);
    expect(swatchOrderDoubt(sw, read([1, 2, 0]))).toBe(true);
  });
  it('says nothing for a one-mix swatch', () => {
    const one = planSwatch([col(1, r([1, 5], [0.3, 0.7]))])!;
    expect(
      swatchOrderDoubt(one, [{ index: one.entries[0].nub, lin: [0, 1, 0] }]),
    ).toBe(false);
  });
});

describe('swatch card photo (synthetic, same measureCard path as the calibration card)', () => {
  it('each cell of a 3-row card is read against its own strips; the lighting gradient cancels; all 15 mixes are matched', () => {
    const sw = planSwatch(manyColors(15))!;
    const plan = sw.cards[0].plan;
    expect(plan.rows).toBe(3);
    const { png, corners } = renderCardPhoto(plan, {
      gradientX: 0.3,
      gradientY: 0.12,
    });
    const p = PNG.sync.read(png);
    const m = measureCard(
      {
        image: { width: p.width, height: p.height, data: p.data },
        corners,
        cornerCov: cornerCovOf(SNAPPED_CLICK_SIGMA_PX),
      },
      plan,
    );
    expect(m.method).toBe('kw');
    expect([...m.unreadable]).toEqual([]);
    expect(hasBlocking(cardQuality(m, plan))).toBe(false);
    const rows = swatchMeasurements(
      sw,
      m.nubs.map((n) => ({ index: n.index + sw.cards[0].offset, lin: n.lin })),
    );
    expect(rows).toHaveLength(15);
    // 8-bit and window noise only (pale cells next to the white strip are the worst): no correction is invented
    expect(Math.max(...rows.map((x) => x.de))).toBeLessThan(4);
    const worst = Math.max(
      ...m.nubs
        .slice(0, 15)
        .map((n) =>
          deltaE00(
            linToLab(n.lin),
            linToLab(predictedLin(plan.nubs[n.index].recipe, 90)),
          ),
        ),
    );
    expect(worst).toBeLessThan(4);
  });
});
