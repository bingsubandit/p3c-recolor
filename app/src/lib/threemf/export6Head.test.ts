// The 6-head P3C (Maia's printer): same printer preset as the 5-head P3C, six print heads, slot 6 = support.
// Reference values are from her sliced Bambu Studio 02.09.02.62 project (docs/bambu-studio-notes.md, "6-head P3C").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import {
  BUILTIN_PRINTERS,
  P3C_6HEAD_COLOUR_PROFILE,
  P3C_6HEAD_PROFILE,
  P3C_PROFILE,
  colourSlotCount,
  printerKey,
} from '../printers';
import { validateSet } from '../filaments';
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

const settingsOf = async (bytes: Uint8Array) =>
  JSON.parse(
    await (
      await JSZip.loadAsync(bytes)
    )
      .file('Metadata/project_settings.config')!
      .async('string'),
  );

describe('6-head P3C profile', () => {
  it('is the P3C with 6 heads: same machine key, slot 6 is support by default', () => {
    expect(P3C_6HEAD_PROFILE.physicalSlots).toBe(6);
    expect(P3C_6HEAD_PROFILE.supportSlot).toBe(6);
    expect(colourSlotCount(P3C_6HEAD_PROFILE)).toBe(5);
    expect(printerKey(P3C_6HEAD_PROFILE)).toBe(printerKey(P3C_PROFILE));
    expect(P3C_PROFILE.physicalSlots).toBe(5);
    expect(P3C_PROFILE.supportSlot).toBeUndefined();
  });
  it('slot 6 can be marked as a colour filament', () => {
    expect(P3C_6HEAD_COLOUR_PROFILE.physicalSlots).toBe(6);
    expect(P3C_6HEAD_COLOUR_PROFILE.supportSlot).toBeUndefined();
    expect(colourSlotCount(P3C_6HEAD_COLOUR_PROFILE)).toBe(6);
  });
  it('built-in ids are unique', () => {
    expect(new Set(BUILTIN_PRINTERS.map((p) => p.id)).size).toBe(
      BUILTIN_PRINTERS.length,
    );
  });
  it('a 5-colour set fits, a 6-colour set needs slot 6 as colour', () => {
    const set = (n: number) => ({
      id: 's',
      name: 's',
      filaments: Array.from({ length: n }, (_, i) => ({
        slot: i + 1,
        name: `f${i}`,
        hex: '#808080',
      })),
    });
    expect(validateSet(set(5), colourSlotCount(P3C_6HEAD_PROFILE))).toEqual([]);
    expect(validateSet(set(6), colourSlotCount(P3C_6HEAD_PROFILE))).not.toEqual(
      [],
    );
    expect(
      validateSet(set(6), colourSlotCount(P3C_6HEAD_COLOUR_PROFILE)),
    ).toEqual([]);
  });
});

describe('6-head export', () => {
  it('writes six heads, numbers mixed slots from 7, passes check_3mf', async () => {
    const model = await cube();
    const as = assign(model.usedExtruders);
    expect(planSlots(as, 6, model.usedExtruders).mixed.length).toBe(1);
    const out = await exportP3C(model, as, { printer: P3C_6HEAD_PROFILE });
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
    // no supports in the model: support filaments stay on "default"
    expect(s.support_filament).toBe('0');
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

  it('supports go to slot 6 when the model has supports', async () => {
    const model = await cube();
    (model.raw as RawModel).zip.file(
      'Metadata/project_settings.config',
      JSON.stringify({ enable_support: '1' }),
    );
    const out = await exportP3C(model, assign(model.usedExtruders), {
      printer: P3C_6HEAD_PROFILE,
    });
    const s = await settingsOf(out);
    expect(s.enable_support).toBe('1');
    expect(s.support_filament).toBe('6');
    expect(s.support_interface_filament).toBe('6');
    if (hasPython()) expect(check3mf(out)).toContain('OK');
    // slot 6 as a colour filament: supports stay on the default
    const s2 = await settingsOf(
      await exportP3C(model, assign(model.usedExtruders), {
        printer: P3C_6HEAD_COLOUR_PROFILE,
      }),
    );
    expect(s2.support_filament).toBe('0');
  }, 60000);

  it('check_3mf rejects a head count that disagrees between the nozzle arrays', async () => {
    if (!hasPython()) return;
    const model = await cube();
    const out = await exportP3C(model, assign(model.usedExtruders), {
      printer: P3C_6HEAD_PROFILE,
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

describe('6-head profile in the setup', () => {
  it('stays selected with a 5-colour set and keeps its slot roles', async () => {
    const Sets = await import('../sets');
    await Sets.selectPrinter(P3C_6HEAD_PROFILE.id);
    await Sets.followFilamentCount();
    expect(Sets.activePrinter().physicalSlots).toBe(6);
    expect(Sets.activePrinter().supportSlot).toBe(6);
    expect(Sets.setupProblems()).toEqual([]);
    await Sets.selectPrinter(P3C_PROFILE.id);
    expect(Sets.activePrinter().physicalSlots).toBe(5);
  });
});
