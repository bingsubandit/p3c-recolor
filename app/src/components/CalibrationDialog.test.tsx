// @vitest-environment jsdom
import {
  cleanup,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_SET, type FilamentSet } from '../lib/filaments';
import { cardLegendMarkdown, planCard } from '../lib/calibration/card';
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
  it('step 2 asks for white paper and filters off in pictures and names no black slot for the CMYKW set', async () => {
    render(<CalibrationDialog onClose={() => {}} />);
    // the photo instructions live in step 2, not in step 1
    expect(screen.getByTestId('tip-paper').closest('[hidden]')).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByTestId('tip-paper').textContent).toContain(
      'White paper beside',
    );
    expect(screen.getByTestId('tip-filters').textContent).toContain(
      'Live Photo',
    );
    expect(
      screen.getByRole('button', { name: /Choose photo/ }).textContent,
    ).toContain('RAW');
    // every tip is there, as a picture
    for (const id of ['front', 'dark', 'light', 'glare', 'paper', 'filters'])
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
  it('offers no legend download; the 3MF download records the card', async () => {
    localStorage.clear();
    render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.queryByRole('button', { name: /legend/i })).toBeNull();
    expect(printedCards()).toHaveLength(0);
    await userEvent.click(
      screen.getByRole('button', { name: 'Download card' }),
    );
    await waitFor(() => expect(printedCards()).toHaveLength(1));
    expect(saveFile).not.toHaveBeenCalledWith(
      expect.stringMatching(/\.md$/),
      expect.anything(),
      expect.anything(),
    );
  });
  it('with no record the dialog offers the card file, and reads an old legend', async () => {
    localStorage.clear();
    render(<CalibrationDialog onClose={() => {}} />);
    const source = screen.getByTestId('card-plan-source');
    expect(screen.getByText('Other card')).toBeTruthy();
    // the design name and plan code are for `?debug` only
    expect(source.textContent).not.toMatch(planCard().planId);
    expect(source.textContent).not.toMatch(planCard().design);
    await userEvent.upload(
      screen.getByTestId('card-plan-import'),
      new File([cardLegendMarkdown(planCard())], 'legend.md', {
        type: 'text/markdown',
      }),
    );
    await waitFor(() => expect(printedCards()).toHaveLength(1));
    expect(printedCards()[0].imported).toBe(true);
  });
});
