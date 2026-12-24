import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildCardMesh,
  buildCardPrint,
  buildCardsPrint,
  planCard,
  CARD,
} from './card';
import { markGrid } from './cardFrontMark';
import type { TexturedRaw } from '../textured/types';

describe('the FRONT mark of a user card', () => {
  const plan = planCard();

  it('adds one closed part in the foot filament, in front of the foot and below its top, and changes no other', () => {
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
    expect(Math.max(...axis(1))).toBeCloseTo(front);
    expect(Math.min(...axis(1))).toBeCloseTo(front - CARD.markDepth);
    expect(Math.min(...axis(2))).toBe(0);
    expect(Math.max(...axis(2))).toBeLessThan(CARD.footThickness);
    // every edge once in each direction: watertight, no supports needed (nothing overhangs a height field)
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

  it('reads FRONT', () => {
    expect(
      markGrid()
        .map((r) => r.map((c) => (c ? '#' : '.')).join(''))
        .join('\n'),
    ).toMatchInlineSnapshot(`
      ".........................
      .###.####.####.#...#.###.
      .#...#..#.#..#.##..#..#..
      .###.####.#..#.###.#..#..
      .#...#.#..#..#.#.###..#..
      .#...#.##.####.#..##..#..
      ........................."
    `);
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
