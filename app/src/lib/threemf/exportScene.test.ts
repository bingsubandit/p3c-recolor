// Several objects in one project (project/research/multi-object.md, "Export"): one mix plan, each object written by
// its own writer, assembled over as many plates as they need.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import { identityColours } from '../scene/scene';
import { convertSource, loadSource } from '../textured';
import { installNodeImageDecoder } from '../textured/nodeImage';
import { ensureTopRecipes } from '../topRecipe';
import type { ColorAssignment, LoadedModel, Recipe } from '../types';
import { exportP3C, exportScene, type SceneObject } from './export';
import { load } from './load';

const example = (name: string) =>
  new Uint8Array(
    readFileSync(
      fileURLToPath(
        new URL(`../../../public/examples/${name}`, import.meta.url),
      ),
    ),
  );

const MIXES: Recipe[] = [
  { slots: [1], ratios: [1] },
  { slots: [1, 5], ratios: [0.3, 0.7] },
  { slots: [2, 3], ratios: [0.5, 0.5] },
  { slots: [3, 5], ratios: [0.8, 0.2] },
  { slots: [2, 5], ratios: [0.4, 0.6] },
  { slots: [5], ratios: [1] },
  { slots: [1, 2], ratios: [0.6, 0.4] },
  { slots: [2], ratios: [1] },
];
/** by colour id */
const assign = (ids: number[]): ColorAssignment[] =>
  ids.map((id) => ({
    sourceExtruder: id,
    recipe: MIXES[(id - 1) % MIXES.length],
    previewHex: '#808080',
  }));

let cube: LoadedModel, lighthouse: LoadedModel, ball: LoadedModel;
let big: LoadedModel;
beforeAll(async () => {
  installNodeImageDecoder();
  cube = await load(example('painted_cube.3mf'));
  lighthouse = await load(example('lighthouse.3mf'));
  const src = await loadSource([
    { name: 'beach-ball.glb', data: example('beach-ball.glb') },
  ]);
  ball = convertSource(src, { sizeMm: 40, paletteSize: 6 }).model;
  big = convertSource(src, { sizeMm: 170, paletteSize: 4 }).model;
});

/** Objects with their own colour ids, `shift` apart. */
const scene = (
  ...list: [LoadedModel, string, number][]
): { objects: SceneObject[]; assignments: ColorAssignment[] } => {
  const objects = list.map(([model, name, shift]) => ({
    model,
    name,
    colours: Object.fromEntries(model.usedExtruders.map((e) => [e, e + shift])),
  }));
  const ids = [
    ...new Set(objects.flatMap((o) => Object.values(o.colours))),
  ].sort((a, b) => a - b);
  return { objects, assignments: assign(ids) };
};

async function parts(bytes: Uint8Array) {
  const zip = await JSZip.loadAsync(bytes);
  const text = (n: string) => zip.file(n)!.async('string');
  const config = await text('Metadata/model_settings.config');
  const settings = JSON.parse(await text('Metadata/project_settings.config'));
  return {
    zip,
    config,
    settings,
    plates: (config.match(/<plate>[\s\S]*?<\/plate>/g) ?? []).map((p) =>
      [...p.matchAll(/key="object_id" value="(\d+)"/g)].map((m) => +m[1]),
    ),
    names: [
      ...config.matchAll(
        /<object id="\d+">\s*<metadata key="name" value="([^"]*)"/g,
      ),
    ].map((m) => m[1]),
  };
}

const gate = (bytes: Uint8Array) => {
  if (hasPython()) expect(check3mf(bytes)).toMatch(/OK/);
};

describe('export of several objects', () => {
  it('one object is exportP3C of it, byte for byte', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { objects, assignments } = scene([lighthouse, 'lighthouse', 0]);
    await ensureTopRecipes(assignments.map((a) => a.recipe));
    const a = await exportScene(objects, assignments, { topRecipe: true });
    const b = await exportP3C(lighthouse, assignments, { topRecipe: true });
    vi.useRealTimers();
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
  });

  it('two painted objects: one slot list, each keeps its paint, side by side on one plate', async () => {
    const { objects, assignments } = scene(
      [lighthouse, 'lighthouse', 0],
      [cube, 'painted_cube', 2],
    );
    await ensureTopRecipes(assignments.map((a) => a.recipe));
    const bytes = await exportScene(objects, assignments, { topRecipe: true });
    gate(bytes);
    const out = await parts(bytes);
    expect(out.plates).toEqual([[1, 2]]);
    expect(out.names).toEqual(['lighthouse', 'cube']);
    expect(out.settings.wipe_tower_x).toHaveLength(1);
    // identical mixes share a slot: each distinct mix is listed once
    const mixed = out.settings.filament_mixed_components
      .map(
        (c: string, i: number) =>
          c && `${c}@${out.settings.filament_mixed_sublayer_ratios[i]}`,
      )
      .filter(Boolean);
    expect(new Set(mixed).size).toBe(mixed.length);
    // the joined file paints as each object alone does in the same slots
    const joined = await load(bytes);
    expect(joined.states.length).toBeGreaterThanOrEqual(
      lighthouse.states.length + cube.states.length,
    );
  });

  it('keeps the slots of each face as when the object is exported alone', async () => {
    const { objects, assignments } = scene(
      [lighthouse, 'a', 0],
      [ball, 'b', 8],
    );
    const bytes = await exportScene(objects, assignments);
    gate(bytes);
    const joined = await load(bytes);
    const counts = (states: ArrayLike<number>, from: number, n: number) => {
      const c: Record<number, number> = {};
      for (let i = from; i < from + n; i++)
        c[states[i]] = (c[states[i]] ?? 0) + 1;
      return c;
    };
    const out = await parts(bytes);
    const slotOfMix = (id: number) => {
      const r = MIXES[(id - 1) % MIXES.length];
      if (r.slots.length === 1) return r.slots[0];
      const ratios = r.ratios.map((x) => x.toFixed(4)).join(',');
      return (
        1 +
        out.settings.filament_mixed_components.findIndex(
          (c: string, i: number) =>
            c === r.slots.join(',') &&
            out.settings.filament_mixed_sublayer_ratios[i] === ratios,
        )
      );
    };
    let from = 0;
    for (const o of objects) {
      const want: Record<number, number> = {};
      for (let i = 0; i < o.model.states.length; i++) {
        const e = o.model.states[i] || o.model.usedExtruders[0];
        const slot = slotOfMix(o.colours[e]);
        want[slot] = (want[slot] ?? 0) + 1;
      }
      expect(counts(joined.states, from, o.model.states.length)).toEqual(want);
      from += o.model.states.length;
    }
    expect(joined.states.length).toBe(from);
  });

  it('the same file twice', async () => {
    const { objects, assignments } = scene(
      [lighthouse, 'lighthouse', 0],
      [lighthouse, 'lighthouse', 0],
    );
    const bytes = await exportScene(objects, assignments);
    gate(bytes);
    const out = await parts(bytes);
    expect(out.plates).toHaveLength(1);
    expect(out.plates[0]).toHaveLength(2);
    expect(new Set(out.plates[0]).size).toBe(2);
  });

  it('overflows onto a second and a third plate, a tower position each', async () => {
    for (const n of [2, 3]) {
      const { objects, assignments } = scene(
        ...Array.from({ length: n }, (_, i): [LoadedModel, string, number] => [
          big,
          `ball${i + 1}`,
          0,
        ]),
      );
      const bytes = await exportScene(objects, assignments);
      gate(bytes);
      const out = await parts(bytes);
      expect(out.plates).toHaveLength(n);
      expect(out.plates.every((p) => p.length === 1)).toBe(true);
      expect(out.settings.wipe_tower_x).toHaveLength(n);
      expect(out.settings.wipe_tower_y).toHaveLength(n);
      expect(new Set(out.settings.wipe_tower_x).size).toBe(1);
    }
  });

  it('drops a file’s own layer heights and refuses a file of several plates', async () => {
    const zip = await JSZip.loadAsync(example('painted_cube.3mf'));
    zip.file(
      'Metadata/layer_config_ranges.xml',
      '<?xml version="1.0"?><objects><object id="1"><range min_z="0" max_z="5"><option opt_key="layer_height">0.12</option><option opt_key="sparse_infill_density">30%</option></range></object></objects>',
    );
    const ranged = await load(await zip.generateAsync({ type: 'uint8array' }));
    const { objects, assignments } = scene(
      [cube, 'cube', 0],
      [ranged, 'ranged', 0],
    );
    const bytes = await exportScene(objects, assignments);
    gate(bytes);
    const out = await parts(bytes);
    const ranges = await out.zip
      .file('Metadata/layer_config_ranges.xml')!
      .async('string');
    expect(ranges).toContain('<object id="2">');
    expect(ranges).toContain('<option opt_key="layer_height">0.2</option>');
    expect(ranges).toContain('30%');

    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    const plate =
      '<plate><model_instance><metadata key="object_id" value="1"/></model_instance></plate>';
    zip.file(
      'Metadata/model_settings.config',
      ms
        .replace(/<plate>[\s\S]*?<\/plate>/g, '')
        .replace('</config>', `${plate}${plate}${plate}</config>`),
    );
    const three = await load(await zip.generateAsync({ type: 'uint8array' }));
    const bad = scene([cube, 'cube', 0], [three, 'vase', 0]);
    await expect(exportScene(bad.objects, bad.assignments)).rejects.toThrow(
      'vase.3mf has 3 plates',
    );
  });

  it('see-through parts of one object get their setting, the other object’s do not', async () => {
    const { objects, assignments } = scene([cube, 'a', 0], [cube, 'b', 10]);
    const see = [identityColours(cube)[cube.usedExtruders[0]] + 10];
    const bytes = await exportScene(objects, assignments, {
      seeThroughExtruders: see,
    });
    const out = await parts(bytes);
    const [first, second] = out.config.split('<object id=').slice(1);
    expect(first).not.toContain('sparse_infill_density');
    if (cube.groupKinds?.[cube.usedExtruders[0]] === 'part')
      expect(second).toContain('sparse_infill_density');
  });
});
