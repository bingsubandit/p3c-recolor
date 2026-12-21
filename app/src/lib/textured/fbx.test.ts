import { beforeAll, describe, expect, it } from 'vitest';
import { linearToSrgb } from '../color';
import { loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';
import { layoutColor, makeCubeFbx, makePng } from './testAssets';

beforeAll(() => installNodeImageDecoder());

const png = makePng(64, 64, (x, y) => layoutColor(x, y, 64));
const extent = (pos: Float32Array) => {
  let lo = 1e9,
    hi = -1e9;
  for (let i = 0; i < pos.length; i++) {
    lo = Math.min(lo, pos[i]);
    hi = Math.max(hi, pos[i]);
  }
  return hi - lo;
};

describe('FBX import', () => {
  it('ASCII cube with a diffuse colour and no texture (sRGB colour kept)', async () => {
    const src = await loadSource(
      makeCubeFbx(png, { texture: 'none', diffuse: [1, 0.5, 0] }),
    );
    expect(src.format).toBe('fbx');
    expect(src.tris.length).toBe(36);
    expect(src.materials[0].tex).toBeUndefined();
    expect(src.materials[0].flat).toBe(0xff8000);
    expect(src.warnings).toEqual([]);
  });

  it('a missing external texture warns per texture and falls back to the material colour', async () => {
    const files = makeCubeFbx(png, {
      texture: 'external',
      diffuse: [0, 1, 0],
    }).slice(0, 1);
    const src = await loadSource(files);
    expect(src.materials[0].tex).toBeUndefined();
    expect(src.materials[0].flat).toBe(0x00ff00);
    expect(src.warnings).toEqual([
      'texture "tex.png" for material "mat" was not provided; using flat colour',
    ]);
  });

  it('vertex colours are read as sRGB and converted to linear', async () => {
    const vc = Array.from({ length: 24 }, () => [0.5, 0.25, 1]) as [
      number,
      number,
      number,
    ][];
    const src = await loadSource(
      makeCubeFbx(png, { texture: 'none', vertexColors: vc }),
    );
    expect(src.color).toBeDefined();
    expect(linearToSrgb(src.color![0])).toBeCloseTo(0.5, 3);
    expect(linearToSrgb(src.color![1])).toBeCloseTo(0.25, 3);
    // the gray default material colour must not tint vertex colours
    expect(src.materials[0].flat).toBe(0xffffff);
  });

  it('UnitScaleFactor: a cm file and a mm file end up with the same size in mm', async () => {
    const cm = await loadSource(
      makeCubeFbx(png, { texture: 'none', unitScale: 1 }),
    );
    const mm = await loadSource(
      makeCubeFbx(png, { texture: 'none', unitScale: 0.1 }),
    );
    expect(extent(cm.pos)).toBeCloseTo(2 * 10, 4); // 2 cm
    expect(extent(mm.pos)).toBeCloseTo(2 * 1, 4); // 2 mm
  });

  it('FBX older than 7000 is refused with a re-export hint', async () => {
    await expect(
      loadSource(makeCubeFbx(png, { texture: 'none', version: 6100 })),
    ).rejects.toThrow(/FBX 2013 or newer.*glTF/);
  });

  it('garbage with an .fbx name is refused with the same hint', async () => {
    await expect(
      loadSource([{ name: 'x.fbx', data: new TextEncoder().encode('hello') }]),
    ).rejects.toThrow(/could not be read.*glTF/);
  });
});
