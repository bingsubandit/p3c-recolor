import JSZip from 'jszip';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { assignmentFor, predictedLin } from '../optimizer';
import { linToHex } from '../color';
import type { Recipe } from '../types';
import { buildObservations } from './observations';
import {
  buildSwatchPrint,
  planSwatch,
  swatchCapacity,
  swatchLegendMarkdown,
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
    const dir = process.env.SWATCH_OUT;
    if (dir) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(`${dir}/swatch.3mf`, bytes);
      writeFileSync(`${dir}/swatch_legend.md`, swatchLegendMarkdown(s));
      execFileSync('python3', ['../tools/check_3mf.py', `${dir}/swatch.3mf`]);
    }
  });
});
