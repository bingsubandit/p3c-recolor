// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { encode } from 'jpeg-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DevPage } from '../../src/components/DevPage';
import type { V3 } from '../../src/lib/calibration/v3/types';
import { T1_CHECK, T1_FIT, T1_UNIT_IDS } from '../../src/lib/devT1';
import type { DevManifest } from '../../src/lib/devTasks';
import { FLAT_LAYOUT } from '../../src/lib/calibration/tops/flatReadout';
import { clicksFromFile } from '../../src/lib/calibration/tops/flatScore';
import { decodeDngPhoto } from '../../src/lib/benchmark/intake';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import './setup';

const W = 64,
  H = 48;
// a tiny JPEG fixture, built in memory (no file: images are LFS in this repo)
const jpeg = encode(
  { data: Buffer.alloc(W * H * 4, 128), width: W, height: H },
  90,
).data;
const manifest: DevManifest = {
  version: 1,
  decode: {
    maxPx: 2400,
    decoder: 'test',
    orientation: 'upright',
    jpeg: { quality: 90, colorSpace: 'sRGB', metadata: 'none' },
    mapping: 'test',
  },
  photos: {
    P: {
      file: 'photos/P.jpg',
      width: W,
      height: H,
      bytes: jpeg.length,
      source: 'P.dng',
      sourceSha256: 'ab'.repeat(32),
      sourceSize: { width: W, height: H },
    },
    S: {
      file: 'photos/S.jpg',
      width: W,
      height: H,
      bytes: 1,
      source: 'S.dng',
      sourceSha256: 'cd'.repeat(32),
      sourceSize: { width: W, height: H },
    },
  },
  tasks: [
    {
      id: 'place-v1f',
      title: 'Place the V1 front',
      plate: 'V',
      goal: 'Place the 6 corners of the V1 front.',
      schematic: 'front',
      photo: 'P',
      view: 'F',
      piece: 0,
      slot: 'V1_F',
      exportKey: 'V1_F_P',
      mode: 'place',
    },
    {
      id: 'review-v1f',
      title: 'Review the V1 front',
      plate: 'V',
      goal: 'Review the V1 front.',
      schematic: 'front',
      photo: 'P',
      view: 'F',
      piece: 0,
      slot: 'V1_F',
      exportKey: 'V1_F_P_review',
      mode: 'review',
      clicks: 'clicks/c.json',
    },
    {
      id: 'setn-a-f',
      title: 'Set N front',
      plate: 'A',
      goal: 'Place the 6 corners of the front face of piece A.',
      photoNote: 'Front view of piece A.',
      schematic: 'front',
      corners: [
        'First corner text.',
        'Second corner text.',
        'Third.',
        'Fourth.',
        'Fifth.',
        'Sixth.',
      ],
      checks: ['First check text.', 'Second check text.'],
      notes: [
        { text: 'Click the FRONT face.', level: 'info', at: [0] },
        {
          text: 'The back edge is the one you see.',
          level: 'warn',
          at: [4, 5],
        },
      ],
      photo: 'P',
      view: 'F',
      piece: 0,
      slot: 'A_F',
      exportKey: 'N_A_F_P',
      mode: 'place',
      group: "Set N (robustness set, plate A')",
    },
    {
      id: 't1-p',
      title: 'T1 task',
      plate: 'T1',
      goal: 'Place the 8 corners of print T1.',
      corners: T1_FIT.map((c) => c.text),
      checks: T1_CHECK.map((c) => c.text),
      schematic: 't1',
      photo: 'P',
      view: 'T',
      piece: 0,
      slot: 'T1_T',
      exportKey: 'T1_P',
      mode: 'place',
      shadowUnits: T1_UNIT_IDS,
      group: 'T1 test print, as printed',
    },
    {
      id: 'tops-p2-front',
      rank: 9,
      title: 'Tops piece 2, front',
      plate: 'TOPS',
      goal: 'Click the 4 corners of every wall of piece 2, twice.',
      schematic: 'front',
      photo: 'P',
      view: 'F',
      piece: 2,
      slot: 'P2_frontal',
      exportKey: 'tops_P2_frontal_P',
      mode: 'place',
      group: 'Tops print (stage 3B)',
    },
    {
      id: 'staged',
      title: 'Not public yet',
      plate: 'VF',
      goal: 'x',
      schematic: 'front',
      photo: 'S',
      view: 'F',
      piece: 1,
      slot: 'V2_F',
      exportKey: 'V2_F_S',
      mode: 'place',
      staged: true,
    },
  ],
};
const review = {
  key: 'V1_F_P',
  clicks: [
    [10, 40],
    [10, 30],
    [50, 40],
    [50, 30],
    [20, 20],
    [40, 20],
  ],
  checks: [
    [22, 20],
    [38, 20],
  ],
};

beforeEach(() => {
  const ctx = new Proxy({ canvas: null } as Record<string, unknown>, {
    get: (t, k: string) =>
      k in t
        ? t[k]
        : k === 'getImageData'
          ? () => ({
              width: W,
              height: H,
              data: new Uint8ClampedArray(W * H * 4).fill(128),
            })
          : () => undefined,
    set: (t, k: string, v) => ((t[k] = v), true),
  });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as never,
  );
  vi.stubGlobal('createImageBitmap', async () => ({
    width: W,
    height: H,
    close: () => undefined,
  }));
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const ok = (body: unknown) => ({
        ok: true,
        status: 200,
        json: async () => body,
        blob: async () => new Blob([new Uint8Array(jpeg)]),
      });
      if (url.endsWith('tasks.json')) return ok(manifest);
      if (url.endsWith('clicks/c.json')) return ok(review);
      if (url.endsWith('photos/P.jpg')) return ok(null);
      return { ok: false, status: 404 };
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const at = (x: number, y: number) => ({
  clientX: x,
  clientY: y,
  pointerId: 1,
  altKey: true,
});

describe('DevPage', () => {
  beforeEach(() => {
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
  });
  it('shows one step at a time, advances when a corner is placed, and goes back and jumps', async () => {
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    await userEvent.click(screen.getAllByRole('button', { name: 'Open' })[2]);
    const canvas = await screen.findByLabelText('Photo A_F');
    const steps = await screen.findByTestId('steps');
    expect(steps).toHaveTextContent(
      'Place the 6 corners of the front face of piece A.',
    );
    expect(steps).toHaveTextContent('Step 1 of 8');
    expect(steps).toHaveTextContent('First corner text.');
    expect(steps).not.toHaveTextContent('Second corner text.'); // one step at a time
    expect(steps).toHaveTextContent('Click the FRONT face.'); // the callout of this step
    expect(steps).not.toHaveTextContent('The back edge is the one you see.');
    fireEvent.pointerDown(canvas, at(5, 5));
    fireEvent.pointerUp(canvas, at(5, 5));
    expect(steps).toHaveTextContent('Step 2 of 8');
    expect(steps).toHaveTextContent('Second corner text.');
    for (const [x, y] of [
      [30, 5],
      [55, 5],
      [5, 25],
    ]) {
      fireEvent.pointerDown(canvas, at(x, y));
      fireEvent.pointerUp(canvas, at(x, y));
    }
    expect(steps).toHaveTextContent('Step 5 of 8');
    expect(steps).toHaveTextContent('The back edge is the one you see.'); // on its own step
    expect(steps).toHaveTextContent('Watch out');
    // Back: to the previous (placed) step, which can be placed again; Continue returns
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(steps).toHaveTextContent('Step 4 of 8');
    expect(steps).toHaveTextContent('Fourth.');
    // a progress dot of a placed corner jumps there
    await userEvent.click(screen.getByRole('button', { name: /^Step 2/ }));
    expect(steps).toHaveTextContent('Step 2 of 8');
    await userEvent.click(
      screen.getByRole('button', { name: 'Place this corner again' }),
    );
    expect(steps).toHaveTextContent('Step 2 of 8');
    expect(screen.getByRole('button', { name: /^Step 5/ })).toBeDisabled(); // not asked yet
    fireEvent.pointerDown(canvas, at(30, 5));
    fireEvent.pointerUp(canvas, at(30, 5));
    expect(steps).toHaveTextContent('Step 5 of 8');
    // pressing a placed corner selects its step
    fireEvent.pointerDown(canvas, at(55, 5));
    fireEvent.pointerUp(canvas, at(55, 5));
    expect(steps).toHaveTextContent('Step 3 of 8');
    expect(steps).toHaveTextContent('Third.');
  });
  it('a review task goes corner by corner: looks right, next', async () => {
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    await userEvent.click(screen.getAllByRole('button', { name: 'Open' })[1]);
    const steps = await screen.findByTestId('steps');
    await userEvent.click(
      await screen.findByRole('button', { name: 'Looks right, next' }),
    );
    expect(steps).toHaveTextContent('Step 2 of 8');
    await userEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(steps).toHaveTextContent('Step 1 of 8');
    await userEvent.click(
      screen.getByRole('button', { name: 'Looks right, next' }),
    );
    expect(steps).toHaveTextContent('Step 2 of 8');
  });
  it('after the last point there is a check step with the export button', async () => {
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    await userEvent.click(screen.getAllByRole('button', { name: 'Open' })[1]);
    const steps = await screen.findByTestId('steps');
    await screen.findByRole('button', { name: /Looks right/ });
    for (let i = 0; i < 8; i++)
      await userEvent.click(
        screen.getAllByRole('button', { name: /Looks right/ })[0],
      );
    expect(steps).toHaveTextContent('Check');
    expect(
      screen.getByRole('button', { name: /Done: export clicks/ }),
    ).toBeInTheDocument();
  });
  it('lists the tasks, hides staged ones, and opens a task into the marker', async () => {
    render(<DevPage />);
    const list = await screen.findByTestId('dev-tasks');
    expect(list).toHaveTextContent('Place the V1 front');
    expect(list).toHaveTextContent('Review the V1 front');
    expect(list).not.toHaveTextContent('Not public yet');
    await userEvent.click(screen.getAllByRole('button', { name: 'Open' })[0]);
    // the photo comes from the manifest: no file chosen, the marker canvas is there and asks for corner 1
    expect(await screen.findByLabelText('Photo V1_F')).toBeInTheDocument();
    expect(await screen.findByText(/Corner 1 of 6/)).toBeInTheDocument();
    expect(screen.queryByText(/No photo yet/)).not.toBeInTheDocument();
  });
  it('a review task starts with the committed clicks placed', async () => {
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    await userEvent.click(screen.getAllByRole('button', { name: 'Open' })[1]);
    await waitFor(() =>
      expect(screen.getByText(/All corners placed/)).toBeInTheDocument(),
    );
  });
  it("lists a grouped task under its heading and opens it on plate A'", async () => {
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    expect(
      screen.getByRole('heading', {
        name: "Set N (robustness set, plate A')",
      }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Open' })[2]);
    expect(await screen.findByLabelText('Photo A_F')).toBeInTheDocument();
    expect(await screen.findByText(/Corner 1 of 6/)).toBeInTheDocument();
  });
  it('T1: after the corners comes the shadow step, the export waits for the answer and writes `shadowed`', async () => {
    // overhead pinhole 400 mm above the base centre, f 155 px, principal at the photo centre: the 11 corners fall in
    // the 64 x 48 test photo (image x and y follow plate x and y)
    const px = (w: V3) => {
      const d = 400 - w[2];
      return [(155 * (w[0] - 128)) / d + 32, (155 * (w[1] - 128)) / d + 24];
    };
    // the canvas is shown 40 times larger, so that the grab radius (screen px) is small against the corner spacing
    const S = 40;
    vi.spyOn(
      HTMLCanvasElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({
      left: 0,
      top: 0,
      width: W * S,
      height: H * S,
      right: W * S,
      bottom: H * S,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    await userEvent.click(screen.getAllByRole('button', { name: 'Open' })[3]);
    const canvas = await screen.findByLabelText('Photo T1_T');
    const steps = await screen.findByTestId('steps');
    expect(steps).toHaveTextContent('Step 1 of 11');
    expect(steps).toHaveTextContent('Black base plate: the rounded corner');
    expect(steps.querySelector('[data-part="base"]')).toBeTruthy(); // the diagram draws the print
    expect(steps.querySelector('[data-part="tile M K"]')).toBeTruthy();
    expect(screen.queryByTestId('shadow-step')).not.toBeInTheDocument();
    for (const c of [...T1_FIT, ...T1_CHECK]) {
      const [x, y] = px(c.world).map((v) => v * S);
      fireEvent.pointerDown(canvas, at(x, y));
      fireEvent.pointerUp(canvas, at(x, y));
    }
    const shadow = await screen.findByTestId('shadow-step');
    expect(shadow).toHaveTextContent(
      "Is any unit's top in a shadow (from the tall column or anything else)?",
    );
    expect(shadow).toHaveTextContent('Not answered yet');
    const exportBtn = screen.getByRole('button', {
      name: /Done: export clicks/,
    });
    expect(exportBtn).toBeDisabled();
    await userEvent.click(
      screen.getByRole('button', { name: 'cap M cavity 18' }),
    );
    await userEvent.click(screen.getByRole('button', { name: 'W pad row 1' }));
    expect(shadow).toHaveTextContent(
      'Answer: shadowed: cap M cavity 18, W pad row 1.',
    );
    await userEvent.click(screen.getByRole('button', { name: 'W pad row 1' }));
    expect(shadow).toHaveTextContent('Answer: shadowed: cap M cavity 18.');
    await userEvent.click(screen.getByRole('button', { name: 'No shadow' }));
    expect(shadow).toHaveTextContent('Answer: no unit is in a shadow.');
    await waitFor(() => expect(exportBtn).toBeEnabled());
  });
  it("does not offer the withdrawn ramp print's tasks", async () => {
    render(<DevPage />);
    const list = await screen.findByTestId('dev-tasks');
    expect(list).not.toHaveTextContent('Tops piece 2, front');
    expect(screen.queryByRole('heading', { name: /stage 3B/ })).toBeNull();
    expect(screen.getAllByRole('button', { name: 'Open' })).toHaveLength(4);
  });

  const flatW = 1000,
    flatH = 850,
    FLAT_SHOWN = 10;
  /**
   * A stand-in photo (the decoder is stubbed) of the plate at 10 px per mm, corner 1 at (90, 75): white strips, grey
   * tiles and black elsewhere; `plain`: one grey level instead.
   */
  function flatPhoto(plain?: number) {
    const data = new Uint8ClampedArray(flatW * flatH * 4).fill(plain ?? 10);
    const paint = (
      r: { x0: number; x1: number; y0: number; y1: number },
      level: number,
    ) => {
      for (let y = 75 + (73 - r.y1) * 10; y < 75 + (73 - r.y0) * 10; y++)
        data.fill(
          level,
          4 * (y * flatW + 90 + (r.x0 - 3) * 10),
          4 * (y * flatW + 90 + (r.x1 - 3) * 10),
        );
    };
    if (plain === undefined) {
      for (const w of FLAT_LAYOUT.white) paint(w, 200);
      for (const t of FLAT_LAYOUT.tiles) paint(t, 60);
    }
    const ctx = document
      .createElement('canvas')
      .getContext('2d') as unknown as Record<string, unknown>;
    ctx.getImageData = () => ({ width: flatW, height: flatH, data });
    vi.stubGlobal('createImageBitmap', async () => ({
      width: flatW,
      height: flatH,
      close: () => undefined,
    }));
    vi.spyOn(
      HTMLCanvasElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({
      left: 0,
      top: 0,
      width: flatW * FLAT_SHOWN,
      height: flatH * FLAT_SHOWN,
      right: flatW * FLAT_SHOWN,
      bottom: flatH * FLAT_SHOWN,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
  }
  /** the four outer corners of the white strips, from the print's corner 1 */
  const flatCorners = [
    [90, 75],
    [910, 75],
    [910, 775],
    [90, 775],
  ];
  const from = (k: number) => [0, 1, 2, 3].map((i) => flatCorners[(i + k) % 4]);
  async function openFlat(name: string) {
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    await userEvent.upload(
      screen.getByLabelText('Photo from this device'),
      new File([new Uint8Array(jpeg)], name, { type: 'image/jpeg' }),
    );
    const canvas = await screen.findByLabelText('Photo flat');
    const panel = await screen.findByTestId('flat');
    await waitFor(() =>
      expect(screen.queryByText('Opening the photo...')).toBeNull(),
    );
    const press = ([x, y]: number[]) => {
      fireEvent.pointerDown(canvas, at(x * FLAT_SHOWN, y * FLAT_SHOWN));
      fireEvent.pointerUp(canvas, at(x * FLAT_SHOWN, y * FLAT_SHOWN));
    };
    return { panel, press };
  }
  function downloads() {
    const blobs: Blob[] = [];
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: (b: Blob) => (blobs.push(b), 'blob:x'),
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: () => undefined,
    });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(
      () => undefined,
    );
    return blobs;
  }

  it('flat tops: two rounds of 4 corners, undo, "Good", and a click file the scorer reads; no request', async () => {
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    flatPhoto();
    const blobs = downloads();
    const { panel, press } = await openFlat('IMG_7.jpg');
    fetchMock.mockClear();
    expect(panel).toHaveTextContent('Corner 1 of 4, round 1 of 2');
    expect(panel).toHaveTextContent('A JPEG cannot be scored');
    expect(
      screen.getByLabelText(/Drawing of the print: the red dot is corner 1/),
    ).toBeTruthy();
    press([5, 5]);
    expect(panel).toHaveTextContent('Corner 2 of 4');
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(panel).toHaveTextContent('Corner 1 of 4');
    flatCorners.forEach(press);
    expect(panel).toHaveTextContent('Corner 1 of 4, round 2 of 2');
    expect(panel).toHaveTextContent('Again, at the red dot.');
    expect(
      screen.queryByRole('button', { name: 'Turn the drawing' }),
    ).toBeNull();
    // a second round one pixel off, as a hand is
    flatCorners.map(([x, y]) => [x + 1, y]).forEach(press);
    expect(panel.querySelector('h3')).toHaveTextContent('Good');
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Saved flat_IMG_7.clicks.json',
    );
    const file = JSON.parse(await blobs[0].text());
    expect(file.plate).toBe('Stage 3B flat tops print');
    expect(file.replaced).toEqual([{ point: 0, raw: [5, 5] }]);
    expect(file).not.toHaveProperty('renumbered');
    const read = clicksFromFile(file);
    expect(read.problem).toBeUndefined();
    expect(read.clicks!.first[2]).toEqual({ x: 910, y: 775 });
    expect(read.clicks!.repeat[3]).toEqual({ x: 91, y: 775 });
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: 'Start again' }));
    expect(panel).toHaveAttribute('data-clicks', '0');
  });
  it('flat tops: a start at another corner is renumbered after four clicks, and undo still takes the last click', async () => {
    flatPhoto();
    const blobs = downloads();
    const { panel, press } = await openFlat('IMG_10.jpg');
    // clockwise from the print's corner 3
    from(2).forEach(press);
    expect(panel).toHaveTextContent('Corner 1 of 4, round 2 of 2');
    // the last click was the print's corner 2
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(panel).toHaveTextContent('Corner 2 of 4, round 1 of 2');
    press(flatCorners[1]);
    expect(panel).toHaveTextContent('Corner 1 of 4, round 2 of 2');
    flatCorners.forEach(press);
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    const file = JSON.parse(await blobs[0].text());
    expect(file.renumbered).toBe(2);
    const read = clicksFromFile(file);
    expect(read.clicks!.first).toEqual(flatCorners.map(([x, y]) => ({ x, y })));
  });
  it('flat tops: a second round somewhere else says "Mark this photo again"', async () => {
    flatPhoto();
    const { panel, press } = await openFlat('IMG_11.jpg');
    flatCorners.forEach(press);
    [[140, 75], ...flatCorners.slice(1)].forEach(press);
    expect(panel.querySelector('h3')).toHaveTextContent(
      'Mark this photo again',
    );
  });
  it('flat tops: black squares that are not black give "wrong start corner" and no file', async () => {
    flatPhoto(128);
    const { panel, press } = await openFlat('IMG_8.jpg');
    flatCorners.forEach(press);
    expect(panel).toHaveTextContent('Turn the drawing to match the photo');
    flatCorners.forEach(press);
    expect(panel).toHaveTextContent('Wrong start corner');
    expect(screen.queryByRole('button', { name: 'Looks right' })).toBeNull();
  });
  it('flat tops: the drawing turns by quarters, its corner numbers with it', async () => {
    flatPhoto(128);
    const { press } = await openFlat('IMG_9.jpg');
    // the button shows once the first round did not tell which corner is 1
    flatCorners.forEach(press);
    const drawing = () =>
      screen.getByLabelText(/Drawing of the print/).getAttribute('viewBox');
    expect(drawing()).toBe('-5 -5 98 86');
    await userEvent.click(
      screen.getByRole('button', { name: 'Turn the drawing' }),
    );
    expect(drawing()).toBe('-5 -5 86 98');
  });
  it('flat tops: a DNG is shown on the decoded grid the scorer reads', async () => {
    const dng = new Uint8Array(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          '..',
          'fixtures',
          'dng',
          'iphone12pro-crop.dng',
        ),
      ),
    );
    const ctx = document
      .createElement('canvas')
      .getContext('2d') as unknown as Record<string, unknown>;
    ctx.createImageData = (w: number, h: number) => ({
      width: w,
      height: h,
      data: new Uint8ClampedArray(w * h * 4),
    });
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    await userEvent.upload(
      screen.getByLabelText('Photo from this device'),
      new File([dng], 'IMG_1.dng'),
    );
    const canvas = (await screen.findByLabelText(
      'Photo flat',
    )) as HTMLCanvasElement;
    await waitFor(() => expect(canvas.width).toBeGreaterThan(0));
    const dec = decodeDngPhoto(dng).image;
    expect([canvas.width, canvas.height]).toEqual([dec.width, dec.height]);
    expect(screen.queryByText(/A JPEG cannot be scored/)).toBeNull();
  });
});
