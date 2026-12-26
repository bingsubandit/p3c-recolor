// Saved data of builds that asked for the number of print heads (and which of them print colour) loads without
// loss: the count and the roles are ignored, the count follows the filament set.
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  builtinModel,
  ownerTable,
} from '../../tests/fixtures/historical/ownerFit';

vi.mock('./filaments', async (orig) => {
  const m = await orig<typeof import('./filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

import * as Sets from './sets';
import * as Cal from './calibration/store';
import { P3C_PROFILE, printerKey } from './printers';
import { migrateLegacy } from './userState/migrate';
import { parseUserState } from './userState/schema';
import { KEYS } from './state/storage';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();
afterEach(async () => {
  mem.clear();
  await Sets.resetSetupForTests({ old: true });
});

const IDS = ['bambu-p3c-heads', 'bambu-p3c-6head', 'bambu-p3c-6head-colour'];
const ROLES = [
  undefined,
  ['colour', 'other', 'colour', 'colour', 'colour', 'colour'],
];
const CASES = IDS.flatMap((id) => ROLES.map((roles) => ({ id, roles })));

const printer = (id: string, roles: string[] | undefined) => ({
  id,
  name: 'Bambu Lab P3C, 6 heads',
  physicalSlots: 6,
  maxMixComponents: 3,
  modelId: 'bambu-p3c',
  builtin: true,
  fixedSlots: true,
  ...(roles ? { slotRoles: roles } : {}),
});
const mySet = (n: number) => ({
  id: 'set-a',
  name: 'Mine',
  filaments: Array.from({ length: n }, (_, i) => ({
    slot: i + 1,
    name: `F${i + 1}`,
    hex: `#${i}0${i}0${i}0`,
  })),
});
const storeSetup = (
  id: string,
  roles: string[] | undefined,
  n: number,
  setId = 'set-a',
) =>
  mem.set(
    KEYS.setup,
    JSON.stringify({
      printers: [printer(id, roles)],
      sets: [mySet(n)],
      printerId: id,
      setId,
    }),
  );

describe.each(CASES)('saved $id, roles $roles', ({ id, roles }) => {
  it.each([3, 6, 7])(
    'loads a %i-filament set in slots derived from it',
    async (n) => {
      storeSetup(id, roles, n);
      await Sets.restoreSetup();
      const p = Sets.activePrinter();
      expect(p.physicalSlots).toBe(Math.max(5, n));
      expect(p.modelId).toBe('bambu-p3c');
      expect(p.name).toBe('Bambu Lab P3C');
      expect(p).not.toHaveProperty('slotRoles');
      expect(p).not.toHaveProperty('fixedSlots');
      expect(printerKey(p)).toBe(printerKey(P3C_PROFILE));
      expect(Sets.allPrinters().map((x) => x.id)).not.toContain(id);
      expect(Sets.activeSet().filaments).toEqual(
        expect.arrayContaining(
          mySet(n).filaments.map((f) => expect.objectContaining(f)),
        ),
      );
      expect(Sets.activeSet().filaments).toHaveLength(n);
      expect(Sets.setupProblems()).toEqual([]);
    },
  );

  it('keeps the calibration in effect', async () => {
    const c: Cal.Calibration = {
      model: builtinModel(),
      table: ownerTable,
      meta: {
        fittedAt: '2026-12-10T10:00:00.000Z',
        identity: Sets.setIdentity(Sets.activeSet()),
      },
    };
    mem.set(Cal.STORAGE_KEY, JSON.stringify(Cal.toFile(c)));
    storeSetup(id, roles, 3, 'cmykw');
    await Sets.restoreSetup();
    expect(Cal.currentCalibration()).not.toBeNull();
    expect(Sets.calibrationStatus().filter((s) => s.calibrated)).toHaveLength(
      Sets.activeSet().filaments.length,
    );
  });

  it('is left out of the user state, and of a user-state file', () => {
    const setup = {
      printers: [printer(id, roles)],
      sets: [mySet(6)],
      printerId: id,
      setId: 'set-a',
    };
    const { state } = migrateLegacy(
      { [KEYS.setup]: JSON.stringify(setup) },
      '2026-12-23T00:00:00.000Z',
    );
    expect(state.printers.map((p) => p.id)).toEqual(['bambu-p3c']);
    expect(state.active).toEqual({
      printerId: 'bambu-p3c',
      loadoutId: 'set-a',
    });
    expect(state.loadouts.find((l) => l.id === 'set-a')?.heads).toHaveLength(6);
    const parsed = parseUserState({
      ...state,
      printers: [...state.printers, { id, name: 'old', heads: 6 }],
      loadouts: state.loadouts.map((l) => ({ ...l, printerId: id })),
      active: { printerId: id, loadoutId: 'set-a' },
    });
    expect(JSON.stringify(parsed)).not.toContain(id + '"');
  });

  it('loads from a setup file without adding a printer', () => {
    Sets.importSetup(
      JSON.stringify({
        kind: 'setup',
        printers: [printer(id, roles)],
        sets: [mySet(6)],
      }),
    );
    expect(Sets.allPrinters().map((p) => p.id)).toEqual(['bambu-p3c']);
    expect(
      Sets.allSets().find((s) => s.id === 'set-a')?.filaments,
    ).toHaveLength(6);
  });
});
