import { beforeAll, describe, expect, it } from 'vitest';
import JSZip from 'jszip';
import { hexToLin } from '../color';
import type { ColorAssignment } from '../types';
import { exportP3C } from '../threemf/export';
import { load } from '../threemf/load';
import {
  decodePaint,
  encodePaint,
  expandPaint,
  type Vec3,
} from '../threemf/paint';
import { convertSource, loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';
import {
  LAYOUT_COLORS,
  LAYOUT_FRAC,
  layoutColor,
  makeCubeGltf,
  makeCubeFbx,
  makeCubeFbxBinary,
  makeCubeObj,
  makePng,
} from './testAssets';
import type { TexturedRaw } from './types';

beforeAll(() => installNodeImageDecoder());

const png = makePng(64, 64, (x, y) => layoutColor(x, y, 64));

function areaByState(
  positions: Float32Array,
  states: Uint16Array,
  n: number,
): number[] {
  const a = new Array<number>(n).fill(0);
  for (let t = 0; t < states.length; t++) {
    const o = t * 9,
      p = positions;
    const ux = p[o + 3] - p[o],
      uy = p[o + 4] - p[o + 1],
      uz = p[o + 5] - p[o + 2];
    const vx = p[o + 6] - p[o],
      vy = p[o + 7] - p[o + 1],
      vz = p[o + 8] - p[o + 2];
    a[states[t] - 1] +=
      0.5 * Math.hypot(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
  }
  const s = a.reduce((x, y) => x + y, 0);
  return a.map((x) => x / s);
}

const dist = (hex: string, c: number[]) => {
  const l = hexToLin(hex),
    r = hexToLin('#' + c.map((x) => x.toString(16).padStart(2, '0')).join(''));
  return Math.hypot(l[0] - r[0], l[1] - r[1], l[2] - r[2]);
};

function checkCube(res: ReturnType<typeof convertSource>) {
  const { model } = res;
  expect(model.sourcePalette).toHaveLength(4);
  // geometry: 80 mm longest side, on the bed, centered at (128,128)
  let mn = [1e9, 1e9, 1e9],
    mx = [-1e9, -1e9, -1e9];
  for (let i = 0; i < model.positions.length; i += 3)
    for (let k = 0; k < 3; k++) {
      mn[k] = Math.min(mn[k], model.positions[i + k]);
      mx[k] = Math.max(mx[k], model.positions[i + k]);
    }
  expect(mn[2]).toBeCloseTo(0, 3);
  expect(Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2])).toBeCloseTo(
    80,
    2,
  );
  expect((mn[0] + mx[0]) / 2).toBeCloseTo(128, 2);
  expect((mn[1] + mx[1]) / 2).toBeCloseTo(128, 2);
  // each texture color is a palette entry and its area matches the texture proportion
  const frac = areaByState(model.positions, model.states, 4);
  LAYOUT_COLORS.forEach((c, i) => {
    const pi = model.sourcePalette.findIndex((h) => dist(h, c) < 0.02);
    expect(pi, `palette has colour ${i}`).toBeGreaterThanOrEqual(0);
    expect(
      Math.abs(frac[pi] - LAYOUT_FRAC[i]),
      `area of colour ${i}: ${frac[pi]}`,
    ).toBeLessThan(0.03);
  });
}

describe('textured import', () => {
  it('GLB cube with node transforms: palette, orientation, area proportions', async () => {
    const src = await loadSource(makeCubeGltf(png, 'glb').files);
    expect(src.format).toBe('glb');
    const res = convertSource(src, { sizeMm: 80, paletteSize: 4 });
    checkCube(res);
    expect(res.model.states.length).toBeGreaterThan(12);
  });

  it('glTF with sidecar .bin and url-encoded image name', async () => {
    const src = await loadSource(makeCubeGltf(png, 'gltf').files);
    checkCube(convertSource(src, { sizeMm: 80, paletteSize: 4 }));
  });

  it('OBJ + MTL + texture (v-up)', async () => {
    const src = await loadSource(makeCubeObj(png));
    checkCube(convertSource(src, { sizeMm: 80, paletteSize: 4 }));
  });

  it('FBX with an embedded texture: palette, orientation, area proportions', async () => {
    const src = await loadSource(makeCubeFbx(png, { texture: 'embedded' }));
    expect(src.warnings).toEqual([]);
    checkCube(convertSource(src, { sizeMm: 80, paletteSize: 4 }));
  });

  it('binary FBX with a raw embedded texture and UnitScaleFactor 0.1 (mm)', async () => {
    const src = await loadSource(makeCubeFbxBinary(png, 0.1));
    expect(src.warnings).toEqual([]);
    expect(src.pos.reduce((m, v) => Math.max(m, Math.abs(v)), 0)).toBeCloseTo(
      1,
      4,
    );
    checkCube(convertSource(src, { sizeMm: 80, paletteSize: 4 }));
  });

  it('FBX with an external texture matched by base name (path in the file is ignored)', async () => {
    const files = makeCubeFbx(png, {
      texture: 'external',
      textureName: 'C:\\art\\maps\\tex.png',
    });
    files[1].name = 'Tex.PNG';
    const src = await loadSource(files);
    expect(src.warnings).toEqual([]);
    checkCube(convertSource(src, { sizeMm: 80, paletteSize: 4 }));
  });

  it('size input rescales; palette slider limits colours', async () => {
    const src = await loadSource(makeCubeGltf(png, 'glb').files);
    const r = convertSource(src, { sizeMm: 40, paletteSize: 2 });
    expect(r.model.sourcePalette.length).toBeLessThanOrEqual(2);
    const mn = [1e9, 1e9, 1e9],
      mx = [-1e9, -1e9, -1e9];
    for (let i = 0; i < r.model.positions.length; i += 3)
      for (let k = 0; k < 3; k++) {
        mn[k] = Math.min(mn[k], r.model.positions[i + k]);
        mx[k] = Math.max(mx[k], r.model.positions[i + k]);
      }
    expect(Math.max(mx[0] - mn[0], mx[1] - mn[1], mx[2] - mn[2])).toBeCloseTo(
      40,
      2,
    );
  });

  it('vertex-colored PLY', async () => {
    const ply = `ply\nformat ascii 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nelement face 1\nproperty list uchar int vertex_indices\nend_header\n0 0 0 255 0 0\n10 0 0 255 0 0\n0 10 5 0 0 255\n3 0 1 2\n`;
    const src = await loadSource([
      { name: 'a.ply', data: new TextEncoder().encode(ply) },
    ]);
    expect(src.upAxis).toBe('z');
    const r = convertSource(src, { sizeMm: 50, paletteSize: 2 });
    expect(r.model.sourcePalette).toHaveLength(2);
    expect(r.model.states.length).toBeGreaterThan(1);
  });

  it('paint strings round-trip and match the render leaves', async () => {
    const src = await loadSource(makeCubeGltf(png, 'glb').files);
    const { model } = convertSource(src, { sizeMm: 80, paletteSize: 4 });
    const raw = model.raw as TexturedRaw;
    let leaves = 0;
    raw.paint.forEach((s, t) => {
      expect(encodePaint(decodePaint(s))).toBe(s);
      const v = (i: number): Vec3 => [
        raw.verts[i * 3],
        raw.verts[i * 3 + 1],
        raw.verts[i * 3 + 2],
      ];
      expandPaint(
        decodePaint(s),
        [v(raw.tris[t * 3]), v(raw.tris[t * 3 + 1]), v(raw.tris[t * 3 + 2])],
        (_tv, st) => {
          expect(model.states[leaves++]).toBe(st);
        },
      );
    });
    expect(leaves).toBe(model.states.length);
  });

  it('export -> load reproduces leaf states; template identity files present', async () => {
    const src = await loadSource(makeCubeGltf(png, 'glb').files);
    const { model } = convertSource(src, { sizeMm: 80, paletteSize: 4 });
    const mixes: [number[], number[]][] = [
      [[1], [1]],
      [
        [1, 3],
        [0.7, 0.3],
      ],
      [
        [2, 5],
        [0.5, 0.5],
      ],
      [
        [3, 4],
        [0.9, 0.1],
      ],
    ];
    const assignments: ColorAssignment[] = model.usedExtruders.map((e, i) => ({
      sourceExtruder: e,
      recipe: { slots: mixes[i][0], ratios: mixes[i][1] },
      previewHex: '#' + (0x203040 + i * 0x101010).toString(16).toUpperCase(),
    }));
    const out = await exportP3C(model, assignments);
    const re = await load(out);
    expect(re.states.length).toBe(model.states.length);
    const slot = new Map<number, number>();
    let nextMixed = 6;
    assignments.forEach((a) =>
      slot.set(
        a.sourceExtruder,
        a.recipe.slots.length === 1 ? a.recipe.slots[0] : nextMixed++,
      ),
    );
    let bad = 0,
      far = 0;
    for (let i = 0; i < re.states.length; i++)
      if (re.states[i] !== slot.get(model.states[i])) bad++;
    for (let i = 0; i < re.positions.length; i++)
      if (Math.abs(re.positions[i] - model.positions[i]) > 1e-3) far++;
    expect(bad).toBe(0);
    expect(far).toBe(0);

    const zip = await JSZip.loadAsync(out);
    const s = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(s.filament_colour).toHaveLength(5 + 3);
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    expect(ms).toContain('<assemble_item object_id="2"');
    expect(ms).toContain(
      `face_count="${model.raw ? (model.raw as TexturedRaw).tris.length / 3 : 0}"`,
    );
    const root = await zip.file('3D/3dmodel.model')!.async('string');
    expect(root).toContain(
      '<metadata name="Application">BambuStudio-02.09.02.62</metadata>',
    );
    expect(root).toContain('<item objectid="2"');
    expect(
      await zip.file('Metadata/slice_info.config')!.async('string'),
    ).toContain('02.09.02.62');
    expect(zip.file('Metadata/filament_settings_1.config')).not.toBeNull();
    expect(zip.file('Metadata/filament_settings_2.config')).not.toBeNull();
  }, 60000);
});
