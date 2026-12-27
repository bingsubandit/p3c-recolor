// The places the app draws (layoutOf): the export's, clear of each other and of each plate's tower, and unmoved by
// what is added after.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import p3c from '../../assets/p3c_project_settings.json';
import { load } from '../threemf/load';
import { exportScene, type SceneObject } from '../threemf/export';
import { convertSource, loadSource } from '../textured';
import { installNodeImageDecoder } from '../textured/nodeImage';
import type { LoadedModel } from '../types';
import { layoutOf, type Layout } from './layout';
import { OBJECT_GAP, TOWER_GAP, plateSettings, towerRect } from './position';

const SETTINGS = p3c as unknown as Record<string, unknown>;
const S = plateSettings(SETTINGS);

/** mulberry32 */
const random =
  (seed: number) =>
  () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

/** A model whose only property that places it is its box. */
const boxModel = (w: number, d: number, h: number, at = 0): LoadedModel =>
  ({
    positions: new Float32Array([at, at, 0, at + w, at, 0, at, at + d, h]),
  }) as LoadedModel;

function check(layout: Layout) {
  layout.plates.forEach(([ox, oy], p) => {
    const on = layout.objects.filter((o) => o.plate === p);
    expect(on.length).toBeGreaterThan(0);
    const tall = Math.max(...on.map((o) => o.hi[2] - o.lo[2]));
    const tower = towerRect(tall, S);
    on.forEach((o, i) => {
      const r = [o.lo[0] - ox, o.lo[1] - oy, o.hi[0] - ox, o.hi[1] - oy];
      expect(r[0]).toBeGreaterThanOrEqual(S.bed[0]);
      expect(r[1]).toBeGreaterThanOrEqual(S.bed[1]);
      expect(r[2]).toBeLessThanOrEqual(S.bed[2]);
      expect(r[3]).toBeLessThanOrEqual(S.bed[3]);
      const gap = (a: number[], b: number[]) =>
        Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]);
      expect(gap(r, tower)).toBeGreaterThanOrEqual(TOWER_GAP - 1e-3);
      for (const q of on.slice(i + 1))
        expect(
          gap(r, [q.lo[0] - ox, q.lo[1] - oy, q.hi[0] - ox, q.hi[1] - oy]),
        ).toBeGreaterThanOrEqual(OBJECT_GAP - 1e-3);
    });
  });
}

describe('layoutOf', () => {
  it('2000 random projects: on their plate, apart, clear of the tower, unmoved by the next', () => {
    const next = random(11);
    for (let run = 0; run < 2000; run++) {
      const models = Array.from({ length: 2 + Math.floor(next() * 7) }, () =>
        boxModel(
          30 + next() * 90,
          30 + next() * 90,
          10 + next() * 190,
          next() * 100,
        ),
      );
      const full = layoutOf(models, SETTINGS);
      expect(full.objects).toHaveLength(models.length);
      check(full);
      const before = layoutOf(models.slice(0, -1), SETTINGS);
      // (plates may move in the grid when another comes: compared on the plate itself)
      before.objects.forEach((o, i) => {
        const at = full.objects[i];
        expect(at.plate).toBe(o.plate);
        const on = (l: Layout, q: typeof o) => [
          q.lo[0] - l.plates[q.plate][0],
          q.lo[1] - l.plates[q.plate][1],
        ];
        expect(on(full, at)[0]).toBeCloseTo(on(before, o)[0]);
        expect(on(full, at)[1]).toBeCloseTo(on(before, o)[1]);
      });
    }
  });

  it('one object has no place of its own; an unknown one ends the list', () => {
    const m = boxModel(20, 20, 20);
    expect(layoutOf([m], SETTINGS).objects).toEqual([]);
    expect(layoutOf([m, null, m], SETTINGS).objects).toHaveLength(1);
  });
});

const example = (name: string) =>
  new Uint8Array(
    readFileSync(
      fileURLToPath(
        new URL(`../../../public/examples/${name}`, import.meta.url),
      ),
    ),
  );

describe('layoutOf against the export', () => {
  let painted: LoadedModel, textured: LoadedModel;
  beforeAll(async () => {
    installNodeImageDecoder();
    painted = await load(example('lighthouse.3mf'));
    const src = await loadSource([
      { name: 'beach-ball.glb', data: example('beach-ball.glb') },
    ]);
    textured = convertSource(src, { sizeMm: 120, paletteSize: 4 }).model;
  });

  it('painted with textured over two plates: the file puts them where the app draws them', async () => {
    const list = [painted, textured, painted, textured, textured];
    let next = 1;
    const objects: SceneObject[] = list.map((model, i) => ({
      model,
      name: `m${i}`,
      colours: Object.fromEntries(model.usedExtruders.map((e) => [e, next++])),
    }));
    const ids = objects.flatMap((o) => Object.values(o.colours));
    const bytes = await exportScene(
      objects,
      ids.map((id) => ({
        sourceExtruder: id,
        recipe: { slots: [1 + (id % 4)], ratios: [1] },
        previewHex: '#808080',
      })),
    );
    const layout = layoutOf(list, SETTINGS);
    check(layout);
    expect(layout.plates.length).toBeGreaterThan(1);
    const zip = await JSZip.loadAsync(bytes);
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    expect(
      (ms.match(/<plate>[\s\S]*?<\/plate>/g) ?? []).map(
        (p) => (p.match(/<model_instance>/g) ?? []).length,
      ),
    ).toEqual(
      layout.plates.map(
        (_, p) => layout.objects.filter((o) => o.plate === p).length,
      ),
    );
    const out = await load(bytes);
    const lo = [Infinity, Infinity],
      hi = [-Infinity, -Infinity];
    for (let i = 0; i < out.positions.length; i += 3)
      for (let k = 0; k < 2; k++) {
        lo[k] = Math.min(lo[k], out.positions[i + k]);
        hi[k] = Math.max(hi[k], out.positions[i + k]);
      }
    for (let k = 0; k < 2; k++) {
      expect(lo[k]).toBeCloseTo(
        Math.min(...layout.objects.map((o) => o.lo[k])),
        1,
      );
      expect(hi[k]).toBeCloseTo(
        Math.max(...layout.objects.map((o) => o.hi[k])),
        1,
      );
    }
  }, 60_000);
});

it('continues from the unchanged first part of the list as if computed at once', () => {
  const next = random(7);
  const models = Array.from({ length: 40 }, () =>
    boxModel(10 + next() * 90, 10 + next() * 90, 5 + next() * 60),
  );
  const full = (list: LoadedModel[]) => {
    // another printer's settings in between: nothing is left to continue from
    layoutOf(list, { ...SETTINGS, wipe_tower_x: ['20'] });
    return layoutOf(list, SETTINGS);
  };
  const lists = [
    ...[5, 6, 20, 40].map((n) => models.slice(0, n)),
    // one removed in the middle, one turned, one not known yet
    models.filter((_, i) => i !== 7),
    models.map((m, i) => (i === 20 ? boxModel(100, 20, 10) : m)),
    models.slice(0, 12),
  ];
  const incremental = lists.map((list) => layoutOf(list, SETTINGS));
  expect(incremental).toEqual(lists.map(full));
});
