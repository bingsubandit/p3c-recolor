// What the app writes today, read back through the same entry points the app uses: browser storage at the next start,
// and a saved setup file on an empty browser.
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import * as Cal from '../calibration/store';
import * as Corr from '../corrections';
import { PRESETS, type FilamentSet } from '../filaments';
import { cloneModel } from '../lightmodel/model';
import { predictedLin } from '../optimizer';
import * as Sets from '../sets';
import { loadSession, saveSession, emptySession } from '../state/session';
import {
  applyImport,
  exportUserStateText,
  holdsHeldCorrections,
  planImport,
  readUserStateFile,
} from './file';
import { OTHER_VERSION_MESSAGE } from '../oldData';
import { writeUserState } from './runtime';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { installMemStorage } from '../../../tests/helpers/memStorage';

const mem = installMemStorage({ enumerable: true });
const { stores } = installFakeIdb();
const empty = async () => {
  await Sets.resetSetupForTests();
  mem.clear();
  stores.get('kv')?.clear();
  Corr.loadPersisted();
};
afterEach(empty);
afterAll(removeFakeIdb);

const RECIPE = { slots: [1, 2], ratios: [0.5, 0.5] };
const held = () => ({
  sets: Sets.allSets(),
  active: Sets.activeSet().id,
  status: Sets.calibrationStatus().map((s) => [s.calibrated, s.fittedAt]),
  model: JSON.stringify(Sets.composeModel(Sets.activeSet())),
  colour: predictedLin(RECIPE, 90),
  table: Cal.currentTable().recipes.length,
  corrections: Corr.count(),
});

async function ownSetup(): Promise<void> {
  const cmy: FilamentSet = JSON.parse(
    JSON.stringify({ ...PRESETS.find((p) => p.id === 'cmy')!, id: 'my-cmy' }),
  );
  await Sets.saveSet(cmy);
  const m = cloneModel(Cal.currentModel());
  m.filaments.forEach((f, i) => {
    f.mut = [3 + i, 4, 5];
    f.alb = [0.33, 0.5, 0.7];
  });
  await Sets.recordFit(m);
  Corr.setObserved('1+2@0.5000/0.5000', [0.2, 0.3, 0.4]);
  await writeUserState();
}

describe('a setup file of an older version', () => {
  it('is refused and changes nothing', async () => {
    await empty();
    await ownSetup();
    const file = JSON.parse(await exportUserStateText());
    file.calibrations[0].setId = 'my-cmy';
    expect(() => readUserStateFile(JSON.stringify(file))).toThrow(
      'Saved by another version',
    );
  }, 60_000);
});

describe('a setup file with corrections an older version held aside', () => {
  it('loads the rest and says so', async () => {
    await empty();
    await ownSetup();
    const file = JSON.parse(await exportUserStateText());
    file.corrections.push({
      id: 'held:1',
      lin: [0.1, 0.2, 0.3],
      slotKey: '1@1.0000',
      held: true,
    });
    const text = JSON.stringify(file);
    expect(holdsHeldCorrections(text)).toBe(true);

    await empty();
    const plan = await planImport(readUserStateFile(text));
    plan.heldLeftOut = true;
    const message = await applyImport(plan, false);
    expect(message).toMatch(/^Setup loaded: .* added\./);
    expect(message).toContain(
      'Not loaded: corrections on hold from an older version.',
    );
    expect(message).not.toContain(OTHER_VERSION_MESSAGE);
  }, 60_000);
});

describe("today's saved data", () => {
  it('comes back from storage at the next start', async () => {
    await empty();
    await ownSetup();
    await Sets.restoreSetup();
    const before = held();
    expect(before.status.every(([c]) => c)).toBe(true);
    expect(before.corrections).toBe(1);
    const session = emptySession();
    session.prefs.panelWidth = 420;
    saveSession(session);
    const local = [...mem.entries()];

    await Sets.resetSetupForTests();
    mem.clear();
    for (const [k, v] of local) mem.set(k, v);
    Corr.loadPersisted();
    await Sets.restoreSetup();
    expect(held()).toEqual(before);
    expect(loadSession().prefs.panelWidth).toBe(420);
  }, 60_000);

  it('comes back from a saved setup file on an empty browser', async () => {
    await empty();
    await ownSetup();
    await Sets.restoreSetup();
    const before = held();
    const text = await exportUserStateText();

    await empty();
    const plan = await planImport(readUserStateFile(text));
    expect(plan.conflicts).toEqual([]);
    await applyImport(plan, false);
    await Sets.selectSet('my-cmy');
    const after = held();
    expect(after.status).toEqual(before.status);
    expect(after.model).toBe(before.model);
    expect(after.colour).toEqual(before.colour);
    expect(after.corrections).toBe(1);
  }, 60_000);
});
