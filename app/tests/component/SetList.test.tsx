// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Panel } from './setupHarness';
import type { SetFilament } from '../../src/lib/filaments';
import * as Cal from '../../src/lib/calibration/store';
import * as Sets from '../../src/lib/sets';
import { applyTableOfFits } from '../helpers/calTable';
import { captureDownloads } from './helpers';
import './setup';

let dl: ReturnType<typeof captureDownloads>;
beforeEach(async () => {
  localStorage.clear();
  window.history.pushState({}, '', '/');
  dl = captureDownloads();
  await Sets.resetSetupForTests();
});
afterEach(() => {
  dl.restore();
  vi.useRealTimers();
});

/** A second set: a copy of the loaded one with an edit. */
const variant = async (slot: number, name: string) => {
  await Sets.copySet(Sets.activeSet(), 'Mine');
  await Sets.editActiveSet(rename(slot, name));
  return Sets.activeSet();
};

const status = (id: string) => screen.getByTestId(`set-status-${id}`);
const rename =
  (slot: number, name: string) =>
  (fs: SetFilament[]): SetFilament[] =>
    fs.map((f) => (f.slot === slot ? { ...f, name } : f));
type User = ReturnType<typeof userEvent.setup>;
const options = (user: User) =>
  user.click(screen.getByRole('button', { name: 'Manage set' }));
const setOption = async (user: User, name: string) => {
  await options(user);
  await user.click(screen.getByRole('menuitem', { name }));
};

describe('the sets in Setup', () => {
  it('lists each other set once, with its calibration status', async () => {
    render(<Panel />);
    await variant(5, 'Ivory');
    const mine = Sets.activeSet();
    await waitFor(() =>
      expect(status('cmykw-generic')).toHaveTextContent('estimates only'),
    );
    expect(screen.queryByTestId(`set-status-${mine.id}`)).toBeNull();
    // two of five filaments calibrated
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    await Sets.recordFit(Cal.currentModel(), [0, 1]);
    await applyTableOfFits();
    await waitFor(() =>
      expect(screen.getByTestId('setup-status')).toHaveTextContent(
        '2 of 5 calibrated',
      ),
    );
    expect(status('cmykw-generic')).toHaveTextContent(
      '2 of 5 filaments calibrated',
    );
    await Sets.recordFit(Cal.currentModel());
    await applyTableOfFits();
    await waitFor(() =>
      expect(screen.getByTestId('setup-status')).toHaveTextContent(
        'Calibrated 10 Dec',
      ),
    );
    // the other set shares four of those filaments; the status is the one of the slots
    expect(status('cmykw-generic')).toHaveTextContent(
      '4 of 5 filaments calibrated',
    );
  });

  it('a row switches the set, and a copy of nothing is made', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await variant(5, 'Ivory');
    await user.click(
      await screen.findByRole('button', { name: /^CMYKW.*estimates/ }),
    );
    await waitFor(() => expect(Sets.activeSet().id).toBe('cmykw-generic'));
    expect(Sets.allSets()).toHaveLength(2);
    expect(screen.getByTestId('set-name')).toHaveTextContent('CMYKW');
  });

  it('rename keeps the filaments and can be cancelled', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    const mine = await variant(5, 'Ivory');
    await setOption(user, 'Rename');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(Sets.activeSet().name).toBe(mine.name);
    await setOption(user, 'Rename');
    const input = screen.getByLabelText(/^New name of/);
    await user.clear(input);
    await user.type(input, 'Warm white{Enter}');
    await waitFor(() => expect(Sets.activeSet().name).toBe('Warm white'));
    expect(Sets.activeSet().filaments).toEqual(mine.filaments);
    expect(screen.getByTestId('set-name')).toHaveTextContent('Warm white');
  });

  it('duplicate copies the loaded set under its own name', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    const mine = await variant(5, 'Ivory');
    await setOption(user, 'Duplicate');
    await waitFor(() => expect(Sets.allSets()).toHaveLength(3));
    expect(Sets.activeSet().name).toBe(`${mine.name} copy`);
    expect(Sets.activeSet().filaments).toEqual(mine.filaments);
  });

  it('delete asks first, says the calibrations stay, and can be refused', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    const mine = await variant(5, 'Ivory');
    await setOption(user, 'Delete set');
    const ask = screen.getByRole('alert');
    expect(ask).toHaveTextContent(/stay calibrated/);
    await user.click(within(ask).getByRole('button', { name: 'Keep it' }));
    expect(Sets.allSets().map((s) => s.id)).toContain(mine.id);
    await setOption(user, 'Delete set');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(Sets.allSets()).toHaveLength(1));
    expect(Sets.activeSet().id).toBe('cmykw-generic');
  });

  it('the default set is renamed like any set, and deleting the last one brings a fresh CMYKW', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await setOption(user, 'Rename');
    const input = screen.getByLabelText(/^New name of/);
    await user.clear(input);
    await user.type(input, 'Mine{Enter}');
    await waitFor(() => expect(Sets.activeSet().name).toBe('Mine'));
    await setOption(user, 'Delete set');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(Sets.activeSet().name).toBe('CMYKW'));
    expect(Sets.allSets()).toHaveLength(1);
    expect(Sets.activeSet().filaments.every((f) => !f.brand && !f.td)).toBe(
      true,
    );
  });

  it('equal names show the filaments they differ in', async () => {
    render(<Panel />);
    const first = await variant(5, 'Ivory');
    await Sets.selectSet('cmykw-generic');
    const second = await variant(5, 'Snow');
    expect(second.name).not.toBe(first.name);
    // names the user gave are hers: two alike are told apart by their filaments
    await Sets.renameSet(second.id, first.name);
    await Sets.selectSet('cmykw-generic');
    const rows = await screen.findByRole('region', { name: 'Filament sets' });
    expect(rows).toHaveTextContent(/Ivory/);
    expect(rows).toHaveTextContent(/Snow/);
  });

  it('forgetting a calibration names the sets that share the spools and asks first', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await variant(5, 'Ivory');
    await Sets.recordFit(Cal.currentModel());
    await applyTableOfFits();
    await waitFor(() =>
      expect(screen.getByTestId('setup-status')).toHaveTextContent(
        'Calibrated',
      ),
    );
    await setOption(user, 'Forget calibration…');
    expect(screen.getByTestId('forget-shared')).toHaveTextContent(
      'Also used in CMYKW.',
    );
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(Sets.calibrationStatus().every((s) => s.calibrated)).toBe(true);
    await setOption(user, 'Forget calibration…');
    await user.click(screen.getByRole('button', { name: 'Forget' }));
    await waitFor(() =>
      expect(Sets.calibrationStatus().some((s) => s.calibrated)).toBe(false),
    );
  });

  it('spools measured in separate calibrations are calibrated separately', async () => {
    render(<Panel />);
    await variant(5, 'Ivory');
    await Sets.recordFit(Cal.currentModel(), [4]);
    await Sets.selectSet('cmykw-generic');
    await Sets.recordFit(Cal.currentModel());
    expect(Sets.measuredTogether()).toBe(true);
    const mine = Sets.allSets()[1];
    await Sets.selectSet(mine.id);
    await applyTableOfFits();
    expect(Sets.measuredTogether()).toBe(false);
    await waitFor(() =>
      expect(screen.getByTestId('setup-status')).toHaveTextContent(
        'Calibrated separately',
      ),
    );
    expect(screen.getByTestId('setup-calibrate')).toHaveTextContent(
      'Calibrate together',
    );
    await Sets.recordFit(Cal.currentModel());
    expect(Sets.measuredTogether()).toBe(true);
  });
});
