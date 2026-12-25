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
    await Sets.editActiveSet(rename(5, 'Ivory'));
    const mine = Sets.activeSet();
    await waitFor(() =>
      expect(status('cmykw')).toHaveTextContent('estimates only'),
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
    expect(status('cmykw')).toHaveTextContent('2 of 5 filaments calibrated');
    await Sets.recordFit(Cal.currentModel());
    await applyTableOfFits();
    await waitFor(() =>
      expect(screen.getByTestId('setup-status')).toHaveTextContent(
        'Calibrated 10 Dec',
      ),
    );
    // the starter set shares four of those filaments; the status is the one of the slots
    expect(status('cmykw')).toHaveTextContent('4 of 5 filaments calibrated');
  });

  it('a row switches the set, and a copy of nothing is made', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await Sets.editActiveSet(rename(5, 'Ivory'));
    await user.click(
      await screen.findByRole('button', { name: /Starter set.*estimates/ }),
    );
    await waitFor(() => expect(Sets.activeSet().builtin).toBe(true));
    expect(Sets.allSets()).toHaveLength(2);
    expect(screen.getByTestId('set-name')).toHaveTextContent('Starter set');
  });

  it('rename keeps the filaments and can be cancelled', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    const mine = await Sets.editActiveSet(rename(5, 'Ivory'));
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
    const mine = await Sets.editActiveSet(rename(5, 'Ivory'));
    await setOption(user, 'Duplicate');
    await waitFor(() => expect(Sets.allSets()).toHaveLength(3));
    expect(Sets.activeSet().name).toBe(`${mine.name} copy`);
    expect(Sets.activeSet().filaments).toEqual(mine.filaments);
  });

  it('delete asks first, says the calibrations stay, and can be refused', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    const mine = await Sets.editActiveSet(rename(5, 'Ivory'));
    await setOption(user, 'Delete set');
    const ask = screen.getByRole('alert');
    expect(ask).toHaveTextContent(/stay calibrated/);
    await user.click(within(ask).getByRole('button', { name: 'Keep it' }));
    expect(Sets.allSets().map((s) => s.id)).toContain(mine.id);
    await setOption(user, 'Delete set');
    await user.click(screen.getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(Sets.allSets()).toHaveLength(1));
    expect(Sets.activeSet().builtin).toBe(true);
  });

  it('the starter set can be duplicated but not renamed or deleted', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await options(user);
    const renameItem = screen.getByRole('menuitem', { name: 'Rename' });
    expect(renameItem).toHaveAttribute('aria-disabled', 'true');
    await user.click(renameItem);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('menuitem', { name: 'Delete set' })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'Duplicate' })).toBeVisible();
  });

  it('sets the app makes never share a name, and equal names show the filaments they differ in', async () => {
    render(<Panel />);
    const first = await Sets.editActiveSet(rename(5, 'Ivory'));
    await Sets.selectSet(Sets.allSets().find((s) => s.builtin)!.id);
    const second = await Sets.editActiveSet(rename(5, 'Snow'));
    expect(first.name).toBe('My filaments (from CMYKW)');
    expect(second.name).toBe('My filaments (from CMYKW) 2');
    // names the user gave are hers: two alike are told apart by their filaments
    await Sets.renameSet(second.id, first.name);
    await Sets.selectSet(Sets.allSets().find((s) => s.builtin)!.id);
    const rows = await screen.findByRole('region', { name: 'Filament sets' });
    expect(rows).toHaveTextContent(/Ivory/);
    expect(rows).toHaveTextContent(/Snow/);
  });

  it('forgetting a calibration names the sets that share the spools and asks first', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await Sets.editActiveSet(rename(5, 'Ivory'));
    await Sets.recordFit(Cal.currentModel());
    await applyTableOfFits();
    await waitFor(() =>
      expect(screen.getByTestId('setup-status')).toHaveTextContent(
        'Calibrated',
      ),
    );
    await setOption(user, 'Forget calibration…');
    expect(screen.getByTestId('forget-shared')).toHaveTextContent(
      'Also used in Starter set.',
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
    await Sets.editActiveSet(rename(5, 'Ivory'));
    await Sets.recordFit(Cal.currentModel(), [4]);
    await Sets.selectSet('cmykw');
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
