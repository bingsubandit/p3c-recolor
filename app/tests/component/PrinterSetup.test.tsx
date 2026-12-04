// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PrinterSetup } from '../../src/components/PrinterSetup';
import { slotLabel } from '../../src/lib/optimizer';
import * as Sets from '../../src/lib/sets';
import { syntheticTemplate } from '../templateHelper';
import { captureDownloads } from './helpers';
import './setup';

let dl: ReturnType<typeof captureDownloads>;
beforeEach(async () => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
  dl = captureDownloads();
  await Sets.resetSetupForTests();
});
afterEach(() => dl.restore());

const choosePreset = async (
  user: ReturnType<typeof userEvent.setup>,
  name: RegExp,
) => {
  const sel = screen.getByLabelText('Preset') as HTMLSelectElement;
  const opt = [...sel.options].find((o) => name.test(o.textContent ?? ''))!;
  await user.selectOptions(sel, opt.value);
};

describe('PrinterSetup', () => {
  it('shows the built-in P3C + CMYKW by default', () => {
    render(<PrinterSetup />);
    expect(screen.getByLabelText('Printer profile')).toHaveValue('bambu-p3c');
    expect(screen.getByLabelText('Filament set')).toHaveValue('cmykw');
    expect(screen.getByText(/Built-in CMYKW set/)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Rebuild color table' }),
    ).toBeNull();
    expect(screen.getByTestId('table-status')).toHaveTextContent(
      /fitted built-in table/,
    );
  });

  it('hides the dark checkbox and role text unless ?debug', () => {
    render(<PrinterSetup />);
    expect(screen.queryByLabelText('Dark or opaque filament 1')).toBeNull();
    expect(screen.queryByText('white')).toBeNull();
  });

  it('switches to the CMY preset, edits the list and keeps the roles in sync (?debug)', async () => {
    window.history.pushState({}, '', '/?debug');
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await choosePreset(user, /^CMY \(3\)/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
    expect(screen.getByLabelText('Name of filament 3')).toHaveValue('Yellow');
    expect(screen.getByTestId('table-status')).toHaveTextContent(
      /instant estimate/,
    );
    expect(slotLabel(3)).toBe('Y');
    // add a white filament: it gets the white role
    await user.click(screen.getByRole('button', { name: 'Add filament' }));
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(4));
    fireEvent.change(screen.getByLabelText('Color of filament 4'), {
      target: { value: '#ffffff' },
    });
    await user.clear(screen.getByLabelText('Name of filament 4'));
    await user.type(screen.getByLabelText('Name of filament 4'), 'Snow');
    await user.type(screen.getByLabelText('TD of filament 4'), '4');
    await waitFor(() =>
      expect(Sets.activeSet().filaments[3]).toMatchObject({
        name: 'Snow',
        hex: '#ffffff',
        td: 4,
      }),
    );
    expect(screen.getAllByText('white')).toHaveLength(1);
    // toggle dark on the first filament
    await user.click(screen.getByLabelText('Dark or opaque filament 1'));
    await waitFor(() =>
      expect(Sets.activeSet().filaments[0].opaqueDark).toBe(true),
    );
    expect(screen.getAllByText('dark').length).toBeGreaterThan(1);
    // remove it again
    await user.click(screen.getByLabelText('Remove filament 4'));
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
    await user.type(screen.getByLabelText('Set name'), '!');
    await waitFor(() => expect(Sets.activeSet().name).toMatch(/!$/));
  });

  it('customizes a copy of the built-in set and can delete it', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await user.click(screen.getByRole('button', { name: /Customize a copy/ }));
    await waitFor(() => expect(Sets.activeSet().builtin).toBeUndefined());
    expect(Sets.activeSet().filaments).toHaveLength(5);
    await user.click(screen.getByRole('button', { name: 'Delete set' }));
    await waitFor(() => expect(Sets.activeSet().id).toBe('cmykw'));
  });

  it('adds a printer from an uploaded template and validates the filament count', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await user.click(
      screen.getByRole('button', {
        name: /Add printer from Bambu Studio project/,
      }),
    );
    const bytes = await syntheticTemplate(2, 'Tiny 0.4 nozzle');
    const file = new File([bytes as BlobPart], 'empty.3mf');
    await user.upload(screen.getByLabelText('Printer template 3mf'), file);
    await waitFor(() =>
      expect(Sets.activePrinter().name).toBe('Tiny 0.4 nozzle'),
    );
    expect(Sets.activePrinter().physicalSlots).toBe(2);
    expect(
      await screen.findByText(/Template: Tiny 0.4 nozzle/),
    ).toBeInTheDocument();
    // CMYKW (5) does not fit 2 slots
    expect(await screen.findByRole('alert')).toHaveTextContent(/do not fit/);
    // raise the slot count
    fireEvent.change(
      screen.getByLabelText('Physical slots (heads / AMS slots)'),
      { target: { value: '5' } },
    );
    await waitFor(() => expect(Sets.activePrinter().physicalSlots).toBe(5));
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Remove printer' }));
    await waitFor(() => expect(Sets.activePrinter().id).toBe('bambu-p3c'));
  });

  it('reports an unreadable template', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await user.click(screen.getByRole('button', { name: /Add printer from/ }));
    await user.upload(
      screen.getByLabelText('Printer template 3mf'),
      new File(['nope'], 'bad.3mf'),
    );
    expect(
      await screen.findByText(/Could not read template/),
    ).toBeInTheDocument();
    expect(Sets.activePrinter().id).toBe('bambu-p3c');
  });

  it('rebuilds the color table with progress and labels it uncalibrated', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup photons={150} />);
    await choosePreset(user, /^CMY \(3\)/);
    await screen.findAllByText(/231 recipes/);
    await user.click(
      screen.getByRole('button', { name: 'Rebuild color table' }),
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

  it('exports and imports the setup as JSON', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await choosePreset(user, /^RGB \+ White/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(4));
    await user.click(screen.getByRole('button', { name: 'Save setup…' }));
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    const json = await dl.saved[0].blob.text();
    expect(JSON.parse(json).sets[0].filaments).toHaveLength(4);
    await Sets.deleteSet(Sets.activeSet().id);
    await user.upload(
      screen.getByLabelText('Import setup file'),
      new File([json], 'setup.json'),
    );
    expect(
      await screen.findByText(/Imported 0 printers and 1 sets/),
    ).toBeInTheDocument();
    await user.upload(
      screen.getByLabelText('Import setup file'),
      new File(['{'], 'bad.json'),
    );
    expect(await screen.findByText(/Could not import/)).toBeInTheDocument();
  });

  it('selecting the built-in preset returns to CMYKW', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await choosePreset(user, /^CMY \(3\)/);
    await waitFor(() => expect(Sets.activeSet().filaments).toHaveLength(3));
    await choosePreset(user, /^CMYKW \(/);
    await waitFor(() => expect(Sets.activeSet().id).toBe('cmykw'));
  });
});
