// Clearing against the real stores: a calibrated setup with readings, the setup file, and a second tab.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installFakeIdb, removeFakeIdb } from '../../../tests/helpers/fakeIdb';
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
    await a.Runtime.reloadStores(true);
    expect(a.Sets.allSets()).toHaveLength(1);
    expect(a.Sets.activeSet().builtin).toBe(true);
    expect(a.Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false);
    await a.Clear.restoreCleared();
    await a.Runtime.reloadStores(true);
    expect(stored()).toBe(before);
    expect(a.Sets.calibrationStatus()).toEqual(status);
    expect(a.Sets.activeSet().filaments[4].name).toBe('Ivory');
  }, 60000);

  it('save, clear, load gives the same record', async () => {
    const a = await calibrated();
    const text = await a.File.exportUserStateText();
    const before = a.Status.setupFingerprint(a.File.readUserStateFile(text));
    await a.Clear.clearSetup();
    await a.Runtime.reloadStores(true);
    const plan = await a.File.planImport(a.File.readUserStateFile(text));
    expect(plan.conflicts).toEqual([]);
    await a.File.applyImport(plan, false);
    expect(await a.Status.currentFingerprint()).toBe(before);
  }, 60000);

  it.each(['told of it', 'not yet told'])(
    'another open tab does not bring the cleared setup back (%s)',
    async (when) => {
      await calibrated();
      const b = await tab();
      const c = await tab();
      await c.Clear.clearSetup();
      await c.Runtime.reloadStores(true);
      if (when === 'told of it') await b.Runtime.reloadStores(false);
      // the other tab's next change of its own
      await b.Sets.copySet(b.Sets.allSets()[0], 'From tab B');
      const names = (
        JSON.parse(mem.get('p3c-recolor.setup.v1')!) as {
          sets: { name: string }[];
        }
      ).sets.map((s) => s.name);
      expect(names).toEqual(['From tab B']);
      expect(mem.get('p3c-recolor.filament-library.v1') ?? '').not.toContain(
        'Ivory',
      );
    },
    60000,
  );
});
