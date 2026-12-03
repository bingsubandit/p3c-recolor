// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { CalibrationDialog } from '../../src/components/CalibrationDialog';
import './setup';
import { blobBytes, captureDownloads } from './helpers';

let dl: ReturnType<typeof captureDownloads>;
beforeEach(() => {
  dl = captureDownloads();
});
afterEach(() => {
  dl.restore();
  delete (window as unknown as { claude?: unknown }).claude;
});

describe('CalibrationDialog', () => {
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
  it('offers an optional 45 degree roof photo whose fit needs measured cones', () => {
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
});
