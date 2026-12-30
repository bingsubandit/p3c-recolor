// The one list of warnings (lib/warnings.ts), and the mixed-type rule it replaces: every filament may be mixed.
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SET,
  PRESETS,
  recipePlanFor,
  type FilamentSet,
  type SetFilament,
} from './filaments';
import { appWarnings, canAddSpool } from './warnings';
import { P3C_PROFILE } from './printers';

const [CYAN, MAGENTA, YELLOW, BLACK, WHITE] = BUILTIN_SET.filaments;
const set = (...fs: Omit<SetFilament, 'slot'>[]): FilamentSet => ({
  id: 'w',
  name: 'w',
  filaments: fs.map((f, i) => ({ ...f, slot: i + 1 })),
});
const petg = (f: SetFilament) => ({ ...f, material: 'PETG' });
const ids = (s: FilamentSet, o = {}) =>
  appWarnings({ set: s, canAdd: true, ...o }).map((w) => w.id);

describe('warnings', () => {
  it('says nothing about the usual set', () => {
    expect(ids(BUILTIN_SET)).toEqual([]);
  });

  it('warns once when a set mixes filament types, and marks the odd spool', () => {
    const s = set(CYAN, MAGENTA, petg(YELLOW), BLACK, WHITE);
    const [w, ...rest] = appWarnings({ set: s, canAdd: true });
    expect(rest).toEqual([]);
    expect(w.text).toBe('PLA + PETG may bond poorly');
    expect(w.slots).toEqual([3]);
    expect(w.action).toEqual({ label: 'Change filament', slot: 3 });
    // one type only, PETG or PLA: nothing to say
    expect(ids(set(petg(CYAN), petg(WHITE)))).toEqual([]);
  });

  it('every filament is in the mixes, whatever its type', () => {
    const s = set(CYAN, petg(YELLOW), WHITE);
    expect(recipePlanFor(s).count).toBe(
      recipePlanFor(set(CYAN, YELLOW, WHITE)).count,
    );
  });

  it('says when only one filament is left to mix', () => {
    const one = set(
      CYAN,
      { ...MAGENTA, calibrationOnly: true },
      { ...WHITE, calibrationOnly: true },
    );
    expect(ids(one)).toEqual(['one-to-mix']);
  });

  it('a set without white in the mixes is a choice, not a warning', () => {
    expect(ids(PRESETS.find((p) => p.id === 'cmy')!)).toEqual([]);
    expect(ids(set(CYAN, MAGENTA, YELLOW, BLACK))).toEqual([]);
    const held = set(CYAN, MAGENTA, { ...WHITE, calibrationOnly: true });
    expect(ids(held)).toEqual([]);
  });

  it('see-through parts that print opaque: add a spool, or free the one kept for calibration', () => {
    const [full] = appWarnings({
      set: BUILTIN_SET,
      canAdd: false,
      opaqueSeeThrough: 1,
    });
    expect(full.action).toBeUndefined();
    const [add] = appWarnings({
      set: BUILTIN_SET,
      canAdd: true,
      opaqueSeeThrough: 2,
    });
    expect(add.text).toBe('2 transparent parts print opaque');
    expect(add.action).toEqual({ label: 'Add filament' });
    const held = set(CYAN, WHITE, {
      name: 'Clear',
      hex: '#eeeeee',
      transparency: { kind: 'clear' },
      calibrationOnly: true,
    });
    const [w] = appWarnings({ set: held, canAdd: true, opaqueSeeThrough: 1 });
    expect(w.action).toEqual({ label: 'Change filament', slot: 3 });
    expect(w.slots).toEqual([3]);
  });

  it('knows when the printer takes no more spools', () => {
    expect(canAddSpool(P3C_PROFILE, 1)).toBe(true);
    expect(canAddSpool(P3C_PROFILE, 1000)).toBe(false);
  });
});
