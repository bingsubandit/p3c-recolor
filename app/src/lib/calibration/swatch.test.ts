import JSZip from 'jszip';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assignmentFor,
  basePredictedLin,
  predictedLin,
  recipeKey,
} from '../optimizer';
import { linToHex } from '../color';
import { MAX_PIECE_MM, piecesOf, stripBoxes } from '../strip';
import type { Recipe } from '../types';
import { buildObservations } from './observations';
import {
  buildSwatchPrint,
  planSwatch,
  swatchCapacity,
  swatchLegendMarkdown,
  swatchMeasurements,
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
  col(3, r([1, 5], [0.4, 0.6])), // same recipe as 1: shares a nub
  col(4, r([1], [1])), // colored solo: kept as a reference for mixes
  col(5, r([5], [1])), // white solo: already a row reference
  col(6, r([1, 2, 4], [0.85, 0.1, 0.05])),
];

describe('project swatch plan', () => {
  it('dedupes recipes, keeps colored solos, drops reference solos', () => {
    const s = planSwatch(palette)!;
    expect(s.entries).toHaveLength(4);
    expect(s.asReference.map((c) => c.id)).toEqual([5]);
    const nubs = s.entries.map((e) => s.plan.nubs[e.nub]);
    expect(nubs.map((n) => n.recipe)).toEqual([
      palette[0].recipe,
      palette[1].recipe,
      palette[3].recipe,
      palette[5].recipe,
    ]);
    expect(s.entries[0].colors.map((c) => c.id)).toEqual([1, 3]);
    expect(nubs[0].usedBy).toEqual([1, 3]);
    expect(s.entries[0].predictedHex).toBe(
      linToHex(predictedLin(palette[0].recipe, 90)),
    );
    // normal references kept: black left, white right in every row
    expect(s.plan.bands).toBeTruthy();
    for (const [row, ref] of s.plan.refs.entries()) {
      expect(ref.black).toBeDefined();
      expect(ref.white).toBeDefined();
      const rowNubs = s.plan.nubs.filter((n) => n.row === row);
      expect(rowNubs[0].kind).toBe('black');
      expect(rowNubs[rowNubs.length - 1].kind).toBe('white');
    }
    expect(s.plan.nubs).toHaveLength(4 + 2 * s.plan.rows);
    // the existing measure/fit flow takes it as is
    const obs = buildObservations(s.plan, [
      { index: s.entries[0].nub, lin: [0.2, 0.3, 0.4] } as never,
    ]);
    expect(obs[0].slots).toEqual([0, 4]);
  });

  it('returns null with nothing to print', () => {
    expect(planSwatch([])).toBeNull();
    expect(planSwatch([col(1, r([5], [1]))])).toBeNull();
  });

  it('keeps the largest-area mixes when over capacity and says so', () => {
    const cap = swatchCapacity();
    const many = [1, 2, 3]
      .flatMap((c) =>
        Array.from({ length: 19 }, (_, i) => {
          const f = (i + 1) * 5;
          return r([c, 5], [f / 100, (100 - f) / 100]);
        }),
      )
      .slice(0, cap + 3)
      .map((rc, i) => col(i + 1, rc, i === 0 ? 0 : 0.5));
    const s = planSwatch(many)!;
    expect(s.entries).toHaveLength(cap);
    expect(s.dropped).toHaveLength(3);
    expect(s.dropped.map((c) => c.id)).toContain(1);
    expect(swatchLegendMarkdown(s)).toContain('Not on this plate');
    expect(Math.max(...s.plan.rowLens)).toBeLessThanOrEqual(13);
  });

  it('legend lists palette color, target and predicted hex', () => {
    const s = planSwatch(palette)!;
    const md = swatchLegendMarkdown(s);
    expect(md).toContain('| Palette color | Target hex |');
    expect(md).toContain('Color 1; Color 3');
    expect(md).toContain('#112233');
    expect(md).toContain(s.entries[0].predictedHex);
    expect(md).toContain('already printed as the row reference');
  });

  it('exports a valid 3mf (closed meshes, unique ids, check_3mf.py)', async () => {
    const s = planSwatch(palette)!;
    const { bytes } = await buildSwatchPrint(s);
    expect(await meshProblems(bytes)).toEqual([]);
    // the plan's assignments are what the file's slots were built from
    expect(s.plan.assignments[0]).toEqual(
      assignmentFor(1, s.plan.nubs[0].recipe),
    );
    // SWATCH_OUT keeps the files; the checker always runs (on a temp dir otherwise)
    const dir =
      process.env.SWATCH_OUT ?? mkdtempSync(join(tmpdir(), 'swatch-'));
    mkdirSync(dir, { recursive: true });
    writeFileSync(`${dir}/swatch.3mf`, bytes);
    writeFileSync(`${dir}/swatch_legend.md`, swatchLegendMarkdown(s));
    const out = execFileSync(
      'python3',
      ['../tools/check_3mf.py', `${dir}/swatch.3mf`],
      {
        encoding: 'utf8',
      },
    );
    expect(out).toContain('OK');
    expect(out).not.toMatch(/too long|WARN/i);
  });
});

/** Footprint (x, y extent) of the boxes of one piece: base, plinths, backdrop, posts and nubs of its rows. */
const pieceExtent = (
  s: NonNullable<ReturnType<typeof planSwatch>>,
  k: number,
) => {
  const pc = piecesOf(s.plan)[k];
  const inPiece = (b: ReturnType<typeof stripBoxes>[number]) =>
    b.x0 >= pc.cx - pc.width / 2 - 1e-6 &&
    b.x1 <= pc.cx + pc.width / 2 + 1e-6 &&
    b.y0 >= pc.cy - pc.depth / 2 - 1e-6 &&
    b.y1 <= pc.cy + pc.depth / 2 + 1e-6;
  const boxes = stripBoxes(s.plan).filter(inPiece);
  return {
    n: boxes.length,
    w:
      Math.max(...boxes.map((b) => b.x1)) - Math.min(...boxes.map((b) => b.x0)),
    d:
      Math.max(...boxes.map((b) => b.y1)) - Math.min(...boxes.map((b) => b.y0)),
  };
};

/** A palette of n distinct mixes (not reference solos). */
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

describe('swatch pieces (130 mm rule)', () => {
  it('is split into pieces of at most 130 mm, each row with its own K and W', () => {
    const s = planSwatch(manyColors(40))!;
    const pcs = piecesOf(s.plan);
    expect(pcs.length).toBeGreaterThan(1);
    for (const [k, pc] of pcs.entries()) {
      expect(pc.width).toBeLessThanOrEqual(MAX_PIECE_MM);
      expect(pc.depth).toBeLessThanOrEqual(MAX_PIECE_MM);
      // the geometry really lies inside the piece's own base
      const e = pieceExtent(s, k);
      expect(e.w).toBeLessThanOrEqual(MAX_PIECE_MM);
      expect(e.d).toBeLessThanOrEqual(MAX_PIECE_MM);
      for (let row = pc.firstRow; row < pc.firstRow + pc.rows; row++) {
        const ref = s.plan.refs[row];
        expect(ref.black).toBeDefined();
        expect(ref.white).toBeDefined();
        expect(s.plan.nubs[ref.black!].row).toBe(row);
        expect(s.plan.nubs[ref.white!].row).toBe(row);
      }
    }
    // pieces do not overlap each other
    for (let i = 1; i < pcs.length; i++)
      expect(
        pcs[i - 1].cy - pcs[i - 1].depth / 2 - (pcs[i].cy + pcs[i].depth / 2),
      ).toBeGreaterThan(0);
    expect(s.plan.width).toBeLessThanOrEqual(MAX_PIECE_MM);
    expect(Math.max(...s.plan.rowLens)).toBeLessThanOrEqual(8);
    // photo-marker view: every piece is a complete plan with local numbers
    expect(s.plan.nubs).toHaveLength(s.entries.length + 2 * s.plan.rows);
  });

  it('holds the same number of mixes in total across the pieces as it reports', () => {
    const cap = swatchCapacity();
    expect(cap).toBe(8 * 6);
    const s = planSwatch(manyColors(cap + 5))!;
    expect(s.entries).toHaveLength(cap);
    expect(s.dropped).toHaveLength(5);
    expect(piecesOf(s.plan)).toHaveLength(4);
    for (const pc of piecesOf(s.plan)) expect(pc.rows).toBe(2);
  });

  it('exports a valid 3mf for a multi-piece swatch (check_3mf.py, no long-piece warning)', async () => {
    const s = planSwatch(manyColors(40))!;
    const { bytes } = await buildSwatchPrint(s);
    expect(await meshProblems(bytes)).toEqual([]);
    const dir = mkdtempSync(join(tmpdir(), 'swatch-pieces-'));
    writeFileSync(`${dir}/swatch.3mf`, bytes);
    const out = execFileSync(
      'python3',
      ['../tools/check_3mf.py', `${dir}/swatch.3mf`],
      {
        encoding: 'utf8',
      },
    );
    expect(out).toContain('OK');
    expect(out).not.toMatch(/too long/i);
  });

  it('legend says pieces, one photo per piece, paper required, no opaque-black reminder', () => {
    const md = swatchLegendMarkdown(planSwatch(manyColors(40))!);
    expect(md).toMatch(/separate piece/);
    expect(md).toMatch(/piece 2: row 1/);
    expect(md).toMatch(/white paper must be in the frame/);
    expect(md).not.toMatch(/opaque black/);
    expect(md).not.toMatch(/optional \(only used if/);
  });
});

describe('swatchMeasurements', () => {
  it('pairs measured nubs with palette mixes (ignoring references), predicted uncorrected', () => {
    const sw = planSwatch([
      col(1, r([1, 5], [0.3, 0.7])),
      col(2, r([2, 5], [0.2, 0.8])),
    ])!;
    const e = sw.entries[0];
    const pred = basePredictedLin(sw.plan.nubs[e.nub].recipe, 90);
    const lin = pred.map((x) => x * 0.5) as [number, number, number];
    const ref = sw.plan.refs[0].black ?? 0;
    const out = swatchMeasurements(sw, [
      { index: e.nub, lin },
      { index: ref, lin: [0.01, 0.01, 0.01] },
    ]);
    expect(out).toHaveLength(1);
    expect(out[0].key).toBe(recipeKey(sw.plan.nubs[e.nub].recipe));
    expect(out[0].lin).toEqual(lin);
    expect(out[0].predictedHex).toBe(linToHex(pred));
    expect(out[0].delta[0]).toBeLessThan(0);
    expect(out[0].de).toBeGreaterThan(5);
  });
});
