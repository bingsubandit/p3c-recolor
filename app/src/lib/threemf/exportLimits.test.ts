// Bambu Studio 2.9.2 limits (Model.hpp 719-721 at tag v02.09.02.62): 64 mixed filaments, 96 in total.
import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import { check3mf, hasPython } from '../../../tests/check3mf';
import { distinctMixes, tilePlate } from '../../../tests/mixedTiles';
import { P3C_PROFILE, MAX_STUDIO_MIXED, MAX_STUDIO_TOTAL } from '../printers';
import {
  CALIBRATION_MAX_MIXED_SLOTS,
  MAX_MIXED_SLOTS,
  maxPaletteColors,
} from '../printers/slots';
import { exportP3C } from './export';

// the plate is a swatch print: no purge into infill or objects
const NO_FLUSH = { flush_into_infill: '0', flush_into_objects: '0' };

describe('export mixed-slot limits', () => {
  it('the caps are Studio limits for exports and 24 for calibration prints', () => {
    expect(MAX_STUDIO_MIXED).toBe(64);
    expect(MAX_STUDIO_TOTAL).toBe(96);
    expect(MAX_MIXED_SLOTS).toBe(64);
    expect(CALIBRATION_MAX_MIXED_SLOTS).toBe(24);
  });

  it('palette slider max is physical + 64, capped at 96 - heads', () => {
    expect(maxPaletteColors(5)).toBe(69);
    expect(maxPaletteColors(6)).toBe(70);
    expect(maxPaletteColors(32)).toBe(64);
  });

  it('an export with 64 mixed slots passes check_3mf.py', async () => {
    const out = await exportP3C(tilePlate(64), distinctMixes(64), {
      projectOverrides: NO_FLUSH,
    });
    const zip = await JSZip.loadAsync(out);
    const s = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(s.filament_is_mixed).toHaveLength(5 + 64);
    expect(
      (s.filament_is_mixed as string[]).filter((v) => v === '1'),
    ).toHaveLength(64);
    if (hasPython()) expect(check3mf(out)).toContain('OK');
  }, 60000);

  it('65 mixed slots are refused with a clear message', async () => {
    await expect(exportP3C(tilePlate(65), distinctMixes(65))).rejects.toThrow(
      /at most 64 mixed filaments, this export needs 65/,
    );
  });

  it('32 physical plus 64 mixed (96 in total, the Studio maximum) is accepted', async () => {
    const printer = { ...P3C_PROFILE, physicalSlots: 32 };
    const out = await exportP3C(tilePlate(64), distinctMixes(64), {
      printer,
      projectOverrides: NO_FLUSH,
    });
    const s = JSON.parse(
      await (
        await JSZip.loadAsync(out)
      )
        .file('Metadata/project_settings.config')!
        .async('string'),
    );
    expect(s.filament_is_mixed).toHaveLength(96);
    if (hasPython()) expect(check3mf(out)).toContain('OK');
  }, 60000);
});
