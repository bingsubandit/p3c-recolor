// Stage 4 of the printer catalogue: the exporter builds on a per-model template (assets/templates/<id>).
// The P3C export is unchanged; every model's bed, exclude areas, printer ids and nozzle data follow the catalogue.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';
import { beforeAll, describe, expect, it } from 'vitest';
import { check3mf, hasPython, meshProblems } from '../../../tests/check3mf';
import p3cSettings from '../../assets/p3c_project_settings.json';
import {
  P3C_ID,
  P3C_PROFILE,
  P3C_TEMPLATE,
  modelTemplate,
  templateOf,
  type PrinterProfile,
  type Settings,
} from '../printers';
import { listPrinterModels, PRINTER_CATALOGUE } from '../printers/catalogue';
import pins from '../printers/profile-pins.json';
import {
  loadModelTemplateFile,
  modelTemplateFile,
  templateModelIds,
} from '../printers/templates';
import type { ColorAssignment } from '../types';
import { buildProjectSettings, exportP3C, planSlots } from './export';
import { load } from './load';

const FIX = fileURLToPath(
  new URL('../../../tests/fixtures/files/', import.meta.url),
);
const cube = () =>
  load(new Uint8Array(readFileSync(join(FIX, 'painted_cube.3mf'))));
const models = listPrinterModels();

const profileOf = (modelId?: string): PrinterProfile => ({
  id: `test-${modelId ?? 'none'}`,
  name: 'test',
  physicalSlots: 5,
  maxMixComponents: 3,
  modelId,
});

/** Every used extruder gets a slot; the first one a two-component mix, so mixed slots exist. */
const assign = (used: number[]): ColorAssignment[] =>
  used.map((e, i) => ({
    sourceExtruder: e,
    recipe:
      i === 0
        ? { slots: [1, 4], ratios: [0.9, 0.1] }
        : { slots: [(i % 4) + 1], ratios: [1] },
    previewHex: '#808080',
  }));

const corners = ([x0, y0, x1, y1]: number[]) => [
  `${x0}x${y0}`,
  `${x1}x${y0}`,
  `${x1}x${y1}`,
  `${x0}x${y1}`,
];
const arr = (v: unknown): string[] => v as string[];

describe('per-model templates follow the catalogue', () => {
  // templates load lazily; the synchronous lookups below need them in memory
  beforeAll(async () => {
    await Promise.all(templateModelIds().map(loadModelTemplateFile));
  });

  it('has a template for every catalogue model, pinned to the catalogue tag', () => {
    expect(templateModelIds().sort()).toEqual(models.map((m) => m.id).sort());
    for (const m of models) {
      const f = modelTemplateFile(m.id)!;
      expect(f.meta.studioTag).toBe(PRINTER_CATALOGUE.source.tag);
      expect(f.meta.studioCommit).toBe(PRINTER_CATALOGUE.source.commit);
      expect(f.meta.printerPreset).toBe(m.nozzles['0.4'].preset);
    }
  });

  it.each(models.map((m) => [m.id, m] as const))(
    '%s: bed, exclude areas, printer ids and nozzles',
    (_id, m) => {
      const s = modelTemplate(m.id).settings;
      const pin = pins.models.find((p) => p.name === m.name)!;
      expect(s.printer_model).toBe(m.name);
      expect(s.printer_settings_id).toBe(m.nozzles['0.4'].preset);
      expect(s.printable_area).toEqual(corners(m.bed.bbox));
      expect(s.printable_area).toEqual(pin.printableArea.map((x) => x.trim())); // X2D's profile has a trailing space
      expect(Number(s.printable_height)).toBe(m.bed.printableHeight);
      expect(String(s.printable_height)).toBe(pin.printableHeight);
      // exclude areas: boxes written as one corner list each
      const ex = arr(s.bed_exclude_area);
      expect(ex).toHaveLength(4 * m.bed.excludeAreas.length);
      m.bed.excludeAreas.forEach((b, i) =>
        expect(ex.slice(4 * i, 4 * i + 4)).toEqual(corners(b)),
      );
      // one nozzle entry per extruder, all 0.4
      expect(arr(s.nozzle_diameter)).toEqual(
        m.extruderMaxNozzleCount.map(() => '0.4'),
      );
      // the process preset may be shared by several models (X1 family): it lists this one
      expect(arr(s.print_compatible_printers)).toContain(
        m.nozzles['0.4'].preset,
      );
    },
  );

  it('keeps the P3C-shaped slots and the calibrated process structure', () => {
    for (const m of models) {
      const s = modelTemplate(m.id).settings;
      const keys = modelTemplateFile(m.id)!.keys;
      expect(arr(s.filament_colour)).toHaveLength(29);
      // the layer and shell structure the colour model is calibrated on is the P3C's
      for (const k of [
        'layer_height',
        'top_shell_layers',
        'bottom_shell_layers',
        'sparse_infill_pattern',
        'wall_loops',
        'sparse_infill_density',
        'enable_mixed_color_sublayer',
        'enable_prime_tower',
      ])
        expect(s[k]).toEqual((p3cSettings as Settings)[k]);
      // no per-filament block (a multiple of the 29 slots) is overridden, except the matrix and the names
      for (const [k, v] of Object.entries(keys))
        if (
          Array.isArray(v) &&
          ![
            'flush_volumes_matrix',
            'inherits_group',
            'filament_settings_id',
          ].includes(k)
        )
          expect(v.length % 29 === 0 && v.length >= 29, k).toBe(false);
    }
  });

  it('the P3C template is the template asset itself (no override)', () => {
    expect(modelTemplateFile(P3C_ID)!.keys).toEqual({});
    expect(modelTemplate(P3C_ID)).toBe(P3C_TEMPLATE);
    expect(templateOf(P3C_PROFILE)).toBe(P3C_TEMPLATE);
    expect(P3C_TEMPLATE.settings).toBe(p3cSettings);
  });

  it('falls back to the P3C for an unknown model or none, and keeps an uploaded template', () => {
    expect(templateOf(profileOf('bambu-nonexistent'))).toBe(P3C_TEMPLATE);
    expect(templateOf(profileOf(undefined))).toBe(P3C_TEMPLATE);
    const mine = { ...P3C_TEMPLATE, application: 'BambuStudio-01.00.00.00' };
    expect(templateOf({ ...profileOf('bambu-h2d'), template: mine })).toBe(
      mine,
    );
    expect(templateOf(profileOf('bambu-h2d'))).not.toBe(P3C_TEMPLATE);
  });
});

describe('P3C export is unchanged', () => {
  it('project_settings of the P3C profile are the P3C template resized, byte for byte', async () => {
    const model = await cube();
    const as = assign(model.usedExtruders);
    const plan = planSlots(as, 5, model.usedExtruders);
    const expected = JSON.stringify(
      buildProjectSettings(
        { ...P3C_TEMPLATE, settings: p3cSettings as Settings },
        plan,
        undefined,
        true,
      ),
      null,
      4,
    );
    for (const printer of [P3C_PROFILE, { ...P3C_PROFILE, builtin: false }]) {
      const out = await JSZip.loadAsync(
        await exportP3C(model, as, { printer }),
      );
      expect(
        await out.file('Metadata/project_settings.config')!.async('string'),
      ).toBe(expected);
    }
  });
});

describe('export per catalogue model', () => {
  it.each(models.map((m) => [m.id, m] as const))(
    '%s: settings follow the model and check_3mf.py is OK',
    async (_id, m) => {
      const model = await cube();
      const as = assign(model.usedExtruders);
      const plan = planSlots(as, 5, model.usedExtruders);
      const bytes = await exportP3C(model, as, {
        printer: profileOf(m.id),
      });
      const zip = await JSZip.loadAsync(bytes);
      const s = JSON.parse(
        await zip.file('Metadata/project_settings.config')!.async('string'),
      ) as Settings;
      expect(s.printer_model).toBe(m.name);
      expect(s.printer_settings_id).toBe(m.nozzles['0.4'].preset);
      expect(s.printable_area).toEqual(corners(m.bed.bbox));
      expect(arr(s.filament_colour)).toHaveLength(plan.total);
      expect(arr(s.filament_is_mixed).filter((x) => x === '1')).toHaveLength(
        plan.mixed.length,
      );
      // one flush matrix per extruder, each total x total
      expect(arr(s.flush_volumes_matrix)).toHaveLength(
        plan.total * plan.total * m.extruderMaxNozzleCount.length,
      );
      expect(zip.file('Metadata/filament_settings_1.config')).toBeTruthy();
      expect(await meshProblems(bytes)).toEqual([]);
      if (hasPython()) expect(check3mf(bytes)).toMatch(/OK/);
    },
    30000,
  );
});
