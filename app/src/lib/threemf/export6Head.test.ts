// The P3C with more than five filaments (Maia's printer has 6 heads): same printer preset, one declared slot
// per filament.
// Reference values are from her sliced Bambu Studio 02.09.02.62 project (docs/bambu-studio-notes.md, "6-head P3C").
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import { MAX_PHYSICAL_SLOTS, P3C_PROFILE, printerKey } from '../printers';
import { findPrinterModel } from '../printers/catalogue';
import { profileForModel } from '../printers/slots';
import type { ColorAssignment } from '../types';
import { exportP3C, planSlots } from './export';
import { load, type RawModel } from './load';

const FIX = fileURLToPath(
  new URL('../../../tests/fixtures/files/', import.meta.url),
);
const cube = () =>
  load(new Uint8Array(readFileSync(join(FIX, 'painted_cube.3mf'))));

const assign = (used: number[]): ColorAssignment[] =>
  used.map((e, i) => ({
    sourceExtruder: e,
    recipe:
      i === 0
        ? { slots: [2, 3], ratios: [0.65, 0.35] }
        : { slots: [(i % 5) + 1], ratios: [1] },
    previewHex: '#CB646A',
  }));

const p3c = (filaments: number) =>
  profileForModel(findPrinterModel('bambu-p3c')!, filaments, P3C_PROFILE);
const settingsOf = async (bytes: Uint8Array) =>
  JSON.parse(
    await (
      await JSZip.loadAsync(bytes)
    )
      .file('Metadata/project_settings.config')!
      .async('string'),
  );

describe('P3C slot count', () => {
  it('is the P3C with a slot per filament, five at least, the same machine key', () => {
    expect(p3c(3)).toBe(P3C_PROFILE);
    expect(p3c(5)).toBe(P3C_PROFILE);
    for (const n of [6, 8]) {
      expect(p3c(n).physicalSlots).toBe(n);
      expect(printerKey(p3c(n))).toBe(printerKey(P3C_PROFILE));
    }
  });
});

// sha256 of project_settings.config, recorded with the build that still had the head-count setting (5 heads for
// up to five filaments, else the N-head profile without roles), then updated when each slot took its filament's preset:
// these sets have no brand, so every slot reads Generic PLA with its values. Changes with the bundled P3C template.
const SETTINGS_BEFORE: Record<number, string> = {
  3: 'ab02030339d49d4c45d329b341a4ac36ee378cabafe7527524322cc9d2689bec',
  5: '0619681298ec1fa9f3c4c91498a4c7792ec0de228f34f0529218cef9643b4a35',
  6: '33715c859d8d1ba67545f166b24477f2bc0224c79575293c592fc0efa30279a3',
  8: '52b6cf08fa1f3090a3226da015723ad21daa8dcf27c31167758e1acd68d24acc',
};
describe.each([3, 5, 6, 8])('export of a set of %i filaments', (n) => {
  it('writes the same settings as before and passes check_3mf', async () => {
    const model = await cube();
    const set = {
      id: 's',
      name: 's',
      filaments: Array.from({ length: n }, (_, i) => ({
        slot: i + 1,
        name: `f${i + 1}`,
        hex: `#${(i * 23 + 16).toString(16).padStart(2, '0')}8040`,
      })),
    };
    const as: ColorAssignment[] = model.usedExtruders.map((e, i) => ({
      sourceExtruder: e,
      recipe:
        i === 0
          ? { slots: [2, 3], ratios: [0.65, 0.35] }
          : { slots: [(i % n) + 1], ratios: [1] },
      previewHex: '#CB646A',
    }));
    const out = await exportP3C(model, as, { printer: p3c(n), set });
    const text = await (
      await JSZip.loadAsync(out)
    )
      .file('Metadata/project_settings.config')!
      .async('string');
    expect(createHash('sha256').update(text).digest('hex')).toBe(
      SETTINGS_BEFORE[n],
    );
    const s = JSON.parse(text);
    expect(s.filament_is_mixed.slice(Math.max(5, n))).toEqual(['1']);
    if (hasPython()) expect(check3mf(out)).toContain('OK');
  }, 60000);
});

const NS = [1, 5, 6, 8, MAX_PHYSICAL_SLOTS];
describe.each(NS)('export with %i heads', (N) => {
  it('writes N heads, numbers mixed slots from N+1, passes check_3mf', async () => {
    const model = await cube();
    const printer = { ...P3C_PROFILE, physicalSlots: N };
    const as = assign(model.usedExtruders).map((a) => ({
      ...a,
      recipe:
        a.recipe.slots.length > 1 && N > 1
          ? { slots: [1, Math.min(2, N)], ratios: [0.65, 0.35] }
          : { slots: [Math.min(a.recipe.slots[0], N)], ratios: [1] },
    }));
    const mixed = as.some((a) => a.recipe.slots.length > 1);
    const out = await exportP3C(model, as, { printer });
    const s = await settingsOf(out);
    expect(s.extruder_nozzle_slot).toEqual(
      Array.from({ length: N }, (_, i) => String(i)),
    );
    expect(s.extruder_nozzle_diameter).toEqual(Array(N).fill('0.4'));
    expect(s.extruder_nozzle_volume_type).toEqual(Array(N).fill('Standard'));
    expect(s.extruder_nozzle_count).toEqual([String(N)]);
    expect(s.extruder_nozzle_stats).toEqual([`Standard#${N}`]);
    expect(s.extruder_nozzle_stats_new).toEqual([`Standard#${N}`]);
    expect(s.printer_settings_id).toBe('Bambu Lab P3C 0.4 nozzle');
    expect(s.filament_is_mixed.slice(0, N)).toEqual(Array(N).fill('0'));
    expect(s.filament_is_mixed.slice(N)).toEqual(
      Array(mixed ? 1 : 0).fill('1'),
    );
    if (hasPython()) expect(check3mf(out)).toContain('OK');
  }, 60000);
});

const SIX = p3c(6);
describe('6-head export', () => {
  it('writes six heads, numbers mixed slots from 7, passes check_3mf', async () => {
    const model = await cube();
    const as = assign(model.usedExtruders);
    expect(planSlots(as, 6, model.usedExtruders).mixed.length).toBe(1);
    const out = await exportP3C(model, as, { printer: SIX });
    const s = await settingsOf(out);
    expect(s.extruder_nozzle_slot).toEqual(['0', '1', '2', '3', '4', '5']);
    expect(s.extruder_nozzle_diameter).toEqual(Array(6).fill('0.4'));
    expect(s.extruder_nozzle_volume_type).toEqual(Array(6).fill('Standard'));
    expect(s.extruder_nozzle_count).toEqual(['6']);
    expect(s.extruder_nozzle_stats).toEqual(['Standard#6']);
    expect(s.extruder_nozzle_stats_new).toEqual(['Standard#6']);
    expect(s.printer_settings_id).toBe('Bambu Lab P3C 0.4 nozzle');
    expect(s.filament_is_mixed).toEqual(['0', '0', '0', '0', '0', '0', '1']);
    expect(s.filament_mixed_components[6]).toBe('2,3');
    if (hasPython()) expect(check3mf(out)).toContain('OK');
  }, 60000);

  it('5-head export keeps five heads', async () => {
    const model = await cube();
    const s = await settingsOf(
      await exportP3C(model, assign(model.usedExtruders), {
        printer: P3C_PROFILE,
      }),
    );
    expect(s.extruder_nozzle_slot).toHaveLength(5);
    expect(s.extruder_nozzle_stats).toEqual(['Standard#5']);
    expect(s.filament_is_mixed[5]).toBe('1');
  }, 60000);

  it('the export leaves the support keys as the template has them, also with supports in the source', async () => {
    const model = await cube();
    (model.raw as RawModel).zip.file(
      'Metadata/project_settings.config',
      JSON.stringify({ enable_support: '1', support_filament: '3' }),
    );
    const KEYS = [
      'enable_support',
      'support_filament',
      'support_interface_filament',
    ];
    const base = await settingsOf(
      await exportP3C(model, assign(model.usedExtruders), {
        printer: P3C_PROFILE,
      }),
    );
    const s = await settingsOf(
      await exportP3C(model, assign(model.usedExtruders), { printer: SIX }),
    );
    for (const k of KEYS) expect(s[k], k).toEqual(base[k]);
  }, 60000);

  it('check_3mf rejects a head count that disagrees between the nozzle arrays', async () => {
    if (!hasPython()) return;
    const model = await cube();
    const out = await exportP3C(model, assign(model.usedExtruders), {
      printer: SIX,
    });
    const zip = await JSZip.loadAsync(out);
    const s = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    s.extruder_nozzle_diameter = s.extruder_nozzle_diameter.slice(0, 5);
    zip.file('Metadata/project_settings.config', JSON.stringify(s));
    const bad = await zip.generateAsync({ type: 'uint8array' });
    expect(() => check3mf(bad)).toThrow(/extruder_nozzle_diameter/);
  }, 60000);
});
