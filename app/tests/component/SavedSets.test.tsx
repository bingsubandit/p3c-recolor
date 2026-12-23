// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrinterSetup } from '../../src/components/PrinterSetup';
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
const openMenu = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Sets…' }));

describe('the saved sets in the Sets menu', () => {
  it('lists each saved set once, with its calibration status', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup onCalibrate={() => {}} />);
    await openMenu(user);
    expect(screen.getAllByRole('menu')).toHaveLength(1);
    expect(status('cmykw')).toHaveTextContent('estimates only');
    await Sets.editActiveSet(rename(5, 'Ivory'));
    const mine = Sets.activeSet();
    expect(status(mine.id)).toHaveTextContent('estimates only');
    // two of five filaments calibrated
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-10T10:00:00Z'));
    await Sets.recordFit(Cal.currentModel(), [0, 1]);
    await applyTableOfFits();
    await waitFor(() =>
      expect(status(mine.id)).toHaveTextContent('2 of 5 filaments calibrated'),
    );
    await Sets.recordFit(Cal.currentModel());
    await applyTableOfFits();
    await waitFor(() =>
      expect(status(mine.id)).toHaveTextContent('calibrated 2026-12-10'),
    );
    // the starter set shares four of those filaments; the status is the one of the slots
    expect(screen.getByTestId('set-cal-count')).toHaveTextContent(
      '5 of 5 calibrated',
    );
    expect(status('cmykw')).toHaveTextContent('4 of 5 filaments calibrated');
  });

  it('use switches the set, and a copy of nothing is made', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await Sets.editActiveSet(rename(5, 'Ivory'));
    await user.click(screen.getByRole('button', { name: 'Sets…' }));
    await user.click(
      screen.getByRole('menuitem', { name: /^CMYKW starter set/ }),
    );
    await waitFor(() => expect(Sets.activeSet().builtin).toBe(true));
    expect(Sets.allSets()).toHaveLength(2);
    expect(screen.getByTestId('set-name')).toHaveTextContent(/Starter set/);
  });

  it('rename keeps the filaments and can be cancelled', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    const mine = await Sets.editActiveSet(rename(5, 'Ivory'));
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: /^Rename set/ }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(Sets.activeSet().name).toBe(mine.name);
    await user.click(screen.getByRole('button', { name: /^Rename set/ }));
    const input = screen.getByLabelText(/^New name of/);
    await user.clear(input);
    await user.type(input, 'Warm white{Enter}');
    await waitFor(() => expect(Sets.activeSet().name).toBe('Warm white'));
    expect(Sets.activeSet().filaments).toEqual(mine.filaments);
    expect(screen.getByTestId('set-name')).toHaveTextContent('Warm white');
  });

  it('delete asks first, says the calibrations stay, and can be refused', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    const mine = await Sets.editActiveSet(rename(5, 'Ivory'));
    await openMenu(user);
    await user.click(screen.getByRole('button', { name: /^Delete set/ }));
    const ask = screen.getByRole('alert');
    expect(ask).toHaveTextContent(/keep their calibrations/);
    await user.click(within(ask).getByRole('button', { name: 'Keep it' }));
    expect(Sets.allSets().map((s) => s.id)).toContain(mine.id);
    await user.click(screen.getByRole('button', { name: /^Delete set/ }));
    await user.click(screen.getByRole('button', { name: 'Yes, delete' }));
    await waitFor(() => expect(Sets.allSets()).toHaveLength(1));
    expect(Sets.activeSet().builtin).toBe(true);
  });

  it('the starter set can be used but not renamed or deleted', async () => {
    const user = userEvent.setup();
    render(<PrinterSetup />);
    await openMenu(user);
    expect(screen.queryByRole('button', { name: /^Rename set/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Delete set/ })).toBeNull();
  });
});
