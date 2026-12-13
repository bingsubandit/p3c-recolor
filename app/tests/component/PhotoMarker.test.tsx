// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoMarker } from '../../src/components/PhotoMarker';
import { planCalibration } from '../../src/lib/calibration/print';
import './setup';

// A recording 2d context: `boxes` holds the strokeRect calls since the last full redraw (drawImage).
type Box = [number, number, number, number, string];
let boxes: Box[] = [];
// grey level of the mock photo
let level = 128;
const W = 700,
  H = 360;
beforeEach(() => {
  boxes = [];
  level = 128;
  const ctx = {
    drawImage: () => {
      boxes = [];
    },
    strokeRect: function (this: { strokeStyle: string }, ...a: number[]) {
      boxes.push([a[0], a[1], a[2], a[3], this.strokeStyle] as Box);
    },
    fillText: () => {},
    getImageData: () => ({
      width: W,
      height: H,
      data: new Uint8ClampedArray(W * H * 4).fill(level),
    }),
    strokeStyle: '',
    fillStyle: '',
    lineWidth: 1,
    font: '',
  };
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
  vi.stubGlobal('createImageBitmap', async () => ({
    width: W,
    height: H,
    close: () => {},
  }));
});
afterEach(() => vi.unstubAllGlobals());

async function loadAndMark(opts: { bands: boolean }) {
  const plan = planCalibration(undefined, { bands: opts.bands });
  const user = userEvent.setup();
  render(<PhotoMarker kind="wall" plan={plan} onMeasured={() => {}} />);
  await user.upload(
    screen.getByLabelText('Choose photo'),
    new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
  );
  const canvas = await waitFor(() => {
    const c = document.querySelector('canvas');
    if (!c) throw new Error('no canvas yet');
    return c;
  });
  // first and last nub of row 1, then of row 2
  for (const [x, y] of [
    [60, 120],
    [640, 120],
    [60, 300],
    [640, 300],
  ])
    fireEvent.pointerDown(canvas, { clientX: x, clientY: y, pointerId: 1 });
  return plan;
}

describe('PhotoMarker overlay', () => {
  it('draws three sample boxes per nub on a banded plate: colour above white above black', async () => {
    const plan = await loadAndMark({ bands: true });
    await waitFor(() => expect(boxes).toHaveLength(plan.nubs.length * 3));
    // nub 1 (first of row 1) is drawn K, W, colour in that order
    const [k, w, c] = boxes.slice(0, 3);
    expect(k[4]).toBe('#30d158');
    expect(w[4]).toBe('#0a84ff');
    expect(c[4]).toBe('#ff2d55'); // end nubs are red
    const mid = (b: Box) => b[1] + b[3] / 2;
    expect(mid(c)).toBeLessThan(mid(w));
    expect(mid(w)).toBeLessThan(mid(k));
    // same column, white box about 7.5 mm below the click, 1 mm for 14 mm of pitch = 580/12 px
    const pxMm = 580 / 12 / 14;
    expect(mid(w) - 120).toBeCloseTo(7.5 * pxMm, 0);
  });
  it('draws one box per nub on an old-design plate', async () => {
    const plan = await loadAndMark({ bands: false });
    await waitFor(() => expect(boxes).toHaveLength(plan.nubs.length));
  });
});

describe('PhotoMarker photo quality', () => {
  it('lists blocking issues with the retake instruction and the affected nubs', async () => {
    level = 255; // everything overexposed
    const onQuality = vi.fn();
    const plan = planCalibration(undefined, { bands: false });
    const user = userEvent.setup();
    render(
      <PhotoMarker
        kind="wall"
        plan={plan}
        onMeasured={() => {}}
        onQuality={onQuality}
      />,
    );
    expect(screen.queryByRole('group', { name: 'Photo quality' })).toBeNull();
    await user.upload(
      screen.getByLabelText('Choose photo'),
      new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
    );
    const canvas = await waitFor(() => {
      const c = document.querySelector('canvas');
      if (!c) throw new Error('no canvas yet');
      return c;
    });
    for (const [x, y] of [
      [60, 120],
      [640, 120],
      [60, 300],
      [640, 300],
    ])
      fireEvent.pointerDown(canvas, { clientX: x, clientY: y, pointerId: 1 });
    const list = await screen.findByRole('group', { name: 'Photo quality' });
    expect(list.textContent).toMatch(/Retake this photo before fitting/);
    const clipped = list.querySelector('[data-code="clipped-highlights"]')!;
    expect(clipped.getAttribute('data-severity')).toBe('block');
    expect(clipped.textContent).toMatch(/overexposed/);
    expect(clipped.textContent).toMatch(/To fix: Retake in dimmer light/);
    expect(clipped.textContent).toMatch(/Affected: nubs? \d/);
    await waitFor(() =>
      expect(
        onQuality.mock.calls
          .at(-1)![0]
          .some((i: { severity: string }) => i.severity === 'block'),
      ).toBe(true),
    );
  });
});

describe('PhotoMarker colour space', () => {
  it('asks for a Display P3 canvas when the browser supports it and tags the pixels', async () => {
    const ctx = {
      drawImage: () => {},
      strokeRect: () => {},
      fillText: () => {},
      getContextAttributes: () => ({ colorSpace: 'display-p3' }),
      getImageData: vi.fn((..._a: unknown[]) => ({
        width: W,
        height: H,
        data: new Uint8ClampedArray(W * H * 4).fill(128),
      })),
    };
    const spy = vi
      .spyOn(HTMLCanvasElement.prototype, 'getContext')
      .mockReturnValue(ctx as never);
    const user = userEvent.setup();
    render(
      <PhotoMarker
        kind="wall"
        plan={planCalibration(undefined, { bands: false })}
        onMeasured={() => {}}
      />,
    );
    await user.upload(
      screen.getByLabelText('Choose photo'),
      new File(['x'], 'p3.jpg', { type: 'image/jpeg' }),
    );
    await waitFor(() => expect(ctx.getImageData).toHaveBeenCalled());
    expect(spy).toHaveBeenCalledWith(
      '2d',
      expect.objectContaining({ colorSpace: 'display-p3' }),
    );
    expect(ctx.getImageData.mock.calls[0][4]).toEqual({
      colorSpace: 'display-p3',
    });
  });
});

describe('PhotoMarker loupe', () => {
  it('shows a magnifier while the pointer moves to place a point, and hides it on leave', async () => {
    const plan = planCalibration(undefined, { bands: false });
    const user = userEvent.setup();
    render(<PhotoMarker kind="wall" plan={plan} onMeasured={() => {}} />);
    await user.upload(
      screen.getByLabelText('Choose photo'),
      new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
    );
    const canvas = await waitFor(() => {
      const c = document.querySelector('canvas');
      if (!c) throw new Error('no canvas yet');
      return c;
    });
    expect(screen.queryByLabelText(/magnified view/i)).toBeNull();
    fireEvent.pointerMove(canvas, { clientX: 60, clientY: 120 });
    expect(screen.getByLabelText(/magnified view/i)).toBeTruthy();
    fireEvent.pointerLeave(canvas);
    expect(screen.queryByLabelText(/magnified view/i)).toBeNull();
  });
});
