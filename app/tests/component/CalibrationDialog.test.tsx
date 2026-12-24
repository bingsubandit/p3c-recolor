// @vitest-environment jsdom
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalibrationDialog } from '../../src/components/CalibrationDialog';
import { PRESETS } from '../../src/lib/filaments';
import * as Sets from '../../src/lib/sets';
import './setup';
import { blobBytes, captureDownloads } from './helpers';

let dl: ReturnType<typeof captureDownloads>;
beforeEach(() => {
  dl = captureDownloads();
});
afterEach(() => {
  dl.restore();
  window.history.pushState({}, '', '/');
  delete (window as unknown as { claude?: unknown }).claude;
});

describe('CalibrationDialog', () => {
  it('a big set still gets one card of at most 16 cells (no mixed-slot overflow note)', async () => {
    await Sets.saveSet(
      JSON.parse(JSON.stringify(PRESETS.find((p) => p.id === 'cmykw-extra')!)),
    );
    try {
      render(<CalibrationDialog onClose={() => {}} />);
      expect(screen.queryByTestId('mixed-budget-note')).toBeNull();
      await userEvent.click(
        screen.getByRole('button', { name: 'About the card' }),
      );
      const cells = /(\d+) colour patches in 2 rows/.exec(
        screen.getByTestId('card-description').textContent!,
      );
      expect(Number(cells![1])).toBeLessThanOrEqual(16);
    } finally {
      await Sets.resetSetupForTests();
    }
  });
  it('a single filament gets a plain sentence instead of a plate error', async () => {
    await Sets.saveSet({
      id: 'one',
      name: 'One',
      filaments: [{ slot: 1, name: 'Red', hex: '#d02020' }],
    });
    try {
      render(<CalibrationDialog onClose={() => {}} />);
      expect(screen.getByTestId('set-note-single').textContent).toBe(
        'Add at least a second filament to calibrate mixes.',
      );
    } finally {
      await Sets.resetSetupForTests();
    }
  });
  it('lists plain notes for a PETG and see-through set in the check-the-set area', async () => {
    await Sets.saveSet({
      id: 'petg',
      name: 'PETG set',
      filaments: [
        { slot: 1, name: 'White', hex: '#f4f4f4', td: 5 },
        {
          slot: 2,
          name: 'Black PETG',
          hex: '#101010',
          td: 0.7,
          material: 'PETG',
        },
        {
          slot: 3,
          name: 'Clear PETG',
          hex: '#f0f0f0',
          material: 'PETG',
          transparency: { kind: 'clear' },
        },
      ],
    });
    try {
      render(<CalibrationDialog onClose={() => {}} />);
      await userEvent.click(
        screen.getByRole('button', { name: 'Your filaments' }),
      );
      const area = screen.getByTestId('set-notes').textContent!;
      expect(area).toContain('Clear PETG is clear or see-through');
      expect(area).not.toContain('blocked');
      expect(area).not.toMatch(/\brole\b/i);
    } finally {
      await Sets.resetSetupForTests();
    }
  });
  it('splits the card workflow into three steps: print, photo, result', async () => {
    const user = userEvent.setup();
    render(<CalibrationDialog onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    const steps = within(
      screen.getByRole('list', { name: 'Calibration steps' }),
    );
    expect(steps.getAllByRole('listitem').map((l) => l.textContent)).toEqual([
      '1Print',
      '2Photo',
      '3Result',
    ]);
    // step 1: the card, the set, the estimate; the photo step is not shown
    await user.click(screen.getByRole('button', { name: 'About the card' }));
    expect(dlg.textContent).toMatch(/16 colour patches in 2 rows/);
    expect(screen.getByTestId('card-example')).toBeTruthy();
    expect(
      within(screen.getByLabelText('Filaments of the set')).getAllByRole('img'),
    ).toHaveLength(5);
    expect(screen.getByTestId('step-photos')).not.toBeVisible();
    expect(screen.queryByRole('button', { name: /Back/ })).toBeNull();
    // step 2: the pictures and the full instructions
    await user.click(screen.getByRole('button', { name: 'Already printed' }));
    expect(screen.getByTestId('step-photos')).toBeVisible();
    for (const [id, words] of [
      ['front', 'The side with the small tab is the front'],
      ['dark', 'Dark cloth behind'],
      ['light', 'Light in front'],
      ['glare', 'darken until no glare'],
      ['paper', 'White paper beside'],
      ['filters', 'filters off'],
    ])
      expect(screen.getByTestId(`tip-${id}`).textContent).toContain(words);
    const help = screen.getByTestId('card-photo-help').textContent!;
    expect(help).toMatch(/Each photo shows one card\. Take at least one photo/);
    expect(help).toMatch(/straight on/);
    expect(help).toMatch(/Live Photo/);
    expect(help).toMatch(/mirror angle/);
    expect(help).toMatch(/four\s+OUTER corners of the card/);
    expect(screen.queryByRole('combobox')).toBeNull();
    // nothing can be used before cells are read from a photo
    expect(
      screen.getByText(/Choose a photo; at least 10 patches must be read/),
    ).toBeTruthy();
    const use = screen.getByRole('button', {
      name: 'Use these colours',
    }) as HTMLButtonElement;
    expect(use.disabled).toBe(true);
    // going back keeps the way open
    await user.click(screen.getByRole('button', { name: /Back/ }));
    expect(screen.getByRole('button', { name: 'About the card' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download card' })).toBeTruthy();
  });
  it('opens on the photo step when a downloaded card still waits for its photo', async () => {
    localStorage.clear();
    const user = userEvent.setup();
    const first = render(<CalibrationDialog onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Download card' }));
    await screen.findByRole('button', { name: 'Add the photo' });
    first.unmount();
    render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.getByTestId('step-photos')).toBeVisible();
    expect(screen.getByTestId('card-plan-source').textContent).toMatch(
      /card you downloaded on/,
    );
  });
  it('the paper tile of the photo step says white paper is required for a set that needs it', async () => {
    await Sets.saveSet({
      id: 'cmy',
      name: 'CMY',
      filaments: [
        { slot: 1, name: 'Cyan', hex: '#0086d6' },
        { slot: 2, name: 'Magenta', hex: '#ec008c' },
        { slot: 3, name: 'Yellow', hex: '#f4ee2a' },
      ],
    });
    try {
      const user = userEvent.setup();
      render(<CalibrationDialog onClose={() => {}} />);
      expect(screen.getByTestId('low-contrast-note').textContent).toMatch(
        /white paper/i,
      );
      await user.click(screen.getByRole('button', { name: 'Already printed' }));
      expect(screen.getByTestId('tip-paper').textContent).toMatch(
        /Required for this set/,
      );
    } finally {
      await Sets.resetSetupForTests();
    }
  });
  it('step 1 shows the estimated print time and filament weight of the card', async () => {
    render(<CalibrationDialog onClose={() => {}} />);
    // the estimate is computed after the first render; 20 s (not the 1 s default) so a loaded shared box does not fail the pre-push hook
    await waitFor(
      () =>
        expect(screen.getByTestId('card-time').textContent).toMatch(
          /≈ .*(min|h)/,
        ),
      { timeout: 20_000 },
    );
    expect(screen.getByTestId('card-grams').textContent).toMatch(
      /≈ [\d.]+–[\d.]+ g/,
    );
  });
  it('offers only the card: no plate choice, no nub plates, no legacy note or old-plate switch', async () => {
    render(<CalibrationDialog onClose={() => {}} />);
    await userEvent.click(
      screen.getByRole('button', { name: 'About the card' }),
    );
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(screen.queryByRole('radiogroup', { name: 'Plate' })).toBeNull();
    expect(dlg.textContent).toMatch(/One upright card, 119 x 20 mm/);
    expect(dlg.textContent).toMatch(/black \(3 mm\) and white \(6 mm\) strips/);
    expect(dlg.textContent).toMatch(/not solid/);
    expect(dlg.textContent).not.toMatch(/round nubs|Quick start|Piece 1 of/);
    expect(screen.queryByTestId('legacy-plate-note')).toBeNull();
    expect(
      screen.queryByRole('checkbox', { name: /old plate design/ }),
    ).toBeNull();
    // one photo area for the whole card
    expect(screen.getAllByLabelText('Choose photo')).toHaveLength(1);
  });
  it('has no roof photo on the card, even with ?debug', () => {
    window.history.pushState({}, '', '/?debug');
    render(<CalibrationDialog onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(dlg.textContent).not.toMatch(/Roofs \(optional\)/);
    expect(screen.queryByLabelText('Choose 45 degree photo')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Fit roof weight' }),
    ).toBeNull();
  });
  it('downloads the card 3mf and the legend', async () => {
    const user = userEvent.setup();
    render(<CalibrationDialog onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Download card' }));
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    expect(dl.saved[0].filename).toBe('p3c_calibration_card.3mf');
    const zip = await JSZip.loadAsync(await blobBytes(dl.saved[0].blob));
    expect(zip.file('3D/3dmodel.model')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'About the card' }));
    await user.click(
      screen.getByRole('button', { name: 'Download legend .md' }),
    );
    await waitFor(() => expect(dl.saved).toHaveLength(2));
    const md = await dl.saved[1].blob.text();
    expect(md).toContain('Each photo shows one card');
    expect(md).toContain('four OUTER corners');
    expect(md).toContain('black strip on one side and a white strip');
  });
  it('gives no readings for a photo that only one strip colour could scale: a new photo is asked, no override', async () => {
    // a flat grey photo: the black strips are as bright as the white ones (no real black)
    const W = 700,
      H = 360;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => {},
      strokeRect: () => {},
      fillText: () => {},
      strokeText: () => {},
      beginPath: () => {},
      arc: () => {},
      fill: () => {},
      moveTo: () => {},
      lineTo: () => {},
      closePath: () => {},
      stroke: () => {},
      getImageData: () => ({
        width: W,
        height: H,
        // a touch of blue: with R = G = B it would be refused as black and white, another refusal
        data: new Uint8ClampedArray(W * H * 4).map((_, k) =>
          k % 4 === 2 ? 129 : 128,
        ),
      }),
    } as never);
    vi.spyOn(
      HTMLCanvasElement.prototype,
      'getBoundingClientRect',
    ).mockReturnValue({ left: 0, top: 0, width: W, height: H } as DOMRect);
    vi.stubGlobal('createImageBitmap', async () => ({
      width: W,
      height: H,
      close: () => {},
    }));
    const user = userEvent.setup();
    render(<CalibrationDialog onClose={() => {}} />);
    await user.click(screen.getByRole('button', { name: 'Already printed' }));
    await user.upload(
      screen.getByLabelText('Choose photo'),
      new File(['x'], 'p.jpg', { type: 'image/jpeg' }),
    );
    const canvas = await waitFor(() => {
      const c = document.querySelector('canvas');
      if (!c) throw new Error('no canvas yet');
      return c;
    });
    // the four outer corners of the card
    for (const [x, y] of [
      [60, 60],
      [640, 60],
      [640, 300],
      [60, 300],
    ])
      fireEvent.pointerDown(canvas, { clientX: x, clientY: y, pointerId: 1 });
    const issues = (
      await screen.findAllByRole('group', { name: 'Photo quality' })
    )[0];
    // one sentence with what to do, at the photo; what is wrong opens below it
    await user.click(
      within(issues).getAllByRole('button', { name: /Retake|take/i })[0],
    );
    expect(issues.textContent).toMatch(/black and white strips/);
    // Lead decision, Dec 24 (release plan 3A): a reading on one strip colour only is not fitted, so there is
    // nothing to use and no override for it
    // the refusal is the one thing that asks for the new photo
    expect(issues.textContent).toMatch(/Retake/);
    expect(document.body.textContent).not.toMatch(/Colours not read/);
    expect(
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Use these colours',
      }).disabled,
    ).toBe(true);
    expect(
      screen.queryByRole('checkbox', { name: /Use it anyway/ }),
    ).toBeNull();
    vi.unstubAllGlobals();
  });
});
