import { describe, expect, it } from 'vitest';
import {
  MULTI,
  multi3mf,
  type FileSpec,
  type V3,
} from '../../../tests/helpers/multi3mf';
import { load } from '../threemf/load';
import type { ModelRef } from '../undo/modelRef';
import { apartNote, touching } from './outline';
import { placedObject } from './scene';
import { shareOf } from './share';

/** Flat triangles of an axis-aligned rectangle. */
const rect = (x: number, y: number, w: number, d: number) =>
  Float32Array.from(
    [
      [x, y],
      [x + w, y],
      [x + w, y + d],
      [x, y],
      [x + w, y + d],
      [x, y + d],
    ].flatMap(([a, b]) => [a, b, 0]),
  );

/** deterministic, 0..1 */
function random(seed: number) {
  return () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
}

/** Two solid circles of radius r as fans, `gap` apart along the direction `angle`. */
function circles(r: number, gap: number, angle: number, at: [number, number]) {
  const circle = (cx: number, cy: number) => {
    const n = 720;
    const out: number[] = [];
    for (let k = 0; k < n; k++) {
      const a = angle + (2 * Math.PI * k) / n,
        b = angle + (2 * Math.PI * (k + 1)) / n;
      out.push(cx, cy, 0);
      out.push(cx + r * Math.cos(a), cy + r * Math.sin(a), 0);
      out.push(cx + r * Math.cos(b), cy + r * Math.sin(b), 0);
    }
    return Float32Array.from(out);
  };
  const d = 2 * r + gap;
  return [
    circle(at[0], at[1]),
    circle(at[0] + d * Math.cos(angle), at[1] + d * Math.sin(angle)),
  ] as const;
}

describe('two footprints within a nozzle width', () => {
  it('are found whenever closer than 0.4 mm, never further than 1.13 mm', () => {
    const next = random(7);
    for (let k = 0; k < 300; k++) {
      const gap = k % 2 ? next() * 0.395 : 1.14 + next() * 2;
      const [a, b] = circles(3 + next() * 5, gap, next() * 2 * Math.PI, [
        next() * 200,
        next() * 200,
      ]);
      expect(touching(a, b), `gap ${gap}`).toBe(gap < 0.4);
    }
  });

  it('count inside one another, and a wall seen on edge', () => {
    expect(touching(rect(0, 0, 30, 30), rect(10, 10, 5, 5))).toBe(true);
    expect(touching(rect(10, 10, 5, 5), rect(0, 0, 30, 30))).toBe(true);
    // a vertical triangle: a segment from above
    const wall = Float32Array.from([5, 5, 0, 5, 25, 0, 5, 25, 10]);
    expect(touching(wall, rect(5.2, 8, 3, 3))).toBe(true);
    expect(touching(wall, rect(7, 8, 3, 3))).toBe(false);
  });

  it('a ring and a disc in its hole do, if they are close', () => {
    const ring = [
      rect(0, 0, 30, 5),
      rect(0, 25, 30, 5),
      rect(0, 5, 5, 20),
      rect(25, 5, 5, 20),
    ];
    const all = Float32Array.from(ring.flatMap((r) => [...r]));
    expect(touching(all, rect(5.2, 5.2, 19.6, 19.6))).toBe(true);
    expect(touching(all, rect(8, 8, 14, 14))).toBe(false);
  });
});

const objectsOf = async (spec: FileSpec) => {
  const ref: ModelRef = {
    loaded: await load(await multi3mf(spec)),
    source: null,
    texInfo: null,
    files: null,
  };
  return ref.loaded.items!.map((i) =>
    placedObject(shareOf(ref, [i.item]), i.name ?? `file ${i.item + 1}`),
  );
};
const cubes = (...at: V3[]): FileSpec => ({
  objects: [{ name: 'Cube', parts: [{ size: [10, 10, 10] }] }],
  items: at.map((p) => ({ object: 0, at: p })),
});

describe('the note about objects that print apart', () => {
  it('names an inlay and what it sits in, and stacked objects', async () => {
    expect(apartNote(await objectsOf(MULTI.inlay))).toBe(
      'Body and Inlay print apart',
    );
    expect(apartNote(await objectsOf(MULTI.stacked))).toBe(
      'file 1 and file 2 print apart',
    );
  });

  it('counts the further ones', async () => {
    const chain = cubes([0, 0, 0], [10, 0, 0], [20, 0, 0], [30, 0, 0]);
    expect(apartNote(await objectsOf(chain))).toBe(
      'Cube, Cube and 2 more print apart',
    );
  });

  it('says nothing for loose neighbours, or with one of a pair gone', async () => {
    expect(
      apartNote(await objectsOf(cubes([0, 0, 0], [11.2, 0, 0]))),
    ).toBeNull();
    expect(apartNote(await objectsOf(MULTI.painted))).toBeNull();
    expect(apartNote((await objectsOf(MULTI.inlay)).slice(1))).toBeNull();
  });
});
