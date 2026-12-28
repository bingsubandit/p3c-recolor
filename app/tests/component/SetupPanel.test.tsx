// @vitest-environment jsdom
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinModel } from '../fixtures/historical/ownerFit';
import { PRESETS, setRoles } from '../../src/lib/filaments';
import { slotLabel } from '../../src/lib/optimizer';
import * as Sets from '../../src/lib/sets';
import { syntheticTemplate } from '../templateHelper';
import { captureDownloads } from './helpers';
import { applyTableOfFits } from '../helpers/calTable';
import './setup';
import { Panel } from './setupHarness';

let dl: ReturnType<typeof captureDownloads>;
beforeEach(async () => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
  dl = captureDownloads();
  await Sets.resetSetupForTests();
});
afterEach(() => dl.restore());

type User = ReturnType<typeof userEvent.setup>;

/** Start a new set from a starting point. */
const chooseSet = async (user: User, name: RegExp) => {
  await user.click(screen.getByRole('button', { name: 'New set' }));
  await user.click(screen.getByRole('button', { name }));
};

const openPrinter = (user: User) =>
  user.click(screen.getByRole('button', { name: /^Printer:/ }));
const spools = () => screen.getAllByTestId('spool');
const slots = () => screen.getAllByRole('button', { name: /^Slot \d:/ });

/** Remove the spool of a slot in its picker. */
const removeSlot = async (user: User, slot: number) => {
  await user.click(
    screen.getByRole('button', { name: new RegExp(`^Slot ${slot}:`) }),
  );
  await user.click(screen.getByRole('button', { name: 'Remove this slot' }));
};

/** Pick an item of the loaded set's menu. */
const setOption = async (user: User, name: RegExp | string) => {
  await user.click(screen.getByRole('button', { name: 'Manage set' }));
  await user.click(screen.getByRole('menuitem', { name }));
};

/** Open the picker of a slot and go to the custom editor. */
const openCustom = async (user: User, slot: number) => {
  await user.click(
    screen.getByRole('button', { name: new RegExp(`^Slot ${slot}:`) }),
  );
  await user.click(screen.getByRole('button', { name: 'Custom filament…' }));
};

describe('Setup: spools, printer, colour table and file', () => {
  it('shows each spool once, its state on it, and offers Calibrate', async () => {
    const user = userEvent.setup();
    const onCalibrate = vi.fn();
    render(<Panel onCalibrate={onCalibrate} />);
    expect(slots()).toHaveLength(5);
    for (const b of slots()) expect(b).toHaveAccessibleName(/, estimate\./);
    expect(screen.getByTestId('setup-status')).toHaveTextContent('Estimate');
    await user.click(screen.getByTestId('setup-calibrate'));
    expect(onCalibrate).toHaveBeenCalledTimes(1);
  });

  it('says the built-in set is calibrated once every filament is', async () => {
    await Sets.resetSetupForTests({ old: true });
    await Sets.recordFit(builtinModel());
    await applyTableOfFits();
    render(<Panel />);
    expect(screen.getByTestId('setup-status')).toHaveTextContent('Calibrated');
    expect(screen.getByTestId('setup-calibrate')).toHaveTextContent(
      'Recalibrate',
    );
    for (const b of slots()) expect(b).toHaveAccessibleName(/, calibrated\./);
  });

  it('shows P3C and the unbranded CMYKW set by default', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    expect(screen.getByTestId('set-name')).toHaveTextContent('CMYKW');
    expect(spools()).toHaveLength(5);
    await openPrinter(user);
    expect(screen.getByLabelText('Printer model')).toHaveValue('bambu-p3c');
    // the colour table builds itself: nothing about it to read or press
    expect(screen.queryByText(/colour table/i)).toBeNull();
    expect(Sets.getEstimateState()).toBe('finished');
  });

  it('hides the dark checkbox and role text unless ?debug', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await user.click(screen.getByRole('button', { name: /^Slot 4:/ }));
    expect(screen.queryByLabelText('Dark or opaque filament 4')).toBeNull();
    expect(screen.queryByText(/dark|opaque|white role/i)).toBeNull();
  });

  it('switches to the CMY preset, edits the list and keeps the roles in sync (?debug)', async () => {
    window.history.pushState({}, '', '/?debug');
    const user = userEvent.setup();
    render(<Panel />);
    await chooseSet(user, /^CMY$/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
    expect(
      screen.getByRole('button', { name: /^Slot 3: Yellow/ }),
    ).toBeVisible();
    expect(Sets.isQuickTable()).toBe(true);
    expect(slotLabel(3)).toBe('Y');
    // add a white spool: the picker opens for the new slot
    await user.click(screen.getByRole('button', { name: 'Add filament' }));
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(4));
    await user.click(screen.getByRole('button', { name: 'Custom filament…' }));
    fireEvent.change(screen.getByLabelText('Filament colour'), {
      target: { value: '#ffffff' },
    });
    await user.type(screen.getByLabelText('Filament name'), 'Snow');
    await user.type(screen.getByLabelText('Filament TD'), '4');
    await user.click(
      within(
        screen.getByRole('dialog', { name: /^Filament for slot/ }),
      ).getByRole('button', { name: 'Save' }),
    );
    await waitFor(() =>
      expect(Sets.activeSet().filaments[3]).toMatchObject({
        name: 'Snow',
        hex: '#ffffff',
        td: 4,
        material: 'PLA',
      }),
    );
    expect(setRoles(Sets.activeSet()).white).toBe(4);
    // there is no dark/opaque override any more, not even under ?debug
    await user.click(screen.getByRole('button', { name: /^Slot 1:/ }));
    expect(screen.queryByLabelText('Dark or opaque filament 1')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    // remove it again
    await removeSlot(user, 4);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
  });

  it('editing a slot changes the set itself; deleting the last set brings a fresh CMYKW', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await openCustom(user, 5);
    await user.clear(screen.getByLabelText('Filament name'));
    await user.type(screen.getByLabelText('Filament name'), 'Snow');
    await user.click(
      within(
        screen.getByRole('dialog', { name: /^Filament for slot/ }),
      ).getByRole('button', { name: 'Save' }),
    );
    await waitFor(() =>
      expect(Sets.activeSet().filaments[4].name).toBe('Snow'),
    );
    expect(Sets.activeSet().id).toBe('cmykw-generic');
    expect(Sets.allSets()).toHaveLength(1);
    await setOption(user, 'Delete set');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() =>
      expect(Sets.activeSet().filaments[4].name).toBe('White'),
    );
    expect(Sets.allSets()).toHaveLength(1);
    expect(screen.getByTestId('set-name')).toHaveTextContent('CMYKW');
  });

  it('picking a database filament fills the slot with brand, material, colour and TD', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await user.click(screen.getByRole('button', { name: /^Slot 2:/ }));
    await user.type(screen.getByLabelText('Search filaments'), 'prusament');
    await user.click(screen.getByLabelText('Has TD'));
    const first = (
      await screen.findAllByRole('button', { name: /^Prusament/ })
    )[0];
    expect(first).toBeVisible();
    await user.click(first);
    await waitFor(() => expect(Sets.activeSet().builtin).toBeUndefined());
    const f = Sets.activeSet().filaments[1];
    expect(f.brand).toBe('Prusament');
    expect(f.td).toBeGreaterThan(0);
    expect(f.hex).toMatch(/^#[0-9a-f]{6}$/);
    expect(f.material).toBeTruthy();
    expect(screen.queryByLabelText('Search filaments')).toBeNull();
  });

  it('adding stops at the model’s most; more heads than shipped get no note', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    const add = screen.getByRole('button', { name: 'Add filament' });
    await user.click(add);
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(spools()).toHaveLength(6));
    expect(screen.queryByText(/print heads/)).toBeNull();
    expect(Sets.activePrinter().physicalSlots).toBe(6);
    await user.click(add);
    await user.click(await screen.findByRole('button', { name: 'Close' }));
    await waitFor(() => expect(spools()).toHaveLength(7));
    expect(add).toBeDisabled();
    await removeSlot(user, 7);
    await waitFor(() => expect(spools()).toHaveLength(6));
    await removeSlot(user, 6);
    await waitFor(() => expect(Sets.activePrinter().id).toBe('bambu-p3c'));
  });

  it('switching to a printer that purges keeps the set, with no lecture', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await openPrinter(user);
    await user.selectOptions(
      screen.getByLabelText('Printer model'),
      'bambu-x1-carbon',
    );
    await waitFor(() =>
      expect(Sets.activePrinter().modelId).toBe('bambu-x1-carbon'),
    );
    expect(screen.queryByText(/nozzle prints every colour/i)).toBeNull();
    expect(screen.queryByText(/verified/i)).toBeNull();
    // the set is untouched and still fits
    expect(Sets.activeSet().id).toBe('cmykw-generic');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('adds a printer from an uploaded template and validates the filament count', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await openPrinter(user);
    await user.selectOptions(
      screen.getByLabelText('Printer model'),
      'Other / upload my project…',
    );
    const bytes = await syntheticTemplate(2, 'Tiny 0.4 nozzle');
    const file = new File([bytes as BlobPart], 'empty.3mf');
    await user.upload(screen.getByLabelText('Printer template 3mf'), file);
    await waitFor(() =>
      expect(Sets.activePrinter().name).toBe('Tiny 0.4 nozzle'),
    );
    expect(
      await screen.findByText(/Your project: Tiny 0.4 nozzle/),
    ).toBeInTheDocument();
    // the slots follow the set: CMYKW gets five, and there is nothing to type
    expect(screen.queryByLabelText('Filament slots')).toBeNull();
    await waitFor(() => expect(Sets.activePrinter().physicalSlots).toBe(5));
    expect(screen.queryByRole('alert')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Remove printer' }));
    await waitFor(() => expect(Sets.activePrinter().id).toBe('bambu-p3c'));
  });

  it('reports an unreadable template', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await openPrinter(user);
    await user.selectOptions(
      screen.getByLabelText('Printer model'),
      'Other / upload my project…',
    );
    await user.upload(
      screen.getByLabelText('Printer template 3mf'),
      new File(['nope'], 'bad.3mf'),
    );
    expect(
      await screen.findByText(/Could not read template/),
    ).toBeInTheDocument();
    expect(Sets.activePrinter().id).toBe('bambu-p3c');
  });

  it('builds the colour table by itself; a stopped or failed build offers Try again, which builds it', async () => {
    const user = userEvent.setup();
    let release = () => {};
    window.__p3cHoldEstimate = new Promise<void>((r) => (release = r));
    Sets.configureEstimate({
      auto: true,
      delayMs: 0,
      options: { photons: 150 },
    });
    try {
      render(<Panel />);
      await Sets.copySet(PRESETS.find((p) => p.name === 'CMY')!, 'CMY');
      Sets.ensureEstimate(0);
      await waitFor(() => expect(Sets.getRebake()).not.toBeNull());
      expect(Sets.getEstimateState()).toBe('provisional');
      Sets.stopRebake();
      release();
      expect(Sets.getEstimateState()).toBe('simplified');
      Sets.ensureEstimate(0); // a stopped build does not start by itself again
      expect(Sets.getEstimateState()).toBe('simplified');
      await user.click(
        await screen.findByRole('button', { name: 'Try again' }),
      );
      await waitFor(() => expect(Sets.getEstimateState()).toBe('finished'), {
        timeout: 60000,
      });
      expect(Sets.isQuickTable()).toBe(false);
    } finally {
      delete window.__p3cHoldEstimate;
      Sets.configureEstimate({ auto: false });
    }
  }, 90000);

  it('saves and loads my setup as one file (an older setup file loads too)', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await chooseSet(user, /^RGB \+ White$/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(4));
    const legacy = Sets.exportSetup();
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    expect(dl.saved[0].filename).toBe('p3c_recolor_my_setup.json');
    const json = await dl.saved[0].blob.text();
    const file = JSON.parse(json);
    expect(file.kind).toBe('user-state');
    expect(
      file.loadouts.find((l: { heads: unknown[] }) => l.heads.length === 4),
    ).toBeTruthy();
    await Sets.deleteSet(Sets.activeSet().id);
    await user.upload(
      screen.getByLabelText('Load my setup file'),
      new File([json], 'setup.json'),
    );
    expect(
      await screen.findByText(/Setup loaded: 1 filament set added\./),
    ).toBeInTheDocument();
    expect(Sets.allSets().some((s) => s.filaments.length === 4)).toBe(true);
    // the older setup file: nothing differs now, so it loads without a question
    await user.upload(
      screen.getByLabelText('Load my setup file'),
      new File([legacy], 'old-setup.json'),
    );
    expect(
      await screen.findByText(/Loaded 0 printers and 1 filament set\./),
    ).toBeInTheDocument();
    await user.upload(
      screen.getByLabelText('Load my setup file'),
      new File(['{'], 'bad.json'),
    );
    expect(
      await screen.findByText('bad.json could not be read'),
    ).toBeInTheDocument();
  });

  it('asks before a loaded file replaces something that is here, and keeps this device on "Keep mine"', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await chooseSet(user, /^RGB \+ White$/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(4));
    const id = Sets.activeSet().id;
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    const json = await dl.saved[0].blob.text();
    // this device changes the set after the file was saved
    await Sets.saveSet({ ...Sets.activeSet(), name: 'Changed here' });
    await user.upload(
      screen.getByLabelText('Load my setup file'),
      new File([json], 'setup.json'),
    );
    const q = await screen.findByTestId('mysetup-prompt');
    expect(q).toHaveAccessibleName('Two versions of Changed here');
    expect(q).toHaveTextContent('This browser');
    expect(q).toHaveTextContent('RGB + White');
    // nothing was written yet
    expect(Sets.allSets().find((s) => s.id === id)!.name).toBe('Changed here');
    await user.click(screen.getByRole('button', { name: 'Keep mine' }));
    expect(
      await screen.findByText(/differing from the file kept/),
    ).toBeInTheDocument();
    expect(Sets.allSets().find((s) => s.id === id)!.name).toBe('Changed here');
    expect(screen.queryByTestId('mysetup-prompt')).toBeNull();
    // again, and this time use the file's version
    await user.upload(
      screen.getByLabelText('Load my setup file'),
      new File([json], 'setup.json'),
    );
    await user.click(
      await screen.findByRole('button', { name: 'Use the file' }),
    );
    await waitFor(() =>
      expect(Sets.allSets().find((s) => s.id === id)!.name).toBe('RGB + White'),
    );
  });

  it('the New set menu offers CMYKW; its row returns to it', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await chooseSet(user, /^CMY$/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
    await user.click(screen.getByRole('button', { name: /^CMYKW.*estimates/ }));
    await waitFor(() => expect(Sets.activeSet().id).toBe('cmykw-generic'));
    await chooseSet(user, /^CMY$/);
    await chooseSet(user, /^CMYKW$/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(5));
  });

  it('a non-CMYKW set (RGB + White) fills the list and leaves the P3C profile alone', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await chooseSet(user, /^RGB \+ White$/);
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^Slot \d:/ })).toHaveLength(
        4,
      ),
    );
    expect(screen.getByRole('button', { name: /^Slot 3: Blue/ })).toBeVisible();
    expect(Sets.activePrinter()).toMatchObject({ id: 'bambu-p3c' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a stored transparency kind and attenuation survive editing and saving', async () => {
    const user = userEvent.setup();
    const set = Sets.activeSet();
    await Sets.saveSet({
      ...set,
      filaments: set.filaments.map((f, i) =>
        i
          ? f
          : { ...f, transparency: { kind: 'tinted', attenuationMm: 1.5 } },
      ),
    });
    render(<Panel />);
    await user.click(screen.getByRole('button', { name: /^Slot 1:/ }));
    await user.click(screen.getByRole('button', { name: 'Edit details' }));
    expect(screen.queryByText(/Light reaches/)).toBeNull();
    const name = screen.getByLabelText('Filament name');
    await user.clear(name);
    await user.type(name, 'Smoke');
    await user.click(
      within(
        screen.getByRole('dialog', { name: /^Filament for slot/ }),
      ).getByRole('button', { name: 'Save' }),
    );
    await waitFor(() =>
      expect(Sets.activeSet().filaments[0]).toMatchObject({
        name: 'Smoke',
        transparency: { kind: 'tinted', attenuationMm: 1.5 },
      }),
    );
  });
});
