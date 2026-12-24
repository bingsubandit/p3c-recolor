// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CalibrationStatus } from './CalibrationStatus';

afterEach(cleanup);

describe('CalibrationStatus', () => {
  it('marks calibrated and uncalibrated filaments', () => {
    render(
      <CalibrationStatus
        filaments={[
          {
            slot: 1,
            name: 'Cyan',
            calibrated: true,
            fittedAt: '2026-03-04T10:00:00Z',
            source: 'calibration',
          },
          { slot: 2, name: 'Mystery', calibrated: false },
          {
            slot: 3,
            name: 'White',
            calibrated: true,
            fittedAt: 'built-in',
            source: 'builtin',
          },
        ]}
      />,
    );
    expect(screen.getByLabelText('Cyan: calibrated').textContent).toContain(
      'fitted 2026-03-04',
    );
    expect(
      screen
        .getByLabelText('Mystery: not calibrated')
        .getAttribute('data-calibrated'),
    ).toBe('false');
    expect(screen.getByLabelText('White: calibrated').textContent).toContain(
      'shipped fit',
    );
    expect(screen.getByText(/2 of 3 filaments are calibrated/)).toBeTruthy();
  });
  it('says so when everything or nothing is calibrated', () => {
    const { rerender } = render(
      <CalibrationStatus
        filaments={[{ slot: 1, name: 'A', calibrated: true }]}
      />,
    );
    expect(screen.getByText('All 1 filaments are calibrated.')).toBeTruthy();
    rerender(
      <CalibrationStatus
        filaments={[{ slot: 1, name: 'A', calibrated: false }]}
      />,
    );
    expect(screen.getByText(/No filament is calibrated yet/)).toBeTruthy();
  });
});
