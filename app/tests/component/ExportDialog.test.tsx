// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  ExportDialog,
  parseStudioMinutes,
} from '../../src/components/ExportDialog';
import type { Checklist } from '../../src/lib/exportChecklist';
import type { FilamentCal } from '../../src/lib/filamentStatus';
import type { PrintEstimate } from '../../src/lib/printEstimate';
import type { FilamentRow } from '../../src/lib/printSummary';
import './setup';

const list: Checklist = {
  slots: [
    { slot: 1, name: 'Cyan', brand: 'Snapmaker', hex: '#0086d6', usedBy: 5 },
    { slot: 2, name: 'Magenta', hex: '#ec008c', usedBy: 2 },
    { slot: 3, name: 'Yellow', hex: '#f5e92c', usedBy: 0 },
  ],
  mixedCount: 3,
  settings: [
    { label: 'Print profile', value: '0.20mm CMYK' },
    { label: 'Layer height', value: '0.2 mm' },
    { label: 'Top layers', value: '5' },
    { label: 'Bottom layers', value: '3' },
    { label: 'Prime volume', value: 'Saving' },
  ],
  studioSteps: ['Open the file in Bambu Studio.', 'Check the spools.'],
  warnings: [],
};
const cal: FilamentCal[] = [
  { slot: 1, name: 'Cyan', state: 'calibrated' },
  { slot: 2, name: 'Magenta', state: 'uncalibrated' },
  { slot: 3, name: 'Yellow', state: 'elsewhere', printer: 'p3c' },
];
const rows: FilamentRow[] = [
  { head: 1, name: 'Cyan', hex: '#0086d6', grams: 12.34, share: 0.6 },
  { head: 2, name: 'Magenta', hex: '#ec008c', grams: 8.2, share: 0.4 },
];
const estimate = {
  layers: 600,
  seconds: 3 * 3600,
  grams: 20,
  filaments: [],
  switches: {
    total: 2184,
    mean: 3.6,
    max: 7,
    perLayer: new Uint16Array(0),
    into: new Map(),
  },
} as unknown as PrintEstimate;

const FILE = new Uint8Array(2_400_000);
function setup(over: Partial<React.ComponentProps<typeof ExportDialog>> = {}) {
  const props = {
    list,
    estimate,
    rows,
    cal,
    fileName: 'owl_P3C.3mf',
    build: vi.fn(async () => FILE),
    save: vi.fn(async () => ({}) as { note?: string }),
    onClose: vi.fn(),
    ...over,
  };
  const user = userEvent.setup();
  render(<ExportDialog {...props} />);
  return { user, props };
}
const next = (user: ReturnType<typeof userEvent.setup>, name: RegExp) =>
  user.click(screen.getByRole('button', { name }));

describe('parseStudioMinutes', () => {
  it('reads the ways Studio and people write a time', () => {
    expect(parseStudioMinutes('89')).toBe(89);
    expect(parseStudioMinutes('1h 29m')).toBe(89);
    expect(parseStudioMinutes('1h29m')).toBe(89);
    expect(parseStudioMinutes('1:29')).toBe(89);
    expect(parseStudioMinutes('2 h')).toBe(120);
    expect(parseStudioMinutes('45 min')).toBe(45);
    expect(parseStudioMinutes('')).toBeNull();
    expect(parseStudioMinutes('soon')).toBeNull();
  });
});

describe('Export dialog stepper', () => {
  it('step 1: the estimates as ranges, each head with its filament, state, grams and use', async () => {
    setup();
    const dlg = screen.getByRole('dialog', { name: 'Export 3MF' });
    expect(within(dlg).getByLabelText('Export steps')).toHaveTextContent(
      'Summary',
    );
    expect(within(dlg).getByText('Summary').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
    const tiles = within(dlg).getByTestId('export-tiles');
    expect(tiles).toHaveTextContent('≈ 2.4–3.6 h');
    expect(tiles).toHaveTextContent('≈ 16.0–24.0 g');
    expect(tiles).toHaveTextContent('600');
    expect(tiles).toHaveTextContent('2,184');
    const heads = within(dlg).getByRole('list', { name: 'Filaments to load' });
    expect(heads.children).toHaveLength(3);
    expect(heads.children[0]).toHaveTextContent('1CyanSnapmaker');
    expect(heads.children[0]).toHaveTextContent('Calibrated');
    expect(heads.children[0]).toHaveTextContent('≈ 12.3 g');
    expect(heads.children[0]).toHaveTextContent('5 colours');
    expect(heads.children[1]).toHaveTextContent('Not calibrated');
    expect(heads.children[1]).toHaveTextContent('2 colours');
    expect(heads.children[2]).toHaveTextContent(
      'Calibrated on another printer',
    );
    expect(heads.children[2]).toHaveTextContent('not used');
    expect(dlg).toHaveTextContent(/Times and weights are estimates/);
  });

  it('walks Summary, Match in Studio, Download and back; the footer keeps one primary action', async () => {
    const { user } = setup();
    expect(
      screen.getByRole('button', { name: /^Next: settings/ }),
    ).toBeEnabled();
    await next(user, /^Next: settings/);
    expect(screen.getByText('Match in Studio').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
    const settings = screen.getByRole('list', { name: 'Print settings' });
    // top and bottom shell layers are one row
    expect(
      within(settings).getByText('Top / bottom shell').parentElement,
    ).toHaveTextContent('5 / 3 layers');
    expect(
      within(settings).getByText('Layer height').parentElement,
    ).toHaveTextContent('0.2 mm');
    expect(settings.children).toHaveLength(4);
    expect(
      screen.getByRole('list', { name: 'Checks in Bambu Studio' }),
    ).toHaveTextContent('Open the file in Bambu Studio.');
    await next(user, /^Back/);
    expect(screen.getByText('Summary').closest('li')).toHaveAttribute(
      'aria-current',
      'step',
    );
    await next(user, /^Next: settings/);
    await next(user, /^Next: download/);
    expect(screen.getByTestId('export-filename')).toHaveTextContent(
      'owl_P3C.3mf',
    );
    expect(
      screen.getByText(/2 filaments · 600 layers · 2\.4 MB/),
    ).toBeInTheDocument();
  });

  it('the estimate check compares what is typed from Studio with ours and says if it is inside our range', async () => {
    const { user } = setup();
    await next(user, /^Next: settings/);
    expect(screen.getByTestId('ours-time')).toHaveTextContent('≈ 2.4–3.6 h');
    await user.type(screen.getByLabelText('Studio print time'), '2h 20m');
    await user.type(screen.getByLabelText('Studio weight in grams'), '30');
    const diff = screen.getByTestId('estimate-diff');
    // ours 180 min against 140: 29% above, outside +-20%; 20 g against 30: 33% below, outside
    expect(diff).toHaveTextContent('29% above Studio (outside our range)');
    expect(diff).toHaveTextContent('33% below Studio (outside our range)');
    await user.clear(screen.getByLabelText('Studio print time'));
    await user.type(screen.getByLabelText('Studio print time'), '175');
    expect(screen.getByTestId('estimate-diff')).toHaveTextContent(
      '3% above Studio (inside our range)',
    );
  });

  it('Download saves the file that was built, shows the note and Done closes', async () => {
    const { user, props } = setup({
      save: vi.fn(async () => ({ note: 'Saved as owl.zip, rename it.' })),
    });
    await next(user, /^Next: settings/);
    await next(user, /^Next: download/);
    await user.click(
      screen.getByRole('button', { name: 'Download owl_P3C.3mf' }),
    );
    await waitFor(() => expect(props.save).toHaveBeenCalledTimes(1));
    expect(props.save).toHaveBeenCalledWith(FILE);
    expect(props.build).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Saved as owl.zip, rename it.',
    );
    await next(user, /^Done/);
    expect(props.onClose).toHaveBeenCalled();
  });

  it('a plain save closes the dialog', async () => {
    const { user, props } = setup({ save: vi.fn(async () => ({})) });
    await next(user, /^Next: settings/);
    await next(user, /^Next: download/);
    await user.click(screen.getByRole('button', { name: /^Download/ }));
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it('a declined save says so and the dialog stays open', async () => {
    const { user } = setup({
      save: vi.fn(async () => {
        throw Object.assign(new Error('x'), { code: 'declined' });
      }),
    });
    await next(user, /^Next: settings/);
    await next(user, /^Next: download/);
    await user.click(screen.getByRole('button', { name: /^Download/ }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Cancelled. Nothing was saved.',
    );
  });

  it('keeps the exporter refusal: it shows on the first step and blocks the next', async () => {
    const { user, props } = setup({
      build: vi.fn(async () => {
        throw new Error(
          'Bambu Studio takes at most 64 mixed filaments, this export needs 65.',
        );
      }),
    });
    expect(await screen.findByTestId('cl-refused')).toHaveTextContent(
      'takes at most 64 mixed filaments',
    );
    expect(
      screen.getByRole('button', { name: /^Next: settings/ }),
    ).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.save).not.toHaveBeenCalled();
  });

  it('a stop warning (nothing to export) blocks the next step; warnings keep their test ids', async () => {
    setup({
      list: {
        ...list,
        warnings: [
          {
            id: 'empty',
            text: 'There are no colours to export.',
            level: 'stop',
          },
          { id: 'trust', text: 'Estimated colours.', level: 'warn' },
        ],
      },
    });
    expect(screen.getByTestId('cl-empty')).toHaveTextContent('no colours');
    expect(screen.getByTestId('cl-trust')).toHaveTextContent(
      'Estimated colours.',
    );
    expect(
      screen.getByRole('button', { name: /^Next: settings/ }),
    ).toBeDisabled();
  });

  it('Escape and the close button leave without saving', async () => {
    const { user, props } = setup();
    await user.keyboard('{Escape}');
    expect(props.onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(props.onClose).toHaveBeenCalledTimes(2);
    expect(props.save).not.toHaveBeenCalled();
  });

  it('without an estimate the tiles show dashes', () => {
    setup({ estimate: null });
    expect(screen.getByTestId('export-tiles')).toHaveTextContent('–');
  });
});
