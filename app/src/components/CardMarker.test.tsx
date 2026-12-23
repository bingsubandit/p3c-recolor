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

const detect = vi.fn();
vi.mock('../lib/calibration/cardDetectClient', () => ({
  detectCardInPhoto: (...a: unknown[]) => detect(...a),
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

describe('CardMarker hint while the white paper is marked', () => {
  /** A canvas context that accepts any call: jsdom draws nothing. */
  const context = new Proxy(
    {},
    { get: () => () => ({ data: new Uint8ClampedArray(4) }), set: () => true },
  );
  const shot = () => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 100;
    const data = new Uint8ClampedArray(100 * 100 * 4);
    return { canvas, image: { width: 100, height: 100, data } };
  };
  const toClick = 'Click the white paper.';

  it('asks for a click on the paper over the outline of a found card', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('');
    loadShot.mockResolvedValue(shot());
    detect.mockResolvedValue({
      corners: [
        { x: 10, y: 10 },
        { x: 90, y: 10 },
        { x: 90, y: 90 },
        { x: 10, y: 90 },
      ],
      reasons: [],
    });
    pick('a.jpg');
    await screen.findByText('Drag a corner if the outline is off.');
    fireEvent.click(screen.getByRole('button', { name: /Mark white paper/ }));
    expect(screen.getByText(toClick)).toBeTruthy();
    expect(screen.queryByText(/Drag a corner/)).toBeNull();
  });
});
