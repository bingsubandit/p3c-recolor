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
import { detectCard } from '../lib/calibration/cardDetect';
import { PNG } from 'pngjs';
import { renderCardPhoto } from '../../tests/helpers/cardPhoto';

const loadDngShot = vi.fn();
const loadShot = vi.fn();
vi.mock('../lib/calibration/photoLoad', async (orig) => ({
  ...(await orig<typeof import('../lib/calibration/photoLoad')>()),
  loadDngShot: (...a: unknown[]) => loadDngShot(...a),
  loadShot: (...a: unknown[]) => loadShot(...a),
}));

const detect = vi.fn();
vi.mock('../lib/calibration/cardFinderClient', () => ({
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
    await waitFor(() =>
      expect(screen.queryByText('Finding the card…')).toBeNull(),
    );
    // the flat test photo is refused; the corner tools are under "Adjust" either way
    fireEvent.click(screen.getByRole('button', { name: 'Adjust' }));
    expect(
      screen.getByText('Drag a corner if the outline is off.'),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Mark white paper/ }));
    expect(screen.getByText(toClick)).toBeTruthy();
  });

  it('shows the magnifier while a corner is dragged and drops it once released', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('');
    vi.spyOn(
      HTMLCanvasElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({ left: 0, top: 0, width: 100, height: 100 } as DOMRect);
    HTMLCanvasElement.prototype.setPointerCapture = () => undefined;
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
    await waitFor(() =>
      expect(screen.queryByText('Finding the card…')).toBeNull(),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Adjust' }));
    const canvas = screen.getByLabelText('Photo of the card');
    const at = { clientX: 10, clientY: 10, pointerId: 1 };
    expect(screen.queryByLabelText(/Magnified view/)).toBeNull();
    fireEvent.pointerDown(canvas, at);
    fireEvent.pointerMove(canvas, at);
    expect(screen.getByLabelText(/Magnified view/)).toBeTruthy();
    fireEvent.pointerUp(canvas, at);
    fireEvent.pointerMove(canvas, at);
    expect(screen.queryByLabelText(/Magnified view/)).toBeNull();
  });
});

describe('CardMarker: which face of the card is in the photo', () => {
  const context = new Proxy(
    {},
    { get: () => () => ({ data: new Uint8ClampedArray(4) }), set: () => true },
  );
  const open = async (back: boolean) => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('');
    const plan = planCard();
    const png = PNG.sync.read(renderCardPhoto(plan, { shift: true }).png);
    const { width, height } = png;
    // the back of a card with 8 columns is the front's photo with left and right exchanged
    const data = new Uint8ClampedArray(png.data.length);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const from = (y * width + (back ? width - 1 - x : x)) * 4;
        data.set(png.data.subarray(from, from + 4), (y * width + x) * 4);
      }
    const image = { width, height, data };
    const canvas = document.createElement('canvas');
    loadShot.mockResolvedValue({ canvas, image });
    detect.mockResolvedValue(detectCard(image, plan));
    const cells: number[] = [];
    render(
      <CardMarker plan={plan} onMeasured={(n) => void cells.push(n.length)} />,
    );
    fireEvent.change(screen.getByLabelText('Choose photo'), {
      target: { files: [new File(['x'], 'a.jpg')] },
    });
    await waitFor(() =>
      expect(
        screen.queryByTestId('card-found') ??
          screen.queryByText(/back of the card/),
      ).toBeTruthy(),
    );
    return cells;
  };

  it('says a photo of the back is the back and takes no readings from it, unless the user insists', async () => {
    const cells = await open(true);
    expect(screen.getByText(/This is the back of the card/)).toBeTruthy();
    expect(cells.at(-1)).toBe(0);
    fireEvent.click(
      screen.getByRole('checkbox', { name: /sure this is the front/ }),
    );
    expect(screen.queryByText(/This is the back of the card/)).toBeNull();
    expect(cells.at(-1)).toBeGreaterThan(16);
  });

  it('takes no readings from an outline that sits a period off, and says the card is cut off', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      context as never,
    );
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('');
    const plan = planCard();
    const png = PNG.sync.read(renderCardPhoto(plan).png);
    const found = detectCard(png, plan);
    const [a, b] = found.corners!;
    const step = (plan.strips[2].u0 / plan.width) * (b.x - a.x);
    // the left part is outside the picture and the outline was fitted a period to the right of the card
    const dx = Math.round(a.x + 0.8 * step);
    // the picture starts inside the card and goes on in plain paper to the right
    const width = png.width - dx + 300;
    const data = new Uint8ClampedArray(width * png.height * 4);
    for (let y = 0; y < png.height; y++)
      for (let x = 0; x < width; x++) {
        const from = (y * png.width + Math.min(png.width - 1, x + dx)) * 4;
        data.set(png.data.subarray(from, from + 4), (y * width + x) * 4);
      }
    loadShot.mockResolvedValue({
      canvas: document.createElement('canvas'),
      image: { width, height: png.height, data },
    });
    detect.mockResolvedValue({
      ...found,
      corners: found.corners!.map((p) => ({ x: p.x + step - dx, y: p.y })),
    });
    const cells: number[] = [];
    render(
      <CardMarker plan={plan} onMeasured={(n) => void cells.push(n.length)} />,
    );
    fireEvent.change(screen.getByLabelText('Choose photo'), {
      target: { files: [new File(['x'], 'a.jpg')] },
    });
    await waitFor(() =>
      expect(screen.getByText(/cut off at the left/)).toBeTruthy(),
    );
    expect(cells.at(-1)).toBe(0);
  });

  it('says nothing of the back for a photo of the front', async () => {
    const cells = await open(false);
    expect(screen.queryByText(/back of the card/)).toBeNull();
    expect(screen.queryByTestId('card-side-unknown')).toBeNull();
    expect(cells.at(-1)).toBeGreaterThan(16);
  });
});
