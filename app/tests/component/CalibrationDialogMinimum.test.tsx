// @vitest-environment jsdom
// The ten-cell minimum counts accepted RECIPE cells only (Dec 15): eight cells and two reference strips are ten
// measurements but eight cells, and must not reach it.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeasuredNub } from '../../src/lib/calibration/measure';
import { planCard } from '../../src/lib/calibration/card';
import './setup';

const measuredAt = (idx: number[]): MeasuredNub[] =>
  idx.map((index) => ({
    index,
    raw: [0.4, 0.4, 0.4],
    lin: [0.4, 0.4, 0.4],
  }));
const plan = planCard();
const cells = (n: number) => Array.from({ length: n }, (_, i) => i);
const refs = [plan.refs.black!, plan.refs.white!];

// a stand-in for the photo area: one button per scenario reports the readings
vi.mock('../../src/components/CardPhotos', () => ({
  CardPhotos: (p: {
    onMeasured: (m: MeasuredNub[]) => void;
    aside?: React.ReactNode;
  }) => (
    <div>
      {p.aside}
      <button onClick={() => p.onMeasured(measuredAt([...cells(8), ...refs]))}>
        eight cells and two references
      </button>
      <button onClick={() => p.onMeasured(measuredAt([...cells(10), ...refs]))}>
        ten cells and two references
      </button>
    </div>
  ),
}));

import { CalibrationDialog } from '../../src/components/CalibrationDialog';

afterEach(cleanup);

describe('CalibrationDialog: the minimum counts recipe cells', () => {
  it('eight recipe cells plus two reference strips do not reach the ten-cell minimum', async () => {
    const user = userEvent.setup();
    render(<CalibrationDialog onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /Next: take photos/ }));
    await user.click(
      screen.getByRole('button', { name: /Next: upload photos/ }),
    );
    await user.click(
      screen.getByRole('button', { name: 'eight cells and two references' }),
    );
    expect(plan.refs.black).toBeGreaterThanOrEqual(plan.cells);
    expect(
      screen.getByText(/8 patches read \(the card has 16\); at least 10/),
    ).toBeTruthy();
    const confirm = screen.getByRole('button', {
      name: 'Confirm the card, read colours',
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
  });
  it('ten recipe cells reach it', async () => {
    const user = userEvent.setup();
    render(<CalibrationDialog onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: /Next: take photos/ }));
    await user.click(
      screen.getByRole('button', { name: /Next: upload photos/ }),
    );
    await user.click(
      screen.getByRole('button', { name: 'ten cells and two references' }),
    );
    const confirm = screen.getByRole('button', {
      name: 'Confirm the card, read colours',
    }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(false);
  });
});
