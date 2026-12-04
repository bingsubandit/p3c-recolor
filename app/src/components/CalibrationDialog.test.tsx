// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BUILTIN_SET, type FilamentSet } from '../lib/filaments';
import { planSwatch } from '../lib/calibration/swatch';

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
  it('requires white paper and names the black slot of the CMYKW set', () => {
    render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.getByText(/white paper must be in the frame/)).toBeTruthy();
    expect(screen.queryByText(/paper in frame is optional/)).toBeNull();
    expect(screen.getByText(/Live Photo/)).toBeTruthy();
    expect(screen.getByText(/RAW support in the app is coming/)).toBeTruthy();
    const r = screen.getByTestId('black-slot-reminder');
    expect(r.textContent).toContain('Put an opaque black in slot 4');
    expect(r.textContent).toContain('4 Black');
    // the first-time plate is marked as the legacy plate
    expect(screen.getByTestId('legacy-plate-note').textContent).toMatch(
      /legacy plate/,
    );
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

  it('asks for an opaque black in the slot of a translucent black', () => {
    current = translucentBlack;
    render(<CalibrationDialog onClose={() => {}} />);
    const r = screen.getByTestId('black-slot-reminder');
    expect(r.textContent).toContain('Put an opaque black in slot 4');
    expect(r.textContent).toContain('Mist Black');
    expect(r.textContent).toContain('translucent');
  });

  it('the swatch dialog shows one photo area per piece and the reminder', () => {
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
    expect(screen.getAllByText(/^Piece \d+ of \d+: nubs/).length).toBe(
      swatch!.plan.pieces!.length,
    );
    expect(screen.getByTestId('black-slot-reminder')).toBeTruthy();
    expect(screen.queryByTestId('legacy-plate-note')).toBeNull();
  });
});
