// Release plan 0B-C: every set gets the TD-aware generic estimate automatically; the quick preview is shown
// as provisional meanwhile; export waits for the estimate; a reload restores or restarts it; a failure is
// disclosed. Small bakes (a few hundred photons, no workers), so the whole file runs in seconds.
import { DEFAULT_SET_ID } from './filaments';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BuiltTable, FilamentSet } from './filaments';
import { buildSetTable as realBuild } from './filaments';

const h = vi.hoisted(() => ({
  fail: false,
  /** when set, a build waits for this promise before it starts (to interleave configuration changes) */
  gate: null as Promise<void> | null,
  builds: 0,
}));
vi.mock('./filaments', async (orig) => {
  const m = await orig<typeof import('./filaments')>();
  return {
    ...m,
    buildSetTable: async (set: FilamentSet, opts: object) => {
      h.builds++;
      if (h.gate) await h.gate;
      if (h.fail) throw new Error('simulated solver failure');
      return m.buildSetTable(set, opts) as Promise<BuiltTable>;
    },
  };
});

import * as Sets from './sets';
import * as Cal from './calibration/store';
import { SET_CAL_PREFIX } from './sets';
import { trustState } from './trust';
import { optimizeColor, recipeKey } from './optimizer';
import { installMemStorage } from '../../tests/helpers/memStorage';

const mem = installMemStorage();

const OPTIONS = { photons: 200, workers: 0 };
/** an unfamiliar set (no published or stored optics); only the TD of its translucent first filament varies */
const unfamiliar = (id: string, td: number): FilamentSet => ({
  id,
  name: id,
  filaments: [
    { slot: 1, brand: 'Test', name: 'Pale', hex: '#e8d9a0', td },
    { slot: 2, brand: 'Test', name: 'Teal', hex: '#2a9d8f', td: 3 },
    { slot: 3, brand: 'Test', name: 'Ink', hex: '#222a3a', td: 1.5 },
  ],
});
const until = async (f: () => boolean, ms = 60_000) => {
  const t0 = Date.now();
  while (!f()) {
    if (Date.now() - t0 > ms) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};
const trustLabel = () =>
  trustState(Sets.calibrationStatus(), { estimate: Sets.getEstimateState() })
    .label;

beforeEach(() => {
  h.fail = false;
  h.gate = null;
  h.builds = 0;
  Sets.configureEstimate({ auto: true, delayMs: 0, options: OPTIONS });
});
afterEach(async () => {
  Sets.configureEstimate({ auto: false, delayMs: 1500, options: {} });
  mem.clear();
  await Sets.resetSetupForTests();
});

describe('automatic TD-aware estimate', () => {
  it('two new profiles differing only in TD get different finished estimates, equal to an independent TD-aware call', async () => {
    const tables = new Map<number, ReturnType<typeof Cal.currentTable>>();
    for (const td of [1, 9]) {
      const set = unfamiliar(`td${td}`, td);
      await Sets.saveSet(set);
      // the quick preview first (it ignores TD), then the estimate replaces it on its own
      expect(Sets.getEstimateState()).toBe('provisional');
      expect(Cal.currentTable().version).toContain('quick estimate');
      await until(() => Sets.getEstimateState() === 'finished');
      const t = Cal.currentTable();
      expect(t.version).toContain('uncalibrated optics from hex/TD');
      expect(t.prediction).toMatchObject({
        seed: 7,
        photons: 200,
        source: expect.stringContaining('generic estimate'),
      });
      expect(Cal.currentCalibration()?.meta.estimateKey).toBeTruthy();
      // independent call into the TD-aware path with the same inputs, seed and budget
      const indep = await realBuild(Sets.activeSet(), {
        ...OPTIONS,
        maxComponents: Sets.activePrinter().maxMixComponents,
      });
      expect(t.recipes.map((r) => r.lin)).toEqual(
        indep.table.recipes.map((r) => r.lin),
      );
      tables.set(td, t);
    }
    // sensitive: at least one recipe (a mix with the translucent filament) differs clearly; not every one has to
    const a = tables.get(1)!.recipes,
      b = tables.get(9)!.recipes;
    const maxDiff = Math.max(
      ...a.map((r, i) =>
        Math.max(...r.lin[0].map((v, k) => Math.abs(v - b[i].lin[0][k]))),
      ),
    );
    expect(maxDiff).toBeGreaterThan(0.005);
  }, 120_000);

  it('the provisional label is shown, then replaced by the finished estimate', async () => {
    const states: string[] = [];
    const off = Sets.subscribeEstimate(() => {
      const s = Sets.getEstimateState();
      if (states.at(-1) !== s) states.push(s);
    });
    await Sets.saveSet(unfamiliar('prov', 4));
    expect(trustLabel()).toMatch(/Preview not final yet/);
    await until(() => Sets.getEstimateState() === 'finished');
    off();
    expect(states[0]).toBe('provisional');
    expect(states.at(-1)).toBe('finished');
    expect(trustLabel()).not.toMatch(/Provisional|Simplified/);
  }, 60_000);

  it('an export waits for the estimate it needs (and a second request joins the running one)', async () => {
    // the automatic start is far away: the export request has to run the estimate itself
    Sets.configureEstimate({ delayMs: 600_000 });
    await Sets.saveSet(unfamiliar('exp', 6));
    expect(Sets.getEstimateState()).toBe('provisional');
    const [s1, s2] = await Promise.all([
      Sets.finishEstimate(),
      Sets.finishEstimate(),
    ]);
    expect([s1, s2]).toEqual(['finished', 'finished']);
    expect(Cal.currentTable().version).toContain('uncalibrated optics');
    expect(h.builds).toBe(1);
    // nothing left to wait for
    expect(await Sets.finishEstimate()).toBe('finished');
    expect(h.builds).toBe(1);
  }, 60_000);

  it('an export result equals the solve on the full estimate (never a partial table)', async () => {
    Sets.configureEstimate({ delayMs: 600_000 });
    await Sets.saveSet(unfamiliar('part', 6));
    expect(Sets.getEstimateState()).toBe('provisional');
    expect(await Sets.finishEstimate()).toBe('finished');
    const full = Cal.currentTable();
    expect(full.version).toContain('uncalibrated optics');
    expect(full.version).not.toContain('baked for the export');
    expect(h.builds).toBe(1);
    // the table is the independent full build (same inputs, seed and photons), every recipe of it
    const indep = await realBuild(Sets.activeSet(), {
      ...OPTIONS,
      maxComponents: Sets.activePrinter().maxMixComponents,
    });
    expect(full.recipes.length).toBe(indep.table.recipes.length);
    expect(full.recipes.map((r) => r.lin)).toEqual(
      indep.table.recipes.map((r) => r.lin),
    );
    // so the assignment of the export is the solve on that table: the solver's picks for a few targets
    const targets = ['#d94f4f', '#2f6f8f', '#8a8a6a'];
    const exported = targets.map((c) =>
      recipeKey(optimizeColor(c).best.recipe),
    );
    const byKey = new Map(
      full.recipes.map((r) => [recipeKey({ slots: r.c, ratios: r.r }), r]),
    );
    for (const k of exported) expect(byKey.has(k)).toBe(true);
  }, 120_000);

  it('an export joins the estimate that is already running and shows its progress', async () => {
    Sets.configureEstimate({ delayMs: 0 });
    await Sets.saveSet(unfamiliar('join', 6)); // the automatic estimate starts by itself
    await until(() => Sets.getRebake() !== null);
    const seen: number[] = [];
    const off = Sets.subscribeRebake(() => {
      const p = Sets.getRebake();
      if (p) seen.push(p.frac);
    });
    expect(await Sets.finishEstimate()).toBe('finished');
    off();
    expect(h.builds).toBe(1); // no second estimate
    expect(Sets.getEstimateState()).toBe('finished');
    expect(Sets.getRebake()).toBeNull();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((f) => f >= 0 && f <= 1)).toBe(true);
  }, 60_000);

  it('cancelling the wait rejects with an AbortError and leaves the estimate running', async () => {
    let release!: () => void;
    h.gate = new Promise<void>((r) => (release = r));
    Sets.configureEstimate({ delayMs: 600_000 });
    await Sets.saveSet(unfamiliar('cancel', 6));
    const ac = new AbortController();
    const waiting = Sets.finishEstimate(ac.signal);
    await until(() => h.builds === 1);
    ac.abort();
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    expect(Sets.getEstimateState()).toBe('provisional');
    release();
    await until(() => Sets.getEstimateState() === 'finished');
    expect(h.builds).toBe(1);
  }, 60_000);

  it('an export after a failed estimate goes on with the simplified preview (disclosed as simplified)', async () => {
    h.fail = true;
    Sets.configureEstimate({ delayMs: 600_000 });
    await Sets.saveSet(unfamiliar('failexp', 4));
    expect(await Sets.finishEstimate(new AbortController().signal)).toBe(
      'simplified',
    );
    expect(Sets.getEstimateState()).toBe('simplified');
    expect(Cal.currentTable().version).toContain('quick estimate');
    // the quick table still solves colours, so the export can go on
    expect(optimizeColor('#d94f4f').best.recipe).toBeTruthy();
    expect(trustLabel()).toMatch(/Rough estimate/);
  }, 60_000);

  it('a reload restores a compatible estimate and restarts an incompatible one', async () => {
    await Sets.saveSet(unfamiliar('rel', 5));
    await until(() => Sets.getEstimateState() === 'finished');
    const before = h.builds;
    const done = Sets.getRebakeDone();
    await Sets.restoreSetup(); // the persisted setup + stored estimate
    expect(Sets.getEstimateState()).toBe('finished');
    await new Promise((r) => setTimeout(r, 50));
    expect(h.builds).toBe(before);
    expect(Sets.getRebakeDone()).toBe(done);
    // a stored estimate of other inputs (here: a changed key) is not reused
    const key = SET_CAL_PREFIX + 'rel';
    const stored = JSON.parse(mem.get(key)!);
    stored.meta.estimateKey = 'older estimate';
    mem.set(key, JSON.stringify(stored));
    await Sets.restoreSetup();
    expect(Sets.getEstimateState()).toBe('provisional');
    await until(() => Sets.getEstimateState() === 'finished');
    expect(h.builds).toBe(before + 1);
  }, 120_000);

  it('a failure is disclosed, the quick preview stays, and an edit starts over', async () => {
    h.fail = true;
    await Sets.saveSet(unfamiliar('bad', 3));
    expect(await Sets.finishEstimate()).toBe('simplified');
    expect(Sets.getEstimateState()).toBe('simplified');
    expect(Sets.getEstimateFailure()).toContain('simulated solver failure');
    expect(Cal.currentTable().version).toContain('quick estimate');
    expect(trustLabel()).toMatch(/Rough estimate/);
    // no retry loop on the same configuration
    const n = h.builds;
    await Sets.restoreSetup();
    await new Promise((r) => setTimeout(r, 50));
    expect(h.builds).toBe(n);
    // an edit is a new configuration: the failure is gone and the estimate runs again
    h.fail = false;
    await Sets.saveSet(unfamiliar('bad', 4));
    expect(Sets.getEstimateState()).toBe('provisional');
    await until(() => Sets.getEstimateState() === 'finished');
  }, 60_000);

  it('a late result or failure of another configuration is discarded (tickets)', async () => {
    let open!: () => void;
    h.gate = new Promise<void>((r) => (open = r));
    h.fail = true;
    await Sets.saveSet(unfamiliar('stale', 3));
    await until(() => h.builds === 1);
    await Sets.selectSet(DEFAULT_SET_ID); // the set it was started for is gone
    h.fail = false;
    h.gate = null;
    open();
    await new Promise((r) => setTimeout(r, 50));
    await Sets.selectSet('stale');
    // the failure of the abandoned run was not recorded against the configuration
    expect(Sets.getEstimateState()).not.toBe('simplified');
    await until(() => Sets.getEstimateState() === 'finished');
  }, 60_000);

  // Maia, Dec 24: a mixed-type set calibrated before every filament could be mixed gets the mixes by itself
  it('bakes a calibrated table without mixes across types again from the stored fits', async () => {
    const set = unfamiliar('mixed', 3);
    set.filaments[2] = { ...set.filaments[2], material: 'PETG' };
    await Sets.saveSet(set);
    await until(() => Sets.getEstimateState() === 'finished');
    await Sets.recordFit(Cal.currentCalibration()!.model);
    await Sets.finishEstimate();
    expect(Cal.currentCalibration()!.meta.uncalibrated).toBeUndefined();
    const c = Cal.currentCalibration()!;
    const across = () =>
      Cal.currentTable().recipes.filter(
        (r) => r.c.includes(2) && r.c.length > 1,
      ).length;
    expect(across()).toBeGreaterThan(0);
    const builds = h.builds;
    await Cal.applyCalibration({
      ...c,
      table: {
        ...c.table,
        recipes: c.table.recipes.filter(
          (r) => r.c.length === 1 || !r.c.includes(2),
        ),
      },
    });
    expect(across()).toBe(0);
    await Sets.finishEstimate();
    expect(across()).toBeGreaterThan(0);
    expect(h.builds).toBe(builds + 1);
  }, 120_000);

  it('the built-in set needs no estimate run and its state is finished', async () => {
    await Sets.resetSetupForTests();
    expect(Sets.getEstimateState()).toBe('finished');
    expect(await Sets.finishEstimate()).toBe('finished');
    expect(h.builds).toBe(0);
  });
});
