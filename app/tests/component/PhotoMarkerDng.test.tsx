// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PhotoMarker } from '../../src/components/PhotoMarker';
import { planCalibration } from '../../src/lib/calibration/print';
import { linearToSrgb } from '../../src/lib/color';
import type { MeasuredNub } from '../../src/lib/calibration/measure';
import { writeDng } from '../helpers/dngWriter';
import './setup';

const W = 700,
  H = 360;
let drawn: Uint8ClampedArray | undefined;
const bitmap = vi.fn();
beforeEach(() => {
  drawn = undefined;
  bitmap.mockClear();
  const ctx = {
    drawImage: () => {},
    createImageData: (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    }),
    putImageData: (d: { data: Uint8ClampedArray }) => {
      drawn = d.data;
    },
    strokeRect: () => {},
    fillText: () => {},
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
  vi.stubGlobal('createImageBitmap', bitmap);
});
afterEach(() => vi.unstubAllGlobals());

// raw level of the K and W reference nubs and of every other nub (rows at y = 120 and 300, x = 60..640)
const LV = { black: 100, white: 3000, other: 1200 };
const plan0 = planCalibration(undefined, { bands: false });
function levelAt(x: number, y: number): number {
  const r = y < 210 ? 0 : 1;
  const n = plan0.rowLens[r];
  const i = Math.round(((x - 60) / 580) * (n - 1));
  if (
    Math.abs(60 + (580 * i) / (n - 1) - x) > 8 ||
    Math.abs(y - (r ? 300 : 120)) > 20
  )
    return LV.other;
  if (i < 0 || i >= n) return LV.other;
  const idx = plan0.nubs.filter((q) => q.row === r)[i].index;
  if (idx === plan0.refs[r].black) return LV.black;
  if (idx === plan0.refs[r].white) return LV.white;
  return LV.other;
}

const dngFile = (compression: number, name = 'shot.dng') =>
  new File(
    [
      writeDng({
        width: W,
        height: H,
        layout: 'linear',
        compression,
        white: 4095,
        precision: 12,
        predictor: 6,
        tile: { w: 128, h: 128 },
        value: (x, y) => levelAt(x, y),
      }),
    ],
    name,
  );

describe('PhotoMarker with a DNG', () => {
  it('accepts .dng in the file input', () => {
    render(
      <PhotoMarker
        kind="wall"
        plan={planCalibration(undefined, { bands: false })}
        onMeasured={() => {}}
      />,
    );
    expect(
      screen.getByLabelText('Choose photo').getAttribute('accept'),
    ).toContain('.dng');
  });

  it('decodes the DNG (never through createImageBitmap) and measures linear patches', async () => {
    const onMeasured = vi.fn();
    const plan = planCalibration(undefined, { bands: false });
    const user = userEvent.setup();
    render(<PhotoMarker kind="wall" plan={plan} onMeasured={onMeasured} />);
    await user.upload(screen.getByLabelText('Choose photo'), dngFile(7));
    const canvas = await waitFor(() => {
      const c = document.querySelector('canvas');
      if (!c) throw new Error('no canvas yet');
      return c;
    });
    expect(bitmap).not.toHaveBeenCalled();
    // sRGB display copy of the linear 1200/4095
    expect(drawn![0]).toBe(Math.round(255 * linearToSrgb(1200 / 4095)));
    for (const [x, y] of [
      [60, 120],
      [640, 120],
      [60, 300],
      [640, 300],
    ])
      fireEvent.pointerDown(canvas, { clientX: x, clientY: y, pointerId: 1 });
    await waitFor(() => {
      const last = onMeasured.mock.calls.at(-1)?.[0] as
        MeasuredNub[] | undefined;
      if (!last?.length) throw new Error('not measured yet');
    });
    const nubs = onMeasured.mock.calls.at(-1)![0] as MeasuredNub[];
    // raw (un-normalised) reading is the linear value itself: no sRGB curve was applied
    const refs = new Set([...plan.refs.flatMap((q) => [q.black, q.white])]);
    const plain = nubs.filter((n) => !refs.has(n.index));
    expect(plain.length).toBeGreaterThan(5);
    for (const n of plain)
      for (let c = 0; c < 3; c++)
        expect(n.raw[c]).toBeCloseTo(LV.other / 4095, 4);
  });

  it('shows the unsupported-compression message instead of a photo', async () => {
    const user = userEvent.setup();
    render(
      <PhotoMarker
        kind="wall"
        plan={planCalibration(undefined, { bands: false })}
        onMeasured={() => {}}
      />,
    );
    await user.upload(screen.getByLabelText('Choose photo'), dngFile(52546));
    expect(
      await screen.findByText(
        /unsupported compression; shoot ProRAW as JPEG Lossless/,
      ),
    ).toBeTruthy();
    expect(document.querySelector('canvas')).toBeNull();
  });

  it('shows a visible warning for a required opcode the decoder cannot apply', async () => {
    const user = userEvent.setup();
    // OpcodeList3 with one required WarpRectilinear (id 1, flags 0, 4 parameter bytes)
    const ops = [
      0, 0, 0, 1, 0, 0, 0, 1, 1, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0, 0, 0, 0,
    ];
    const f = new File(
      [
        writeDng({
          width: W,
          height: H,
          layout: 'linear',
          white: 4095,
          precision: 12,
          value: () => 1200,
          extra: [[51022, 7, ops]],
        }),
      ],
      'warp.dng',
    );
    render(
      <PhotoMarker
        kind="wall"
        plan={planCalibration(undefined, { bands: false })}
        onMeasured={() => {}}
      />,
    );
    await user.upload(screen.getByLabelText('Choose photo'), f);
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/WarpRectilinear in OpcodeList3/);
  });
});
