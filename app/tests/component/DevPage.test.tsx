// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { encode } from 'jpeg-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DevPage } from '../../src/components/DevPage';
import type { V3 } from '../../src/lib/calibration/v3/types';
import { T1_CHECK, T1_FIT, T1_UNIT_IDS } from '../../src/lib/devT1';
import type { DevManifest } from '../../src/lib/devTasks';
import { facesFromClicks } from '../../src/lib/calibration/tops/topsScore';
import {
  TOPS_GEOMETRY,
  resectionSteps,
  topsViewCamera,
} from '../../src/lib/devTops';
import { projectCam } from '../../src/lib/calibration/tops/topsSynth';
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
  it('tops task: one corner at a time with a generated example, two rounds, and the export is what the runner reads', async () => {
    // the canvas is shown 40 times larger, so that the grab radius (screen px) is small against the click spacing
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
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    expect(
      screen.getByRole('heading', { name: 'Tops print (stage 3B)' }),
    ).toBeInTheDocument();
    await userEvent.click(screen.getAllByRole('button', { name: 'Open' })[4]);
    const canvas = await screen.findByLabelText('Photo P2_frontal');
    const steps = await screen.findByTestId('steps');
    // piece 2: 7 elements, the wall of each, 4 corners, 2 rounds
    expect(steps).toHaveTextContent('Step 1 of 56');
    expect(steps).toHaveTextContent('Round 1 of 2');
    expect(steps).toHaveTextContent(
      'narrow black reference pin P2K0 (number 1 from the left of 7)',
    );
    expect(steps).toHaveTextContent('corner 1 of 4, the bottom-left');
    expect(
      await screen.findByLabelText(/Example drawing of the whole piece/),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText(/Close-up of the face: corners 1 to 4/),
    ).toBeInTheDocument();
    expect(steps).toHaveTextContent('Left and right are as in the photo.');
    const pos = (i: number) => [
      (4 + 7 * (i % 8)) * S,
      (3 + 6 * Math.floor(i / 8)) * S,
    ];
    for (let i = 0; i < 28; i++) {
      const [x, y] = pos(i);
      fireEvent.pointerDown(canvas, at(x, y));
      fireEvent.pointerUp(canvas, at(x, y));
    }
    expect(steps).toHaveTextContent('Step 29 of 56');
    expect(steps).toHaveTextContent('Round 2 of 2');
    expect(steps).toHaveTextContent('without looking at your first click');
    expect(steps).toHaveTextContent(
      'narrow black reference pin P2K0 (number 1 from the left of 7)',
    );
    for (let i = 28; i < 56; i++) {
      const [x, y] = pos(i);
      fireEvent.pointerDown(canvas, at(x, y));
      fireEvent.pointerUp(canvas, at(x, y));
    }
    await userEvent.click(
      await screen.findByRole('button', { name: /Done: export clicks/ }),
    );
    expect(blobs).toHaveLength(1);
    const file = JSON.parse(await blobs[0].text());
    expect(file.plate).toBe('Stage 3B tops print');
    expect(file.slot).toBe('P2_frontal');
    expect(file.points).toHaveLength(56);
    // the runner reads one clicks file per photo: seven faces, each with the first and the repeat click
    const r = facesFromClicks(TOPS_GEOMETRY, file.slot, file.points);
    expect(r.problems).toEqual([]);
    expect(Object.keys(r.clicks)).toHaveLength(7);
    const k = r.clicks['P2K0/wall'];
    expect(k.first[0]).toEqual({ x: 4, y: 3 });
    expect(k.repeat[0]).toEqual({ x: 4 + 7 * 4, y: 3 + 6 * 3 });
  });

  it('local photo flow: a file from this device makes the tops task in memory, with no network request', async () => {
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    fetchMock.mockClear();
    const input = screen.getByLabelText('Photo from this device');
    await userEvent.upload(
      input,
      new File([new Uint8Array(jpeg)], 'P2_frontal_3.jpg', {
        type: 'image/jpeg',
      }),
    );
    // not the expected name: the slot stays to be chosen
    expect(screen.getByText(/does not match P1_overhead_1.dng/)).toBeTruthy();
    await userEvent.selectOptions(screen.getByLabelText('Slot'), 'P2_frontal');
    await userEvent.selectOptions(screen.getByLabelText('Capture'), '3');
    await userEvent.click(
      screen.getByRole('button', { name: 'Mark every corner by hand' }),
    );
    expect(await screen.findByLabelText('Photo P2_frontal')).toBeTruthy();
    const steps = await screen.findByTestId('steps');
    expect(steps).toHaveTextContent('Step 1 of 56');
    expect(steps).toHaveTextContent('Round 1 of 2');
    expect(screen.getByTestId('local-note')).toHaveTextContent(
      'stays on this device',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it('local photo flow: a DNG named P1_overhead_2.dng pre-fills the slot and is shown on the decoded grid', async () => {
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
      new File([dng], 'P1_overhead_2.dng'),
    );
    expect((screen.getByLabelText('Slot') as HTMLSelectElement).value).toBe(
      'P1_overhead',
    );
    expect((screen.getByLabelText('Capture') as HTMLSelectElement).value).toBe(
      '2',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Mark every corner by hand' }),
    );
    const canvas = (await screen.findByLabelText(
      'Photo P1_overhead',
    )) as HTMLCanvasElement;
    await waitFor(() => expect(canvas.width).toBeGreaterThan(0));
    const dec = decodeDngPhoto(dng).image;
    expect([canvas.width, canvas.height]).toEqual([dec.width, dec.height]);
  });
  it('8-corner flow: one corner at a time, undo, the outlines question, and the two ways out', async () => {
    const S = 40;
    const slotW = 1000,
      slotH = 750;
    // a larger stand-in photo (the decoder is stubbed), so that the clicks can be the projections of a camera and the
    // windows keep area (at 64 px wide none would)
    const ctx = document
      .createElement('canvas')
      .getContext('2d') as unknown as Record<string, unknown>;
    ctx.getImageData = () => ({
      width: slotW,
      height: slotH,
      data: new Uint8ClampedArray(slotW * slotH * 4).fill(128),
    });
    vi.stubGlobal('createImageBitmap', async () => ({
      width: slotW,
      height: slotH,
      close: () => undefined,
    }));
    vi.spyOn(
      HTMLCanvasElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({
      left: 0,
      top: 0,
      width: slotW * S,
      height: slotH * S,
      right: slotW * S,
      bottom: slotH * S,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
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
    const cam = topsViewCamera(TOPS_GEOMETRY, 2, 'frontal', slotW, slotH);
    const clicks = resectionSteps(TOPS_GEOMETRY, 2, 'frontal').map((s) =>
      projectCam(cam, s.world),
    );
    render(<DevPage />);
    await screen.findByTestId('dev-tasks');
    await userEvent.upload(
      screen.getByLabelText('Photo from this device'),
      new File([new Uint8Array(jpeg)], 'P2_frontal_1.jpg', {
        type: 'image/jpeg',
      }),
    );
    await userEvent.selectOptions(screen.getByLabelText('Slot'), 'P2_frontal');
    await userEvent.click(
      screen.getByRole('button', { name: 'Open this photo (8 clicks)' }),
    );
    const canvas = await screen.findByLabelText('Photo P2_frontal');
    const panel = await screen.findByTestId('eight');
    await waitFor(() =>
      expect(screen.queryByText('Opening the photo...')).toBeNull(),
    );
    const press = (p: { x: number; y: number }) => {
      fireEvent.pointerDown(canvas, at(p.x * S, p.y * S));
      fireEvent.pointerUp(canvas, at(p.x * S, p.y * S));
    };
    expect(panel).toHaveTextContent('Corner 1 of 8');
    expect(panel).toHaveTextContent('0 of 8 corners clicked');
    expect(
      screen.getByLabelText(/whole piece.*the red dot is corner 1$/),
    ).toBeTruthy();
    press({ x: 5, y: 5 });
    expect(panel).toHaveTextContent('Corner 2 of 8');
    await userEvent.click(
      screen.getByRole('button', { name: 'Undo the last click' }),
    );
    expect(panel).toHaveTextContent('Corner 1 of 8');
    clicks.forEach(press);
    expect(panel).toHaveTextContent(
      'Do the yellow lines sit on the edges in your photo?',
    );
    expect(panel).not.toHaveTextContent(/px|RMS/);
    await userEvent.click(screen.getByRole('button', { name: 'Looks right' }));
    const file = JSON.parse(await blobs[0].text());
    expect(file.scheme).toBe('resection8');
    expect(file.overlayConfirmed).toBe(true);
    expect(file.points).toHaveLength(8);
    // the undone click is recorded
    expect(file.replaced).toEqual([{ point: 0, raw: [5, 5] }]);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Saved tops_P2_frontal_1_8corners.clicks.json',
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Mark this photo by hand' }),
    );
    expect(JSON.parse(await blobs[1].text()).overlayConfirmed).toBe(false);
    expect(await screen.findByTestId('steps')).toHaveTextContent(
      'Step 1 of 56',
    );
  });
  it('8-corner flow: clicks that do not fit the print offer the full marking only', async () => {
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
    await userEvent.upload(
      screen.getByLabelText('Photo from this device'),
      new File([new Uint8Array(jpeg)], 'P1_overhead_1.jpg', {
        type: 'image/jpeg',
      }),
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Open this photo (8 clicks)' }),
    );
    const canvas = await screen.findByLabelText('Photo P1_overhead');
    await waitFor(() =>
      expect(screen.queryByText('Opening the photo...')).toBeNull(),
    );
    for (let i = 0; i < 8; i++) {
      const x = (4 + 7 * (i % 4)) * S,
        y = (3 + 20 * Math.floor(i / 4)) * S;
      fireEvent.pointerDown(canvas, at(x, y));
      fireEvent.pointerUp(canvas, at(x, y));
    }
    expect(screen.getByTestId('eight')).toHaveTextContent(
      'Please mark this photo by hand',
    );
    expect(screen.queryByRole('button', { name: 'Looks right' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Mark this photo by hand' }),
    ).toBeTruthy();
  });
});
