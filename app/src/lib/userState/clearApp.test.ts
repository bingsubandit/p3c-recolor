// Clearing against the real stores: a calibrated setup with readings, the setup file, and a second tab.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
import { fakeLocks } from '../../../tests/helpers/fakeLocks';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { builtinModel } from '../../../tests/fixtures/historical/ownerFit';

const mem = installMemStorage({ enumerable: true });
let kv: Map<string, unknown>;

/** A tab: its own modules over the shared storage. */
async function tab() {
  vi.resetModules();
  const Sets = await import('../sets');
  const Clear = await import('./clear');
  const File = await import('./file');
  const Runtime = await import('./runtime');
  const Status = await import('./fileStatus');
  await Sets.restoreSetup();
  return { Sets, Clear, File, Runtime, Status };
}

beforeEach(() => {
  mem.clear();
  vi.stubGlobal('navigator', { locks: fakeLocks() });
  const { stores } = installFakeIdb();
  stores.set('kv', (kv = new Map()));
  stores.set('blobs', new Map());
});
afterEach(() => removeFakeIdb());

const stored = () =>
  JSON.stringify([
    [...mem].filter(([k]) => !/user-state|cleared-at/.test(k)).sort(),
    [...kv].filter(([k]) => !k.includes('cleared-setup')).sort(),
  ]);

async function calibrated() {
  const a = await tab();
  await a.Sets.editActiveSet((fs) =>
    fs.map((f, i) => (i === 4 ? { ...f, name: 'Ivory' } : f)),
  );
  await a.Sets.recordFit(builtinModel());
  await a.Sets.rebuildActiveTable({ photons: 50 });
  return a;
}

describe('clearing a calibrated setup', () => {
  it('clear then undo gives back the same records, table and fits included', async () => {
    const a = await calibrated();
    const before = stored();
    const status = a.Sets.calibrationStatus();
    await a.Clear.clearSetup();
    await a.Runtime.reloadStores();
    expect(a.Sets.allSets()).toHaveLength(1);
    expect(a.Sets.activeSet().id).toBe('cmykw-generic');
    expect(a.Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    await a.Clear.restoreCleared();
    await a.Runtime.reloadStores();
    expect(stored()).toBe(before);
    expect(a.Sets.calibrationStatus()).toEqual(status);
    expect(a.Sets.activeSet().filaments[4].name).toBe('Ivory');
  }, 60000);

  it('save, clear, load gives the same record', async () => {
    const a = await calibrated();
    const text = await a.File.exportUserStateText();
    const before = a.Status.setupFingerprint(a.File.readUserStateFile(text));
    await a.Clear.clearSetup();
    await a.Runtime.reloadStores();
    const plan = await a.File.planImport(a.File.readUserStateFile(text));
    expect(plan.conflicts).toEqual([]);
    await a.File.applyImport(plan, false);
    expect(await a.Status.currentFingerprint()).toBe(before);
  }, 60000);

  it('is refused while another tab is open, and nothing is removed', async () => {
    const a = await calibrated();
    await tab();
    const before = stored();
    expect(await a.Clear.readiness()).toBe('tabs');
    await expect(a.Clear.clearSetup()).rejects.toMatchObject({
      reason: 'tabs',
    });
    expect(stored()).toBe(before);
  }, 60000);
});
