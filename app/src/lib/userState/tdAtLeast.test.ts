// "TD at least 100" is display only, like the label of where a TD came from: it is stored and travels in files, but
// takes no part in a filament's identity or in any comparison.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PRESETS, type FilamentSet } from '../filaments';
import * as Sets from '../sets';
import { KEYS } from '../state/storage';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import {
  applyImport,
  exportUserStateText,
  planImport,
  readUserStateFile,
} from './file';
import { filamentKey, identityOfLegacy } from './identity';
import { hydrateFromStoredUserState, writeUserState } from './runtime';
import { buildUserStateFromLegacy } from './store';

const mem = installMemStorage({ enumerable: true });
beforeEach(() => mem.clear());
afterEach(async () => {
  await Sets.resetSetupForTests();
});

const marked = (): FilamentSet => {
  const s: FilamentSet = JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'my-cmy' }),
  );
  s.filaments[0] = { ...s.filaments[0], td: 100, tdAtLeast: true };
  s.filaments[1] = { ...s.filaments[1], td: 3 };
  return s;
};
const mySet = () => Sets.allSets().find((s) => s.id === 'my-cmy')!;
const flags = () => mySet().filaments.map((f) => f.tdAtLeast);
const MARKED = [true, undefined, undefined];

describe('the TD "at least" flag', () => {
  it('stays after a reload of the stored setup', async () => {
    await Sets.saveSet(marked());
    const stored = mem.get(KEYS.setup)!;
    await Sets.resetSetupForTests();
    mem.clear();
    mem.set(KEYS.setup, stored);
    await Sets.restoreSetup();
    expect(flags()).toEqual(MARKED);
  });

  it('stays through a saved and loaded setup file of the sets and printers', async () => {
    await Sets.saveSet(marked());
    const file = Sets.exportSetup();
    await Sets.resetSetupForTests();
    Sets.importSetup(file);
    expect(flags()).toEqual(MARKED);
  });

  it('is kept in the stored user state and in a saved and loaded setup file', async () => {
    await Sets.saveSet(marked());
    const { state } = await buildUserStateFromLegacy();
    expect(state.filaments.filter((f) => f.tdAtLeast).map((f) => f.td)).toEqual(
      [100],
    );

    await writeUserState();
    const text = await exportUserStateText();
    const stored = mem.get(KEYS.userState)!;
    mem.clear();
    mem.set(KEYS.userState, stored);
    await Sets.resetSetupForTests();
    expect(await hydrateFromStoredUserState()).toBe(true);
    expect(flags()).toEqual(MARKED);

    mem.clear();
    await Sets.resetSetupForTests();
    await applyImport(await planImport(readUserStateFile(text)), false);
    expect(flags()).toEqual(MARKED);
  }, 60_000);

  it('a file without it loads unchanged; a value that is not true is dropped', async () => {
    await Sets.saveSet(marked());
    const parsed = JSON.parse(await exportUserStateText());
    const plain = structuredClone(parsed);
    const odd = structuredClone(parsed);
    for (const f of plain.filaments) delete f.tdAtLeast;
    let n = 0;
    for (const f of odd.filaments)
      if (f.tdAtLeast) ((f.tdAtLeast = 'yes'), n++);
    expect(n).toBeGreaterThan(0);
    for (const file of [plain, odd]) {
      mem.clear();
      await Sets.resetSetupForTests();
      const incoming = readUserStateFile(JSON.stringify(file));
      expect(incoming.filaments.every((f) => f.tdAtLeast === undefined)).toBe(
        true,
      );
      await applyImport(await planImport(incoming), false);
      expect(flags()).toEqual([undefined, undefined, undefined]);
      expect(mySet().filaments.map((f) => f.td)).toEqual(
        marked().filaments.map((f) => f.td),
      );
    }
  }, 60_000);

  it('is not part of identity, of the estimate, of a file import plan or of a setup conflict', async () => {
    const withFlag = marked();
    const without: FilamentSet = {
      ...withFlag,
      filaments: withFlag.filaments.map(({ tdAtLeast: _a, ...f }) => f),
    };
    expect(
      withFlag.filaments.map((f) => filamentKey(identityOfLegacy(f))),
    ).toEqual(without.filaments.map((f) => filamentKey(identityOfLegacy(f))));
    expect(Sets.estimateKey(withFlag)).toBe(Sets.estimateKey(without));
    expect(Sets.setIdentity(withFlag)).toBe(Sets.setIdentity(without));

    await Sets.saveSet(without);
    const incoming = readUserStateFile(
      (await exportUserStateText()).replace(
        /"td": ?100/,
        '"tdAtLeast": true, "td": 100',
      ),
    );
    expect((await planImport(incoming)).notes).toEqual([]);

    const file = Sets.exportSetup();
    await Sets.saveSet(withFlag);
    expect(Sets.setupImportConflicts(file)).toEqual([]);
  }, 60_000);
});
