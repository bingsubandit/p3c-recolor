import { describe, expect, it } from 'vitest';
import type { SetFilament } from '../filaments';
import { searchFilaments } from './openprinttag';
import {
  blankForm,
  formOf,
  formProblems,
  fromEntry,
  fromForm,
} from './slotEdit';

const cur: SetFilament = {
  slot: 2,
  id: 'abc',
  brand: 'B',
  name: 'Magenta',
  hex: '#EC008C',
  td: 3,
  // an old saved filament that still carries the removed opaqueDark field
  ...({ opaqueDark: false } as object),
};

describe('slot edit helpers', () => {
  it('a database entry becomes a new filament: no id, no optics, material kept', () => {
    const e = searchFilaments('prusament', { limit: 200 }).find(
      (x) => x.td !== undefined,
    )!;
    const f = fromEntry(4, e);
    expect(f).toMatchObject({
      slot: 4,
      brand: e.brand,
      name: e.name,
      td: e.td,
    });
    expect(f.hex).toBe(e.hex);
    expect(f.material).toBe(e.material);
    expect(f.id).toBeUndefined();
  });
  it('an entry without TD leaves it out (estimated later)', () => {
    const e = searchFilaments('', { limit: 5000 }).find(
      (x) => x.td === undefined,
    )!;
    expect('td' in fromEntry(1, e)).toBe(false);
  });
  it('editing keeps the stored id only while colour and TD are unchanged', () => {
    const same = fromForm(2, { ...formOf(cur), name: 'Magenta 2' }, cur);
    expect(same).toMatchObject({ id: 'abc', td: 3 });
    expect('opaqueDark' in same).toBe(false);
    const newTd = fromForm(2, { ...formOf(cur), td: '2' }, cur);
    expect(newTd.id).toBeUndefined();
    expect('opaqueDark' in newTd).toBe(false);
    const newHex = fromForm(2, { ...formOf(cur), hex: '#ff00ff' }, cur);
    expect(newHex.id).toBeUndefined();
  });
  it('a new custom filament: empty TD stays unknown; see-through is stored', () => {
    const f = fromForm(5, {
      ...blankForm(),
      name: ' Smoke ',
      hex: '#555555',
      see: true,
      attenuation: '1.2',
    });
    expect(f.name).toBe('Smoke');
    expect('td' in f).toBe(false);
    expect(f.transparency).toEqual({ kind: 'tinted', attenuationMm: 1.2 });
    const opaque = fromForm(5, { ...blankForm(), name: 'X' });
    expect('transparency' in opaque).toBe(false);
  });
  it('see-through: clear or tinted follows the colour; a saved kind stays until the colour changes', () => {
    const form = { ...blankForm(), name: 'X', see: true };
    expect(fromForm(1, { ...form, hex: '#f4f4f4' }).transparency).toEqual({
      kind: 'clear',
    });
    expect(fromForm(1, { ...form, hex: '#2a6fd0' }).transparency).toEqual({
      kind: 'tinted',
    });
    // saved as tinted although its colour reads as clear
    const prev: SetFilament = {
      slot: 1,
      name: 'Frost',
      hex: '#f4f4f4',
      transparency: { kind: 'tinted', attenuationMm: 2 },
    };
    const renamed = fromForm(1, { ...formOf(prev), name: 'Frost 2' }, prev);
    expect(renamed.transparency).toEqual(prev.transparency);
    const recoloured = fromForm(1, { ...formOf(prev), hex: '#ffffff' }, prev);
    expect(recoloured.transparency).toEqual({
      kind: 'clear',
      attenuationMm: 2,
    });
  });
  it('says in words what is wrong with the form', () => {
    expect(formProblems(blankForm())).toEqual(['Give the filament a name.']);
    expect(
      formProblems({ ...blankForm(), name: 'X', hex: 'red', td: '-1' }),
    ).toHaveLength(2);
    expect(formProblems({ ...blankForm(), name: 'X', td: '' })).toEqual([]);
  });
});
