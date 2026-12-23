// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { builtinModel } from '../fixtures/historical/ownerFit';
import { PrinterSetup } from '../../src/components/PrinterSetup';
import { setRoles } from '../../src/lib/filaments';
import { slotLabel } from '../../src/lib/optimizer';
import * as Sets from '../../src/lib/sets';
import { syntheticTemplate } from '../templateHelper';
import { captureDownloads } from './helpers';
import { applyTableOfFits } from '../helpers/calTable';
import './setup';
import { useMySetup } from '../../src/components/MySetup';

let dl: ReturnType<typeof captureDownloads>;
beforeEach(async () => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
  dl = captureDownloads();
  await Sets.resetSetupForTests();
});
afterEach(() => dl.restore());

type User = ReturnType<typeof userEvent.setup>;

/** Pick a starting point (or saved set) from the Sets menu. */
const chooseSet = async (user: User, name: RegExp) => {
  if (!screen.queryByRole('menu'))
    await user.click(screen.getByRole('button', { name: 'Sets…' }));
  await user.click(screen.getByRole('menuitem', { name }));
};

/** Open the picker of a slot and go to the custom editor. */
const openCustom = async (user: User, slot: number) => {
  await user.click(
    screen.getByRole('button', { name: new RegExp(`^Slot ${slot}:`) }),
  );
  await user.click(screen.getByRole('button', { name: 'Custom filament…' }));
};

describe('PrinterSetup', () => {
  it('shows the set once, with the calibration count and the Calibrate button under it', async () => {
    const user = userEvent.setup();
    const onCalibrate = vi.fn();
    const { container } = render(<PrinterSetup onCalibrate={onCalibrate} />);
    expect(container.querySelectorAll('ol.slots')).toHaveLength(1);
    expect(screen.queryByText('Filament set')).toBeNull();
    expect(screen.queryByTestId('filament-status')).toBeNull();
    expect(screen.queryByText('Not calibrated')).toBeNull();
    const slots = screen.getAllByRole('button', { name: /^Slot \d:/ });
    expect(slots).toHaveLength(5);
    for (const b of slots) expect(b).toHaveAccessibleName(/, estimate\./);
    expect(screen.getByTestId('set-cal-count')).toHaveTextContent(
      '0 of 5 calibrated',
    );
    expect(screen.getByTestId('cal-summary')).toHaveTextContent(
      'Calibration is optional. Colours are predicted either way.',
    );
    await user.click(screen.getByRole('button', { name: 'Calibrate…' }));
    expect(onCalibrate).toHaveBeenCalledTimes(1);
  });

  it('says the built-in set is calibrated once every filament is', async () => {
    await Sets.recordFit(builtinModel());
    await applyTableOfFits();
    render(<PrinterSetup onCalibrate={() => undefined} />);
    expect(screen.getByTestId('set-cal-count')).toHaveTextContent(
      '5 of 5 calibrated',
    );
    expect(screen.getByTestId('set-note')).toHaveTextContent(
      'This set is calibrated. Changing a filament makes your own copy: the filaments you keep stay calibrated, the new one is an estimate until you calibrate it.',
    );
    for (const b of screen.getAllByRole('button', { name: /^Slot \d:/ }))
      expect(b).toHaveAccessibleName(/, calibrated\./);
  });

  it('shows the built-in P3C + CMYKW by default', () => {
    render(<PrinterSetup />);
    expect(screen.getByLabelText('Printer model')).toHaveValue('bambu-p3c');
    expect(screen.getByTestId('set-name')).toHaveTextContent(/Starter set/);
    expect(screen.getByTestId('filament-count')).toHaveTextContent('5');
    expect(screen.getAllByRole('button', { name: /^Slot \d:/ })).toHaveLength(
      5,
    );
    expect(screen.getByTestId('set-note')).toHaveTextContent(
      'Starter set. Colours are estimated from published values until you calibrate. Changing a filament makes your own copy.',
    );
    expect(screen.queryByText(/This set is calibrated/)).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Rebuild colour table' }),
    ).toBeNull();
    expect(screen.getByTestId('table-status')).toHaveTextContent(
      /estimate from the published colours and TD/,
    );
  });

  it('hides the dark checkbox and role text unless ?debug', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await user.click(screen.getByRole('button', { name: /^Slot 4:/ }));
    expect(screen.queryByLabelText('Dark or opaque filament 4')).toBeNull();
    expect(screen.queryByText(/dark|opaque|white role/i)).toBeNull();
  });

  it('switches to the CMY preset, edits the list and keeps the roles in sync (?debug)', async () => {
    window.history.pushState({}, '', '/?debug');
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await chooseSet(user, /^CMY \(3\)/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
    expect(
      screen.getByRole('button', { name: /^Slot 3: Yellow/ }),
    ).toBeVisible();
    expect(screen.getByTestId('table-status')).toHaveTextContent(
      /instant estimate/,
    );
    expect(slotLabel(3)).toBe('Y');
    // add a white filament with the stepper: the picker opens for the new slot
    await user.click(screen.getByRole('button', { name: 'More filaments' }));
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(4));
    await user.click(screen.getByRole('button', { name: 'Custom filament…' }));
    fireEvent.change(screen.getByLabelText('Filament colour'), {
      target: { value: '#ffffff' },
    });
    await user.type(screen.getByLabelText('Filament name'), 'Snow');
    await user.type(screen.getByLabelText('Filament TD'), '4');
    await user.click(screen.getByRole('button', { name: 'Use this filament' }));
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
    await user.click(screen.getByRole('button', { name: 'Fewer filaments' }));
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
  });

  it('editing a slot of the built-in set forks a custom copy; the set can be deleted again', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await openCustom(user, 5);
    await user.clear(screen.getByLabelText('Filament name'));
    await user.type(screen.getByLabelText('Filament name'), 'Snow');
    await user.click(screen.getByRole('button', { name: 'Use this filament' }));
    await waitFor(() => expect(Sets.activeSet().builtin).toBeUndefined());
    expect(Sets.activeSet().filaments).toHaveLength(5);
    expect(Sets.activeSet().filaments[4].name).toBe('Snow');
    expect(Sets.allSets()[0].filaments[4].name).toBe('White');
    expect(screen.getByTestId('set-name')).toHaveTextContent(/Your set/);
    await user.click(screen.getByRole('button', { name: 'Sets…' }));
    await user.click(screen.getByRole('button', { name: /^Delete set/ }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(Sets.activeSet().id).toBe('cmykw'));
  });

  it('picking a database filament fills the slot with brand, material, colour and TD', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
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
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the stepper is bounded by the model and notes counts above the shipped heads', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    expect(screen.queryByTestId('above-shipped')).toBeNull();
    const more = screen.getByRole('button', { name: 'More filaments' });
    await user.click(more);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(await screen.findByTestId('above-shipped')).toHaveTextContent(
      /comes with 5 print heads/,
    );
    expect(Sets.activePrinter().physicalSlots).toBe(6);
    await user.click(more);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() =>
      expect(screen.getByTestId('filament-count')).toHaveTextContent('7'),
    );
    expect(more).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Fewer filaments' }));
    await user.click(screen.getByRole('button', { name: 'Fewer filaments' }));
    await waitFor(() => expect(Sets.activePrinter().id).toBe('bambu-p3c'));
    expect(screen.queryByTestId('above-shipped')).toBeNull();
  });

  it('choosing another printer model shows its plain-language switch note', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    expect(screen.getByTestId('switch-note')).toHaveTextContent(
      /own print head/,
    );
    await user.selectOptions(
      screen.getByLabelText('Printer model'),
      'bambu-x1-carbon',
    );
    await waitFor(() =>
      expect(Sets.activePrinter().modelId).toBe('bambu-x1-carbon'),
    );
    expect(screen.getByTestId('switch-note')).toHaveTextContent(
      /One nozzle prints every colour/,
    );
    expect(screen.queryByText(/verified/i)).toBeNull();
    // the set is untouched and still fits
    expect(Sets.activeSet().id).toBe('cmykw');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('adds a printer from an uploaded template and validates the filament count', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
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
    render(<PrinterSetup />);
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

  it('rebuilds the colour table with progress and labels it uncalibrated', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup photons={150} />);
    await chooseSet(user, /^CMY \(3\)/);
    await screen.findAllByText(/231 recipes/);
    await user.click(
      screen.getByRole('button', { name: 'Rebuild colour table' }),
    );
    expect(
      await screen.findByText(/Built 231 recipes/, undefined, {
        timeout: 60000,
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('table-status')).toHaveTextContent(
      /Uncalibrated/,
    );
    expect(Sets.isQuickTable()).toBe(false);
  }, 90000);

  /** The list with the setup file's Save and file input, as the Setup panel and the app wire them. */
  function WithSetupFile() {
    const [said, say] = useState('');
    const file = useMySetup(say);
    return (
      <>
        <PrinterSetup />
        <button onClick={() => void file.save()}>Save my setup</button>
        {file.input}
        {file.prompt}
        <p>{said}</p>
      </>
    );
  }

  it('saves and loads my setup as one file (an older setup file loads too)', async () => {
    const user = userEvent.setup();
    render(<WithSetupFile />);
    await chooseSet(user, /^RGB \+ White/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(4));
    const legacy = Sets.exportSetup();
    await user.click(screen.getByRole('button', { name: 'Save my setup' }));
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
      await screen.findByText(/Loaded your setup: 1 filament set added\./),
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
    render(<WithSetupFile />);
    await chooseSet(user, /^RGB \+ White/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(4));
    const id = Sets.activeSet().id;
    await user.click(screen.getByRole('button', { name: 'Save my setup' }));
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    const json = await dl.saved[0].blob.text();
    // this device changes the set after the file was saved
    await Sets.saveSet({ ...Sets.activeSet(), name: 'Changed here' });
    await user.upload(
      screen.getByLabelText('Load my setup file'),
      new File([json], 'setup.json'),
    );
    const q = await screen.findByTestId('mysetup-prompt');
    expect(q).toHaveTextContent(
      'different versions of things already on this device',
    );
    expect(q).toHaveTextContent('RGB + White');
    // nothing was written yet
    expect(Sets.allSets().find((s) => s.id === id)!.name).toBe('Changed here');
    await user.click(screen.getByRole('button', { name: 'Keep mine' }));
    expect(
      await screen.findByText(/differ from the file and were kept/),
    ).toBeInTheDocument();
    expect(Sets.allSets().find((s) => s.id === id)!.name).toBe('Changed here');
    expect(screen.queryByTestId('mysetup-prompt')).toBeNull();
    // again, and this time use the file's version
    await user.upload(
      screen.getByLabelText('Load my setup file'),
      new File([json], 'setup.json'),
    );
    await user.click(
      await screen.findByRole('button', { name: "Use the file's" }),
    );
    await waitFor(() =>
      expect(Sets.allSets().find((s) => s.id === id)!.name).toBe('RGB + White'),
    );
  });

  it('selecting the calibrated set returns to CMYKW', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await chooseSet(user, /^CMY \(3\)/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
    await chooseSet(user, /^CMYKW starter set/);
    await waitFor(() => expect(Sets.activeSet().id).toBe('cmykw'));
  });

  it('a non-CMYKW set (RGB + White) fills the list and leaves the P3C profile alone', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await chooseSet(user, /^RGB \+ White/);
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: /^Slot \d:/ })).toHaveLength(
        4,
      ),
    );
    expect(screen.getByRole('button', { name: /^Slot 3: Blue/ })).toBeVisible();
    expect(Sets.activePrinter()).toMatchObject({ id: 'bambu-p3c' });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('a custom filament keeps its see-through kind and attenuation', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await openCustom(user, 1);
    await user.type(screen.getByLabelText('Filament name'), 'Smoke');
    await user.selectOptions(
      screen.getByLabelText('Filament see-through'),
      'tinted',
    );
    await user.type(screen.getByLabelText('Filament attenuation'), '1.5');
    await user.click(screen.getByRole('button', { name: 'Use this filament' }));
    await waitFor(() =>
      expect(Sets.activeSet().filaments[0].transparency).toEqual({
        kind: 'tinted',
        attenuationMm: 1.5,
      }),
    );
  });
});
