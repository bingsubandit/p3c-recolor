import { afterEach, beforeEach, describe, expect, it } from 'vitest';
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { BUILTIN_SET, type FilamentSet, type SetFilament } from './filaments';
import { calibrationSummary } from './filamentStatus';
import * as Cal from './calibration/store';
import * as Sets from './sets';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();

beforeEach(() => mem.clear());
afterEach(async () => {
  Sets.setSetupObserver(null);
  await Sets.resetSetupForTests({ old: true });
});

const rename =
  (slot: number, name: string) =>
  (fs: SetFilament[]): SetFilament[] =>
    fs.map((f) => (f.slot === slot ? { ...f, name } : f));
const customSets = () => Sets.allSets().filter((s) => !s.builtin);

describe('editing filaments does not pile up copies', () => {
  it('the first edit of the built-in set makes one custom set; further edits change that set', async () => {
    const a = await Sets.editActiveSet(rename(5, 'Ivory'));
    expect(customSets()).toHaveLength(1);
    const b = await Sets.editActiveSet(rename(4, 'Jet'));
    expect(customSets()).toHaveLength(1);
    expect(b.id).toBe(a.id);
    expect(Sets.activeSet().filaments.map((f) => f.name)).toEqual([
      'Cyan',
      'Magenta',
      'Yellow',
      'Jet',
      'Ivory',
    ]);
  });

  it('an edit that changes nothing makes no set', async () => {
    await Sets.editActiveSet((fs) => fs);
    expect(customSets()).toHaveLength(0);
    expect(Sets.activeSet().builtin).toBe(true);
  });

  it('editing back to the built-in set selects it and keeps the custom set', async () => {
    const mine = await Sets.editActiveSet(rename(5, 'Ivory'));
    const back = await Sets.editActiveSet(
      rename(5, BUILTIN_SET.filaments[4].name),
    );
    expect(back.id).toBe(BUILTIN_SET.id);
    expect(Sets.activeSet().builtin).toBe(true);
    expect(customSets().map((s) => s.id)).toEqual([mine.id]);
    expect(customSets()[0].filaments[4].name).toBe('Ivory');
  });

  it('an edit that equals another saved set selects it and leaves the edited set as it was', async () => {
    const a = await Sets.editActiveSet(rename(5, 'Ivory'));
    await Sets.selectSet(BUILTIN_SET.id);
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
    expect(customSets()).toHaveLength(2);
    expect(
      Sets.allSets().find((s) => s.id === 'other')!.filaments[3].name,
    ).toBe('Jet');
  });

  it('a different slot order is a different set', async () => {
    await Sets.editActiveSet(rename(5, 'Ivory'));
    await Sets.selectSet(BUILTIN_SET.id);
    const swapped = await Sets.editActiveSet((fs) => [
      fs[1],
      fs[0],
      ...fs.slice(2),
    ]);
    expect(customSets()).toHaveLength(2);
    expect(Sets.activeSet().id).toBe(swapped.id);
  });

  it('a different hex, TD or filament count is a different set', async () => {
    await Sets.editActiveSet(rename(5, 'Ivory'));
    await Sets.selectSet(BUILTIN_SET.id);
    await Sets.editActiveSet((fs) =>
      fs.map((f) => (f.slot === 5 ? { ...f, name: 'Ivory', td: 7 } : f)),
    );
    expect(customSets()).toHaveLength(2);
    await Sets.selectSet(BUILTIN_SET.id);
    await Sets.editActiveSet((fs) => fs.slice(0, 4));
    expect(customSets()).toHaveLength(3);
  });

  it('sets that are already duplicates are kept, none is merged or overwritten', async () => {
    const a = await Sets.editActiveSet(rename(5, 'Ivory'));
    const dup: FilamentSet = { ...a, id: 'dup', name: 'Same again' };
    await Sets.saveSet(dup);
    expect(customSets()).toHaveLength(2);
    // no change: nothing happens, whichever of the two is active
    await Sets.editActiveSet((fs) => fs);
    expect(Sets.activeSet().id).toBe('dup');
    // a real edit changes only the active one
    await Sets.editActiveSet(rename(4, 'Jet'));
    expect(customSets()).toHaveLength(2);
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
    expect(await steps(() => Sets.editActiveSet(rename(5, 'Ivory')))).toBe(1);
    const id = Sets.activeSet().id;
    expect(
      await steps(() =>
        Sets.editActiveSet(rename(5, BUILTIN_SET.filaments[4].name)),
      ),
    ).toBe(1);
    expect(await steps(() => Sets.selectSet(id))).toBe(1);
    expect(await steps(() => Sets.renameSet(id, 'Mine'))).toBe(1);
    expect(await steps(() => Sets.deleteSet(id))).toBe(1);
  });
});

describe('renaming and deleting sets', () => {
  it('rename changes the name only, keeps the filaments, and refuses an empty name or the built-in set', async () => {
    const a = await Sets.editActiveSet(rename(5, 'Ivory'));
    await Sets.renameSet(a.id, '  Mine  ');
    expect(Sets.activeSet()).toMatchObject({ id: a.id, name: 'Mine' });
    expect(Sets.activeSet().filaments).toEqual(a.filaments);
    await Sets.renameSet(a.id, '   ');
    expect(Sets.activeSet().name).toBe('Mine');
    await Sets.renameSet(BUILTIN_SET.id, 'Renamed');
    expect(Sets.allSets()[0].name).toBe(BUILTIN_SET.name);
  });

  it('deleting a set keeps the calibrations of its filaments', async () => {
    const a = await Sets.editActiveSet(rename(5, 'Ivory'));
    await Sets.recordFit(Cal.currentModel());
    const calibrated = (s: FilamentSet) =>
      Sets.calibrationStatus(s).map((x) => x.calibrated);
    const before = calibrated(a);
    expect(before).toEqual([true, true, true, true, true]);
    await Sets.deleteSet(a.id);
    expect(customSets()).toHaveLength(0);
    expect(calibrated(BUILTIN_SET).slice(0, 4)).toEqual(before.slice(0, 4));
    // the same filaments in a new set find their optics again
    await Sets.saveSet({ ...a, id: 'again' });
    expect(calibrated(Sets.activeSet())).toEqual(before);
  });
});

describe('calibrationSummary', () => {
  it('says the newest date, a count, or estimates only', () => {
    const c = (fittedAt?: string) => ({ calibrated: true, fittedAt });
    expect(
      calibrationSummary([
        c('2026-12-10T08:00:00.000Z'),
        c('2026-12-02T08:00:00.000Z'),
      ]),
    ).toBe('calibrated 2026-12-10');
    expect(calibrationSummary([c('built-in')])).toBe('calibrated');
    expect(
      calibrationSummary([
        c('2026-12-10T08:00:00.000Z'),
        { calibrated: false },
      ]),
    ).toBe('1 of 2 filaments calibrated');
    expect(calibrationSummary([{ calibrated: false }])).toBe('estimates only');
  });
});
