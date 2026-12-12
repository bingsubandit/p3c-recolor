import { existsSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import {
  decodePaint,
  encodePaint,
  expandPaint,
  isSplit,
  type PaintNode,
  type Vec3,
} from './paint';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

// Third-party sample kept out of git (see export.test.ts).
const SLUG = ROOT + 'reference/samples/sea_slug_H2C.3mf';

const area = (t: [Vec3, Vec3, Vec3]) => {
  const [a, b, c] = t;
  const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
    v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const x = u[1] * v[2] - u[2] * v[1],
    y = u[2] * v[0] - u[0] * v[2],
    z = u[0] * v[1] - u[1] * v[0];
  return Math.hypot(x, y, z) / 2;
};

describe('paint codec', () => {
  it('known leaf strings', () => {
    expect(encodePaint({ state: 1 })).toBe('4');
    expect(encodePaint({ state: 2 })).toBe('8');
    expect(encodePaint({ state: 3 })).toBe('0C');
    expect(encodePaint({ state: 7 })).toBe('4C');
    expect(decodePaint('0C')).toEqual({ state: 3 });
    expect(decodePaint('4C')).toEqual({ state: 7 });
  });

  it.skipIf(!existsSync(SLUG))(
    'every slug paint_color round-trips exactly and leaf area is preserved',
    async () => {
      const zip = await JSZip.loadAsync(readFileSync(SLUG));
      const text = await zip.file('3D/Objects/object_3.model')!.async('string');
      const set = new Set<string>();
      for (const m of text.matchAll(/ paint_color="([^"]*)"/g)) set.add(m[1]);
      expect(set.size).toBeGreaterThan(50);
      const tri: [Vec3, Vec3, Vec3] = [
        [0, 0, 0],
        [10, 1, 0],
        [2, 7, 3],
      ];
      const A = area(tri);
      let splits = 0;
      for (const s of set) {
        const tree = decodePaint(s);
        expect(encodePaint(tree)).toBe(s);
        if (isSplit(tree)) splits++;
        let sum = 0;
        expandPaint(tree, tri, (t) => (sum += area(t)));
        expect(sum).toBeCloseTo(A, 6);
      }
      expect(splits).toBeGreaterThan(10);
    },
  );

  it('synthetic states 0..96 (the Studio painted-state limit) round-trip, alone and as children', () => {
    for (let s = 0; s <= 96; s++) {
      const leaf: PaintNode = { state: s };
      const enc = encodePaint(leaf);
      if (s > 0) expect(decodePaint(enc)).toEqual(leaf);
      const split: PaintNode = {
        sides: 3,
        special: 0,
        children: [
          { state: s },
          { state: 0 },
          { state: (s * 7) % 60 },
          { state: 1 },
        ],
      };
      const e2 = encodePaint(split);
      expect(decodePaint(e2)).toEqual(split);
      expect(encodePaint(decodePaint(e2))).toBe(e2);
    }
  });

  it('nested splits (all side counts/special sides) keep area', () => {
    const tri: [Vec3, Vec3, Vec3] = [
      [0, 0, 0],
      [4, 0, 0],
      [0, 3, 0],
    ];
    for (const sides of [1, 2, 3] as const)
      for (let special = 0; special < (sides === 3 ? 1 : 3); special++) {
        const node: PaintNode = {
          sides,
          special,
          children: Array.from({ length: sides + 1 }, (_, i) =>
            i === 1
              ? {
                  sides: 2 as const,
                  special: 1,
                  children: [{ state: 4 }, { state: 20 }, { state: 2 }],
                }
              : { state: i + 1 },
          ),
        };
        let sum = 0;
        let leaves = 0;
        expandPaint(node, tri, (t) => {
          sum += area(t);
          leaves++;
        });
        expect(sum).toBeCloseTo(6, 9);
        expect(leaves).toBe(sides + 1 + 2);
        expect(decodePaint(encodePaint(node))).toEqual(node);
      }
  });

  it('rejects malformed strings', () => {
    expect(() => decodePaint('Z')).toThrow();
    expect(() => decodePaint('C')).toThrow();
    expect(() => decodePaint('44')).toThrow();
  });
});
