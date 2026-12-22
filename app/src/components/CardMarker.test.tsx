// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DngError, DNG_USER_MESSAGE } from '../lib/calibration/raw/errors';
import { planCard } from '../lib/calibration/card';

const loadDngShot = vi.fn();
const loadShot = vi.fn();
vi.mock('../lib/calibration/photoLoad', async (orig) => ({
  ...(await orig<typeof import('../lib/calibration/photoLoad')>()),
  loadDngShot: (...a: unknown[]) => loadDngShot(...a),
  loadShot: (...a: unknown[]) => loadShot(...a),
}));

import { CardMarker } from './CardMarker';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const pick = (name: string) => {
  render(<CardMarker plan={planCard()} onMeasured={() => {}} />);
  fireEvent.change(screen.getByLabelText('Choose photo'), {
    target: { files: [new File(['x'], name)] },
  });
};

describe('CardMarker file errors', () => {
  it('shows the DNG error its own message', async () => {
    loadDngShot.mockRejectedValue(new DngError('unsupported-compression', 'x'));
    pick('a.dng');
    await waitFor(() =>
      expect(
        screen.getByText(DNG_USER_MESSAGE['unsupported-compression']),
      ).toBeTruthy(),
    );
    expect(screen.queryByText(/Couldn't read that file/)).toBeNull();
  });

  it('keeps the generic message for other errors', async () => {
    loadShot.mockRejectedValue(new Error('browser wording'));
    pick('a.jpg');
    await waitFor(() =>
      expect(
        screen.getByText(/Couldn't read that file as a photo/),
      ).toBeTruthy(),
    );
  });
});
