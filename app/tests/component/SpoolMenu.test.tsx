// @vitest-environment jsdom
// The calibration menu of a spool and the question after an edit that would leave a calibration behind.
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calibrations } from '../../src/lib/calibration/recordStore';
import { lookupFit } from '../../src/lib/calibration/records';
import * as Cal from '../../src/lib/calibration/store';
import * as Sets from '../../src/lib/sets';
import {
  applyImport,
  exportFilamentText,
  planImport,
  readUserStateFile,
} from '../../src/lib/userState/file';
import { applyTableOfFits } from '../helpers/calTable';
import { forgetSet } from '../helpers/filamentCalibrations';
import { Panel } from './setupHarness';
import './setup';

vi.mock('../../src/lib/filaments', async (orig) => {
  const m = await orig<typeof import('../../src/lib/filaments')>();
  return { ...m, buildSetTable: () => new Promise(() => undefined) };
});

const day = (d: number) =>
  `2026-12-${String(d).padStart(2, '0')}T12:00:00.000Z`;

async function calibrate(at: string, alb: number) {
  const m = Cal.currentModel();
  m.filaments = m.filaments.map((f) => ({ ...f, alb: [alb, alb, alb] }));
  await Sets.recordFit(m, undefined, undefined, undefined, { fittedAt: at });
  await applyTableOfFits();
}
const cyan = () => Sets.activeSet().filaments[0];
const used = () =>
  lookupFit(calibrations(), Sets.filamentKeyOf(cyan()), 'bambu-p3c').optics
    ?.alb[0];
const menu = async (user: ReturnType<typeof userEvent.setup>) => {
  await user.click(screen.getByRole('button', { name: /^Slot 1:/ }));
  await user.click(
    screen.getByRole('button', { name: `Calibration of ${cyan().name}` }),
  );
};

beforeEach(async () => {
  // the labels name the year only when it is not the current one: the clock stands in the year of the fits
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(day(20)) });
  localStorage.clear();
  await Sets.resetSetupForTests();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('the spool menu', () => {
  it('is not there for a filament that was never calibrated', async () => {
    const user = userEvent.setup();
    render(<Panel />);
    await user.click(screen.getByRole('button', { name: /^Slot 1:/ }));
    expect(
      screen.queryByRole('button', { name: /^Calibration of/ }),
    ).toBeNull();
  });

  it('lists the calibrations, newest in use, and takes an earlier one into use', async () => {
    const user = userEvent.setup();
    await calibrate(day(5), 0.2);
    await calibrate(day(10), 0.4);
    render(<Panel />);
    await menu(user);
    expect(screen.getByRole('menu')).toHaveTextContent('In use: 10 Dec · P3C');
    await user.click(screen.getByRole('menuitem', { name: 'Use 5 Dec · P3C' }));
    await waitFor(() => expect(used()).toBe(0.2));
    expect(Sets.filamentHistory(cyan()).map((r) => r.inUse)).toEqual([
      false,
      true,
    ]);
  });

  it('a filament only used as a reference can be forgotten', async () => {
    const user = userEvent.setup();
    await Sets.recordFit(
      Cal.currentModel(),
      [0, 1, 2],
      undefined,
      undefined,
      { fittedAt: day(5) },
      undefined,
      undefined,
      [3, 4],
    );
    render(<Panel />);
    await user.click(screen.getByRole('button', { name: /^Slot 5:/ }));
    const white = Sets.activeSet().filaments[4].name;
    await user.click(
      screen.getByRole('button', { name: `Calibration of ${white}` }),
    );
    expect(screen.getByRole('menu')).toHaveTextContent('Used as reference');
    await user.click(
      screen.getByRole('menuitem', { name: 'Forget calibration' }),
    );
    await waitFor(() =>
      expect(Sets.calibrationStatus()[4].calibrated).toBe(false),
    );
    expect(Sets.calibrationStatus()[3].reference).toBe(true);
  });

  it('forgets one filament only; it can be taken into use again after a reload', async () => {
    const user = userEvent.setup();
    await calibrate(day(5), 0.2);
    render(<Panel />);
    await menu(user);
    await user.click(
      screen.getByRole('menuitem', { name: 'Forget calibration' }),
    );
    await waitFor(() => expect(used()).toBeUndefined());
    expect(Sets.calibrationStatus().map((s) => s.calibrated)).toEqual([
      false,
      true,
      true,
      true,
      true,
    ]);
    await Sets.restoreSetup();
    await menu(user);
    expect(screen.getByRole('menu')).toHaveTextContent('None in use');
    await user.click(screen.getByRole('menuitem', { name: 'Use 5 Dec · P3C' }));
    await waitFor(() => expect(used()).toBe(0.2));
  });

  it('undo takes a forgotten calibration back into every set that shares it', async () => {
    await calibrate(day(5), 0.2);
    const first = Sets.activeSet();
    await Sets.copySet(first, 'Mine');
    const entries = await Sets.forgetCalibration(cyan());
    expect(Sets.setsSharing(cyan())).toContain(first.name);
    expect(Sets.calibrationStatus(first)[0].calibrated).toBe(false);
    await Sets.undoForget(entries);
    expect(Sets.calibrationStatus(first)[0].calibrated).toBe(true);
    expect(used()).toBe(0.2);
  });

  it('saves one filament to a file that brings it back', async () => {
    await calibrate(day(5), 0.2);
    const text = await exportFilamentText(Sets.filamentKeyOf(cyan()));
    expect(readUserStateFile(text).loadouts).toEqual([]);
    await forgetSet();
    localStorage.clear();
    await Sets.resetSetupForTests();
    expect(used()).toBeUndefined();
    await applyImport(await planImport(readUserStateFile(text)), false);
    expect(used()).toBe(0.2);
  });
});

describe('an edit of a calibrated filament', () => {
  const rename = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(screen.getByRole('button', { name: /^Slot 1:/ }));
    await user.click(screen.getByRole('button', { name: 'Edit details' }));
    const name = screen.getByRole('textbox', { name: 'Filament name' });
    await user.clear(name);
    await user.type(name, 'Sky');
    await user.click(
      within(
        screen.getByRole('dialog', { name: /^Filament for slot/ }),
      ).getByRole('button', { name: 'Save' }),
    );
  };

  it('keeps the calibration when it is the same spool', async () => {
    const user = userEvent.setup();
    await calibrate(day(5), 0.2);
    render(<Panel />);
    await rename(user);
    await user.click(screen.getByRole('button', { name: 'Keep calibration' }));
    await waitFor(() => expect(cyan().name).toBe('Sky'));
    expect(Sets.calibrationStatus()[0].calibrated).toBe(true);
    expect(used()).toBe(0.2);
  });

  it('starts from an estimate when it is a new spool', async () => {
    const user = userEvent.setup();
    await calibrate(day(5), 0.2);
    render(<Panel />);
    await rename(user);
    await user.click(screen.getByRole('button', { name: 'New spool' }));
    await waitFor(() => expect(cyan().name).toBe('Sky'));
    expect(Sets.calibrationStatus()[0].calibrated).toBe(false);
  });

  it('changes nothing when the question is closed', async () => {
    const user = userEvent.setup();
    await calibrate(day(5), 0.2);
    const name = cyan().name;
    render(<Panel />);
    await rename(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('button', { name: 'New spool' })).toBeNull();
    expect(cyan().name).toBe(name);
  });
});
