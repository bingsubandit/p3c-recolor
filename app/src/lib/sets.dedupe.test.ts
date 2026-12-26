import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { BUILTIN_SET, type FilamentSet, type SetFilament } from './filaments';
import * as Cal from './calibration/store';
import * as Sets from './sets';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();

beforeEach(async () => {
  await Sets.resetSetupForTests({ old: true });
  mem.clear();
});
afterEach(async () => {
  Sets.setSetupObserver(null);
  await Sets.resetSetupForTests({ old: true });
});

const rename =
  (slot: number, name: string) =>
  (fs: SetFilament[]): SetFilament[] =>
    fs.map((f) => (f.slot === slot ? { ...f, name } : f));
const others = () => Sets.allSets().filter((s) => s.id !== BUILTIN_SET.id);
const old = () => Sets.allSets().find((s) => s.id === BUILTIN_SET.id)!;
/** A copy of the old set with an edit, the old set left as it was. */
const variant = async (slot: number, name: string) => {
  await Sets.selectSet(BUILTIN_SET.id);
  await Sets.copySet(Sets.activeSet(), 'Copy');
  await Sets.editActiveSet(rename(slot, name));
  return Sets.activeSet();
};

describe('editing filaments does not pile up copies', () => {
  it('every edit changes the set itself', async () => {
    const a = await Sets.editActiveSet(rename(5, 'Ivory'));
    const b = await Sets.editActiveSet(rename(4, 'Jet'));
    expect(a.id).toBe(BUILTIN_SET.id);
    expect(b.id).toBe(a.id);
    expect(Sets.allSets()).toHaveLength(1);
    expect(Sets.activeSet().filaments.map((f) => f.name)).toEqual([
      'Cyan',
      'Magenta',
      'Yellow',
      'Jet',
      'Ivory',
    ]);
  });

  it('an edit that changes nothing does nothing', async () => {
    const before = Sets.activeSet();
    await Sets.editActiveSet((fs) => fs);
    expect(Sets.allSets()).toHaveLength(1);
    expect(Sets.activeSet()).toBe(before);
  });

  it('an edit that equals another saved set selects it and leaves the edited set as it was', async () => {
    const a = await variant(5, 'Ivory');
    // a second set that is not a copy of the first, then edit it into the first one
    const b: FilamentSet = {
      ...a,
      id: 'other',
      name: 'Other',
      filaments: a.filaments.map((f) =>
        f.slot === 4 ? { ...f, name: 'Jet' } : { ...f },
      ),
    };
    await Sets.saveSet(b);
    expect(Sets.activeSet().id).toBe('other');
    const now = await Sets.editActiveSet(
      rename(4, BUILTIN_SET.filaments[3].name),
    );
    expect(now.id).toBe(a.id);
    expect(Sets.activeSet().id).toBe(a.id);
    expect(others()).toHaveLength(2);
    expect(
      Sets.allSets().find((s) => s.id === 'other')!.filaments[3].name,
    ).toBe('Jet');
    expect(old().filaments).toEqual(BUILTIN_SET.filaments);
  });

  it('a different slot order, hex, TD or filament count is a different set', async () => {
    await variant(5, 'Ivory');
    await Sets.selectSet(BUILTIN_SET.id);
    await Sets.copySet(Sets.activeSet(), 'Swapped');
    const id = Sets.activeSet().id;
    await Sets.editActiveSet((fs) => [fs[1], fs[0], ...fs.slice(2)]);
    expect(Sets.activeSet().id).toBe(id);
    await Sets.selectSet(BUILTIN_SET.id);
    await Sets.copySet(Sets.activeSet(), 'Other TD');
    const td = Sets.activeSet().id;
    await Sets.editActiveSet((fs) =>
      fs.map((f) => (f.slot === 5 ? { ...f, name: 'Ivory', td: 7 } : f)),
    );
    expect(Sets.activeSet().id).toBe(td);
    await Sets.selectSet(BUILTIN_SET.id);
    await Sets.copySet(Sets.activeSet(), 'Four');
    const four = Sets.activeSet().id;
    await Sets.editActiveSet((fs) => fs.slice(0, 4));
    expect(Sets.activeSet().id).toBe(four);
    expect(others()).toHaveLength(4);
  });

  it('sets that are already duplicates are kept, none is merged or overwritten', async () => {
    const a = await variant(5, 'Ivory');
    const dup: FilamentSet = { ...a, id: 'dup', name: 'Same again' };
    await Sets.saveSet(dup);
    expect(others()).toHaveLength(2);
    // no change: nothing happens, whichever of the two is active
    await Sets.editActiveSet((fs) => fs);
    expect(Sets.activeSet().id).toBe('dup');
    // a real edit changes only the active one
    await Sets.editActiveSet(rename(4, 'Jet'));
    expect(others()).toHaveLength(2);
    expect(Sets.allSets().find((s) => s.id === a.id)!.filaments[3].name).toBe(
      'Black',
    );
    expect(Sets.activeSet().id).toBe('dup');
  });

  it('every action is one undo step: edit, selection by equality, rename, delete', async () => {
    const seen: { label: string | null; first: boolean }[] = [];
    Sets.setSetupObserver(({ label, first }) => seen.push({ label, first }));
    const steps = async (fn: () => Promise<unknown>) => {
      seen.length = 0;
      await fn();
      return seen.filter((c) => c.first).length;
    };
    const mine = await variant(5, 'Ivory');
    await Sets.selectSet(BUILTIN_SET.id);
    // an edit into the other set selects it
    expect(await steps(() => Sets.editActiveSet(rename(5, 'Ivory')))).toBe(1);
    expect(Sets.activeSet().id).toBe(mine.id);
    expect(await steps(() => Sets.selectSet(BUILTIN_SET.id))).toBe(1);
    expect(await steps(() => Sets.renameSet(mine.id, 'Mine'))).toBe(1);
    expect(await steps(() => Sets.deleteSet(mine.id))).toBe(1);
  });
});

describe('renaming and deleting sets', () => {
  it('rename changes the name only, keeps the filaments, and refuses an empty name', async () => {
    const a = await variant(5, 'Ivory');
    await Sets.renameSet(a.id, '  Mine  ');
    expect(Sets.activeSet()).toMatchObject({ id: a.id, name: 'Mine' });
    expect(Sets.activeSet().filaments).toEqual(a.filaments);
    await Sets.renameSet(a.id, '   ');
    expect(Sets.activeSet().name).toBe('Mine');
    await Sets.renameSet(BUILTIN_SET.id, 'Renamed');
    expect(old().name).toBe('Renamed');
  });

  it('deleting a set keeps the calibrations of its filaments', async () => {
    const a = await variant(5, 'Ivory');
    await Sets.recordFit(Cal.currentModel());
    const calibrated = (s: FilamentSet) =>
      Sets.calibrationStatus(s).map((x) => x.calibrated);
    const before = calibrated(a);
    expect(before).toEqual([true, true, true, true, true]);
    await Sets.deleteSet(a.id);
    expect(others()).toHaveLength(0);
    expect(calibrated(old()).slice(0, 4)).toEqual(before.slice(0, 4));
    // the same filaments in a new set find their optics again
    await Sets.saveSet({ ...a, id: 'again' });
    expect(calibrated(Sets.activeSet())).toEqual(before);
  });
});
