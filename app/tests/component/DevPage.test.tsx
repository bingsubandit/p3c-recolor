// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { encode } from 'jpeg-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DevPage } from '../../src/components/DevPage';
import type { DevManifest } from '../../src/lib/devTasks';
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
      scheme: 'Print V.',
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
      scheme: 'Print V.',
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
      scheme: 'Front view of piece A.',
      photo: 'P',
      view: 'F',
      piece: 0,
      slot: 'A_F',
      exportKey: 'N_A_F_P',
      mode: 'place',
      group: "Set N (robustness set, plate A')",
    },
    {
      id: 'staged',
      title: 'Not public yet',
      plate: 'VF',
      scheme: 'x',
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

describe('DevPage', () => {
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
});
