// Gate: every export of a USER model must pass tools/check_3mf.py and the in-process mesh check.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { check3mf, hasPython, meshProblems } from '../../../tests/check3mf';
import { convertSource, loadSource } from '../textured';
import { installNodeImageDecoder } from '../textured/nodeImage';
import type { InputFile } from '../textured';
import type { ColorAssignment, LoadedModel } from '../types';
import { exportP3C } from './export';
import { load } from './load';

const FIX = fileURLToPath(
  new URL('../../../tests/fixtures/files/', import.meta.url),
);
const bytes = (n: string) => new Uint8Array(readFileSync(join(FIX, n)));
const file = (n: string): InputFile => ({ name: n, data: bytes(n) });

/** Assign every used extruder a single-filament recipe (cycling the slots). */
const assign = (m: LoadedModel): ColorAssignment[] =>
  m.usedExtruders.map((e, i) => ({
    sourceExtruder: e,
    recipe: { slots: [(i % 4) + 1], ratios: [1] },
    previewHex: '#808080',
  }));

const kinds: [string, () => Promise<LoadedModel>][] = [
  ['painted cube', () => load(bytes('painted_cube.3mf'))],
  ['unpainted cube', () => load(bytes('unpainted_cube.3mf'))],
  [
    'textured cube glb',
    async () =>
      convertSource(await loadSource([file('textured_cube.glb')]), {
        sizeMm: 60,
        paletteSize: 4,
      }).model,
  ],
  [
    'textured cube obj + png',
    async () =>
      convertSource(
        await loadSource([
          file('textured_cube_obj/cube.obj'),
          file('textured_cube_obj/cube.mtl'),
          file('textured_cube_obj/tex.png'),
        ]),
        { sizeMm: 60, paletteSize: 4 },
      ).model,
  ],
  [
    'vertex-colour ply',
    async () =>
      convertSource(await loadSource([file('cube_vertex_colors.ply')]), {
        sizeMm: 60,
        paletteSize: 3,
      }).model,
  ],
];

beforeAll(() => installNodeImageDecoder());

describe('user-model exports pass the 3mf gate', () => {
  for (const [name, make] of kinds) {
    it(`${name}: meshProblems empty and check_3mf.py OK`, async () => {
      const model = await make();
      const out = await exportP3C(model, assign(model));
      expect(await meshProblems(out)).toEqual([]);
      if (hasPython()) expect(check3mf(out)).toMatch(/OK/);
    }, 30000);
  }
});

describe('the gate fails on a broken file', () => {
  const exportCube = async () => {
    const m = await load(bytes('painted_cube.3mf'));
    return exportP3C(m, assign(m));
  };
  const modelPath = async (z: JSZip) =>
    Object.keys(z.files).find((n) => /^3D\/.*\.model$/.test(n))!;

  it('injected open edge (dropped triangle) is reported', async () => {
    const z = await JSZip.loadAsync(await exportCube());
    const p = await modelPath(z);
    const xml = await z.file(p)!.async('string');
    const bad = xml.replace(/<triangle [^>]*\/>/, '');
    expect(bad).not.toBe(xml);
    z.file(p, bad);
    const out = await z.generateAsync({ type: 'uint8array' });
    expect((await meshProblems(out)).join('\n')).toMatch(/open or doubled/);
    if (hasPython()) expect(() => check3mf(out)).toThrow(/check_3mf/);
  });

  it('duplicated object id is reported', async () => {
    const z = await JSZip.loadAsync(await exportCube());
    const p = await modelPath(z);
    const xml = await z.file(p)!.async('string');
    const m = xml.match(/<object id="(\d+)"[^>]*>[\s\S]*?<\/object>/)!;
    z.file(p, xml.replace(m[0], m[0] + m[0]));
    const out = await z.generateAsync({ type: 'uint8array' });
    expect((await meshProblems(out)).join('\n')).toMatch(/object id/);
    if (hasPython()) expect(() => check3mf(out)).toThrow(/check_3mf/);
  });
});
