import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import p3cSettings from '../../assets/p3c_project_settings.json';
import pins from './profile-pins.json';
import { P3C_ID } from '../printers';
import {
  PRINTER_CATALOGUE,
  findPrinterModel,
  listPrinterModels,
  pieceFits,
  usableSize,
  type PrinterModel,
} from './catalogue';

const models = listPrinterModels();
const ARCHS = ['single-nozzle', 'dual-nozzle', 'nozzle-rack', 'tool-changer'];
const PIECE_MM = 130; // standing rule: test-print pieces are at most 130 mm

describe('printer catalogue schema', () => {
  it('records the pinned Bambu Studio tag and commit', () => {
    expect(PRINTER_CATALOGUE.source.tag).toBe('v02.09.02.62');
    expect(PRINTER_CATALOGUE.source.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(pins.source).toEqual(PRINTER_CATALOGUE.source);
  });

  it('has the 16 models of BBL.json with unique ids and model ids', () => {
    expect(models).toHaveLength(16);
    expect(new Set(models.map((m) => m.id)).size).toBe(16);
    expect(new Set(models.map((m) => m.modelId)).size).toBe(16);
    expect(new Set(models.map((m) => m.name)).size).toBe(16);
  });

  it.each(models.map((m) => [m.id, m] as const))(
    '%s has a well-formed entry',
    (_id, m) => {
      expect(m.name.startsWith('Bambu Lab ')).toBe(true);
      expect(m.id).toMatch(/^bambu-[a-z0-9-]+$/);
      expect(ARCHS).toContain(m.architecture);
      expect(m.nozzleDiameters).toEqual(['0.2', '0.4', '0.6', '0.8']);
      for (const nd of m.nozzleDiameters) {
        expect(m.nozzles[nd].preset).toBe(`${m.name} ${nd} nozzle`);
        expect(m.nozzles[nd].settingId).toMatch(/^GM\d+$/);
      }
      expect(m.hotSlots.max).toBeGreaterThanOrEqual(1);
      if (m.hotSlots.shipped !== null)
        expect(m.hotSlots.shipped).toBeLessThanOrEqual(m.hotSlots.max);
      for (const u of m.swapSlots ?? []) {
        expect(u.slotsPerUnit).toBeGreaterThanOrEqual(1);
        expect(u.maxUnits).toBeGreaterThanOrEqual(1);
      }
      expect(m.filamentTypes).toContain('PLA');
      expect(m.filamentTypes).toContain('PETG');
      expect(m.defaultFilamentPreset).toContain('PLA Basic');
    },
  );

  it('classifies architectures as the findings say', () => {
    const arch = (id: string) => findPrinterModel(id)?.architecture;
    expect(arch('bambu-p3c')).toBe('tool-changer');
    expect(arch('bambu-h3c')).toBe('tool-changer');
    for (const id of ['bambu-h2d', 'bambu-h2d-pro', 'bambu-x2d'])
      expect(arch(id)).toBe('dual-nozzle');
    expect(arch('bambu-h2c')).toBe('nozzle-rack');
    for (const id of [
      'bambu-x1-carbon',
      'bambu-x1',
      'bambu-x1e',
      'bambu-p1p',
      'bambu-p1s',
    ])
      expect(arch(id)).toBe('single-nozzle');
    for (const id of [
      'bambu-a1-mini',
      'bambu-a1',
      'bambu-h2s',
      'bambu-p2s',
      'bambu-a2l',
    ])
      expect(arch(id)).toBe('single-nozzle');
  });

  it('keeps the confirmed AMS facts and leaves the rest null', () => {
    const known = models.filter((m) => m.swapSlots !== null).map((m) => m.id);
    expect(known.sort()).toEqual(
      [
        'bambu-h2d',
        'bambu-p1p',
        'bambu-p1s',
        'bambu-x1',
        'bambu-x1-carbon',
        'bambu-x1e',
      ].sort(),
    );
    expect(findPrinterModel('bambu-h2d')!.swapSlots).toEqual([
      { kind: 'AMS 2 Pro', slotsPerUnit: 4, maxUnits: 4 },
      { kind: 'AMS HT', slotsPerUnit: 1, maxUnits: 8 },
    ]);
    expect(findPrinterModel('bambu-x1')!.swapSlots).toEqual([
      { kind: 'AMS', slotsPerUnit: 4, maxUnits: 4 },
    ]);
    expect(findPrinterModel('bambu-h3c')!.hotSlots.shipped).toBeNull();
  });

  it('filament families follow the findings', () => {
    const has = (id: string, t: string) =>
      findPrinterModel(id)!.filamentTypes.includes(t);
    for (const id of ['bambu-a1-mini', 'bambu-a2l'])
      for (const t of ['ABS', 'ASA', 'PA', 'PC'])
        expect(has(id, t)).toBe(false);
    for (const id of [
      'bambu-h2d',
      'bambu-h2d-pro',
      'bambu-h2s',
      'bambu-h2c',
      'bambu-h3c',
      'bambu-x1e',
    ])
      expect(has(id, 'PPS')).toBe(true);
    for (const id of ['bambu-p3c', 'bambu-x1', 'bambu-a1'])
      expect(has(id, 'PPS')).toBe(false);
    expect(has('bambu-p3c', 'ABS')).toBe(true);
  });
});

describe('catalogue against the pinned profile data', () => {
  // profile-pins.json is read by the generator straight from the profile files (printer 0.4
  // preset: model_id, setting_id, printable area, default filament preset), independently of the
  // catalogue's derived fields.
  it('every id, setting_id and default preset matches the pins', () => {
    expect(pins.models).toHaveLength(models.length);
    for (const m of models) {
      const p = pins.models.find((x) => x.name === m.name);
      expect(p, m.name).toBeDefined();
      expect(m.modelId).toBe(p!.modelId);
      expect(m.nozzles['0.4'].settingId).toBe(p!.settingId);
      expect(m.defaultFilamentPreset).toBe(p!.defaultFilamentPreset);
      expect(m.bed.printableHeight).toBe(Number(p!.printableHeight));
      const xs = p!.printableArea.map((s) => Number(s.trim().split('x')[0]));
      const ys = p!.printableArea.map((s) => Number(s.trim().split('x')[1]));
      expect(m.bed.bbox).toEqual([
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys),
      ]);
    }
  });

  // Optional: with a BambuStudio checkout at the pinned tag (BAMBUSTUDIO_DIR), re-read the raw
  // machine files. Skipped when the variable is not set (CI has no checkout).
  const dir = process.env.BAMBUSTUDIO_DIR;
  it.skipIf(!dir || !existsSync(join(dir, 'resources/profiles/BBL/machine')))(
    'machine and model files in the checkout agree',
    () => {
      const mdir = join(dir!, 'resources/profiles/BBL/machine');
      const files = readdirSync(mdir);
      for (const m of models) {
        const model = JSON.parse(
          readFileSync(join(mdir, `${m.name}.json`), 'utf8'),
        );
        expect(model.model_id).toBe(m.modelId);
        for (const nd of m.nozzleDiameters) {
          const f = `${m.nozzles[nd].preset}.json`;
          expect(files).toContain(f);
          const preset = JSON.parse(readFileSync(join(mdir, f), 'utf8'));
          if (preset.setting_id)
            expect(preset.setting_id).toBe(m.nozzles[nd].settingId);
        }
      }
    },
  );
});

describe('P3C entry', () => {
  const p3c = findPrinterModel('bambu-p3c') as PrinterModel;
  const s = p3cSettings as Record<string, unknown>;

  it('has the id used by printers.ts', () => {
    expect(p3c.id).toBe(P3C_ID);
  });

  it('agrees with the bundled p3c_project_settings.json', () => {
    expect(s.printer_model).toBe(p3c.name);
    expect(s.printer_settings_id).toBe(p3c.nozzles['0.4'].preset);
    expect(s.printable_height).toBe(String(p3c.bed.printableHeight));
    const pts = (s.printable_area as string[]).map((q) =>
      q.split('x').map(Number),
    );
    expect([
      Math.min(...pts.map((p) => p[0])),
      Math.min(...pts.map((p) => p[1])),
      Math.max(...pts.map((p) => p[0])),
      Math.max(...pts.map((p) => p[1])),
    ]).toEqual(p3c.bed.bbox);
    expect((s.bed_exclude_area as unknown[]).length).toBe(
      p3c.bed.excludeAreas.length,
    );
    expect(s.extruder_max_nozzle_count).toEqual([String(p3c.hotSlots.max)]);
    expect(
      s.handle_hotend_as_extruder === 1 || s.handle_hotend_as_extruder === '1',
    ).toBe(p3c.handleHotendAsExtruder);
    expect(s.nozzle_diameter).toEqual(['0.4']);
  });

  it('ships 5 heads (standing rules) and allows 7', () => {
    expect(p3c.hotSlots).toEqual({ shipped: 5, max: 7 });
    expect(s.extruder_nozzle_count).toEqual(['5']);
  });
});

describe('bed geometry', () => {
  it.each(models.map((m) => [m.id, m] as const))(
    '%s: bounds are sane',
    (_id, m) => {
      const [x0, y0, x1, y1] = m.bed.bbox;
      expect(x0).toBe(0);
      expect(y0).toBe(0);
      expect(m.bed.size).toEqual([x1 - x0, y1 - y0]);
      expect(x1).toBeGreaterThanOrEqual(180);
      expect(x1).toBeLessThanOrEqual(350);
      expect(y1).toBeGreaterThanOrEqual(180);
      expect(y1).toBeLessThanOrEqual(320);
      expect(m.bed.printableHeight).toBeGreaterThanOrEqual(180);
      expect(m.bed.printableHeight).toBeLessThanOrEqual(340);
      const [u0, v0, u1, v1] = m.bed.usableBox;
      expect(u0).toBeGreaterThanOrEqual(x0);
      expect(v0).toBeGreaterThanOrEqual(y0);
      expect(u1).toBeLessThanOrEqual(x1);
      expect(v1).toBeLessThanOrEqual(y1);
      for (const e of m.bed.excludeAreas) {
        // the usable box does not overlap any exclude area
        const overlap =
          Math.min(u1, e[2]) > Math.max(u0, e[0]) &&
          Math.min(v1, e[3]) > Math.max(v0, e[1]);
        expect(overlap).toBe(false);
      }
      for (const e of m.bed.extruderPrintableAreas) {
        expect(u0).toBeGreaterThanOrEqual(e[0]);
        expect(u1).toBeLessThanOrEqual(e[2]);
      }
    },
  );

  it('bed sizes match the known families', () => {
    const size = (id: string) => findPrinterModel(id)!.bed.size.join('x');
    for (const id of [
      'bambu-x1-carbon',
      'bambu-x1',
      'bambu-x1e',
      'bambu-p1p',
      'bambu-p1s',
    ])
      expect(size(id)).toBe('256x256');
    for (const id of ['bambu-p2s', 'bambu-a1', 'bambu-x2d', 'bambu-p3c'])
      expect(size(id)).toBe('256x256');
    expect(size('bambu-a1-mini')).toBe('180x180');
    for (const id of ['bambu-a2l', 'bambu-h2c', 'bambu-h3c'])
      expect(size(id)).toBe('330x320');
    expect(size('bambu-h2s')).toBe('340x320');
    for (const id of ['bambu-h2d', 'bambu-h2d-pro'])
      expect(size(id)).toBe('350x320');
  });

  it.each(models.map((m) => [m.id, m] as const))(
    '%s: a 130 mm piece fits the usable area',
    (_id, m) => {
      const [w, d] = usableSize(m);
      expect(Math.min(w, d)).toBeGreaterThanOrEqual(PIECE_MM);
      expect(pieceFits(m, PIECE_MM, PIECE_MM)).toBe(true);
      // the smallest bed, A1 mini, still holds one piece and leaves margin for a brim and base
      expect(Math.min(w, d)).toBeGreaterThanOrEqual(PIECE_MM + 10);
    },
  );

  it('pieceFits rejects an oversize piece', () => {
    expect(pieceFits(findPrinterModel('bambu-a1-mini')!, 200, 100)).toBe(false);
    expect(pieceFits(findPrinterModel('bambu-h2d')!, 300, 300)).toBe(true);
    expect(findPrinterModel('nope')).toBeUndefined();
  });
});
