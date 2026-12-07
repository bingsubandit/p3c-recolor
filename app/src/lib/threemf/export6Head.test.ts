// The 6-head P3C (Maia's printer): same printer preset as the 5-head P3C, six print heads.
// Reference values are from her sliced Bambu Studio 02.09.02.62 project (docs/bambu-studio-notes.md, "6-head P3C").
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import {
  LEGACY_6HEAD_COLOUR_ID,
  LEGACY_6HEAD_SUPPORT_ID,
  MAX_PHYSICAL_SLOTS,
  P3C_PROFILE,
  colourSlotCount,
  colourSlots,
  legacyHeadsProfile,
  p3cHeadsProfile,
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

const SIX_OTHER = p3cHeadsProfile(6, {
  roles: ['colour', 'colour', 'colour', 'colour', 'colour', 'other'],
});
const settingsOf = async (bytes: Uint8Array) =>
  JSON.parse(
    await (
      await JSZip.loadAsync(bytes)
    )
      .file('Metadata/project_settings.config')!
      .async('string'),
  );

describe('P3C head-count profile', () => {
  it('is the P3C with N heads: same machine key; every slot is used for colour unless marked', () => {
    const p6 = SIX_OTHER;
    expect(p6.physicalSlots).toBe(6);
    expect(colourSlots(p6)).toEqual([1, 2, 3, 4, 5]);
    expect(printerKey(p6)).toBe(printerKey(P3C_PROFILE));
    expect(P3C_PROFILE.physicalSlots).toBe(5);
    expect(colourSlotCount(P3C_PROFILE)).toBe(5);
    expect(colourSlotCount(p3cHeadsProfile(8))).toBe(8);
  });
  it('clamps to 1..32 and takes explicit roles', () => {
    expect(p3cHeadsProfile(99).physicalSlots).toBe(MAX_PHYSICAL_SLOTS);
    expect(p3cHeadsProfile(0).physicalSlots).toBe(1);
    const p = p3cHeadsProfile(4, { roles: ['colour', 'other', 'colour'] });
    expect(colourSlots(p)).toEqual([1, 3, 4]);
    expect(p.physicalSlots).toBe(4);
  });
  it('the old fixed 6-head ids map to 6-head profiles', () => {
    expect(colourSlots(legacyHeadsProfile(LEGACY_6HEAD_SUPPORT_ID)!)).toEqual([
      1, 2, 3, 4, 5,
    ]);
    const c = legacyHeadsProfile(LEGACY_6HEAD_COLOUR_ID)!;
    expect(c.physicalSlots).toBe(6);
    expect(colourSlotCount(c)).toBe(6);
    expect(legacyHeadsProfile('other')).toBeUndefined();
  });
  it('a set fits the colour slots only', () => {
    const set = (n: number) => ({
      id: 's',
      name: 's',
      filaments: Array.from({ length: n }, (_, i) => ({
        slot: i + 1,
        name: `f${i}`,
        hex: '#808080',
      })),
    });
    const p = SIX_OTHER;
    expect(validateSet(set(5), colourSlotCount(p))).toEqual([]);
    expect(validateSet(set(6), colourSlotCount(p))).not.toEqual([]);
  });
});

const NS = [1, 5, 6, 8, MAX_PHYSICAL_SLOTS];
describe.each(NS)('export with %i heads', (N) => {
  it('writes N heads, numbers mixed slots from N+1, passes check_3mf', async () => {
    const model = await cube();
    const printer = p3cHeadsProfile(N);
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

const SIX = SIX_OTHER;
const SIX_COLOUR = p3cHeadsProfile(6);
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
    for (const printer of [SIX, SIX_COLOUR]) {
      const s = await settingsOf(
        await exportP3C(model, assign(model.usedExtruders), { printer }),
      );
      for (const k of KEYS) expect(s[k], k).toEqual(base[k]);
    }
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

describe('P3C heads in the setup', () => {
  it('stays selected with a 5-colour set and keeps its slot roles', async () => {
    const Sets = await import('../sets');
    await Sets.setP3cHeads(6, {
      roles: ['colour', 'colour', 'colour', 'colour', 'colour', 'other'],
    });
    await Sets.followFilamentCount();
    expect(Sets.activePrinter().physicalSlots).toBe(6);
    expect(colourSlotCount(Sets.activePrinter())).toBe(5);
    expect(Sets.setupProblems()).toEqual([]);
    await Sets.setP3cHeads(5);
    expect(Sets.activePrinter().physicalSlots).toBe(5);
  });
});

describe('slot not for colour in the middle', () => {
  it('set filaments skip it: filament 2 prints in slot 3, slot 2 stays a physical head', async () => {
    const model = await cube();
    const printer = p3cHeadsProfile(3, {
      roles: ['colour', 'other', 'colour'],
    });
    const as: ColorAssignment[] = model.usedExtruders.map((e) => ({
      sourceExtruder: e,
      recipe: { slots: [2], ratios: [1] },
      previewHex: '#808080',
    }));
    const out = await exportP3C(model, as, { printer });
    const s = await settingsOf(out);
    expect(s.filament_colour).toHaveLength(3);
    expect(s.extruder_nozzle_slot).toHaveLength(3);
    const m = await (
      await JSZip.loadAsync(out)
    )
      .file('3D/3dmodel.model')!
      .async('string');
    expect(m).toBeTruthy();
    if (hasPython()) expect(check3mf(out)).toContain('OK');
  }, 60000);
});
