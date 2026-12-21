// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrinterPanel } from '../../src/components/PrinterPanel';
import * as Sets from '../../src/lib/sets';
import './setup';

beforeEach(async () => {
  localStorage.clear();
  await Sets.resetSetupForTests();
});

describe('PrinterPanel', () => {
  it('lists the filament set once; the count and Calibrate sit under that list', async () => {
    const user = userEvent.setup();
    const onCalibrate = vi.fn();
    const { container } = render(
      <PrinterPanel
        cal={[]}
        onClose={() => undefined}
        onCalibrate={onCalibrate}
      />,
    );
    expect(container.querySelectorAll('ol.slots')).toHaveLength(1);
    expect(screen.queryByTestId('filament-status')).toBeNull();
    expect(screen.getByTestId('set-cal-count')).toHaveTextContent(
      '0 of 5 calibrated',
    );
    await user.click(screen.getByRole('button', { name: 'Calibrate…' }));
    expect(onCalibrate).toHaveBeenCalledTimes(1);
  });
});
