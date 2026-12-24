import { describe, expect, it } from 'vitest';
import {
  buildChecklist,
  settingLines,
  WALLS_NOTE,
} from '../../src/lib/exportChecklist';
import { PRESETS } from '../../src/lib/filaments';
import { trustState } from '../../src/lib/trust';
import p3c from '../../src/assets/p3c_project_settings.json';

const cmykw = PRESETS.find((p) => p.builtin)!.filaments;
const calibrated = trustState(
  cmykw.map((f) => ({
    slot: f.slot,
    name: f.name,
    calibrated: true,
    fittedAt: '2026-01-01',
  })),
);
const estimate = trustState([]);
const base = {
  filaments: cmykw,
  printerName: 'Bambu Lab P3C',
  settings: p3c as Record<string, unknown>,
  notes: [],
  trust: calibrated,
};
const layer = (id: number, slots: number[], de = 1) => ({
  id,
  de,
  recipe: { slots, ratios: slots.map(() => 1 / slots.length) },
});

describe('export checklist', () => {
  it('lists every slot with how many colours use it and flags unused ones', () => {
    const c = buildChecklist({
      ...base,
      layers: [layer(1, [1]), layer(2, [1, 3]), layer(3, [4])],
    });
    expect(c.slots).toHaveLength(5);
    expect(c.slots.map((s) => s.usedBy)).toEqual([2, 0, 1, 1, 0]);
    expect(c.mixedCount).toBe(1);
  });

  it('reads the print settings from the template, not from constants', () => {
    const lines = Object.fromEntries(
      settingLines(p3c as Record<string, unknown>).map((s) => [
        s.label,
        s.value,
      ]),
    );
    expect(lines['Layer height']).toBe('0.2 mm');
    expect(lines['Walls']).toBe('3');
    expect(lines['Infill']).toBe('5%');
    expect(lines['Top layers']).toBe('5');
    expect(lines['Bottom layers']).toBe('3');
    expect(lines['Print profile']).toBe('0.20mm CMYK');
    expect(lines['Flush into infill']).toBe('on');
    expect(settingLines({ layer_height: ['0.12'] })).toEqual([
      { label: 'Layer height', value: '0.12 mm' },
    ]);
  });

  it('a calibrated set with reachable colours has only the orientation and walls notes', () => {
    const c = buildChecklist({ ...base, layers: [layer(1, [1])] });
    expect(c.warnings.map((w) => w.id)).toEqual(['orientation', 'walls']);
  });

  it('the walls note is info on every export, and one stronger warning replaces it below 3 walls', () => {
    const walls = (settings: Record<string, unknown>) =>
      buildChecklist({
        ...base,
        settings,
        layers: [layer(1, [1])],
      }).warnings.filter((w) => w.id === 'walls');
    for (const s of [{}, { wall_loops: '3' }, { wall_loops: ['4'] }]) {
      const w = walls(s);
      expect(w).toHaveLength(1);
      expect(w[0]!.level).toBe('info');
      expect(w[0]!.text).toBe(WALLS_NOTE);
    }
    const few = walls({ wall_loops: '2' });
    expect(few).toHaveLength(1);
    expect(few[0]!.level).toBe('warn');
    expect(few[0]!.text).toContain('set to 2 walls');
  });

  it('warns about estimates, far colours and a see-through layer without a clear filament (exported opaque)', () => {
    const c = buildChecklist({
      ...base,
      trust: estimate,
      layers: [
        layer(1, [1]),
        layer(2, [2], 9),
        { ...layer(3, [3]), transparency: { kind: 'clear' as const } },
      ],
    });
    const ids = c.warnings.map((w) => w.id);
    expect(ids).toEqual([
      'trust',
      'far',
      'see-through-none',
      'orientation',
      'walls',
    ]);
    expect(c.warnings.find((w) => w.id === 'far')!.text).toContain('#2');
    const t = c.warnings.find((w) => w.id === 'see-through-none')!.text;
    expect(t).toContain('exported opaque');
    expect(t).toContain('Add a clear or tinted filament');
    expect(c.studioSteps.join(' ')).not.toContain('see-through');
  });

  it('a see-through layer with a filament says its infill and that the colour is an estimate', () => {
    const c = buildChecklist({
      ...base,
      layers: [
        layer(1, [1]),
        {
          ...layer(3, [5]),
          transparency: { kind: 'clear' as const },
          seeThroughSlot: 5,
        },
      ],
    });
    const w = c.warnings.find((x) => x.id === 'see-through')!;
    expect(w.text).toContain('100% infill');
    expect(w.text).toContain('Check the infill in Studio');
    expect(w.text).toContain('estimate, not calibrated');
    expect(w.text).not.toContain('preview setting only');
    expect(c.warnings.find((x) => x.id === 'see-through-none')).toBeUndefined();
    expect(c.studioSteps.join(' ')).toContain('100%');
  });

  it('does not block or warn about a non-PLA filament or add an opaque-black hint', () => {
    const fs = cmykw.map((f, i) => (i === 0 ? { ...f, material: 'PETG' } : f));
    const c = buildChecklist({
      ...base,
      filaments: fs,
      layers: [layer(1, [1]), layer(2, [4])],
    });
    expect(c.warnings.find((x) => x.id === 'blocked')).toBeUndefined();
    expect(c.warnings.some((x) => x.level === 'stop')).toBe(false);
    expect(JSON.stringify(c.slots)).not.toMatch(/opaque black/);
  });

  it('never uses the word role', () => {
    const c = buildChecklist({
      ...base,
      trust: estimate,
      layers: [layer(1, [4]), layer(2, [1, 2], 9)],
    });
    expect(JSON.stringify(c)).not.toMatch(/\brole\b/i);
  });

  it('lists the declared slots, not the spools, and names the unused numbers', () => {
    const five = buildChecklist({ ...base, layers: [layer(1, [1, 3])] });
    expect(five.studioSteps[1]).toContain('show 5 filaments');
    expect(five.studioSteps[1]).toContain('1 mixed colour');
    const six = buildChecklist({
      ...base,
      physicalSlots: base.filaments.length + 1,
      layers: [layer(1, [1])],
    });
    const n = base.filaments.length + 1;
    expect(six.studioSteps[1]).toContain(`show ${n} filaments`);
    expect(six.studioSteps[1]).toContain(`number ${n} is not used`);
    expect(six.studioSteps.join(' ')).not.toContain('spools');
  });

  it('orientation and walls are on every export, whatever else applies', () => {
    for (const extra of [
      {},
      { trust: estimate },
      { settings: {} },
      { settings: { wall_loops: '2' } },
      { layers: [] },
    ]) {
      const ids = buildChecklist({
        ...base,
        layers: [layer(1, [1])],
        ...extra,
      }).warnings.map((w) => w.id);
      expect(ids).toContain('orientation');
      expect(ids).toContain('walls');
    }
  });

  it('gives every note a few words, and far colours their pairs', () => {
    const fs = cmykw.map((f, i) => (i === 0 ? { ...f, material: 'PETG' } : f));
    const c = buildChecklist({
      ...base,
      filaments: fs,
      trust: estimate,
      notes: [
        { id: 'no-black', text: 'long' },
        { id: 'see-through', text: 'long' },
        { id: 'material', text: 'long' },
      ],
      settings: { wall_loops: '2' },
      layers: [
        { ...layer(2, [2], 9), target: '#ff0000', preview: '#cc3333' },
        { ...layer(3, [3]), transparency: { kind: 'clear' as const } },
      ],
    });
    const short = Object.fromEntries(c.warnings.map((w) => [w.id, w.short]));
    expect(short['trust']).toBe('Estimate only');
    expect(short['far']).toBe('1 colour will look different');
    expect(short['note-no-black']).toBe('No solid black: less exact');
    expect(short['note-material']).toContain('not PLA');
    expect(short['walls']).toBe('This file has 2: set 3 or more');
    expect(short['see-through-none']).toContain('needs a clear spool');
    expect(c.warnings.every((w) => w.short.length <= 80)).toBe(true);
    expect(c.warnings.find((w) => w.id === 'far')!.pairs).toEqual([
      { id: 2, model: '#ff0000', print: '#cc3333' },
    ]);
  });

  it('names the filament numbers that Studio lists without a spool', () => {
    const c = buildChecklist({
      ...base,
      physicalSlots: cmykw.length + 2,
      layers: [layer(1, [1])],
    });
    expect(c.unusedNumbers).toEqual([cmykw.length + 1, cmykw.length + 2]);
  });

  it('says what the export does with filaments kept for calibration only', () => {
    const fs = cmykw.map((f) =>
      f.hex.toLowerCase() === cmykw.at(-1)!.hex.toLowerCase()
        ? { ...f, calibrationOnly: true }
        : f,
    );
    const c = buildChecklist({
      ...base,
      filaments: fs,
      layers: [layer(1, [1])],
    });
    expect(c.warnings.find((w) => w.id === 'no-white')!.short).toBe(
      'No white: unmatched parts take the closest filament',
    );
    expect(c.slots.at(-1)!.calibrationOnly).toBe(true);
  });

  it('says when the only clear filament is kept for calibration', () => {
    const c = buildChecklist({
      ...base,
      filaments: [
        ...cmykw,
        {
          slot: 6,
          name: 'Clear',
          hex: '#eeeeee',
          transparency: { kind: 'clear' },
          calibrationOnly: true,
        },
      ],
      layers: [{ ...layer(1, [1]), transparency: { kind: 'clear' } }],
    });
    const w = c.warnings.find((x) => x.id === 'see-through-none')!;
    expect(w.short).toContain('for calibration only');
    expect(w.text).toContain('Use it in mixes (Setup)');
  });
});
