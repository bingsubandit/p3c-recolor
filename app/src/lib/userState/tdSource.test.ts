// The label of where a TD came from ("TD 4.2 · filamentcolors.xyz") is display only: it is stored and travels in
// files, but takes no part in a filament's identity or in any comparison.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fromForm } from '../filaments/slotEdit';
import { PRESETS, parseTdSource, type FilamentSet } from '../filaments';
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

const labelled = (): FilamentSet => {
  const s: FilamentSet = JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'my-cmy' }),
  );
  s.filaments[0] = { ...s.filaments[0], td: 4.2, tdSource: 'filamentcolors' };
  s.filaments[1] = { ...s.filaments[1], td: 3, tdSource: 'openprinttag' };
  return s;
};
const mySet = () => Sets.allSets().find((s) => s.id === 'my-cmy')!;
const labels = () => mySet().filaments.map((f) => f.tdSource);

describe('the TD source label', () => {
  it('is read only when it is one this version knows', () => {
    expect(parseTdSource('openprinttag')).toBe('openprinttag');
    expect(parseTdSource('filamentcolors')).toBe('filamentcolors');
    for (const x of ['other', '', 3, null, undefined, {}, ['openprinttag']])
      expect(parseTdSource(x)).toBeUndefined();
  });

  it('stays after a reload of the stored setup', async () => {
    await Sets.saveSet(labelled());
    const stored = mem.get(KEYS.setup)!;
    await Sets.resetSetupForTests();
    mem.clear();
    mem.set(KEYS.setup, stored);
    await Sets.restoreSetup();
    expect(labels()).toEqual(['filamentcolors', 'openprinttag', undefined]);
  });

  it('stays through a saved and loaded setup file of the sets and printers', async () => {
    await Sets.saveSet(labelled());
    const file = Sets.exportSetup();
    await Sets.resetSetupForTests();
    Sets.importSetup(file);
    expect(labels()).toEqual(['filamentcolors', 'openprinttag', undefined]);
  });

  it('is kept in the stored user state and in a saved and loaded setup file', async () => {
    await Sets.saveSet(labelled());
    const { state } = await buildUserStateFromLegacy();
    const tds = state.filaments.filter((f) => f.tdSource);
    expect(tds.map((f) => [f.td, f.tdSource]).sort()).toEqual([
      [3, 'openprinttag'],
      [4.2, 'filamentcolors'],
    ]);

    await writeUserState();
    const text = await exportUserStateText();
    const stored = mem.get(KEYS.userState)!;
    mem.clear();
    mem.set(KEYS.userState, stored);
    await Sets.resetSetupForTests();
    expect(await hydrateFromStoredUserState()).toBe(true);
    expect(labels()).toEqual(['filamentcolors', 'openprinttag', undefined]);

    mem.clear();
    await Sets.resetSetupForTests();
    await applyImport(await planImport(readUserStateFile(text)), false);
    expect(labels()).toEqual(['filamentcolors', 'openprinttag', undefined]);
  }, 60_000);

  it('a file or stored state without it loads unchanged; an unknown value is dropped', async () => {
    await Sets.saveSet(labelled());
    const parsed = JSON.parse(await exportUserStateText());
    const plain = structuredClone(parsed);
    const odd = structuredClone(parsed);
    for (const f of plain.filaments) delete f.tdSource;
    let n = 0;
    for (const f of odd.filaments) if (f.tdSource) f.tdSource = `x${n++}`;
    expect(n).toBeGreaterThan(0);
    for (const file of [plain, odd]) {
      mem.clear();
      await Sets.resetSetupForTests();
      const incoming = readUserStateFile(JSON.stringify(file));
      expect(incoming.filaments.every((f) => f.tdSource === undefined)).toBe(
        true,
      );
      await applyImport(await planImport(incoming), false);
      expect(labels()).toEqual([undefined, undefined, undefined]);
      expect(mySet().filaments.map((f) => f.td)).toEqual(
        labelled().filaments.map((f) => f.td),
      );
    }
  }, 60_000);

  it('is not part of identity, of a file import plan or of a setup conflict', async () => {
    const withLabel = labelled();
    const without: FilamentSet = {
      ...withLabel,
      filaments: withLabel.filaments.map(({ tdSource: _t, ...f }) => f),
    };
    expect(
      withLabel.filaments.map((f) => filamentKey(identityOfLegacy(f))),
    ).toEqual(without.filaments.map((f) => filamentKey(identityOfLegacy(f))));

    expect(Sets.estimateKey(withLabel)).toBe(Sets.estimateKey(without));
    expect(Sets.setIdentity(withLabel)).toBe(Sets.setIdentity(without));
    await Sets.saveSet(without);
    const incoming = readUserStateFile(
      (await exportUserStateText()).replace(
        /"td": ?4\.2/,
        '"tdSource": "filamentcolors", "td": 4.2',
      ),
    );
    expect((await planImport(incoming)).notes).toEqual([]);

    const file = Sets.exportSetup();
    await Sets.saveSet(withLabel);
    expect(Sets.setupImportConflicts(file)).toEqual([]);
  }, 60_000);

  it('editing the TD by hand drops it; editing anything else keeps it', () => {
    const prev = labelled().filaments[0];
    const form = (td: string, name = prev.name) => ({
      brand: prev.brand ?? '',
      name,
      hex: prev.hex,
      td,
      material: 'PLA',
      see: 'opaque' as const,
      attenuation: '',
    });
    expect(fromForm(1, form('4.2', 'renamed'), prev).tdSource).toBe(
      'filamentcolors',
    );
    expect(fromForm(1, form('4.3'), prev).tdSource).toBeUndefined();
  });
});
