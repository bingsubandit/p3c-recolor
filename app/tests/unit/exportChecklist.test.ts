import { describe, expect, it } from 'vitest';
import { buildChecklist, settingLines } from '../../src/lib/exportChecklist';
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
  it('lists every slot with how many colors use it and flags unused ones', () => {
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
    expect(settingLines({ layer_height: ['0.12'] })).toEqual([
      { label: 'Layer height', value: '0.12 mm' },
    ]);
  });

  it('a calibrated set with reachable colors has no warnings', () => {
    const c = buildChecklist({ ...base, layers: [layer(1, [1])] });
    expect(c.warnings).toEqual([]);
  });

  it('warns about estimates, far colors and a see-through layer without a clear filament (exported opaque)', () => {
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
    expect(ids).toEqual(['trust', 'far', 'see-through-none']);
    expect(c.warnings.find((w) => w.id === 'far')!.text).toContain('#2');
    const t = c.warnings.find((w) => w.id === 'see-through-none')!.text;
    expect(t).toContain('exported opaque');
    expect(t).toContain('Add a clear or tinted filament');
    expect(c.studioSteps.join(' ')).not.toContain('see-through');
  });

  it('a see-through layer with a filament says its infill and that the color is an estimate', () => {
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

  it('refuses a set with a non-PLA filament and says so first', () => {
    const fs = cmykw.map((f, i) => (i === 0 ? { ...f, material: 'PETG' } : f));
    const c = buildChecklist({
      ...base,
      filaments: fs,
      layers: [layer(1, [1])],
    });
    expect(c.warnings[0]).toMatchObject({ id: 'blocked', level: 'stop' });
  });

  it('reminds to load an opaque black where black is used', () => {
    const c = buildChecklist({ ...base, layers: [layer(1, [4])] });
    expect(c.slots[3].hint).toMatch(/opaque black/);
    expect(c.slots[0].hint).toBeUndefined();
    const none = buildChecklist({ ...base, layers: [layer(1, [1])] });
    expect(none.slots[3].hint).toBeUndefined();
  });

  it('never uses the word role', () => {
    const c = buildChecklist({
      ...base,
      trust: estimate,
      layers: [layer(1, [4]), layer(2, [1, 2], 9)],
    });
    expect(JSON.stringify(c)).not.toMatch(/\brole\b/i);
  });
});
