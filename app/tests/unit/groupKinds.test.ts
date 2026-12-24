import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { load } from '../../src/lib/threemf/load';
import { fixtureBytes } from '../helpers';

const VERTS = [
  [0, 0, 0],
  [20, 0, 0],
  [20, 20, 0],
  [0, 20, 0],
  [0, 0, 20],
  [20, 0, 20],
  [20, 20, 20],
  [0, 20, 20],
];
const TRIS = [
  [0, 2, 1],
  [0, 3, 2],
  [4, 5, 6],
  [4, 6, 7],
  [0, 1, 5],
  [0, 5, 4],
  [1, 2, 6],
  [1, 6, 5],
  [2, 3, 7],
  [2, 7, 6],
  [3, 0, 4],
  [3, 4, 7],
];
const meshXml = (id: number, dx: number, tris: number[][]) =>
  `<object id="${id}" type="model"><mesh><vertices>${VERTS.map(
    (v) => `<vertex x="${v[0] + dx}" y="${v[1]}" z="${v[2]}"/>`,
  ).join('')}</vertices><triangles>${tris
    .map((t) => `<triangle v1="${t[0]}" v2="${t[1]}" v3="${t[2]}"/>`)
    .join('')}</triangles></mesh></object>`;

/** Object 10 = parts [closed cube ext 2, second cube ext 3 (open when `open`)]. */
async function twoParts(open: boolean): Promise<Uint8Array> {
  const z = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
  z.file(
    '3D/3dmodel.model',
    `<?xml version="1.0"?><model unit="millimeter"><resources>${meshXml(1, 0, TRIS)}${meshXml(
      2,
      30,
      open ? TRIS.slice(0, 10) : TRIS,
    )}<object id="10" type="model"><components><component objectid="1"/><component objectid="2"/></components></object></resources><build><item objectid="10"/></build></model>`,
  );
  z.file(
    'Metadata/model_settings.config',
    `<config><object id="10"><metadata key="extruder" value="1"/><part id="1"><metadata key="extruder" value="2"/></part><part id="2"><metadata key="extruder" value="3"/></part></object></config>`,
  );
  return z.generateAsync({ type: 'uint8array' });
}

describe('loader groupKinds', () => {
  it('painted cube: every colour is paint', async () => {
    const m = await load(fixtureBytes('painted_cube.3mf'));
    expect(m.usedExtruders.length).toBeGreaterThan(1);
    for (const e of m.usedExtruders) expect(m.groupKinds![e]).toBe('paint');
    expect(m.partIds).toHaveLength(m.states.length);
  });
  it('multi-part closed meshes without paint are part groups with distinct part ids', async () => {
    const m = await load(await twoParts(false));
    expect(m.groupKinds).toEqual({ 2: 'part', 3: 'part' });
    expect(new Set(m.partIds).size).toBe(2);
    expect(m.partIds).toHaveLength(m.states.length);
  });
  it('an open-mesh part is not a part group', async () => {
    const m = await load(await twoParts(true));
    expect(m.groupKinds).toEqual({ 2: 'part', 3: 'paint' });
  });
  it('a closed mesh with painted triangles is paint', async () => {
    const z = await JSZip.loadAsync(await twoParts(false));
    const t = await z.file('3D/3dmodel.model')!.async('string');
    z.file(
      '3D/3dmodel.model',
      t.replace(
        '<triangle v1="0" v2="2" v3="1"/>',
        '<triangle v1="0" v2="2" v3="1" paint_color="8"/>',
      ),
    );
    const m = await load(await z.generateAsync({ type: 'uint8array' }));
    expect(m.groupKinds![2]).toBe('paint');
    expect(m.groupKinds![3]).toBe('part');
  });
  it('a flipped triangle (inconsistent orientation) is open', async () => {
    const z = await JSZip.loadAsync(await twoParts(false));
    const t = await z.file('3D/3dmodel.model')!.async('string');
    z.file(
      '3D/3dmodel.model',
      t.replace('v1="0" v2="2" v3="1"', 'v1="0" v2="1" v3="2"'),
    );
    const m = await load(await z.generateAsync({ type: 'uint8array' }));
    expect(m.groupKinds![2]).toBe('paint');
  });
});
