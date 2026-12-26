// Two open tabs over one browser storage: each `openTab` is its own copy of the app's modules (its own memory),
// so a tab keeps what it read at start until it writes or hears from the other one.
import '../../tests/helpers/oldTable';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installMemStorage } from '../../tests/helpers/memStorage';
import type { FilamentSet } from './filaments';

const mem = installMemStorage({ enumerable: true });
const SETUP = 'p3c-recolor.setup.v1';

const openTab = async () => {
  vi.resetModules();
  const Sets = await import('./sets');
  const Corr = await import('./corrections');
  const Cal = await import('./calibration/store');
  const Undo = await import('./undo/store');
  const { DEFAULT_PARAMS } = await import('./optimizer');
  await Sets.restoreSetup();
  // the undo history, wired to the setup as App.tsx wires it
  const history = Undo.createProjectHistory(
    Undo.emptyDoc(DEFAULT_PARAMS, Sets.getSetupState()),
  );
  Sets.setSetupObserver(({ state, label }) => {
    const d = { ...history.state, setup: state };
    if (label === null) history.replace(d);
    else history.commit(d, label);
  });
  Sets.setSetupRebaseListener((rebase) =>
    history.rebase((d) => ({ ...d, setup: d.setup && rebase(d.setup) })),
  );
  const step = async (dir: 'undo' | 'redo') => {
    const from = history.state.setup!;
    expect(history[dir]()).toBe(true);
    await Sets.restoreSetupState(history.state.setup!, from);
  };
  return { Sets, Corr, Cal, history, step };
};
const set = (id: string): FilamentSet => ({
  id,
  name: id,
  filaments: [
    { slot: 1, name: 'Cyan', hex: '#0086D6', td: 3 },
    { slot: 2, name: 'Yellow', hex: '#F4EE2A', td: 3 },
  ],
});
const names = (t: Awaited<ReturnType<typeof openTab>>) =>
  t.Sets.allSets()
    .filter((s) => !s.builtin)
    .map((s) => s.id);

// these tests are about the old built-in spools: a browser that has them
beforeEach(() => {
  mem.clear();
  mem.set(
    'p3c-recolor.setup.v1',
    JSON.stringify({ printers: [], sets: [], setId: 'cmykw' }),
  );
});
afterEach(() => vi.resetModules());

describe('two tabs', () => {
  it('keeps the set and calibration saved in one tab when the other then changes something else', async () => {
    const a = await openTab();
    const b = await openTab();
    await a.Sets.saveSet(set('from-a'));
    const model = a.Sets.composeModel(a.Sets.activeSet());
    await a.Sets.recordFit(model);
    await b.Sets.saveSet(set('from-b'));
    const reload = await openTab();
    expect(names(reload).sort()).toEqual(['from-a', 'from-b']);
    await reload.Sets.selectSet('from-a');
    expect(reload.Sets.calibrationStatus().every((s) => s.calibrated)).toBe(
      true,
    );
  });

  it('keeps a correction made in one tab when the other then makes another', async () => {
    const a = await openTab();
    const b = await openTab();
    a.Corr.setObservedHex('1@1.0000', '#112233');
    b.Corr.setObservedHex('2@1.0000', '#445566');
    const reload = await openTab();
    expect(reload.Corr.isCorrected('1@1.0000')).toBe(true);
    expect(reload.Corr.isCorrected('2@1.0000')).toBe(true);
  });

  it('shows the other tab its change and keeps each tab’s own active set', async () => {
    const a = await openTab();
    await a.Sets.saveSet(set('one'));
    const b = await openTab();
    await a.Sets.saveSet(set('two'));
    await b.Sets.syncFromOtherTab(SETUP);
    expect(names(b)).toEqual(['one', 'two']);
    expect(b.Sets.activeSet().id).toBe('one');
    await a.Sets.deleteSet('one');
    await b.Sets.syncFromOtherTab(SETUP);
    expect(names(b)).toEqual(['two']);
    expect(b.Sets.activeSet().builtin).toBe(true);
  });

  it('lets the last change of one item win, for that item only', async () => {
    const a = await openTab();
    await a.Sets.saveSet(set('one'), false);
    await a.Sets.saveSet(set('two'), false);
    await a.Sets.saveSet(set('three'), false);
    const b = await openTab();
    await a.Sets.renameSet('one', 'A one');
    await a.Sets.renameSet('two', 'A two');
    await a.Sets.deleteSet('three');
    await b.Sets.renameSet('one', 'B one');
    const reload = await openTab();
    expect(
      reload.Sets.allSets()
        .slice(1)
        .map((s) => s.name),
    ).toEqual(['B one', 'A two']);
  });

  for (const told of [true, false])
    it(`undo and redo leave the other tab’s set alone (${told ? 'after' : 'before'} its storage event)`, async () => {
      const a = await openTab();
      const b = await openTab();
      await b.Sets.saveSet(set('from-b'), false);
      await a.Sets.saveSet(set('from-a'), false);
      if (told) await b.Sets.syncFromOtherTab(SETUP);
      await b.step('undo');
      expect(names(b)).toEqual(['from-a']);
      expect(names(await openTab())).toEqual(['from-a']);
      await b.step('redo');
      expect(names(b).sort()).toEqual(['from-a', 'from-b']);
      expect(names(await openTab()).sort()).toEqual(['from-a', 'from-b']);
    });

  it('undo does not take back the other tab’s later edit or deletion of the same item', async () => {
    const a = await openTab();
    await a.Sets.saveSet(set('one'), false);
    await a.Sets.saveSet(set('two'), false);
    const b = await openTab();
    await b.Sets.renameSet('two', 'B two');
    await b.Sets.renameSet('one', 'B one');
    await a.Sets.syncFromOtherTab(SETUP);
    await a.Sets.renameSet('one', 'A one');
    await a.Sets.deleteSet('two');
    await b.Sets.syncFromOtherTab(SETUP);
    // neither step of B changes anything any more
    expect(b.history.canUndo).toBe(false);
    expect(
      b.Sets.allSets()
        .slice(1)
        .map((s) => s.name),
    ).toEqual(['A one']);
  });

  it('applies the other tab’s calibration of the set both have active', async () => {
    const a = await openTab();
    await a.Sets.saveSet(set('one'));
    const b = await openTab();
    const ticket = a.Sets.captureTicket();
    await a.Sets.recordFit(a.Sets.composeModel(a.Sets.activeSet()));
    const fitted = {
      model: a.Sets.composeModel(a.Sets.activeSet()),
      table: a.Cal.currentTable(),
      meta: {
        fittedAt: '2030-01-01T00:00:00.000Z',
        identity: a.Sets.setIdentity(),
      },
    };
    expect(await a.Cal.applyCalibration(fitted, true, ticket.cal)).toBe(true);
    const key = a.Cal.getActiveKey();
    await b.Sets.syncFromOtherTab(key, mem.get(key));
    expect(b.Cal.currentCalibration()?.meta.fittedAt).toBe(
      fitted.meta.fittedAt,
    );
    expect(b.Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);
  });

  it('ignores an estimate the other tab baked for the same set', async () => {
    const a = await openTab();
    await a.Sets.saveSet(set('one'));
    const b = await openTab();
    const before = b.Cal.getVersion();
    await b.Sets.syncFromOtherTab(
      b.Cal.getActiveKey(),
      JSON.stringify({ meta: { uncalibrated: true } }),
    );
    expect(b.Cal.getVersion()).toBe(before);
  });

  it('shows the other tab’s correction without a reload, and drops the one it removed', async () => {
    const a = await openTab();
    const b = await openTab();
    a.Corr.setObservedHex('1@1.0000', '#112233');
    b.Corr.syncFromOtherTab(a.Corr.STORAGE_KEY);
    expect(b.Corr.isCorrected('1@1.0000')).toBe(true);
    a.Corr.reset('1@1.0000');
    b.Corr.setObservedHex('2@1.0000', '#445566');
    expect(b.Corr.isCorrected('1@1.0000')).toBe(false);
    expect(b.Corr.count()).toBe(1);
  });
});
