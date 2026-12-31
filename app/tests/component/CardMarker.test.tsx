// @vitest-environment jsdom
// The card photo flow: the card is found automatically (detector mocked: its accuracy is the unit and slow
// tiers), the outline and four corner handles are shown, dragging a corner re-runs the fine alignment from the
// dragged corners, a refusal shows its reasons and falls back to the four clicks.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  planCard,
  planCardGrid,
  type CardPlan,
} from '../../src/lib/calibration/card';
import { pct } from '../../src/lib/calibration/print';
import {
  cornerCovOf,
  type Corners,
} from '../../src/lib/calibration/cardMeasure';
import type { PhotoDetection } from '../../src/lib/calibration/cardDetectJob';
import { PNG } from 'pngjs';
import { renderCardPhoto } from '../helpers/cardPhoto';
import './setup';

const detect = vi.fn();
vi.mock('../../src/lib/calibration/cardFinderClient', () => ({
  detectCardInPhoto: (...a: unknown[]) => detect(...a),
}));

import { CardMarker } from '../../src/components/CardMarker';

const W = 1200,
  H = 420;
const CARD_PHOTO = renderCardPhoto(planCard());
const C: Corners = CARD_PHOTO.corners;
const found = (corners: Corners = C): PhotoDetection => ({
  corners,
  cov: cornerCovOf(0.3),
  confidence: 0.9,
  reasons: [],
});
const refused = (...reasons: string[]): PhotoDetection => ({
  confidence: 0,
  reasons,
});
/** a promise the test settles by hand */
function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

let labels: string[] = [];
// a photo of the card that reads well: a flat grey one is refused, and a refused photo shows only its refusal
const PHOTO = PNG.sync.read(CARD_PHOTO.png).data;
beforeEach(() => {
  detect.mockReset();
  labels = [];
  const ctx = new Proxy(
    {
      fillText: (t: string) => labels.push(t),
      getImageData: () => ({
        width: W,
        height: H,
        data: new Uint8ClampedArray(PHOTO),
      }),
    } as Record<string, unknown>,
    { get: (t, k: string) => t[k] ?? (() => {}), set: () => true },
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as never,
  );
  vi.spyOn(
    HTMLCanvasElement.prototype,
    'getBoundingClientRect',
  ).mockReturnValue({
    left: 0,
    top: 0,
    width: W,
    height: H,
    right: W,
    bottom: H,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  HTMLCanvasElement.prototype.setPointerCapture = () => {};
  vi.stubGlobal('createImageBitmap', async () => ({
    width: W,
    height: H,
    close: () => {},
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function upload(plan: CardPlan = planCard()) {
  const user = userEvent.setup();
  const onMeasured = vi.fn();
  render(<CardMarker plan={plan} onMeasured={onMeasured} />);
  await user.upload(
    screen.getByLabelText('Choose photo'),
    new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
  );
  const canvas = await screen.findByLabelText('Photo of the card');
  return { user, canvas, onMeasured };
}
const shown = () => screen.findByTestId('card-found');
const adjust = async (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Adjust' }));
const drag = (
  canvas: Element,
  from: [number, number],
  to: [number, number],
) => {
  fireEvent.pointerDown(canvas, {
    clientX: from[0],
    clientY: from[1],
    pointerId: 1,
  });
  fireEvent.pointerMove(canvas, {
    clientX: to[0],
    clientY: to[1],
    pointerId: 1,
  });
  fireEvent.pointerUp(canvas, { clientX: to[0], clientY: to[1], pointerId: 1 });
};

describe('CardMarker automatic detection', () => {
  it('shows "Finding the card…" while the detector runs, then the outline with four numbered corners', async () => {
    const d = deferred<PhotoDetection>();
    detect.mockReturnValueOnce(d.promise);
    const { canvas } = await upload();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Finding the card…',
    );
    // clicks are ignored while it runs (no corner is placed by hand)
    fireEvent.pointerDown(canvas, { clientX: 50, clientY: 50, pointerId: 1 });
    d.resolve(found());
    await waitFor(() =>
      expect(screen.queryByText('Finding the card…')).toBeNull(),
    );
    expect(screen.getByTestId('card-found')).toBeVisible();
    // the detector got the photo and the card layout, without `from`
    const [photo, layout, opts] = detect.mock.calls[0];
    expect(photo).toMatchObject({ width: W, height: H });
    expect(layout.strips.length).toBe(planCard().strips.length);
    expect(opts.from).toBeUndefined();
    await waitFor(() =>
      expect(labels).toEqual(expect.arrayContaining(['1', '2', '3', '4'])),
    );
    // found corners need no re-picking; the hand mode stays reachable
    expect(screen.queryByText(/Drag a corner/)).toBeNull();
    await adjust(userEvent.setup());
    expect(
      screen.getByText(/Drag a corner if the outline is off/),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /Re-pick corner/ })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Place corners by hand' }),
    ).toBeVisible();
    expect(
      screen.getByRole('checkbox', { name: /Snap corners/ }),
    ).toBeChecked();
  });

  it('re-runs the fine alignment from the dragged corners on release, and takes its answer', async () => {
    detect.mockResolvedValueOnce(found());
    const { canvas } = await upload();
    await shown();
    const moved = C.map((p, i) =>
      i === 1 ? { x: 1070, y: 80 } : p,
    ) as Corners;
    const snapped = C.map((p, i) =>
      i === 1 ? { x: 1088.5, y: 56.5 } : p,
    ) as Corners;
    const d = deferred<PhotoDetection>();
    detect.mockReturnValueOnce(d.promise);
    drag(canvas, [1090, 55], [1070, 80]);
    await waitFor(() => expect(detect).toHaveBeenCalledTimes(2));
    expect(detect.mock.calls[1][2].from).toEqual(moved);
    expect(await screen.findByText(/Snapping the corners/)).toBeVisible();
    d.resolve(found(snapped));
    await waitFor(() =>
      expect(screen.queryByText(/Snapping the corners/)).toBeNull(),
    );
    // a second drag now starts from the snapped corner, not the first answer
    detect.mockResolvedValueOnce(found(snapped));
    drag(canvas, [1088.5, 56.5], [1080, 60]);
    await waitFor(() => expect(detect).toHaveBeenCalledTimes(3));
    expect(detect.mock.calls[2][2].from[1]).toEqual({ x: 1080, y: 60 });
    expect(detect.mock.calls[2][2].from[0]).toEqual(C[0]);
  });

  it('keeps the dragged corners and says so when the alignment is refused', async () => {
    detect.mockResolvedValueOnce(found());
    const { canvas } = await upload();
    await shown();
    detect.mockResolvedValueOnce(
      refused('the card reaches past the edge of the photo'),
    );
    drag(canvas, [1090, 55], [1070, 80]);
    expect(await screen.findByText(/Kept your corners/)).toHaveTextContent(
      'Kept your corners: card not completely visible.',
    );
    // still in the tweak mode, not the four clicks
    await adjust(userEvent.setup());
    expect(
      screen.getByRole('button', { name: 'Place corners by hand' }),
    ).toBeVisible();
  });

  it('does not re-run the alignment when "Snap corners" is off', async () => {
    detect.mockResolvedValueOnce(found());
    const { canvas, user } = await upload();
    await shown();
    await adjust(user);
    await user.click(screen.getByRole('checkbox', { name: /Snap corners/ }));
    drag(canvas, [1090, 55], [1070, 80]);
    await new Promise((r) => setTimeout(r, 30));
    expect(detect).toHaveBeenCalledTimes(1);
  });

  it('on a refusal shows the reasons in plain language and falls back to the four clicks', async () => {
    detect.mockResolvedValueOnce(
      refused('the card reaches past the edge of the photo'),
    );
    const { canvas, onMeasured } = await upload();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(
      'Card not completely visible. Retake it with all of it in the picture, or click its corners below.',
    );
    expect(screen.getByText(/Click the top left outer corner/)).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Find the card automatically' }),
    ).toBeVisible();
    for (const p of C)
      fireEvent.pointerDown(canvas, {
        clientX: p.x,
        clientY: p.y,
        pointerId: 1,
      });
    await waitFor(() =>
      expect(screen.getByText(/Drag a marker to fix it/)).toBeVisible(),
    );
    // the clicked card is measured (mock grey photo: the measurement may be empty, but it ran)
    expect(onMeasured).toHaveBeenCalled();
    expect(detect).toHaveBeenCalledTimes(1);
  });

  it("snaps four hand clicks to the card edges: a click has no covariance (guard G3), the detector's answer has", async () => {
    detect.mockResolvedValueOnce(found());
    const { user, canvas } = await upload();
    await shown();
    await adjust(user);
    await user.click(
      screen.getByRole('button', { name: 'Place corners by hand' }),
    );
    const snapped = C.map((p) => ({ x: p.x + 0.4, y: p.y - 0.3 })) as Corners;
    detect.mockResolvedValueOnce({ ...found(snapped), cov: [] });
    for (const p of C)
      fireEvent.pointerDown(canvas, {
        clientX: p.x,
        clientY: p.y,
        pointerId: 1,
      });
    await waitFor(() => expect(detect).toHaveBeenCalledTimes(2));
    // only the fourth click starts the snap, from the four clicked corners
    const from = detect.mock.calls[1][2].from as Corners;
    from.forEach((q, i) => {
      expect(q.x).toBeCloseTo(C[i].x, 6);
      expect(q.y).toBeCloseTo(C[i].y, 6);
    });
  });

  it('falls back to the four clicks when the detector itself fails to run', async () => {
    detect.mockRejectedValueOnce(new Error('worker blocked'));
    await upload();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Couldn't find the card: automatic detection failed \(worker blocked\)/,
    );
    expect(screen.getByText(/Click the top left outer corner/)).toBeVisible();
  });

  it('"Place corners by hand" drops the found outline for the four clicks, and "Find the card automatically" searches again', async () => {
    detect.mockResolvedValueOnce(found());
    const { user } = await upload();
    await shown();
    await adjust(user);
    await user.click(
      screen.getByRole('button', { name: 'Place corners by hand' }),
    );
    expect(screen.getByText(/Click the top left outer corner/)).toBeVisible();
    expect(
      screen.getAllByRole('button', { name: /Re-pick the .* corner/ }),
    ).toHaveLength(4);
    detect.mockResolvedValueOnce(found());
    await user.click(
      screen.getByRole('button', { name: 'Find the card automatically' }),
    );
    expect(await shown()).toBeVisible();
    expect(detect).toHaveBeenCalledTimes(2);
  });

  it('each photo is detected on its own: a new photo searches again from scratch', async () => {
    detect.mockResolvedValueOnce(found());
    const { user } = await upload();
    await shown();
    detect.mockResolvedValueOnce(refused('photo too small'));
    await user.upload(
      screen.getByLabelText('Choose photo'),
      new File(['y'], 'q.jpg', { type: 'image/jpeg' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Photo too small/,
    );
    expect(detect).toHaveBeenCalledTimes(2);
    expect(detect.mock.calls[1][2].from).toBeUndefined();
  });

  it('a file that is not a photo gets a plain message, not the browser\u2019s own error text', async () => {
    vi.stubGlobal('createImageBitmap', async () => {
      throw new Error('The source image could not be decoded.');
    });
    const user = userEvent.setup({ applyAccept: false });
    render(<CardMarker plan={planCard()} onMeasured={vi.fn()} />);
    await user.upload(
      screen.getByLabelText('Choose photo'),
      new File(['x'], 'notes.txt', { type: 'text/plain' }),
    );
    const msg = await screen.findByText(/Couldn't read that file as a photo/);
    expect(msg).not.toHaveTextContent(/decoded/);
    expect(detect).not.toHaveBeenCalled();
  });
});

describe('card with one column (printed before two columns were the minimum)', () => {
  it('is not searched for: one line says why and the corners are placed by hand', async () => {
    const plan = planCardGrid(
      [1, 2, 3, 4, 5],
      [[pct([1, 100])], [pct([2, 100])]],
      1,
    );
    await upload(plan);
    expect(
      await screen.findByText(/This card has one column/),
    ).toHaveTextContent('Click the four outer corners of the card by hand.');
    expect(detect).not.toHaveBeenCalled();
    expect(
      screen.queryByRole('button', { name: 'Find the card automatically' }),
    ).toBeNull();
  });
});
