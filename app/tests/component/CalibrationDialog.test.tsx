// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  it('a big set still gets one card of at most 12 cells (no mixed-slot overflow note)', async () => {
    await Sets.saveSet(
      JSON.parse(JSON.stringify(PRESETS.find((p) => p.id === 'cmykw-extra')!)),
    );
    try {
      render(<CalibrationDialog onClose={() => {}} />);
      expect(screen.queryByTestId('mixed-budget-note')).toBeNull();
      const cells = /(\d+) color cells in 2 rows/.exec(
        screen.getByTestId('card-description').textContent!,
      );
      expect(Number(cells![1])).toBeLessThanOrEqual(12);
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
      const area = screen.getByTestId('set-notes').textContent!;
      expect(area).toContain('Clear PETG is clear or see-through');
      expect(area).not.toContain('blocked');
      expect(area).not.toMatch(/\brole\b/i);
    } finally {
      await Sets.resetSetupForTests();
    }
  });
  it('describes the one-photo, straight-on card workflow without a normalization choice', () => {
    render(<CalibrationDialog onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(dlg.textContent).toMatch(/ONE photo of the card/);
    expect(dlg.textContent).toMatch(/straight on/);
    expect(dlg.textContent).toMatch(/Live Photo/);
    expect(dlg.textContent).toMatch(/mirror angle/);
    expect(dlg.textContent).toMatch(/four\s+OUTER corners of the card/);
    expect(dlg.textContent).toMatch(/12 color cells in 2 rows/);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getAllByText('No photo yet.')).toHaveLength(1);
    expect(screen.getByTestId('card-example')).toBeTruthy();
    expect(
      (
        screen.getByRole('button', {
          name: 'Fit and rebuild table',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
  it('offers only the card: no plate choice, no nub plates, no legacy note or old-plate switch', () => {
    render(<CalibrationDialog onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(screen.queryByRole('radiogroup', { name: 'Plate' })).toBeNull();
    expect(dlg.textContent).toMatch(/One upright card, 114 x 28 mm/);
    expect(dlg.textContent).toMatch(/black \(3 mm\) and white \(8 mm\) strips/);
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
    await user.click(
      screen.getByRole('button', { name: 'Download card .3mf' }),
    );
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    expect(dl.saved[0].filename).toBe('p3c_calibration_card.3mf');
    const zip = await JSZip.loadAsync(await blobBytes(dl.saved[0].blob));
    expect(zip.file('3D/3dmodel.model')).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Download legend .md' }),
    );
    await waitFor(() => expect(dl.saved).toHaveLength(2));
    const md = await dl.saved[1].blob.text();
    expect(md).toContain('ONE photo');
    expect(md).toContain('four OUTER corners');
    expect(md).toContain('black strip on one side and a white strip');
  });
  it('blocks fitting on a photo with a blocking quality issue until the user overrides it', async () => {
    // a flat grey photo: the black strips are as bright as the white ones (no real black)
    const W = 700,
      H = 360;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => {},
      strokeRect: () => {},
      fillText: () => {},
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
        data: new Uint8ClampedArray(W * H * 4).fill(128),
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
    expect(issues.textContent).toMatch(/Retake this photo before fitting/);
    expect(issues.textContent).toMatch(/black and white strips/);
    const fit = screen.getByRole('button', {
      name: 'Fit and rebuild table',
    }) as HTMLButtonElement;
    await screen.findByText(/photo checks found a problem/);
    expect(fit.disabled).toBe(true);
    await user.click(screen.getByRole('checkbox', { name: /Fit anyway/ }));
    expect(fit.disabled).toBe(false);
    vi.unstubAllGlobals();
  });
});
