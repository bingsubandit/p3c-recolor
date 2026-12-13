import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { assignmentFor } from '../../src/lib/optimizer';
import {
  buildP3CSettings,
  exportP3C,
  planSlots,
} from '../../src/lib/threemf/export';
import {
  load,
  isNonPrintedSubtype,
  parseModelSettings,
  parsePartSubtypes,
  parseModelXml,
} from '../../src/lib/threemf/load';
import { decodePaint } from '../../src/lib/threemf/paint';
import {
  exportP3C as ioExport,
  load as ioLoad,
  usingStub,
} from '../../src/lib/io';
import type { ColorAssignment } from '../../src/lib/types';
import { CUBE_COLORS, negativePartsBambu3mf } from '../fixtures/build';
import { check3mf, hasPython } from '../check3mf';
import { fixtureBytes } from '../helpers';

const cube = () => fixtureBytes('painted_cube.3mf');
const area = (p: Float32Array, t: number) => {
  const o = t * 9;
  const u = [p[o + 3] - p[o], p[o + 4] - p[o + 1], p[o + 5] - p[o + 2]];
  const v = [p[o + 6] - p[o], p[o + 7] - p[o + 1], p[o + 8] - p[o + 2]];
  return (
    0.5 *
    Math.hypot(
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    )
  );
};

describe('painted cube fixture', () => {
  it('loads with 3 paint colours, build transform applied, split triangle expanded', async () => {
    const m = await load(cube());
    expect(m.sourcePalette).toEqual(CUBE_COLORS);
    expect(m.usedExtruders).toEqual([1, 2, 3]);
    expect(m.states.length).toBe(13); // 12 triangles, one split in two
    expect(m.positions.length).toBe(13 * 9);
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity;
    for (let i = 0; i < m.positions.length; i += 3) {
      minX = Math.min(minX, m.positions[i]);
      maxX = Math.max(maxX, m.positions[i]);
      minZ = Math.min(minZ, m.positions[i + 2]);
    }
    expect([minX, maxX, minZ]).toEqual([100, 120, 0]);
    let total = 0;
    for (let t = 0; t < 13; t++) total += area(m.positions, t);
    expect(total).toBeCloseTo(6 * 400, 3);
  });

  it('exports a P3C 3mf that reloads with remapped slots', async () => {
    const m = await load(cube());
    const asg: ColorAssignment[] = [
      assignmentFor(1, { slots: [1], ratios: [1] }),
      assignmentFor(2, { slots: [1, 3], ratios: [0.5, 0.5] }),
      assignmentFor(3, { slots: [2, 3], ratios: [0.7, 0.3] }),
    ];
    const bytes = await exportP3C(m, asg);
    const zip = await JSZip.loadAsync(bytes);
    expect(zip.file('3D/3dmodel.model')).toBeTruthy();
    const cfg = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(cfg.filament_colour).toHaveLength(7); // 5 physical + 2 mixed
    const back = await load(bytes);
    expect(back.usedExtruders).toEqual([1, 6, 7]);
    expect(back.states.length).toBe(m.states.length);
    for (let i = 0; i < m.states.length; i++)
      expect(back.states[i]).toBe([0, 1, 6, 7][m.states[i]]);
    // every remaining paint_color string still decodes
    const model = await zip.file('3D/3dmodel.model')!.async('string');
    for (const s of model.matchAll(/ paint_color="([^"]*)"/g))
      expect(() => decodePaint(s[1])).not.toThrow();
  });

  it('an assignment missing for an extruder falls back to white slot 5', async () => {
    const m = await load(cube());
    const bytes = await exportP3C(m, [
      assignmentFor(1, { slots: [1], ratios: [1] }),
    ]);
    const back = await load(bytes);
    expect(back.usedExtruders).toEqual([1, 5]);
  });

  it('io facade uses the real loader/exporter', async () => {
    expect(usingStub).toBe(false);
    const m = await ioLoad(cube());
    const out = await ioExport(m, [
      assignmentFor(1, { slots: [1], ratios: [1] }),
      assignmentFor(2, { slots: [2], ratios: [1] }),
      assignmentFor(3, { slots: [3], ratios: [1] }),
    ]);
    expect((await load(out)).usedExtruders).toEqual([1, 2, 3]);
  });
});

describe('3mf without paint data', () => {
  it('loads as a single unpainted extruder with the default palette', async () => {
    const m = await load(fixtureBytes('unpainted_cube.3mf'));
    expect(m.usedExtruders).toEqual([1]);
    expect(m.states.every((s) => s === 1)).toBe(true);
    expect(m.sourcePalette).toHaveLength(5);
    expect(m.states.length).toBe(12);
  });

  it('exports with the unpainted extruder mapped to its slot', async () => {
    const m = await load(fixtureBytes('unpainted_cube.3mf'));
    const out = await exportP3C(m, [
      assignmentFor(1, { slots: [4], ratios: [1] }),
    ]);
    expect((await load(out)).usedExtruders).toEqual([4]);
  });

  it('keeps the extruder mapping when model_settings.config is missing', async () => {
    const z = await JSZip.loadAsync(fixtureBytes('unpainted_cube.3mf'));
    z.remove('Metadata/model_settings.config');
    const m = await load(await z.generateAsync({ type: 'uint8array' }));
    const out = await exportP3C(m, [
      assignmentFor(1, { slots: [4], ratios: [1] }),
    ]);
    expect((await load(out)).usedExtruders).toEqual([4]);
  });
});

describe('model_settings parsing', () => {
  it('recognizes self-closing parts', () => {
    const s = parseModelSettings(
      '<config><object id="1"><metadata key="extruder" value="2"/>' +
        '<part id="1"/><part id="2"><metadata key="extruder" value="3"/></part></object></config>',
    );
    expect(s.get('1')).toEqual({
      objExtruder: 2,
      partExtruders: [undefined, 3],
    });
  });
});

describe('bad 3mf input', () => {
  it('rejects non-zip bytes and empty input', async () => {
    await expect(load(new Uint8Array(0))).rejects.toThrow();
    await expect(load(new TextEncoder().encode('not a zip'))).rejects.toThrow();
  });
  it('rejects a zip without 3D/3dmodel.model', async () => {
    const z = new JSZip();
    z.file('hello.txt', 'hi');
    const b = await z.generateAsync({ type: 'uint8array' });
    await expect(load(b)).rejects.toThrow(/3dmodel\.model/);
  });
  it('rejects a build item pointing at a missing object', async () => {
    const z = new JSZip();
    z.file(
      '3D/3dmodel.model',
      '<model><resources></resources><build><item objectid="9"/></build></model>',
    );
    await expect(
      load(await z.generateAsync({ type: 'uint8array' })),
    ).rejects.toThrow(/missing object 9/);
  });
  it('rejects a component referencing a missing model file', async () => {
    const z = new JSZip();
    z.file(
      '3D/3dmodel.model',
      '<model><resources><object id="1"><components><component p:path="/3D/x.model" objectid="1"/></components></object></resources><build><item objectid="1"/></build></model>',
    );
    await expect(
      load(await z.generateAsync({ type: 'uint8array' })),
    ).rejects.toThrow(/missing referenced model file/);
  });
  it('a model with no build items loads as empty geometry', async () => {
    const z = new JSZip();
    z.file('3D/3dmodel.model', '<model><resources/><build/></model>');
    const m = await load(await z.generateAsync({ type: 'uint8array' }));
    expect(m.states.length).toBe(0);
    expect(m.usedExtruders).toEqual([]);
  });
  it('ignores a corrupt project_settings.config', async () => {
    const z = await JSZip.loadAsync(cube());
    z.file('Metadata/project_settings.config', '{not json');
    const m = await load(await z.generateAsync({ type: 'uint8array' }));
    expect(m.sourcePalette).toHaveLength(5);
  });
  it('corrupt paint_color throws a readable error', async () => {
    const z = await JSZip.loadAsync(cube());
    const t = (await z.file('3D/3dmodel.model')!.async('string')).replace(
      /paint_color="4"/,
      'paint_color="ZZ"',
    );
    z.file('3D/3dmodel.model', t);
    await expect(
      load(await z.generateAsync({ type: 'uint8array' })),
    ).rejects.toThrow(/paint_color/);
  });
});

describe('mirrored transforms and degenerate triangles', () => {
  it('flips winding for negative-determinant build transforms', async () => {
    const z = await JSZip.loadAsync(cube());
    const t = (await z.file('3D/3dmodel.model')!.async('string')).replace(
      'transform="1 0 0 0 1 0 0 0 1 100 100 0"',
      'transform="-1 0 0 0 1 0 0 0 1 100 100 0"',
    );
    z.file('3D/3dmodel.model', t);
    const m = await load(await z.generateAsync({ type: 'uint8array' }));
    const ref = await load(cube());
    // mirrored in x: signed volume keeps its sign thanks to the winding flip
    const vol = (p: Float32Array) => {
      let v = 0;
      for (let i = 0; i < p.length; i += 9)
        v +=
          (p[i] * (p[i + 4] * p[i + 8] - p[i + 5] * p[i + 7]) -
            p[i + 1] * (p[i + 3] * p[i + 8] - p[i + 5] * p[i + 6]) +
            p[i + 2] * (p[i + 3] * p[i + 7] - p[i + 4] * p[i + 6])) /
          6;
      return v;
    };
    expect(Math.sign(vol(m.positions))).toBe(Math.sign(vol(ref.positions)));
  });
});

describe('xml parsers', () => {
  it('parseModelXml reads components, transforms and build items', () => {
    const p = parseModelXml(
      '<model><resources><object id="2"><components><component objectid="1" transform="1 0 0 0 1 0 0 0 1 5 6 7"/></components></object></resources><build><item objectid="2" transform="bad"/></build></model>',
    );
    expect(p.objects.get('2')!.comps![0].m.slice(9)).toEqual([5, 6, 7]);
    expect(p.items[0].m).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]);
  });
  it('parseModelSettings handles missing text and part extruders', () => {
    expect(parseModelSettings(undefined).size).toBe(0);
    const s = parseModelSettings(
      '<config><object id="3"><metadata key="extruder" value="2"/><part id="1"><metadata key="extruder" value="4"/></part><part id="2"></part></object></config>',
    );
    expect(s.get('3')).toEqual({
      objExtruder: 2,
      partExtruders: [4, undefined],
    });
  });
});

describe('planSlots / buildP3CSettings', () => {
  const a = (e: number, slots: number[], ratios: number[]) =>
    assignmentFor(e, { slots, ratios });
  it('identical mixed recipes share a slot; singles map straight through', () => {
    const plan = planSlots([
      a(3, [1, 2], [0.5, 0.5]),
      a(1, [4], [1]),
      a(2, [1, 2], [0.5, 0.5]),
    ]);
    expect(plan.map.get(1)).toBe(4);
    expect(plan.map.get(2)).toBe(6);
    expect(plan.map.get(3)).toBe(6);
    expect(plan.total).toBe(6);
    expect(plan.mixed).toHaveLength(1);
  });
  it('empty plan yields the 5 physical filaments', () => {
    const plan = planSlots([]);
    expect(plan.total).toBe(5);
    const s = buildP3CSettings(plan) as { filament_colour: string[] };
    expect(s.filament_colour).toHaveLength(5);
  });
});

describe('negative parts and modifiers (Bambu subtypes)', () => {
  it('parsePartSubtypes reads subtype per object and part id', () => {
    const s = parsePartSubtypes(
      '<config><object id="4"><part id="1" subtype="normal_part"/><part id="2" subtype="negative_part"><metadata key="extruder" value="3"/></part><part id="3"/></object></config>',
    );
    expect(s.get('4')!.get('1')).toBe('normal_part');
    expect(s.get('4')!.get('2')).toBe('negative_part');
    expect(s.get('4')!.has('3')).toBe(false);
    expect(parsePartSubtypes(undefined).size).toBe(0);
    expect(isNonPrintedSubtype('modifier_part')).toBe(true);
    expect(isNonPrintedSubtype('normal_part')).toBe(false);
    expect(isNonPrintedSubtype('whatever')).toBe(false);
    expect(isNonPrintedSubtype(undefined)).toBe(false);
  });

  it('loads only the normal part: 12 triangles, palette ignores the other parts', async () => {
    const m = await load(await negativePartsBambu3mf());
    expect(m.positions.length / 9).toBe(12);
    // the negative and the modifier part (extruder 3) do not count as used colours
    expect(m.usedExtruders).toEqual([2]);
    // only the body at x 0..20 (+60 build offset) is in the geometry
    let maxX = -Infinity;
    for (let i = 0; i < m.positions.length; i += 3)
      maxX = Math.max(maxX, m.positions[i]);
    expect(maxX).toBe(80);
  });

  it('exports with subtypes and ids unchanged and passes check_3mf.py', async () => {
    const m = await load(await negativePartsBambu3mf());
    const out = await exportP3C(m, [
      assignmentFor(2, { slots: [4], ratios: [1] }),
    ]);
    const z = await JSZip.loadAsync(out);
    const ms = await z.file('Metadata/model_settings.config')!.async('string');
    expect(ms).toMatch(/<part id="1" subtype="normal_part">/);
    expect(ms).toMatch(/<part id="2" subtype="negative_part">/);
    expect(ms).toMatch(/<part id="3" subtype="modifier_part">/);
    const model = await z.file('3D/3dmodel.model')!.async('string');
    for (const id of [1, 2, 3])
      expect(model).toContain(`<component objectid="${id}"`);
    const sub = parsePartSubtypes(ms).get('4')!;
    expect([...sub.keys()].sort()).toEqual(['1', '2', '3']);
    const m2 = await load(out);
    expect(m2.positions.length / 9).toBe(12);
    expect(m2.usedExtruders).toEqual([4]);
    if (hasPython()) expect(check3mf(out)).toMatch(/^OK/);
  });

  it('see-through marking skips negative parts and modifiers', async () => {
    const m = await load(await negativePartsBambu3mf());
    const out = await exportP3C(
      m,
      [assignmentFor(2, { slots: [4], ratios: [1] })],
      { seeThroughExtruders: [2, 3] },
    );
    const ms = await (
      await JSZip.loadAsync(out)
    )
      .file('Metadata/model_settings.config')!
      .async('string');
    const part = (id: string) =>
      new RegExp(`<part id="${id}"[\\s\\S]*?</part>`).exec(ms)![0];
    expect(part('1')).toMatch(/sparse_infill_density/);
    expect(part('2')).not.toMatch(/sparse_infill_density/);
    expect(part('3')).not.toMatch(/sparse_infill_density/);
  });
});
