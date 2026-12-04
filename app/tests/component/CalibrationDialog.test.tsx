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
  it('says so when a big set has more mixes than Bambu Studio allows', async () => {
    const { container } = render(<CalibrationDialog onClose={() => {}} />);
    expect(screen.queryByTestId('mixed-budget-note')).toBeNull();
    container.remove();
    await Sets.saveSet(
      JSON.parse(JSON.stringify(PRESETS.find((p) => p.id === 'cmykw-extra')!)),
    );
    try {
      render(<CalibrationDialog onClose={() => {}} />);
      expect(screen.getByTestId('mixed-budget-note').textContent).toBe(
        'Your set needs more mixed colors than Bambu Studio allows in one print, so this plate tests 24 of 39 mixes.',
      );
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
      expect(area).toContain('Export is blocked');
      expect(area).not.toMatch(/\brole\b/i);
    } finally {
      await Sets.resetSetupForTests();
    }
  });
  it('describes the one-photo, side-view workflow without a normalization choice', () => {
    render(<CalibrationDialog onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(dlg.textContent).toMatch(/ONE photo/);
    expect(dlg.textContent).toMatch(/a little above/);
    expect(dlg.textContent).toMatch(/Live Photo/);
    expect(dlg.textContent).toMatch(/sun glare/);
    expect(dlg.textContent).toMatch(/26 round nubs/);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getByText('No photo yet.')).toBeTruthy();
    expect(
      (
        screen.getByRole('button', {
          name: 'Fit and rebuild table',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });
  it('explains the black/white bands, the light, and that old-design photos still work', async () => {
    const user = userEvent.setup();
    render(<CalibrationDialog onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(dlg.textContent).toMatch(/3 mm black band/);
    expect(dlg.textContent).toMatch(/light above the camera/);
    expect(dlg.textContent).toMatch(/straight on/);
    expect(dlg.textContent).toMatch(/middle of the color wall/);
    expect(dlg.textContent).toMatch(/Photos of the old design still work/);
    const old = screen.getByRole('checkbox', {
      name: /old plate design/,
    }) as HTMLInputElement;
    expect(old.checked).toBe(false);
    await user.click(old);
    expect(dlg.textContent).toMatch(/10 mm wall/);
    expect(dlg.textContent).not.toMatch(/3 mm black band/);
  });
  it('hides the roof photo and roof fit unless ?debug', () => {
    render(<CalibrationDialog onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(dlg.textContent).not.toMatch(/Roofs \(optional\)/);
    expect(screen.queryByLabelText('Choose 45 degree photo')).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Fit roof weight' }),
    ).toBeNull();
  });
  it('offers an optional 45 degree roof photo whose fit needs measured cones (?debug)', () => {
    window.history.pushState({}, '', '/?debug');
    render(<CalibrationDialog onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(dlg.textContent).toMatch(/Roofs \(optional\)/);
    expect(dlg.textContent).toMatch(/camera-facing/);
    expect(screen.getByText('No roof photo (optional).')).toBeTruthy();
    expect(screen.getByLabelText('Choose 45 degree photo')).toBeTruthy();
    expect(
      (
        screen.getByRole('button', {
          name: 'Fit roof weight',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(screen.queryByRole('table', { name: 'Roof fit' })).toBeNull();
  });
  it('downloads the plate 3mf and the legend', async () => {
    const user = userEvent.setup();
    render(<CalibrationDialog onClose={() => {}} />);
    await user.click(
      screen.getByRole('button', { name: 'Download plate .3mf' }),
    );
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    expect(dl.saved[0].filename).toBe('p3c_calibration.3mf');
    const zip = await JSZip.loadAsync(await blobBytes(dl.saved[0].blob));
    expect(zip.file('3D/3dmodel.model')).toBeTruthy();
    await user.click(
      screen.getByRole('button', { name: 'Download legend .md' }),
    );
    await waitFor(() => expect(dl.saved).toHaveLength(2));
    const md = await dl.saved[1].blob.text();
    expect(md).toContain('ONE photo');
    expect(md).toContain('Black reference on the LEFT');
    expect(md).toContain('Optional roof photo');
  });
  it('blocks fitting on a photo with a blocking quality issue until the user overrides it', async () => {
    // a flat grey photo: the black reference is as bright as the white one (no real black)
    const W = 700,
      H = 360;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      drawImage: () => {},
      strokeRect: () => {},
      fillText: () => {},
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
    for (const [x, y] of [
      [60, 120],
      [640, 120],
      [60, 300],
      [640, 300],
    ])
      fireEvent.pointerDown(canvas, { clientX: x, clientY: y, pointerId: 1 });
    const issues = await screen.findByRole('group', { name: 'Photo quality' });
    expect(issues.textContent).toMatch(/Retake this photo before fitting/);
    expect(issues.textContent).toMatch(/HDR/);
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
