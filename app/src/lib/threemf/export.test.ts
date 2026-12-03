import { existsSync, readFileSync } from 'node:fs';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { ColorAssignment } from '../types';
import { exportP3C, planSlots } from './export';
import { load } from './load';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

// Real Bambu (H2C) project with painted model. Third-party, so it is kept out of git:
// place it at reference/samples/sea_slug_H2C.3mf to run these tests locally.
const SLUG_PATH = ROOT + 'reference/samples/sea_slug_H2C.3mf';
const HAS_SLUG = existsSync(SLUG_PATH);
const SLUG = HAS_SLUG ? readFileSync(SLUG_PATH) : new Uint8Array();

describe.skipIf(!HAS_SLUG)('load', () => {
  it('loads the slug quickly with sane geometry', async () => {
    const t = Date.now();
    const m = await load(SLUG);
    const ms = Date.now() - t;
    expect(ms).toBeLessThan(3000);
    expect(m.positions.length).toBe(m.states.length * 9);
    expect(m.states.length).toBeGreaterThan(165034);
    expect(m.usedExtruders).toEqual([1, 2, 3, 5, 6, 7, 11, 12, 13, 14, 15]);
    expect(m.sourcePalette).toHaveLength(15);
    expect(m.states.every((s) => s >= 1)).toBe(true);
    let minX = Infinity,
      maxX = -Infinity;
    for (let i = 0; i < m.positions.length; i += 3) {
      minX = Math.min(minX, m.positions[i]);
      maxX = Math.max(maxX, m.positions[i]);
    }
    expect(minX).toBeGreaterThan(0);
    expect(maxX).toBeLessThan(256);
  });
});

describe.skipIf(!HAS_SLUG)('export', () => {
  it('re-loads with remapped states and consistent settings', async () => {
    const model = await load(SLUG);
    const mixes: [number[], number[]][] = [
      [
        [1, 3],
        [0.9, 0.1],
      ],
      [
        [2, 4],
        [0.8, 0.2],
      ],
      [
        [1, 2],
        [0.5, 0.5],
      ],
      [
        [3, 5],
        [0.7, 0.3],
      ],
      [
        [1, 4],
        [0.95, 0.05],
      ],
      [
        [2, 3],
        [0.6, 0.4],
      ],
      [
        [4, 5],
        [0.2, 0.8],
      ],
      [
        [1, 5],
        [0.5, 0.5],
      ],
      [
        [3, 4],
        [0.9, 0.1],
      ],
    ];
    const assignments: ColorAssignment[] = model.usedExtruders.map((e, i) =>
      i < 2
        ? {
            sourceExtruder: e,
            recipe: { slots: [i === 0 ? 5 : 4], ratios: [1] },
            previewHex: '#808080',
          }
        : {
            sourceExtruder: e,
            recipe: { slots: mixes[i - 2][0], ratios: mixes[i - 2][1] },
            previewHex:
              '#' +
              (0x100000 * (i + 1)).toString(16).padStart(6, '0').toUpperCase(),
          },
    );
    const out = await exportP3C(model, assignments);
    const re = await load(out);
    expect(re.states.length).toBe(model.states.length);

    // expected mapping: first two -> 5, 4; the rest -> slots 6..14 in source order
    const map = new Map<number, number>();
    model.usedExtruders.forEach((e, i) =>
      map.set(e, i === 0 ? 5 : i === 1 ? 4 : 6 + i - 2),
    );
    let bad = 0;
    for (let i = 0; i < model.states.length; i++)
      if (re.states[i] !== map.get(model.states[i])) bad++;
    expect(bad).toBe(0);
    // geometry unchanged
    expect(
      Buffer.from(re.positions.buffer).equals(
        Buffer.from(model.positions.buffer),
      ),
    ).toBe(true);

    const zip = await JSZip.loadAsync(out);
    const s = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    const N = 5 + 9;
    expect(s.filament_colour).toHaveLength(N);
    expect(s.flush_volumes_matrix).toHaveLength(N * N);
    expect(s.different_settings_to_system).toHaveLength(N + 2);
    expect(s.filament_self_index).toHaveLength(2 * N);
    expect(s.filament_is_mixed.slice(0, 7)).toEqual([
      '0',
      '0',
      '0',
      '0',
      '0',
      '1',
      '1',
    ]);
    expect(s.filament_mixed_components[5]).toBe('1,3');
    expect(s.filament_mixed_sublayer_ratios[5]).toBe('0.9000,0.1000');
    expect(s.filament_colour[5]).toBe(assignments[2].previewHex);
    expect(s.filament_multi_colour[5]).toBe(assignments[2].previewHex);
    expect(s.filament_dev_value_count[0].split(':')[1].split(',')).toHaveLength(
      N,
    );
    const template = JSON.parse(
      readFileSync(ROOT + 'app/src/assets/p3c_project_settings.json', 'utf8'),
    );
    const n = template.filament_colour.length;
    for (const [k, v] of Object.entries<any>(template)) {
      if (
        !Array.isArray(v) ||
        k === 'different_settings_to_system' ||
        k === 'inherits_group' ||
        k === 'flush_volumes_matrix'
      )
        continue;
      if (v.length >= n && v.length % n === 0) {
        expect(s[k].length % N, k).toBe(0);
        expect(s[k].length / N, k).toBe(v.length / n);
      } else if (!k.startsWith('filament_dev_value'))
        expect(s[k].length, k).toBe(v.length);
    }
    // physical flush block copied from template
    for (let i = 0; i < 5; i++)
      for (let j = 0; j < 5; j++)
        expect(s.flush_volumes_matrix[i * N + j]).toBe(
          template.flush_volumes_matrix[i * n + j],
        );
    expect(s.flush_volumes_matrix[5 * N + 6]).toBe('280');
    expect(s.flush_volumes_matrix[5 * N + 5]).toBe('0');

    // model_settings extruders remapped, removed H2C files
    const ms = await zip
      .file('Metadata/model_settings.config')!
      .async('string');
    expect(
      [...ms.matchAll(/key="extruder" value="(\d+)"/g)].map((m) => m[1]),
    ).toEqual(['5', '5', '5']);
    expect(zip.file('Metadata/filament_sequence.json')).toBeNull();
    expect(zip.file('Metadata/process_settings_1.config')).toBeNull();
    expect(zip.file('3D/Objects/object_3.model')).not.toBeNull();
  }, 60000);

  it('unassigned extruders map to white (5)', async () => {
    const model = await load(SLUG);
    const out = await exportP3C(model, [
      {
        sourceExtruder: 2,
        recipe: { slots: [1], ratios: [1] },
        previewHex: '#0086D6',
      },
    ]);
    const re = await load(out);
    const bad = [...re.states].filter(
      (s, i) => s !== (model.states[i] === 2 ? 1 : 5),
    ).length;
    expect(bad).toBe(0);
    expect(re.usedExtruders).toEqual([1, 5]);
  }, 60000);

  it('looks like a P3C-template package (identity files)', async () => {
    const model = await load(SLUG);
    const out = await exportP3C(model, [
      {
        sourceExtruder: 1,
        recipe: { slots: [1], ratios: [1] },
        previewHex: '#0086D6',
      },
    ]);
    const zip = await JSZip.loadAsync(out);
    const tdir = ROOT + 'app/src/assets/p3c_template/';
    expect(await zip.file('Metadata/slice_info.config')!.async('string')).toBe(
      readFileSync(tdir + 'slice_info.config', 'utf8'),
    );
    expect(
      await zip.file('Metadata/filament_settings_1.config')!.async('string'),
    ).toBe(readFileSync(tdir + 'filament_settings_1.config', 'utf8'));
    expect(
      await zip.file('Metadata/filament_settings_2.config')!.async('string'),
    ).toBe(readFileSync(tdir + 'filament_settings_2.config', 'utf8'));
    expect(await zip.file('3D/3dmodel.model')!.async('string')).toContain(
      '<metadata name="Application">BambuStudio-02.09.02.62</metadata>',
    );
    expect(
      Object.keys(zip.files).filter((f) =>
        /process_settings_|filament_sequence|Metadata\/plate_\d+\.json/.test(f),
      ),
    ).toEqual([]);
  }, 60000);
});

describe('planSlots: only used extruders get slots', () => {
  const asg = (ext: number, slots: number[], ratios: number[]) =>
    ({
      sourceExtruder: ext,
      recipe: { slots, ratios },
      previewHex: '#808080',
    }) as unknown as ColorAssignment;
  it('gives no mixed slot to an extruder the model does not use', () => {
    const list = [
      asg(1, [1, 2], [0.5, 0.5]),
      asg(2, [1, 3], [0.9, 0.1]),
      asg(3, [4], [1]),
    ];
    const all = planSlots(list, 5);
    expect(all.mixed).toHaveLength(2);
    const plan = planSlots(list, 5, [2, 3]);
    expect(plan.mixed).toHaveLength(1);
    expect(plan.total).toBe(6);
    expect(plan.map.get(2)).toBe(6);
    expect(plan.map.get(3)).toBe(4);
    expect(plan.map.has(1)).toBe(false);
  });
});
