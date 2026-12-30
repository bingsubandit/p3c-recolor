// @vitest-environment jsdom
// "No patches read" is a result: it waits until the card search has ended.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import './setup';

const detect = vi.fn();
vi.mock('../../src/lib/calibration/cardFinderClient', () => ({
  detectCardInPhoto: (...a: unknown[]) => detect(...a),
}));
vi.mock('../../src/lib/calibration/photoLoad', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/calibration/photoLoad')>()),
  loadShot: () =>
    Promise.resolve({
      canvas: document.createElement('canvas'),
      image: {
        width: 100,
        height: 100,
        data: new Uint8ClampedArray(100 * 100 * 4),
      },
    }),
}));

import { CalibrationDialog } from '../../src/components/CalibrationDialog';

it('says that no patches were read only after the search has ended', async () => {
  /** A canvas context that accepts any call: jsdom draws nothing. */
  const context = new Proxy(
    {},
    { get: () => () => ({ data: new Uint8ClampedArray(4) }), set: () => true },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    context as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('');
  let end: (d: object) => void = () => {};
  detect.mockReturnValue(new Promise((r) => (end = r)));
  const user = userEvent.setup();
  render(<CalibrationDialog onClose={() => {}} />);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  fireEvent.change(screen.getByLabelText('Choose photo'), {
    target: { files: [new File(['x'], 'a.jpg')] },
  });
  await screen.findByText('Finding the card…');
  expect(screen.queryByText(/No patches read/)).toBeNull();
  end({ corners: null, reasons: ['no card'] });
  await waitFor(() =>
    expect(screen.getByText(/No patches read; \d+ needed/)).toBeTruthy(),
  );
});
