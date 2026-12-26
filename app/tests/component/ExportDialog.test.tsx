// @vitest-environment jsdom
import {
  render,
  screen,
  waitFor,
  within,
  cleanup,
} from '@testing-library/react';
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

const note = (
  w: Partial<Checklist['warnings'][number]> & { id: string },
): Checklist['warnings'][number] => ({
  text: `${w.id} in full`,
  short: `${w.id} short`,
  mark: 'info',
  about: 'print',
  level: 'info',
  ...w,
});
const keepNotes = [
  note({ id: 'orientation', short: 'Tipping changes colours' }),
  note({ id: 'walls', short: 'Fewer changes colours' }),
];
const list: Checklist = {
  slots: [
    { slot: 1, name: 'Cyan', brand: 'Snapmaker', hex: '#0086d6', usedBy: 5 },
    { slot: 2, name: 'Magenta', hex: '#ec008c', usedBy: 2 },
    { slot: 3, name: 'Yellow', hex: '#f5e92c', usedBy: 0 },
  ],
  unusedNumbers: [],
  mixedCount: 3,
  settings: [
    { label: 'Print profile', value: '0.20mm CMYK' },
    { label: 'Layer height', value: '0.2 mm' },
    { label: 'Top layers', value: '5' },
    { label: 'Bottom layers', value: '3' },
    { label: 'Prime volume', value: 'Saving' },
  ],
  studioSteps: ['Open the file in Bambu Studio.', 'Check the spools.'],
  warnings: keepNotes,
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
    warnings: [],
    onWarning: vi.fn(),
    name: 'owl',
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
const download = () =>
  screen.findByRole('button', { name: 'Download 3MF: owl_P3C.3mf' });
const openSettings = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole('button', { name: 'Studio settings' }));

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

describe('Export page', () => {
  it('one page: the spools by number with rings and grams, what to keep, the facts and the download', async () => {
    setup();
    const dlg = screen.getByRole('dialog', { name: 'Export 3MF' });
    expect(within(dlg).getByRole('heading', { level: 2 })).toHaveTextContent(
      'Export owl',
    );
    const spools = within(dlg).getByRole('list', { name: 'Filaments to load' });
    expect(spools.children).toHaveLength(3);
    expect(spools.children[0]).toHaveTextContent('1CyanSnapmaker12.3 g');
    expect(spools.children[1]).toHaveTextContent('2Magenta8.2 g');
    expect(spools.children[2]).toHaveTextContent('3Yellownot used');
    const rings = [...spools.querySelectorAll('svg.spool')];
    expect(rings.map((r) => r.getAttribute('aria-label'))).toEqual([
      'Cyan, calibrated',
      'Magenta, not calibrated',
      'Yellow, calibrated on another printer',
    ]);
    expect(rings.map((r) => r.classList.contains('dashed'))).toEqual([
      false,
      true,
      false,
    ]);
    const keep = within(dlg).getByRole('list', {
      name: 'Keep in Bambu Studio',
    });
    expect(keep).toHaveTextContent('This side upTipping changes colours');
    expect(keep).toHaveTextContent('3+ wallsFewer changes colours');
    expect(keep).toHaveTextContent('0.2 mm layers');
    const facts = within(dlg).getByTestId('export-facts');
    expect(facts).toHaveTextContent('≈ 3 h');
    expect(facts).toHaveTextContent('≈ 20 g');
    expect(facts).toHaveTextContent('2,184');
    expect(await download()).toBeEnabled();
  });

  it('the facts open to the layers and how rough they are', async () => {
    const { user } = setup();
    await user.click(screen.getByTestId('export-facts'));
    expect(screen.getByRole('dialog')).toHaveTextContent(
      /600 layers\. Against Studio: time up to 16% off, weight up to 22%/,
    );
  });

  it('numbers Studio lists without a filament show as unused places', () => {
    setup({ list: { ...list, unusedNumbers: [4, 5, 6] } });
    const spools = screen.getByRole('list', { name: 'Filaments to load' });
    expect(spools.children).toHaveLength(4);
    expect(spools.children[3]).toHaveTextContent('4–6not used, leave as is');
  });

  it('every note shows its few words and opens to the whole text; far colours show as pairs', async () => {
    const { user } = setup({
      list: {
        ...list,
        warnings: [
          ...keepNotes,
          note({ id: 'trust', about: 'load', level: 'warn', mark: 'estimate' }),
          note({
            id: 'far',
            level: 'warn',
            mark: 'warn',
            pairs: [{ id: 2, model: '#ff0000', print: '#cc3333' }],
          }),
        ],
      },
    });
    for (const id of ['trust', 'far']) {
      expect(screen.getByTestId(`cl-${id}`)).toHaveTextContent(`${id} short`);
      const head = within(screen.getByTestId(`cl-${id}`)).getByRole('button');
      expect(head).toHaveAttribute('aria-expanded', 'false');
      await user.click(head);
      expect(head).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId(`cl-${id}`)).toHaveTextContent(`${id} in full`);
    }
    expect(
      screen.getByRole('img', { name: 'Colour to match #FF0000' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Will print #CC3333' }),
    ).toBeInTheDocument();
  });

  it('Studio settings open and close in place, saying which', async () => {
    const { user } = setup();
    const toggle = screen.getByRole('button', { name: 'Studio settings' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await openSettings(user);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const settings = screen.getByRole('list', { name: 'Print settings' });
    expect(settings.children).toHaveLength(5);
    expect(
      within(settings).getByText('Layer height').parentElement,
    ).toHaveTextContent('0.2 mm');
    expect(
      screen.getByRole('list', { name: 'Checks in Bambu Studio' }),
    ).toHaveTextContent('Open the file in Bambu Studio.');
    expect(screen.getByRole('dialog')).toHaveTextContent('walls in full');
    expect(screen.getByRole('dialog')).toHaveTextContent('orientation in full');
    await openSettings(user);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('list', { name: 'Print settings' })).toBeNull();
  });

  it('the estimate check compares what is typed from Studio with ours and says if it is as expected', async () => {
    const { user } = setup();
    await openSettings(user);
    expect(screen.getByTestId('ours-time')).toHaveTextContent('≈ 3 h');
    await user.type(screen.getByLabelText('Studio print time'), '2h 20m');
    await user.type(screen.getByLabelText('Studio weight in grams'), '30');
    const diff = screen.getByTestId('estimate-diff');
    // ours 180 min against 140: 29% above, outside +-20%; 20 g against 30: 33% below, outside
    expect(diff).toHaveTextContent('29% above Studio (more than usual)');
    expect(diff).toHaveTextContent('33% below Studio (more than usual)');
    await user.clear(screen.getByLabelText('Studio print time'));
    await user.type(screen.getByLabelText('Studio print time'), '175');
    expect(screen.getByTestId('estimate-diff')).toHaveTextContent(
      '3% above Studio (as expected)',
    );
  });

  it('Download waits, saying so, until the file is built', async () => {
    let done: (b: Uint8Array) => void = () => {};
    const { user, props } = setup({
      build: vi.fn(() => new Promise<Uint8Array>((r) => (done = r))),
    });
    const waiting = screen.getByRole('button', { name: 'Preparing the file…' });
    expect(waiting).toBeDisabled();
    await user.click(waiting);
    expect(props.save).not.toHaveBeenCalled();
    done(FILE);
    expect(await download()).toBeEnabled();
  });

  it('closing the dialog while the file is built cancels the build', () => {
    let signal: AbortSignal | undefined;
    setup({
      build: vi.fn((s: AbortSignal) => {
        signal = s;
        return new Promise<Uint8Array>(() => {});
      }),
    });
    expect(signal?.aborted).toBe(false);
    cleanup();
    expect(signal?.aborted).toBe(true);
  });

  it('Download saves the file that was built, then shows how to open it and the note; Done closes', async () => {
    const { user, props } = setup({
      save: vi.fn(async () => ({ note: 'Saved as owl.zip, rename it.' })),
    });
    await user.click(await download());
    await waitFor(() => expect(props.save).toHaveBeenCalledTimes(1));
    expect(props.save).toHaveBeenCalledWith(FILE);
    expect(props.build).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('export-filename')).toHaveTextContent(
      'owl_P3C.3mf',
    );
    expect(screen.getByRole('dialog')).toHaveTextContent(
      'Saved as owl.zip, rename it.',
    );
    const steps = screen.getByRole('list', { name: 'In Bambu Studio' });
    expect(steps.children).toHaveLength(3);
    expect(steps).toHaveTextContent('Open the file');
    expect(steps).toHaveTextContent('Same spools, same order');
    expect(steps).toHaveTextContent('Leave the settings');
    expect(props.onClose).not.toHaveBeenCalled();
    await openSettings(user);
    await openSettings(user);
    await user.click(screen.getByRole('button', { name: 'Done' }));
    expect(props.onClose).toHaveBeenCalled();
  });

  it('a declined save says so and the page stays', async () => {
    const { user } = setup({
      save: vi.fn(async () => {
        throw Object.assign(new Error('x'), { code: 'declined' });
      }),
    });
    await user.click(await download());
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Cancelled. Nothing was saved.',
    );
    expect(await download()).toBeEnabled();
  });

  it('keeps the exporter refusal: it shows on the page and blocks the download', async () => {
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
    expect(await download()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(props.onClose).toHaveBeenCalled();
    expect(props.save).not.toHaveBeenCalled();
  });

  it('a stop note (nothing to export) blocks the download', async () => {
    const { user } = setup({
      list: {
        ...list,
        warnings: [
          note({
            id: 'empty',
            text: 'There are no colours to export.',
            level: 'stop',
            mark: 'stop',
          }),
        ],
      },
    });
    const stop = screen.getByTestId('cl-empty');
    await user.click(within(stop).getByRole('button'));
    expect(stop).toHaveTextContent('no colours');
    expect(await download()).toBeDisabled();
  });

  it('Escape and the close button leave without saving', async () => {
    const { user, props } = setup();
    await user.keyboard('{Escape}');
    expect(props.onClose).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(props.onClose).toHaveBeenCalledTimes(2);
    expect(props.save).not.toHaveBeenCalled();
  });

  it('without an estimate the facts show dashes', () => {
    setup({ estimate: null });
    expect(screen.getByTestId('export-facts')).toHaveTextContent('–');
  });
});
