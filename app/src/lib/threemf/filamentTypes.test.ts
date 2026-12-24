// A spool that is not PLA is written with the settings of Studio's Generic preset of its type; a PLA-only set is the
// template's file, unchanged.
import { describe, expect, it } from 'vitest';
import catalogue from '../printers/catalogue.json';
import P3C from '../../assets/p3c_project_settings.json';
import DB from '../../assets/openprinttag.json';
import { BUILTIN_SET, type FilamentSet } from '../filaments';
import { P3C_PROFILE, templateOf } from '../printers';
import { buildProjectSettings, type SlotPlan } from './export';
import { typePreset } from './filamentTypes';

const withTypes = (types: Record<number, string>): FilamentSet => ({
  ...BUILTIN_SET,
  filaments: BUILTIN_SET.filaments.map((f) =>
    types[f.slot] ? { ...f, material: types[f.slot] } : f,
  ),
});
const mix = (...slots: number[]) => ({
  sourceExtruder: 1,
  recipe: { slots, ratios: slots.map(() => 1 / slots.length) },
  previewHex: '#808080',
});
const plan = {
  map: new Map(),
  mixed: [mix(2, 1), mix(1, 2)],
  total: 7,
  physical: 5,
} as unknown as SlotPlan;
const build = (set?: FilamentSet) =>
  buildProjectSettings(templateOf(P3C_PROFILE), plan, set, true) as Record<
    string,
    string[]
  >;
const block = (s: Record<string, string[]>, key: string, slot: number) => {
  const w = s[key].length / 7;
  return s[key].slice(slot * w, (slot + 1) * w);
};

describe('the filament type of each spool in the project', () => {
  it('a PLA set, PLA variants too, is the template unchanged', () => {
    expect(JSON.stringify(build(withTypes({ 1: 'PLA+', 2: 'PLA' })))).toBe(
      JSON.stringify(build(BUILTIN_SET)),
    );
  });

  it('a PETG spool takes the Generic PETG values; the others stay', () => {
    const pla = build(BUILTIN_SET);
    const s = build(withTypes({ 2: 'PETG' }));
    expect(s.filament_type.slice(0, 3)).toEqual(['PLA', 'PETG', 'PLA']);
    expect(block(s, 'nozzle_temperature', 1)).toEqual(['255', '255']);
    expect(block(s, 'textured_plate_temp', 1)).toEqual(['70']);
    expect(block(s, 'filament_settings_id', 1)).toEqual([
      'Generic PETG @BBL P3C',
    ]);
    expect(block(s, 'filament_ids', 1)).toEqual(['GFG99']);
    expect(s.inherits_group[2]).toBe('');
    expect(s.different_settings_to_system[2]).toBe('');
    for (const key of ['nozzle_temperature', 'filament_type', 'fan_max_speed'])
      for (const slot of [0, 2, 3, 4])
        expect(block(s, key, slot)).toEqual(block(pla, key, slot));
    expect(s.filament_colour).toEqual(pla.filament_colour);
    // a mixed filament takes the type of its first component (slot 1: PLA)
    expect(s.filament_type.slice(5)).toEqual(['PLA', 'PLA']);
  });

  it('a set of one other type writes it to the mixed slots too', () => {
    const all = withTypes({ 1: 'PETG', 2: 'PETG', 3: 'PETG', 4: 'PETG' });
    all.filaments[4] = { ...all.filaments[4], material: 'PETG' };
    const s = build(all);
    expect(new Set(s.filament_type)).toEqual(new Set(['PETG']));
    expect(s.nozzle_temperature.every((t) => t === '255')).toBe(true);
  });

  it('every type of the filament database has a preset on every printer, but for the listed gaps', () => {
    const gaps: string[] = [];
    for (const m of catalogue.models)
      for (const t of (DB as { materials: string[] }).materials)
        if (t !== 'PLA' && !typePreset(m.name, t)) gaps.push(`${m.name} ${t}`);
    // Studio has no Generic preset of these for the two open bed slingers: the checklist says so
    expect(gaps).toEqual(
      ['A1 mini', 'A2L'].flatMap((n) =>
        ['ABS', 'ASA', 'PA6', 'PC'].map((t) => `Bambu Lab ${n} ${t}`),
      ),
    );
    expect(P3C.printer_model).toBe('Bambu Lab P3C');
  });
});
