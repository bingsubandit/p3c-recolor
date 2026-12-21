import { beforeAll, describe, expect, it } from 'vitest';
import { hexToLab } from '../../src/lib/color';
import {
  convertSource,
  extOf,
  isSupportedName,
  isTexturedName,
  loadSource,
} from '../../src/lib/io';
import { bedCenter } from '../../src/lib/textured';
import { bakeTexture, mimeOf } from '../../src/lib/textured/image';
import { installNodeImageDecoder } from '../../src/lib/textured/nodeImage';
import { ColorHistogram, reducePalette } from '../../src/lib/textured/palette';
import { exportP3C } from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import { assignmentFor } from '../../src/lib/optimizer';
import { TEXTURED_SETS, fixtureSet } from '../helpers';

beforeAll(() => installNodeImageDecoder());

const enc = (s: string) => new TextEncoder().encode(s);
const centroidY = (p: Float32Array) => {
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 2; i < p.length; i += 3) {
    lo = Math.min(lo, p[i]);
    hi = Math.max(hi, p[i]);
  }
  return [lo, hi];
};

describe('textured fixtures: load -> convert -> export', () => {
  for (const [kind, names] of Object.entries(TEXTURED_SETS)) {
    it(`${kind}: clusters, bed placement, exports a re-loadable 3mf`, async () => {
      const src = await loadSource(fixtureSet(names));
      expect(src.tris.length).toBeGreaterThanOrEqual(36);
      const r = convertSource(src, { sizeMm: 40, paletteSize: 6 });
      const { model } = r;
      // texture cubes have 4 layout colors; PLY vertex colors blend across faces (>= 3 clusters)
      if (kind === 'ply')
        expect(model.sourcePalette.length).toBeGreaterThanOrEqual(3);
      else expect(model.sourcePalette.length).toBe(4);
      expect(model.sourcePalette.length).toBeLessThanOrEqual(6);
      expect(model.usedExtruders.length).toBe(model.sourcePalette.length);
      const [lo, hi] = centroidY(model.positions);
      expect(lo).toBeCloseTo(0, 3); // sits on the bed
      expect(hi - lo).toBeGreaterThan(1);
      expect(r.stats.leaves).toBeGreaterThanOrEqual(12);
      const asg = model.usedExtruders.map((e) =>
        assignmentFor(e, { slots: [((e - 1) % 5) + 1], ratios: [1] }),
      );
      const back = await load(await exportP3C(model, asg));
      expect(back.states.length).toBe(model.states.length);
    });
  }

  it('palette size limits the number of colours; size scales the model', async () => {
    const src = await loadSource(fixtureSet(TEXTURED_SETS.glb));
    const two = convertSource(src, { sizeMm: 20, paletteSize: 2 });
    expect(two.model.sourcePalette.length).toBeLessThanOrEqual(2);
    const big = convertSource(src, { sizeMm: 100, paletteSize: 2 });
    const span = (p: Float32Array) => {
      let lo = Infinity,
        hi = -Infinity;
      for (let i = 0; i < p.length; i += 3) {
        lo = Math.min(lo, p[i]);
        hi = Math.max(hi, p[i]);
      }
      return hi - lo;
    };
    expect(span(big.model.positions) / span(two.model.positions)).toBeCloseTo(
      5,
      0,
    );
  });
});

describe('textured input errors and edge cases', () => {
  it('rejects when there is no model file', async () => {
    await expect(loadSource([])).rejects.toThrow(/No \.glb/);
    await expect(
      loadSource(fixtureSet(['textured_cube_obj/tex.png'])),
    ).rejects.toThrow(/No \.glb/);
  });
  it('rejects an OBJ with no faces', async () => {
    await expect(
      loadSource([{ name: 'e.obj', data: enc('v 0 0 0\nv 1 0 0\n') }]),
    ).rejects.toThrow();
  });
  it('rejects an empty OBJ', async () => {
    await expect(
      loadSource([{ name: 'e.obj', data: enc('') }]),
    ).rejects.toThrow();
  });
  it('rejects garbage GLB and truncated glTF JSON', async () => {
    await expect(
      loadSource([{ name: 'x.glb', data: enc('this is not a glb file') }]),
    ).rejects.toThrow();
    await expect(
      loadSource([{ name: 'x.gltf', data: enc('{"asset":') }]),
    ).rejects.toThrow();
  });
  it('rejects a PLY point cloud (no faces) and a garbage PLY', async () => {
    const cloud =
      'ply\nformat ascii 1.0\nelement vertex 2\nproperty float x\nproperty float y\nproperty float z\nend_header\n0 0 0\n1 1 1\n';
    await expect(
      loadSource([{ name: 'c.ply', data: enc(cloud) }]),
    ).rejects.toThrow(/no faces/);
    await expect(
      loadSource([{ name: 'g.ply', data: enc('hello') }]),
    ).rejects.toThrow();
  });
  it('OBJ without MTL or texture loads as flat gray, zero-area faces survive conversion', async () => {
    const obj = [
      'v 0 0 0',
      'v 10 0 0',
      'v 0 10 0',
      'v 0 0 10',
      'v 5 5 0', // collinear with the first edge
      'f 1 2 3',
      'f 1 3 4',
      'f 1 2 4',
      'f 2 3 4',
      'f 1 2 2', // degenerate: repeated vertex
      'f 1 2 5', // zero-area: collinear points
    ].join('\n');
    const src = await loadSource([{ name: 'tet.obj', data: enc(obj) }]);
    const r = convertSource(src, { sizeMm: 30, paletteSize: 4 });
    expect(r.model.sourcePalette.length).toBe(1);
    for (const v of r.model.positions) expect(Number.isFinite(v)).toBe(true);
    // the degenerate triangles are not guaranteed to be dropped, but nothing may be NaN
    expect(r.model.states.length).toBeGreaterThanOrEqual(4);
  });
  it('a missing texture file yields a warning and still converts', async () => {
    const files = fixtureSet(TEXTURED_SETS.obj).filter(
      (f) => !f.name.endsWith('.png'),
    );
    const src = await loadSource(files);
    expect(src.warnings.length).toBeGreaterThan(0);
    const r = convertSource(src, { sizeMm: 30, paletteSize: 4 });
    expect(r.model.states.length).toBeGreaterThan(0);
  });
});

describe('format helpers', () => {
  it('extOf / isTexturedName / isSupportedName', () => {
    expect(extOf('A.B.GLB')).toBe('glb');
    expect(extOf('noext')).toBe('noext');
    expect(isTexturedName('x.OBJ')).toBe(true);
    expect(isTexturedName('x.3mf')).toBe(false);
    for (const n of [
      'a.3mf',
      'a.glb',
      'a.gltf',
      'a.bin',
      'a.mtl',
      'a.PNG',
      'a.jpeg',
      'a.ply',
      'a.FBX',
      'a.webp',
      'a.bmp',
    ])
      expect(isSupportedName(n), n).toBe(true);
    for (const n of ['a.stl', 'a.txt', 'a.step', 'a'])
      expect(isSupportedName(n), n).toBe(false);
  });
  it('mimeOf by extension and hint', () => {
    expect(mimeOf('a.JPG')).toBe('image/jpeg');
    expect(mimeOf('a.jpeg')).toBe('image/jpeg');
    expect(mimeOf('a.webp')).toBe('image/webp');
    expect(mimeOf('a.bmp')).toBe('image/bmp');
    expect(mimeOf('a.tga')).toBe('image/x-tga');
    expect(mimeOf('a.png')).toBe('image/png');
    expect(mimeOf('a.png', 'image/webp')).toBe('image/webp');
  });
  it('bedCenter is the middle of the P3C bed', () => {
    const [x, y] = bedCenter();
    expect(x).toBeGreaterThan(50);
    expect(y).toBeGreaterThan(50);
  });
  it('bakeTexture applies a linear factor to texels', () => {
    const img = { w: 2, h: 1, data: [255, 255, 255, 255, 100, 50, 0, 255] };
    const opts = {
      flipY: false,
      wrapS: 1000,
      wrapT: 1000,
      matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1],
    };
    const unit = bakeTexture(img, [1, 1, 1], opts);
    expect(unit.rgb[0]).toBe(0xffffff);
    expect(unit.rgb[1]).toBe((100 << 16) | (50 << 8));
    const dark = bakeTexture(img, [0, 0, 0], opts);
    expect(Array.from(dark.rgb)).toEqual([0, 0]);
    const half = bakeTexture(img, [0.5, 0.5, 0.5], opts);
    expect(half.rgb[0] >> 16).toBeLessThan(255);
    expect(half.rgb[0] >> 16).toBeGreaterThan(100);
  });
});

describe('palette reduction', () => {
  const hist = (entries: [number, number][]) => {
    const h = new ColorHistogram();
    for (const [c, w] of entries) h.add(c, w);
    return h.finish();
  };
  it('single-color input gives one palette entry', () => {
    const p = reducePalette(hist([[0xff0000, 5]]), 8);
    expect(p.hex).toHaveLength(1);
    expect(p.frac[0]).toBeCloseTo(1, 6);
  });
  it('k larger than the number of distinct colours is clamped', () => {
    const p = reducePalette(
      hist([
        [0xff0000, 1],
        [0x0000ff, 1],
      ]),
      16,
    );
    expect(p.hex.length).toBe(2);
  });
  it('tiny clusters and near-duplicates are folded away; shares sum to 1', () => {
    const p = reducePalette(
      hist([
        [0xff0000, 100],
        [0xfe0101, 100], // within mergeDE of the red bin
        [0x00ff00, 100],
        [0x0000ff, 0.01], // below minFrac
      ]),
      6,
    );
    expect(p.hex.length).toBe(2);
    expect(p.frac.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
    expect(p.lab).toHaveLength(2);
    const [L] = hexToLab(p.hex[0]);
    expect(L).toBeGreaterThan(0);
  });
  it('colours are sorted by descending share', () => {
    const p = reducePalette(
      hist([
        [0xff0000, 1],
        [0x00ff00, 5],
        [0x0000ff, 3],
      ]),
      3,
    );
    expect(p.frac[0]).toBeGreaterThanOrEqual(p.frac[1]);
    expect(p.frac[1]).toBeGreaterThanOrEqual(p.frac[2]);
  });
  it('accepts precomputed linear colours in the histogram', () => {
    const h = new ColorHistogram();
    h.add(0x808080, 2, [0.5, 0.5, 0.5]);
    const s = h.finish();
    expect(s.n).toBe(1);
    expect(s.lin[0]).toBeCloseTo(0.5, 6);
    expect(s.total).toBe(2);
  });
});
