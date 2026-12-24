// The texture-to-palette conversion depends on the Match colours mode: the palette is chosen over the colours the
// printer can make, so a colour outside that range is served by a different entry under each mode. Switching the
// mode on an already converted model therefore leaves the palette and the painted triangles as the old mode made
// them (only the recipes are solved again), which is not what converting under the new mode gives.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';
import { convertSource, loadSource } from './index';
import { installNodeImageDecoder } from './nodeImage';

const FIX = fileURLToPath(
  new URL('../../../tests/fixtures/files/', import.meta.url),
);
const file = (n: string) => ({
  name: n,
  data: new Uint8Array(readFileSync(join(FIX, n))),
});

beforeAll(() => installNodeImageDecoder());

describe('conversion under each Match colours mode', () => {
  it('a model with colours the printer cannot reach is painted differently under each mode', async () => {
    const src = await loadSource([file('cube_vertex_colors.ply')]);
    const params = { sizeMm: 60, paletteSize: 3 };
    const keep = convertSource(src, params, { mappingMode: 'baseline' });
    const closest = convertSource(src, params, { mappingMode: 'none' });
    expect(closest.model.sourcePalette).not.toEqual(keep.model.sourcePalette);
    expect(closest.stats.areaFrac).not.toEqual(keep.stats.areaFrac);
  }, 120_000);

  it('a model whose colours are all printable converts the same under both', async () => {
    const src = await loadSource([file('textured_cube.glb')]);
    const params = { sizeMm: 60, paletteSize: 4 };
    const keep = convertSource(src, params, { mappingMode: 'baseline' });
    const closest = convertSource(src, params, { mappingMode: 'none' });
    expect(closest.model.sourcePalette).toEqual(keep.model.sourcePalette);
    expect(closest.stats.areaFrac).toEqual(keep.stats.areaFrac);
  }, 120_000);
});
