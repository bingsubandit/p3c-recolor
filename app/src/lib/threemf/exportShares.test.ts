// Export of shares of a file (project/tracker.md U.19), and that what was exported before is exported the same.
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import {
  BRIM_EARS,
  byHeight,
  MULTI,
  multi3mf,
  VARIABLE_HEIGHTS,
  type FileSpec,
} from '../../../tests/helpers/multi3mf';
import { shareOf } from '../scene/share';
import type { ColorAssignment, LoadedModel } from '../types';
import type { ModelRef } from '../undo/modelRef';
import { droppedByJoin } from './assemble';
import { exportScene, type SceneObject } from './export';
import { load, type RawModel } from './load';

const EXTRAS = { ...VARIABLE_HEIGHTS, ...byHeight(1), ...BRIM_EARS };
const SPECS: Record<string, FileSpec> = {
  ...MULTI,
  inline: { ...MULTI.painted, inline: true },
  extras: { ...MULTI.painted, extra: EXTRAS },
  big: {
    objects: [{ name: 'Slab', parts: [{ size: [150, 150, 5] }] }],
    items: [{ object: 0, at: [50, 50, 0] }],
  },
};
const loaded = async (name: string) => load(await multi3mf(SPECS[name]));

const RECIPES = [
  { slots: [1], ratios: [1] },
  { slots: [1, 5], ratios: [0.3, 0.7] },
  { slots: [2, 3], ratios: [0.5, 0.5] },
  { slots: [3, 5], ratios: [0.8, 0.2] },
  { slots: [2, 5], ratios: [0.4, 0.6] },
  { slots: [5], ratios: [1] },
];
const assign = (
  ids: number[],
  recipe = (id: number) => RECIPES[(id - 1) % RECIPES.length],
): ColorAssignment[] =>
  ids.map((id) => ({
    sourceExtruder: id,
    recipe: recipe(id),
    previewHex: '#808080',
  }));
/** every colour of the file prints in the slot of its own number */
const own = (id: number) => ({ slots: [id], ratios: [1] });

const gate = (bytes: Uint8Array) => {
  if (hasPython()) expect(check3mf(bytes)).toMatch(/OK/);
};

afterEach(() => vi.useRealTimers());

describe('an export without shares', () => {
  // SHA-256 of these exports as main e45dbec2 wrote them, before shares: a change of export bytes shows here.
  // `plates` since then: one tower position per plate.
  const BEFORE: Record<string, string> = {
    painted: '953d3c851c8201a6f280ddc85964cdb9437b0ef210002246db1fd7130f83e3d0',
    modifier:
      '43b97db9e5c8cbf9ad527b4a4611c5b4113dd7eb3e4cc2528778af27698e5b3e',
    copies: '6d3ca74bd654c887774c2d1bbbe90c44980ba817eea2b6e742b46d4590213952',
    plates: 'f9a8232d2c21257c9eaf56cc68a74cda5705cfb7ac17fec5d69b813a47bb38c8',
    inlay: 'bded44f8c352b12c030ba8d0cf4caca9c2f50748562f52fb661f577af6f77f8a',
    stacked: 'd1da0aff8cf8f23b6b81da16ad814622cf70d405f05093004bbe582b6c0cede1',
    ranges: 'e46ee5fc51411d80ea6847df9348027f29d39c2865cc60cb630a0d6a765c2e91',
    seeThrough:
      'bbc28edf1fb1f369848182c30a065387ae752e511131a78f3cbee32572db1a16',
    extras: '9a9555b25468c6df36b670207b9aad6685258a8bbfd7807786363f1b7d786e2b',
    inline: '1a5306b5f61884619ac8572a779450b9c00a220c4a87aa9c552f91fb8edca580',
    several: 'faf2e06b7022e3c9536c9e10b15c6e8e6b05abe25222850bceed8dc7b3f3f8d6',
    seeTwo: '54f655674e6571e67eb6eab809d8248cacaa9e57f1a203700022a9dee82f16c5',
    multiPlate:
      '9a11c52ff33f9d81318613c2fc1930ecf892e836c9a1e84ff8068b6045bd7d69',
  };
  const CASES: Record<string, [string[], number[]?]> = {
    painted: [['painted']],
    modifier: [['modifier']],
    copies: [['copies']],
    plates: [['plates']],
    inlay: [['inlay']],
    stacked: [['stacked']],
    ranges: [['ranges']],
    seeThrough: [['seeThrough'], [3]],
    extras: [['extras']],
    inline: [['inline']],
    several: [['painted', 'modifier', 'ranges', 'inline', 'extras']],
    seeTwo: [['seeThrough', 'painted'], [3]],
    multiPlate: [['big', 'big', 'big', 'painted']],
  };
  it.each(Object.keys(CASES))('%s: the same bytes', async (key) => {
    const [names, see] = CASES[key];
    let shift = 0;
    const objects: SceneObject[] = [];
    for (const name of names) {
      const model = await loaded(name);
      objects.push({
        model,
        name,
        colours: Object.fromEntries(
          model.usedExtruders.map((e) => [e, e + shift]),
        ),
      });
      shift += 8;
    }
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-06-01T12:00:00Z'),
    });
    const bytes = await exportScene(
      objects,
      assign(objects.flatMap((o) => Object.values(o.colours))),
      { seeThroughExtruders: see },
    );
    expect(createHash('sha256').update(bytes).digest('hex')).toBe(BEFORE[key]);
  });
});

const refOf = async (name: string): Promise<ModelRef> => ({
  loaded: await loaded(name),
  source: null,
  texInfo: null,
  files: null,
});

/** The file split: every item a share, all in the file's colour ids. */
async function split(name: string, items?: number[]) {
  const ref = await refOf(name);
  const shares = (items ?? ref.loaded.items!.map((i) => i.item)).map((item) =>
    shareOf(ref, [item]),
  );
  const objects: SceneObject[] = shares.map((s, k) => ({
    model: s.loaded,
    name:
      ref.loaded.items!.find((i) => i.item === (items?.[k] ?? k))!.name ??
      `${name} ${k + 1}`,
    colours: Object.fromEntries(s.loaded.usedExtruders.map((e) => [e, e])),
  }));
  const ids = [...new Set(objects.flatMap((o) => Object.values(o.colours)))];
  const bytes = await exportScene(objects, assign(ids, own));
  const zip = await JSZip.loadAsync(bytes);
  const text = async (f: string) => (await zip.file(f)?.async('string')) ?? '';
  return {
    objects,
    bytes,
    text,
    out: await load(bytes),
    config: await text('Metadata/model_settings.config'),
  };
}

/** the positions of a mesh from its own corner of smallest x and y */
function atCorner(p: Float32Array): number[] {
  const lo = [Infinity, Infinity];
  for (let i = 0; i < p.length; i += 3)
    for (let j = 0; j < 2; j++) lo[j] = Math.min(lo[j], p[i + j]);
  return Array.from(
    p,
    (v, i) => Math.round((v - (lo[i % 3] ?? 0)) * 1e3) / 1e3,
  );
}

/** The triangles of item `k` of an exported file. */
function itemOf(m: LoadedModel, k: number) {
  if (!m.items) return { positions: m.positions, states: m.states };
  const first = k ? m.items[k - 1].end : 0;
  return {
    positions: m.positions.subarray(first * 9, m.items[k].end * 9),
    states: m.states.subarray(first, m.items[k].end),
  };
}

describe('a file with several plates, opened alone', () => {
  it('gets a tower position per plate', async () => {
    const model = await loaded('plates');
    const colours = Object.fromEntries(model.usedExtruders.map((e) => [e, e]));
    const bytes = await exportScene(
      [{ model, name: 'plates', colours }],
      assign(model.usedExtruders, own),
    );
    gate(bytes);
    const zip = await JSZip.loadAsync(bytes);
    const settings = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    ) as Record<string, string[]>;
    expect(settings.wipe_tower_x).toHaveLength(3);
    expect(settings.wipe_tower_y).toHaveLength(3);
  });
});

describe('an export of shares', () => {
  const names = Object.keys(SPECS).filter((n) => n !== 'big');
  it.each(names)(
    '%s: every object with its shape, paint and name, checker passed',
    async (name) => {
      const { objects, bytes, out, config } = await split(name);
      gate(bytes);
      expect(out.items ?? [out]).toHaveLength(objects.length);
      objects.forEach((o, k) => {
        const item = itemOf(out, k);
        expect(item.states).toEqual(o.model.states);
        expect(atCorner(item.positions)).toEqual(atCorner(o.model.positions));
      });
      const written = [
        ...config.matchAll(
          /<object id="\d+">\s*<metadata key="name" value="([^"]*)"/g,
        ),
      ].map((m) => m[1]);
      expect(written).toHaveLength(objects.length);
      if (SPECS[name].objects.every((o) => o.name))
        expect(written).toEqual(objects.map((o) => o.name));
    },
  );

  it('keeps the modifier with its object and the printable flag of an item', async () => {
    const { config, text } = await split('modifier');
    expect(config.match(/subtype="modifier_part"/g)).toHaveLength(1);
    const root = await text('3D/3dmodel.model');
    expect([...root.matchAll(/printable="(\d)"/g)].map((m) => m[1])).toEqual([
      '1',
      '0',
    ]);
  });

  it('numbers the height ranges by the objects they belong to', async () => {
    const ref = await refOf('ranges');
    // the second object alone: its range, now the first object's
    const only = await split('ranges', [1]);
    const ranges = await only.text('Metadata/layer_config_ranges.xml');
    expect(
      [...ranges.matchAll(/<object id="(\d+)"/g)].map((m) => m[1]),
    ).toEqual(['1']);
    expect(ranges).toContain('min_z="5" max_z="10"');
    expect(ref.loaded.items).toHaveLength(2);
    const both = await split('ranges');
    const all = await both.text('Metadata/layer_config_ranges.xml');
    expect(all).toMatch(/id="1">.*min_z="0".*\n.*id="2">.*min_z="5"/);
  });

  it('lowers an object that stood on another', async () => {
    const { out } = await split('stacked');
    const z = out.positions.filter((_, i) => i % 3 === 2);
    expect([Math.min(...z), Math.max(...z)]).toEqual([0, 10]);
  });

  it('places a share left alone on the first plate', async () => {
    const { bytes, config, out } = await split('plates', [2]);
    gate(bytes);
    expect(config.match(/<plate>/g)).toHaveLength(1);
    const x = out.positions.filter((_, i) => i % 3 === 0);
    expect(Math.min(...x)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...x)).toBeLessThanOrEqual(256);
  });

  it('copies each get a mesh of their own', async () => {
    const { out } = await split('copies');
    expect(out.repeats).toBeUndefined();
  });
});

describe('what a joined project does without', () => {
  const zipOf = async (extra: Record<string, string>) =>
    ((await load(await multi3mf({ ...MULTI.painted, extra }))).raw as RawModel)
      .zip;
  const dropped = async (extra: Record<string, string>) =>
    droppedByJoin([await zipOf(extra)], '0.2');

  it('names variable layer height, pauses, colour changes, custom G-code and brim ears', async () => {
    expect(await dropped({})).toEqual({ layerHeight: false, left: [] });
    expect(await dropped(VARIABLE_HEIGHTS)).toEqual({
      layerHeight: true,
      left: [],
    });
    expect((await dropped(byHeight(1))).left).toEqual(['No pauses']);
    expect((await dropped(byHeight(0))).left).toEqual(['No colour changes']);
    expect((await dropped(byHeight(2))).left).toEqual(['No colour changes']);
    expect((await dropped(byHeight(3))).left).toEqual(['No custom G-code']);
    expect((await dropped(byHeight(4))).left).toEqual(['No custom G-code']);
    expect((await dropped(BRIM_EARS)).left).toEqual(['No brim ears']);
    expect((await dropped(EXTRAS)).left).toEqual(['No pauses', 'No brim ears']);
  });

  it('leaves them out of the file', async () => {
    const { bytes } = await split('extras');
    const zip = await JSZip.loadAsync(bytes);
    for (const name of Object.keys(EXTRAS)) expect(zip.file(name)).toBeNull();
  });
});
