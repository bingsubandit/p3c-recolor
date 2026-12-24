// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_SET, type FilamentSet } from '../lib/filaments';
import { planCard } from '../lib/calibration/card';
import { planSwatch } from '../lib/calibration/swatch';
import { saveFile } from '../lib/download';
import { printedCards } from '../lib/calibration/cardPlanStore';

let current: FilamentSet = BUILTIN_SET;
vi.mock('../lib/sets', async (orig) => ({
  ...(await orig<typeof import('../lib/sets')>()),
  activeSet: () => current,
}));
vi.mock('../lib/download', () => ({
  saveFile: vi.fn(async (filename: string) => ({ filename })),
}));

import { CalibrationDialog } from './CalibrationDialog';

afterEach(() => {
  cleanup();
  current = BUILTIN_SET;
});

const translucentBlack: FilamentSet = {
  id: 'mist',
  name: 'Mist',
  filaments: [
    { slot: 1, name: 'Cyan', hex: '#0086d6' },
    { slot: 2, name: 'Magenta', hex: '#ec008c' },
    { slot: 3, name: 'Yellow', hex: '#f4ee2a' },
    { slot: 4, name: 'Mist Black', hex: '#101010', td: 12 },
    { slot: 5, name: 'White', hex: '#f5f5f5' },
  ],
};

describe('CalibrationDialog photo and slot text', () => {
  it('step 2 requires white paper (the help has the full protocol) and names no black slot for the CMYKW set', async () => {
    render(<CalibrationDialog onClose={() => {}} />);
    // the photo instructions live in step 2, not in step 1
    expect(
      screen.getByTestId('card-photo-help').closest('[hidden]'),
    ).toBeTruthy();
    await userEvent.click(
      screen.getByRole('button', { name: 'Already printed' }),
    );
    const help = within(screen.getByTestId('card-photo-help'));
    expect(help.getByText(/white paper must be in the frame/)).toBeTruthy();
    expect(help.queryByText(/paper in frame is optional/)).toBeNull();
    expect(help.getByText(/Live Photo/)).toBeTruthy();
    expect(help.getByText(/RAW \(ProRAW or DNG\) is preferred/)).toBeTruthy();
    // every tip is there, as a picture or a line
    for (const id of ['filters', 'light', 'paper', 'raw', 'flat', 'many'])
      expect(screen.getByTestId(`tip-${id}`)).toBeTruthy();
    expect(screen.queryByTestId('black-slot-reminder')).toBeNull();
    // the user plate follows the piece rule: no legacy note, no old-plate switch
    expect(screen.queryByTestId('legacy-plate-note')).toBeNull();
    expect(
      screen.queryByRole('checkbox', { name: /old plate design/ }),
    ).toBeNull();
  });

  it('says in its first line whether the set is calibrated and hides the plate v3 panel without ?debug', () => {
    render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.getByTestId('calibration-summary').textContent).toMatch(
      /calibrat/,
    );
    expect(screen.queryByText('Print V')).toBeNull();
  });

  it('tells a set without a dark or light reference to mark white paper', () => {
    current = {
      id: 'cmy',
      name: 'CMY',
      filaments: translucentBlack.filaments.slice(0, 3),
    };
    render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.getByTestId('low-contrast-note').textContent).toMatch(
      /Mark white paper in the photo/,
    );
  });

  it('shows no such note for the CMYKW set and the Mist set', () => {
    render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.queryByTestId('low-contrast-note')).toBeNull();
    cleanup();
    current = translucentBlack;
    render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.queryByTestId('low-contrast-note')).toBeNull();
  });

  it('the swatch dialog shows one photo area per card', () => {
    const swatch = planSwatch(
      Array.from({ length: 19 }, (_, i) => ({
        id: i + 1,
        target: '#336699',
        recipe: {
          slots: [1, 5],
          ratios: [(i + 1) / 20, 1 - (i + 1) / 20],
        },
      })),
    );
    render(<CalibrationDialog onClose={() => {}} swatch={swatch} />);
    expect(screen.getAllByText(/^Card \d+ of \d+: \d+ patches/).length).toBe(
      swatch!.cards.length,
    );
    expect(swatch!.cards.length).toBeGreaterThan(1);
    expect(screen.getAllByLabelText(/^Choose photo/).length).toBe(
      swatch!.cards.length,
    );
    // no roof photo, no nub-plate marker on the swatch path
    expect(screen.queryByText(/Roofs/)).toBeNull();
    expect(screen.queryByTestId('black-slot-reminder')).toBeNull();
    expect(screen.queryByTestId('legacy-plate-note')).toBeNull();
  });
});

describe('which card plan a photo is read against', () => {
  it('a legend download alone does not record the card as printed; the 3MF does', async () => {
    localStorage.clear();
    render(<CalibrationDialog onClose={() => {}} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'About the card' }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: /Download legend/ }),
    );
    await waitFor(() =>
      expect(saveFile).toHaveBeenCalledWith(
        'p3c_calibration_card_legend.md',
        expect.any(String),
        'text/markdown',
      ),
    );
    expect(printedCards()).toHaveLength(0);
    await userEvent.click(
      screen.getByRole('button', { name: 'Download card' }),
    );
    await waitFor(() => expect(printedCards()).toHaveLength(1));
  });
  it('with no record the dialog says so and offers the import', () => {
    localStorage.clear();
    render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.getByTestId('card-plan-unrecorded').textContent).toMatch(
      /does not know which card you printed/,
    );
    expect(screen.getByTestId('card-plan-import')).toBeTruthy();
    expect(screen.getByText('Load a legend or 3MF')).toBeTruthy();
    // the design name and plan code are for `?debug` only
    const source = screen.getByTestId('card-plan-source').textContent!;
    expect(source).toContain('the current card for these filaments.');
    expect(source).not.toMatch(planCard().planId);
    expect(source).not.toMatch(planCard().design);
  });
});
