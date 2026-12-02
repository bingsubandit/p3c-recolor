// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StripDialog } from '../../src/components/StripDialog';
import * as C from '../../src/lib/corrections';
import { assignmentFor, recipeKey } from '../../src/lib/optimizer';
import './setup';
import { blobBytes, captureDownloads } from './helpers';

const asg = [
  assignmentFor(1, { slots: [1, 3], ratios: [0.5, 0.5] }),
  assignmentFor(2, { slots: [2], ratios: [1] }),
  assignmentFor(3, { slots: [1, 3], ratios: [0.5, 0.5] }), // same recipe as #1
];

let dl: ReturnType<typeof captureDownloads>;
beforeEach(() => {
  dl = captureDownloads();
});
afterEach(() => {
  dl.restore();
  delete (window as unknown as { claude?: unknown }).claude;
});

describe('StripDialog', () => {
  it('lists one nub per distinct recipe plus white and black references', () => {
    render(<StripDialog assignments={asg} name="demo" onClose={() => {}} />);
    const dlg = screen.getByRole('dialog', { name: 'Palette strip legend' });
    const rows = within(dlg).getAllByRole('row');
    expect(rows).toHaveLength(1 + 4); // header + 2 recipes + white + black
    expect(within(dlg).getByText('White reference')).toBeInTheDocument();
    expect(within(dlg).getByText('Black reference')).toBeInTheDocument();
    expect(within(dlg).getByText(/4 nubs on a/)).toBeInTheDocument();
  });

  it('flags corrected recipes', () => {
    C.setObservedHex(recipeKey(asg[0].recipe), '#336699');
    render(<StripDialog assignments={asg} name="demo" onClose={() => {}} />);
    expect(screen.getByText('corrected')).toBeInTheDocument();
  });

  it('Close button and overlay click call onClose; clicking inside the dialog does not', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const { container } = render(
      <StripDialog assignments={asg} name="demo" onClose={onClose} />,
    );
    await user.click(screen.getByRole('dialog'));
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await user.click(container.querySelector('.overlay')!);
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('downloads the legend markdown', async () => {
    const user = userEvent.setup();
    render(<StripDialog assignments={asg} name="demo" onClose={() => {}} />);
    await user.click(
      screen.getByRole('button', { name: 'Download legend .md' }),
    );
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    expect(dl.saved[0].filename).toBe('demo_palette_strip_legend.md');
    expect(
      new TextDecoder().decode(await blobBytes(dl.saved[0].blob)),
    ).toContain('# Palette strip for demo');
    expect(
      screen.getByText('Saved demo_palette_strip_legend.md.'),
    ).toBeInTheDocument();
  });

  it('downloads a valid strip 3mf', async () => {
    const user = userEvent.setup();
    render(<StripDialog assignments={asg} name="demo" onClose={() => {}} />);
    await user.click(
      screen.getByRole('button', { name: 'Download strip .3mf' }),
    );
    await waitFor(() => expect(dl.saved).toHaveLength(1), { timeout: 10000 });
    expect(dl.saved[0].filename).toBe('demo_palette_strip.3mf');
    const zip = await JSZip.loadAsync(await blobBytes(dl.saved[0].blob));
    expect(zip.file('3D/3dmodel.model')).toBeTruthy();
    expect(zip.file('Metadata/project_settings.config')).toBeTruthy();
  }, 20000);

  it('inside the claude.ai frame a .3mf is saved as .3mf.zip with a rename note', async () => {
    const save = vi.fn(async () => undefined);
    (window as unknown as { claude: unknown }).claude = {
      use: async () => ({ save }),
    };
    const user = userEvent.setup();
    render(<StripDialog assignments={asg} name="demo" onClose={() => {}} />);
    await user.click(
      screen.getByRole('button', { name: 'Download strip .3mf' }),
    );
    expect(
      await screen.findByText(/Rename the file to end in \.3mf/, undefined, {
        timeout: 10000,
      }),
    ).toBeInTheDocument();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ filename: 'demo_palette_strip.3mf.zip' }),
    );
  }, 20000);

  it('shows a readable message when the download is declined or fails', async () => {
    const user = userEvent.setup();
    const save = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('x'), { code: 'declined' }),
      )
      .mockRejectedValueOnce(new Error('disk full'));
    (window as unknown as { claude: unknown }).claude = {
      use: async () => ({ save }),
    };
    render(<StripDialog assignments={asg} name="demo" onClose={() => {}} />);
    const md = screen.getByRole('button', { name: 'Download legend .md' });
    await user.click(md);
    expect(await screen.findByText('Download cancelled.')).toBeInTheDocument();
    await user.click(md);
    expect(await screen.findByText('Failed: disk full')).toBeInTheDocument();
  });
});
