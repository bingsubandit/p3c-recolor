// Each slot takes the preset of its filament, name and values together; the owner's set is the template's file.
import { describe, expect, it } from 'vitest';
import catalogue from '../printers/catalogue.json';
import P3C from '../../assets/p3c_project_settings.json';
import DB from '../../assets/openprinttag.json';
import { BUILTIN_SET, GENERIC_SET, type FilamentSet } from '../filaments';
import { P3C_PROFILE, modelTemplate, templateOf } from '../printers';
import { buildProjectSettings, type SlotPlan } from './export';
import { presetOf, typePreset } from './filamentTypes';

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
  it("the owner's set keeps the template's presets and values, PLA variants too", () => {
    const template = build();
    const own = build(withTypes({ 1: 'PLA+', 2: 'PLA' }));
    for (const key of Object.keys(template))
      if (
        ![
          'filament_colour',
          'filament_multi_colour',
          'filament_mixed_components',
          'filament_mixed_sublayer_ratios',
          'filament_is_mixed',
        ].includes(key)
      )
        expect(own[key], key).toEqual(template[key]);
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

describe('the preset of a filament', () => {
  const P3C_MODEL = 'Bambu Lab P3C';
  const X1C = 'Bambu Lab X1 Carbon';
  it.each([
    [P3C_MODEL, '', 'Cyan', 'PLA', 'Generic PLA'],
    [P3C_MODEL, 'Snapmaker', 'Cyan', 'PLA', 'Snapmaker PLA'],
    [P3C_MODEL, 'Snapmaker', 'PLA Matte Black', 'PLA', 'Generic PLA'],
    [P3C_MODEL, 'Bambu', 'White', 'PLA', 'Bambu PLA Basic'],
    [P3C_MODEL, 'BambuLab', 'PLA Basic Jade White', 'PLA', 'Bambu PLA Basic'],
    [P3C_MODEL, 'BambuLab', 'PLA Matte Charcoal', 'PLA', 'Bambu PLA Matte'],
    [P3C_MODEL, 'BambuLab', 'PLA Silk+ Gold', 'PLA', 'Bambu PLA Silk+'],
    [P3C_MODEL, 'BambuLab', 'PLA Tough+ Cyan', 'PLA', 'Bambu PLA Tough+'],
    [P3C_MODEL, 'BambuLab', 'PLA-CF Black', 'PLA', 'Bambu PLA-CF'],
    [P3C_MODEL, 'BambuLab', 'PETG HF Red', 'PETG', 'Bambu PETG HF'],
    [P3C_MODEL, 'Bambu', 'White', 'PETG', 'Generic PETG'],
    [P3C_MODEL, 'Overture', 'Black', 'PLA', 'Generic PLA'],
    [X1C, 'Overture', 'Black', 'PLA', 'Overture PLA'],
    [X1C, 'Overture', 'PLA Matte Black', 'PLA', 'Overture Matte PLA'],
    [X1C, 'Overture', 'PLA Silk Gold', 'PLA', 'Generic PLA'],
    [X1C, 'eSUN', 'PLA+ Black', 'PLA', 'eSUN PLA+'],
    [X1C, 'eSUN', 'PLA Black', 'PLA', 'Generic PLA'],
    [X1C, 'Polymaker', 'PolyLite™ PLA Black', 'PLA', 'PolyLite PLA'],
    [X1C, 'SUNLU', 'PETG Black', 'PETG', 'SUNLU PETG'],
    [X1C, 'Hatchbox', 'PLA Black', 'PLA', 'Generic PLA'],
    ['Bambu Lab A1 mini', '', 'Black', 'ABS', undefined],
  ])('%s: %s %s (%s) takes %s', (model, brand, name, material, preset) => {
    expect(presetOf(model, { brand, name, material })).toBe(preset);
  });

  it('a set without brands is Generic PLA in every slot, name and values', () => {
    const s = build(GENERIC_SET);
    expect(new Set(s.filament_settings_id)).toEqual(
      new Set(['Generic PLA @BBL P3C']),
    );
    expect(new Set(s.filament_vendor)).toEqual(new Set(['Generic']));
    expect(new Set(s.filament_ids)).toEqual(new Set(['GFL99']));
    expect(new Set(s.filament_flow_ratio)).toEqual(new Set(['0.98']));
    expect(new Set(s.filament_max_volumetric_speed)).toEqual(new Set(['12']));
    expect(s.different_settings_to_system.slice(1, 8).join('')).toBe('');
    expect(s.inherits_group.slice(1, 8).join('')).toBe('');
  });

  it('a filament keeps its preset in any slot; mixed slots follow their filaments', () => {
    const [c, m, y, k, w] = BUILTIN_SET.filaments;
    const s = build({ ...BUILTIN_SET, filaments: [w, k, c, m, y] });
    expect(s.filament_settings_id).toEqual([
      'Bambu PLA Basic @BBL P3C',
      'Generic PLA @BBL P3C',
      'Snapmaker PLA',
      'Snapmaker PLA',
      'Snapmaker PLA',
      'Bambu PLA Basic @BBL P3C',
      'Bambu PLA Basic @BBL P3C',
    ]);
    expect(block(s, 'filament_flow_ratio', 2)).toEqual(['0.931', '0.98']);
    expect(block(s, 'filament_max_volumetric_speed', 0)).toEqual(['25', '40']);
    expect(s.different_settings_to_system[3]).toBe('filament_flow_ratio');
    expect(s.inherits_group[3]).toBe('Generic PLA @BBL P3C');
    // without a Bambu PLA in the set, a mixed slot is its first component's (mix 1+2: the black)
    const none = build({ ...BUILTIN_SET, filaments: [k, m, c, y] });
    expect(none.filament_settings_id.slice(4)).toEqual([
      'Generic PLA @BBL P3C',
      'Generic PLA @BBL P3C',
      'Generic PLA @BBL P3C',
    ]);
  });

  it("another printer's file names its own presets with its values", () => {
    const s = buildProjectSettings(
      modelTemplate('bambu-x1-carbon'),
      plan,
      BUILTIN_SET,
      true,
    ) as Record<string, string[]>;
    expect(s.filament_settings_id.slice(0, 5)).toEqual([
      'Snapmaker PLA',
      'Snapmaker PLA',
      'Snapmaker PLA',
      'Overture PLA @BBL X1C',
      'Bambu PLA Basic @BBL X1C',
    ]);
    expect(s.inherits_group[1]).toBe('Generic PLA');
    expect(block(s, 'filament_flow_ratio', 0)).toEqual(['0.931', '0.98']);
    expect(block(s, 'filament_ids', 3)).toEqual(['GFL04']);
    expect(block(s, 'filament_vendor', 3)).toEqual(['Overture']);
  });

  it('an uploaded project keeps its own presets for its PLA filaments', () => {
    const tpl = templateOf(P3C_PROFILE);
    const s = buildProjectSettings(tpl, plan, GENERIC_SET) as Record<
      string,
      string[]
    >;
    expect(s.filament_settings_id[0]).toBe('Snapmaker PLA');
  });
});
