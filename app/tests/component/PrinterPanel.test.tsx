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
    const onSave = vi.fn();
    const onLoad = vi.fn();
    const { container } = render(
      <PrinterPanel
        cal={[]}
        status={{
          kind: 'estimate',
          setName: 'Starter set',
          words: 'Estimate',
          symbol: 'estimate',
          tone: 'warn',
          spools: [],
          action: { kind: 'calibrate', label: 'Calibrate' },
        }}
        trust={{
          kind: 'estimate',
          label: 'Estimate',
          detail: 'Rough.',
          estimatedSlots: [],
        }}
        onClose={() => undefined}
        onCalibrate={onCalibrate}
        onAction={() => undefined}
        onSave={onSave}
        onLoad={onLoad}
      />,
    );
    expect(container.querySelectorAll('ol.slots')).toHaveLength(1);
    expect(screen.queryByTestId('filament-status')).toBeNull();
    expect(screen.getByTestId('set-cal-count')).toHaveTextContent(
      '0 of 5 calibrated',
    );
    await user.click(screen.getByRole('button', { name: 'Calibrate…' }));
    expect(onCalibrate).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('dialog', { name: 'Setup' })).toContainElement(
      screen.getByTestId('setup-calibrate'),
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await user.click(screen.getByRole('button', { name: 'Load' }));
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(onLoad).toHaveBeenCalledTimes(1);
  });
});
