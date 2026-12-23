// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import JSZip from 'jszip';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { installNodeImageDecoder } from '../../src/lib/textured/nodeImage';
import './setup';
import {
  TEXTURED_FILES,
  blobBytes,
  captureDownloads,
  fixtureFile,
} from './helpers';

// WebGL is not available in jsdom: replace the three.js viewer with a stub.
vi.mock('../../src/components/Viewer', () => ({
  Viewer: (p: {
    mode: string;
    assignments: unknown[];
    transparency?: boolean;
    seeThrough?: Record<number, number[]>;
    onPickRegion?: (extruder: number | null) => void;
    onLayFace?: (normal: [number, number, number]) => void;
  }) => (
    <div
      data-testid="viewer"
      data-mode={p.mode}
      data-transparency={String(!!p.transparency)}
      data-seethrough={p.seeThrough ? JSON.stringify(p.seeThrough) : ''}
      data-assignments={p.assignments.length}
    >
      {/* stands for a click on the model: the real viewer reports the extruder of the picked triangle */}
      <button type="button" onClick={() => p.onPickRegion?.(2)}>
        pick region 2
      </button>
      {/* stands for a click on a face while Lay on face is on (the real viewer passes the face normal) */}
      {p.onLayFace && (
        <button type="button" onClick={() => p.onLayFace?.([1, 0, 0])}>
          click a face
        </button>
      )}
      {/* stands for a click on empty space */}
      <button type="button" onClick={() => p.onPickRegion?.(null)}>
        click empty space
      </button>
    </div>
  ),
}));

const solveSpy = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/palette', async (orig) => {
  const m = await orig<typeof import('../../src/lib/palette')>();
  solveSpy.mockImplementation(m.solve);
  return { ...m, solve: solveSpy };
});

import App from '../../src/App';
import { REOPT_DEBOUNCE_MS } from '../../src/lib/reoptDebounce';
import * as Corr from '../../src/lib/corrections';
import * as Sets from '../../src/lib/sets';
import { KEYS } from '../../src/lib/state/storage';
import { getMappingMode } from '../../src/lib/onestep/solve';

beforeAll(() => installNodeImageDecoder());
let dl: ReturnType<typeof captureDownloads>;
beforeEach(() => {
  dl = captureDownloads();
  window.history.pushState({}, '', '/');
});
afterEach(() => {
  dl.restore();
});

const fileInput = (c: HTMLElement) =>
  c.querySelector(
    'input[type="file"]:not([accept*="json"])',
  ) as HTMLInputElement;

async function loadPainted(user = userEvent.setup()) {
  const r = render(<App />);
  await user.upload(fileInput(r.container), fixtureFile('painted_cube.3mf'));
  await screen.findByRole('heading', { name: 'Palette' });
  return { user, ...r };
}

/** Walks the Export 3MF stepper to its last step (Summary, Match in Studio, Download). */
async function toDownloadStep(user: ReturnType<typeof userEvent.setup>) {
  await user.click(
    await screen.findByRole('button', { name: /^Next: settings/ }),
  );
  await user.click(screen.getByRole('button', { name: /^Next: download/ }));
  // the file is built when the dialog opens; the button stays disabled until it is ready (slow on CI)
  const btn = await screen.findByRole('button', { name: /^Download / });
  await waitFor(() => expect(btn).toBeEnabled(), { timeout: 20000 });
}

/** Some status line says `text` (the uncalibrated-colours note is a status too, so there can be several). */
async function expectStatus(text: string) {
  await waitFor(() =>
    expect(
      screen
        .getAllByRole('status')
        .map((e) => e.textContent)
        .join('\n'),
    ).toContain(text),
  );
}

describe('App shell', () => {
  it('the empty state of a returning visitor names the printer and filament set in one line; Change… opens the filament panel', async () => {
    localStorage.setItem(
      KEYS.setup,
      JSON.stringify({ printers: [], sets: [] }),
    );
    const user = userEvent.setup();
    render(<App />);
    expect(screen.getByTestId('set-line')).toHaveTextContent(
      /^P3C · Starter set · colours are estimates, and you can print with them Calibrate Change…$/,
    );
    expect(document.querySelector('.ui-empty .chips')).toBeNull();
    expect(
      screen.queryByRole('region', { name: /First time here/ }),
    ).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Change…' }));
    expect(
      screen.getByRole('dialog', { name: 'Printer and filaments' }),
    ).toBeInTheDocument();
  });

  it('renders the empty state with a drop zone and example button', () => {
    render(<App />);
    expect(
      screen.getByRole('heading', { name: 'P3C Recolor' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/Drop a model to start/)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open model…' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try the example' }),
    ).toBeInTheDocument();
    // without a model there is no palette and no inspector: the drop zone has the whole stage
    expect(screen.queryByRole('complementary', { name: 'Palette' })).toBeNull();
    expect(
      screen.queryByRole('complementary', { name: 'Inspector' }),
    ).toBeNull();
    expect(screen.queryByTestId('viewer')).toBeNull();
  });

  it('?stub loads the built-in stub model', async () => {
    window.history.pushState({}, '', '/?stub');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: 'Palette' }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('viewer')).toBeInTheDocument();
  });

  it('shows an error for unsupported files and for a corrupt 3mf', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { container } = render(<App />);
    await user.upload(fileInput(container), new File(['x'], 'model.stl'));
    expect(
      await screen.findByText(/Unsupported file type/),
    ).toBeInTheDocument();
    await user.upload(fileInput(container), new File(['not a zip'], 'bad.3mf'));
    expect(await screen.findByText(/Could not load model/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Palette' })).toBeNull();
  });

  it('asks for the model file when only sidecars are dropped', async () => {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.upload(
      fileInput(container),
      fixtureFile('textured_cube_obj/tex.png'),
    );
    expect(await screen.findByText(/Drop the model file/)).toBeInTheDocument();
  });

  it('"Load example" reports a missing bundled example instead of crashing', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('<html></html>', {
            headers: { 'content-type': 'text/html' },
          }),
      ),
    );
    render(<App />);
    await user.click(screen.getByRole('button', { name: 'Try the example' }));
    expect(
      await screen.findByText(/No bundled example found/),
    ).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});

describe('painted 3mf', () => {
  it('lists the 3 paint colours with recipes, area shares and a viewer', async () => {
    const { container } = await loadPainted();
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-mode',
      'predicted',
    );
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
    expect(screen.getByText('3 colours')).toBeInTheDocument();
    expect(
      [...container.querySelectorAll('.palette .rowname .name')].map(
        (n) => n.textContent,
      ),
    ).toEqual(['Colour 1', 'Colour 2', 'Colour 3']);
    // every row shows a five-bar match meter (the words and the ΔE00 number are its label and tooltip)
    const levels = [...container.querySelectorAll('.palette .meter .bars')]
      .map((b) => b.getAttribute('aria-label') ?? '')
      .filter((t) =>
        /^(Very close|Noticeable difference|Different|Close|Exact), level [1-5] of 5$/.test(
          t,
        ),
      );
    expect(levels).toHaveLength(3);
    // with nothing selected the inspector is the print summary
    expect(screen.getByTestId('print-summary')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/% match/);
    expect(
      screen.getByRole('button', { name: 'Export 3MF' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Textured model' }),
    ).toBeNull();
  });

  it('view toggle switches the viewer mode', async () => {
    const { user } = await loadPainted();
    await user.click(screen.getByRole('button', { name: /^Painted$/ }));
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-mode',
      'painted',
    );
    await user.click(screen.getByRole('button', { name: /^Predicted print$/ }));
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-mode',
      'predicted',
    );
  });

  it('has no black-in-colours switch or slider, and hides the table version unless ?debug', async () => {
    await loadPainted();
    expect(
      screen.queryByRole('checkbox', { name: /Allow black in coloured mixes/ }),
    ).toBeNull();
    expect(screen.queryByText(/Max black in colours/)).toBeNull();
    expect(screen.queryByText(/Colour table v?\d/)).toBeNull();
  });

  it('shows Export in the toolbar and the estimate chip in the status bar', async () => {
    await loadPainted();
    expect(screen.getByRole('group', { name: 'Toolbar' })).toContainElement(
      screen.getByRole('button', { name: 'Export 3MF' }),
    );
    expect(screen.getByRole('contentinfo')).toContainElement(
      screen.getByTestId('trust-chip'),
    );
  });

  it('the menu bar drives the app: View switches the mode, Help opens Credits, File exports', async () => {
    const { user } = await loadPainted();
    await user.click(screen.getByRole('menuitem', { name: 'View' }));
    await user.click(
      screen.getByRole('menuitemradio', { name: 'Show painted colours' }),
    );
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-mode',
      'painted',
    );
    expect(screen.getByRole('button', { name: /^Painted$/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(screen.getByRole('menuitem', { name: 'View' }));
    await user.click(
      screen.getByRole('menuitemcheckbox', { name: 'See-through parts' }),
    );
    expect(
      screen.getByRole('button', { name: 'Show transparency' }),
    ).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('menuitem', { name: 'Help' }));
    await user.click(screen.getByRole('menuitem', { name: 'Credits' }));
    expect(screen.getByRole('dialog', { name: 'Credits' })).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'File' }));
    await user.click(screen.getByRole('menuitem', { name: 'Export 3MF…' }));
    expect(
      await screen.findByRole('dialog', { name: 'Export 3MF' }),
    ).toBeInTheDocument();
  });

  it('the status bar has one trust chip with the calibration count inside it, and no assumption note', async () => {
    const { user } = await loadPainted();
    const bar = screen.getByRole('contentinfo');
    // one chip: the "N of M filaments calibrated" count is not a second chip beside it
    expect(within(bar).queryByTestId('cal-count')).toBeNull();
    expect(within(bar).getByTestId('trust-chip')).toBeInTheDocument();
    expect(
      within(bar).getByTestId('trust-chip').querySelector('.caldots'),
    ).not.toBeNull();
    // the walls assumption is no longer a footer chip: it is an export checklist note (exportChecklist tests)
    expect(within(bar).queryByRole('note')).toBeNull();
    expect(bar).not.toHaveTextContent('Assumes 3+ walls');
    await user.click(
      within(bar).getByRole('button', { name: /estimate only/i }),
    );
    expect(
      within(bar).getByRole('dialog', { name: 'About the preview' }),
    ).toContainElement(within(bar).getByTestId('cal-count'));
  });

  it('print corrections live in the File and Edit menus: Import reads a file, Export saves it, Reset clears', async () => {
    const { user, container } = await loadPainted();
    const pick = async (menu: string, item: RegExp) => {
      await user.click(screen.getByRole('menuitem', { name: menu }));
      return screen.getByRole('menuitem', { name: item });
    };
    try {
      Corr.clearAll();
      // nothing recorded: nothing to export or reset
      expect(await pick('File', /Export print corrections/)).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await user.keyboard('{Escape}');
      expect(await pick('Edit', /Reset print corrections/)).toHaveAttribute(
        'aria-disabled',
        'true',
      );
      await user.keyboard('{Escape}');
      // import: a file made from one recorded correction
      Corr.setObservedHex(
        Corr.recipeKey({ slots: [1, 5], ratios: [0.5, 0.5] }),
        '#808080',
      );
      const text = Corr.exportJSON();
      Corr.clearAll();
      await user.upload(
        container.querySelector<HTMLInputElement>(
          'input[type="file"][accept*="json"]',
        )!,
        new File([text], 'c.json', { type: 'application/json' }),
      );
      await expectStatus('Imported 1 corrections.');
      expect(Corr.count()).toBe(1);
      // export
      await user.click(await pick('File', /Export print corrections/));
      await waitFor(() => expect(dl.saved).toHaveLength(1));
      expect(dl.saved[0].filename).toBe('painted_cube_corrections.json');
      // reset
      await user.click(await pick('Edit', /Reset 1 print correction/));
      expect(Corr.count()).toBe(0);
      await expectStatus('All print corrections reset.');
    } finally {
      Corr.clearAll();
    }
  });

  it('the status bar shows the layer height and walls of the printer profile', async () => {
    await loadPainted();
    expect(screen.getByTestId('print-facts')).toHaveTextContent(
      '0.20 mm · 3 walls',
    );
  });

  it('?debug shows no black switch either: black is an ordinary filament', async () => {
    window.history.pushState({}, '', '/?debug');
    await loadPainted();
    expect(
      screen.queryByRole('checkbox', { name: /Allow black in coloured mixes/ }),
    ).toBeNull();
    expect(screen.queryByText(/Max black in colours/)).toBeNull();
  });

  it('the palette size control sits in the palette settings popover, closed until the gear is pressed', async () => {
    const { user, container } = await loadPainted();
    expect(container.querySelector('details.advanced')).toBeNull();
    expect(screen.queryByRole('slider', { name: 'Palette size' })).toBeNull();
    const gear = screen.getByRole('button', { name: 'Palette settings' });
    expect(gear).toHaveAttribute('aria-expanded', 'false');
    await user.click(gear);
    expect(gear).toHaveAttribute('aria-expanded', 'true');
    const pop = screen.getByRole('dialog', { name: 'Palette settings' });
    expect(
      within(pop).getByRole('slider', { name: 'Palette size' }),
    ).toBeInTheDocument();
    // the merge threshold and the cap are gone
    expect(within(pop).queryByLabelText(/Merge colours closer/)).toBeNull();
    expect(within(pop).queryByLabelText(/Max mixed filaments/)).toBeNull();
    expect(within(pop).getByTestId('error-curve')).toBeInTheDocument();
    expect(screen.queryByText('Merge and limit')).toBeNull();
    // Escape closes it and returns the focus to the gear
    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: 'Palette settings' }),
    ).toBeNull();
    expect(gear).toHaveFocus();
  });

  it('the error curve states ΔE00 against the original colours: its number is the total shown below it', async () => {
    const { user } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Palette settings' }));
    const pop = screen.getByRole('dialog', { name: 'Palette settings' });
    const curveNow = parseFloat(
      within(pop).getByTestId('error-curve').querySelector('figcaption b')!
        .textContent!,
    );
    const total = parseFloat(pop.querySelector('.note.cost b')!.textContent!);
    expect(Math.abs(curveNow - total)).toBeLessThan(0.06);
    expect(within(pop).getByTestId('error-curve')).toHaveTextContent(
      /against your colours/,
    );
    // the marked point follows a smaller palette size too
    fireEvent.change(
      within(pop).getByRole('slider', { name: 'Palette size' }),
      {
        target: { value: '1' },
      },
    );
    const c2 = parseFloat(
      within(pop).getByTestId('error-curve').querySelector('figcaption b')!
        .textContent!,
    );
    const t2 = parseFloat(pop.querySelector('.note.cost b')!.textContent!);
    expect(Math.abs(c2 - t2)).toBeLessThan(0.06);
  });

  it('the old Optimizer and Print check sections and the Model order select are gone', async () => {
    const { container } = await loadPainted();
    expect(screen.queryByText('Optimizer')).toBeNull();
    expect(screen.queryByText('Print check')).toBeNull();
    expect(screen.queryByLabelText('Order of the layers')).toBeNull();
    expect(container.querySelector('.layerbar')).toBeNull();
  });

  it('palette settings: the palette size slider limits the mixed colours, and its top end is "no limit"', async () => {
    const { user } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Palette settings' }));
    const size = screen.getByRole('slider', { name: 'Palette size' });
    expect(screen.getByText('no limit')).toBeInTheDocument();
    fireEvent.change(size, { target: { value: '0' } });
    expect(
      screen.getByText('0 mixed colours', { selector: 'b' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/0 mixed filaments/)).toBeInTheDocument();
    // a size in use is marked on the gear
    expect(
      screen
        .getByRole('button', { name: 'Palette settings' })
        .querySelector('.popbadge'),
    ).not.toBeNull();
    fireEvent.change(size, {
      target: { value: (size as HTMLInputElement).max },
    });
    expect(screen.getByText('no limit')).toBeInTheDocument();
  });

  it('the switch slider re-solves once after the drag stops; locked rows stay', async () => {
    const { user, container } = await loadPainted();
    const rows = () =>
      [...container.querySelectorAll('.palette .row')].map(
        (r) => r.textContent,
      );
    await user.click(
      screen.getAllByRole('button', { name: 'Keep this mix' })[0],
    );
    const lockedBefore = rows()[0];
    solveSpy.mockClear();
    const slider = screen.getByRole('slider', {
      name: /Simpler mixes or closer colour/,
    });
    // a drag: several changes in quick succession (the "Simpler mixes" end is 0)
    for (const v of ['1.5', '1', '0.5', '0']) {
      fireEvent.change(slider, { target: { value: v } });
    }
    expect(solveSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(solveSpy).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    const [state, , , opts] = solveSpy.mock.calls[0] as unknown as [
      { lambda?: number },
      unknown,
      unknown,
      { force: boolean },
    ];
    expect(state.lambda).toBe(2);
    expect(opts.force).toBe(true);
    expect(rows()[0]).toBe(lockedBefore);
    await new Promise((r) => setTimeout(r, 600));
    expect(solveSpy).toHaveBeenCalledTimes(1);
  });

  it('Match colours: Closest colour re-solves once, is one undo step, and undo and redo need no solve', async () => {
    const { user } = await loadPainted();
    const keep = screen.getByRole('radio', { name: 'Keep hue' });
    const closest = screen.getByRole('radio', { name: 'Closest colour' });
    expect(keep).toBeChecked();
    expect(getMappingMode()).toBe('baseline');
    // let the debounced re-solve that follows opening a model fire first
    await new Promise((r) => setTimeout(r, REOPT_DEBOUNCE_MS + 200));
    solveSpy.mockClear();
    await user.click(closest);
    expect(solveSpy).toHaveBeenCalledTimes(1);
    expect(getMappingMode()).toBe('none');
    expect(closest).toBeChecked();
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveAttribute(
      'data-tip',
      'Undo Match colours: Closest colour (Ctrl+Z)',
    );
    solveSpy.mockClear();
    await user.click(undo);
    expect(keep).toBeChecked();
    expect(getMappingMode()).toBe('baseline');
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(closest).toBeChecked();
    expect(getMappingMode()).toBe('none');
    expect(solveSpy).not.toHaveBeenCalled();
    await user.click(keep);
    expect(getMappingMode()).toBe('baseline');
  });

  it('a by-eye correction re-solves without pressing Re-optimise', async () => {
    const { user, container } = await loadPainted();
    await user.click(container.querySelector('.rowhead')!);
    await user.click(
      screen.getByRole('button', {
        name: /^After printing/,
      }),
    );
    // The re-solve is debounced by REOPT_DEBOUNCE_MS. A real-time wait made this test depend on the machine:
    // under load the two clicks were more than 300 ms apart, the timer fired between them and two solves ran.
    // Fake only the timers from here, click synchronously and move the clock by hand (docs/testing.md:
    // timing is never an assertion).
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      solveSpy.mockClear();
      const lighter = screen.getByRole('button', { name: 'Lighter' });
      fireEvent.click(lighter);
      act(() => void vi.advanceTimersByTime(REOPT_DEBOUNCE_MS - 100));
      fireEvent.click(lighter);
      // 200 ms after the first click and 100 ms after the second: nothing yet, and the second click
      // restarted the timer
      act(() => void vi.advanceTimersByTime(REOPT_DEBOUNCE_MS - 1));
      expect(solveSpy).not.toHaveBeenCalled();
      act(() => void vi.advanceTimersByTime(1));
      expect(solveSpy).toHaveBeenCalledTimes(1);
      expect(solveSpy.mock.calls[0][3]).toMatchObject({ force: true });
      // and only once
      act(() => void vi.advanceTimersByTime(REOPT_DEBOUNCE_MS * 3));
      expect(solveSpy).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
      Corr.clearAll();
    }
  });

  it('the re-solve after a print correction is one labelled step, and Undo takes it back without solving', async () => {
    const { user, container } = await loadPainted();
    const mixes = () =>
      [...container.querySelectorAll('.palette .mixbar')].map((m) =>
        m.getAttribute('aria-label'),
      );
    const before = mixes();
    await user.click(container.querySelector('.rowhead')!);
    await user.click(screen.getByRole('button', { name: /^After printing/ }));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      for (let i = 0; i < 8; i++)
        fireEvent.click(screen.getByRole('button', { name: 'Lighter' }));
      act(() => void vi.advanceTimersByTime(REOPT_DEBOUNCE_MS * 2));
    } finally {
      vi.useRealTimers();
    }
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveAttribute(
      'data-tip',
      'Undo Update colours for the print corrections (Ctrl+Z)',
    );
    solveSpy.mockClear();
    fireEvent.click(undo);
    expect(solveSpy).not.toHaveBeenCalled();
    expect(mixes()).toEqual(before);
    Corr.clearAll();
  });

  it('Re-optimise all keeps the palette; Clear model returns to the drop zone', async () => {
    const { user, container } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Palette settings' }));
    await user.click(screen.getByRole('button', { name: 'Re-optimise all' }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Clear model' }));
    expect(screen.getByText(/Drop a model to start/)).toBeInTheDocument();
    expect(screen.queryByTestId('viewer')).toBeNull();
  });

  it('merge needs two ticked rows', async () => {
    const { user, container } = await loadPainted();
    const merge = screen.getByRole('button', { name: 'Merge selected' });
    expect(merge).toBeDisabled();
    const boxes =
      container.querySelectorAll<HTMLInputElement>('.palette input.sel');
    await user.click(boxes[0]);
    expect(merge).toBeDisabled();
    await user.click(boxes[1]);
    expect(merge).toBeEnabled();
    await user.click(merge);
    expect(container.querySelectorAll('.palette .row')).toHaveLength(2);
    expect(
      screen.getByRole('button', { name: 'Merge selected' }),
    ).toBeDisabled();
    // unmerge via the merged row
    await user.click(container.querySelector('.palette .rowhead')!);
    await user.click(screen.getByRole('button', { name: /Unmerge/ }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
  });

  it('has no separate palette strip button; the swatch flow is the project print', async () => {
    const { user } = await loadPainted();
    expect(
      screen.queryByRole('button', { name: 'Print palette strip' }),
    ).toBeNull();
    // the swatch actions live in the Calibrate menu, with the explanation as their tooltip
    await user.click(screen.getByRole('menuitem', { name: 'Calibrate' }));
    const print = screen.getByRole('menuitem', {
      name: /Print a swatch of this model/,
    });
    expect(print).toHaveAttribute(
      'title',
      expect.stringMatching(/upright card/),
    );
    expect(
      screen.getByRole('menuitem', { name: /Photograph a printed swatch/ }),
    ).toBeEnabled();
    await user.click(print);
    await waitFor(() => expect(dl.saved).toHaveLength(2));
    expect(dl.saved.map((d) => d.filename)).toEqual([
      'painted_cube_swatch.3mf',
      'painted_cube_swatch_legend.md',
    ]);
    await expectStatus('Saved painted_cube_swatch.3mf');
  });

  it('exports a valid P3C 3mf download', async () => {
    const { user } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Export 3MF' }));
    // Export first opens the checklist; the download is its button
    expect(dl.saved).toHaveLength(0);
    await toDownloadStep(user);
    await user.click(
      await screen.findByRole('button', {
        name: 'Download painted_cube_P3C.3mf',
      }),
    );
    await waitFor(() => expect(dl.saved).toHaveLength(1));
    expect(dl.saved[0].filename).toBe('painted_cube_P3C.3mf');
    const zip = await JSZip.loadAsync(await blobBytes(dl.saved[0].blob));
    expect(zip.file('3D/3dmodel.model')).toBeTruthy();
    const cfg = JSON.parse(
      await zip.file('Metadata/project_settings.config')!.async('string'),
    );
    expect(cfg.filament_colour.length).toBeGreaterThanOrEqual(5);
  });

  it('Export opens the checklist with the slots and settings; Cancel exports nothing', async () => {
    const { user } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Export 3MF' }));
    const dlg = await screen.findByRole('dialog', {
      name: 'Export 3MF',
    });
    expect(
      within(dlg).getByRole('list', { name: 'Filaments to load' }).children,
    ).toHaveLength(5);
    // the step after it holds the settings to keep in Studio
    await user.click(
      within(dlg).getByRole('button', { name: /^Next: settings/ }),
    );
    expect(within(dlg).getByText('Layer height')).toBeInTheDocument();
    expect(within(dlg).getByText('0.2 mm')).toBeInTheDocument();
    await user.click(within(dlg).getByRole('button', { name: 'Back' }));
    await user.click(within(dlg).getAllByRole('button', { name: 'Cancel' })[0]);
    expect(screen.queryByRole('dialog', { name: 'Export 3MF' })).toBeNull();
    expect(dl.saved).toHaveLength(0);
  });

  it('three ticked layers merge into one', async () => {
    const { user, container } = await loadPainted();
    const boxes =
      container.querySelectorAll<HTMLInputElement>('.palette input.sel');
    for (const b of boxes) await user.click(b);
    await user.click(screen.getByRole('button', { name: 'Merge selected' }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(1);
  });

  it('loading a second model replaces the first', async () => {
    const { user, container } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Clear model' }));
    await user.upload(fileInput(container), fixtureFile('unpainted_cube.3mf'));
    // the second model's name replaces the first (Export 3MF exists without a model too, so it cannot prove the load)
    expect(await screen.findByText('unpainted_cube')).toBeInTheDocument();
    await waitFor(() =>
      expect(container.querySelectorAll('.palette .row')).toHaveLength(1),
    );
    expect(screen.getByRole('button', { name: 'Export 3MF' })).toBeEnabled();
  });
});

describe('selection, lock and undo', () => {
  const rowAt = (c: HTMLElement, i: number) =>
    c.querySelectorAll('.palette .row')[i];
  const lockOf = (c: HTMLElement, i: number) =>
    rowAt(c, i).querySelector('.lockbtn') as HTMLElement;
  const recipeOf = (c: HTMLElement, i: number) =>
    rowAt(c, i).querySelector('.mixbar')!.getAttribute('aria-label');
  /** pick the option of the open inspector that differs from the current mix */
  async function pickOther(user: ReturnType<typeof userEvent.setup>) {
    const list = screen.getByRole('list', { name: 'Mix options' });
    const other = within(list)
      .getAllByRole('listitem')
      .find((li) => !li.classList.contains('sel'))!;
    await user.click(within(other as HTMLElement).getByRole('button'));
  }

  // Maia asked for the "Really clear?" confirmation to go: Clear is immediate because it is undoable.
  it('Clear model is immediate and undoable: Undo brings back the model, its palette and its selection', async () => {
    const { user, container } = await loadPainted();
    await user.click(container.querySelector('.rowhead')!);
    await pickOther(user);
    const boxes =
      container.querySelectorAll<HTMLInputElement>('.palette input.sel');
    await user.click(boxes[1]);
    expect(boxes[1].checked).toBe(true);
    const mixes = [0, 1, 2].map((i) => recipeOf(container, i));
    await user.click(screen.getByRole('button', { name: 'Clear model' }));
    expect(screen.queryByRole('button', { name: 'Really clear?' })).toBeNull();
    expect(screen.getByText(/Drop a model to start/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Clear model (Ctrl+Z)',
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
    expect([0, 1, 2].map((i) => recipeOf(container, i))).toEqual(mixes);
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
    expect(
      container.querySelectorAll<HTMLInputElement>('.palette input.sel')[1]
        .checked,
    ).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(screen.getByText(/Drop a model to start/)).toBeInTheDocument();
  });

  it('lay on face is one undo step: Undo restores the previous orientation, Redo the new one', async () => {
    const { user } = await loadPainted();
    const reset = () =>
      screen.getByRole('button', { name: 'Reset orientation' });
    expect(reset()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Lay on face' }));
    await user.click(screen.getByRole('button', { name: 'click a face' }));
    expect(reset()).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Lay on face (Ctrl+Z)',
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(reset()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(reset()).toBeEnabled();
    await user.click(reset());
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Reset orientation (Ctrl+Z)',
    );
    await user.keyboard('{Control>}z{/Control}');
    expect(reset()).toBeEnabled();
  });

  it('Undo of Open model returns to the empty start and Redo opens it again', async () => {
    const { user, container } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText(/Drop a model to start/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
  });

  it('a click on the model selects its colour: the row is accented and the inspector shows it', async () => {
    const { user, container } = await loadPainted();
    expect(screen.queryByRole('heading', { name: 'Colour 2' })).toBeNull();
    expect(screen.getByTestId('print-summary')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'pick region 2' }));
    expect(container.querySelector('.row.active')).toHaveAttribute(
      'data-layer',
      '2',
    );
    expect(
      screen.getByRole('heading', { name: 'Colour 2' }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('print-summary')).toBeNull();
    // closing returns to the summary
    await user.click(screen.getByRole('button', { name: 'Close inspector' }));
    expect(screen.getByTestId('print-summary')).toBeInTheDocument();
    expect(container.querySelector('.row.active')).toBeNull();
  });

  it('a click on empty space and Escape both clear the selected colour', async () => {
    const { user, container } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'pick region 2' }));
    expect(container.querySelector('.row.active')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'click empty space' }));
    expect(container.querySelector('.row.active')).toBeNull();
    expect(screen.getByTestId('print-summary')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'pick region 2' }));
    expect(container.querySelector('.row.active')).not.toBeNull();
    await user.keyboard('{Escape}');
    expect(container.querySelector('.row.active')).toBeNull();
  });

  it('a hand-set mix locks the row; the lock gives the automatic mix back; undo restores the hand-set mix', async () => {
    const { user, container } = await loadPainted();
    await user.click(container.querySelector('.rowhead')!);
    const automatic = recipeOf(container, 0);
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'false');
    await pickOther(user);
    const hand = recipeOf(container, 0);
    expect(hand).not.toBe(automatic);
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
    expect(container.querySelector('.row.locked .lockbadge')).not.toBeNull();
    expect(
      screen.getByText('Mix kept. Click the lock for automatic.'),
    ).toBeInTheDocument();
    // one click on the lock: automatic again, unlocked
    await user.click(lockOf(container, 0));
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'false');
    expect(recipeOf(container, 0)).toBe(automatic);
    expect(
      screen.queryByText('Mix kept. Click the lock for automatic.'),
    ).toBeNull();
    // undo brings the hand-set mix and its lock back; redo takes it away again
    await user.keyboard('{Control>}z{/Control}');
    expect(recipeOf(container, 0)).toBe(hand);
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
    await user.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(recipeOf(container, 0)).toBe(automatic);
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'false');
  });

  it('Undo and Redo are in the toolbar and the Edit menu, disabled until there is something to do', async () => {
    const { user, container } = await loadPainted();
    // opening the model is the first step; nothing to redo
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Open model (Ctrl+Z)',
    );
    expect(screen.getByRole('button', { name: 'Redo' })).toBeDisabled();
    await user.click(container.querySelector('.rowhead')!);
    await pickOther(user);
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(screen.getByRole('menuitem', { name: /^Undo/ })).not.toHaveAttribute(
      'aria-disabled',
    );
    expect(screen.getByRole('menuitem', { name: /^Redo/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await user.click(screen.getByRole('menuitem', { name: /^Undo/ }));
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Open model (Ctrl+Z)',
    );
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
  });

  it('Undo and Redo also cover hiding a row and the switch slider', async () => {
    const { user, container } = await loadPainted();
    const slider = screen.getByRole('slider', { name: /closer colour/i });
    const before = (slider as HTMLInputElement).value;
    fireEvent.change(slider, { target: { value: '1' } });
    expect((slider as HTMLInputElement).value).toBe('1');
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(
      (
        screen.getByRole('slider', {
          name: /closer colour/i,
        }) as HTMLInputElement
      ).value,
    ).toBe(before);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Open model (Ctrl+Z)',
    );
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(
      (
        screen.getByRole('slider', {
          name: /closer colour/i,
        }) as HTMLInputElement
      ).value,
    ).toBe('1');
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    // hide a row, undo shows it again
    const hide = container.querySelector<HTMLElement>(
      'button[aria-label="Hide colour"]',
    )!;
    await user.click(hide);
    expect(
      container.querySelectorAll('button[aria-label="Show colour"]'),
    ).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(
      container.querySelectorAll('button[aria-label="Show colour"]'),
    ).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    expect(
      container.querySelectorAll('button[aria-label="Show colour"]'),
    ).toHaveLength(1);
  });

  it('Ctrl+Z inside the hex field is left to the field, not the palette', async () => {
    const { user, container } = await loadPainted();
    await user.click(container.querySelector('.rowhead')!);
    await pickOther(user);
    const hex = screen.getByLabelText('Target colour hex');
    hex.focus();
    await user.keyboard('{Control>}z{/Control}');
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
  });

  it('the menu and the toolbar name the step to undo and redo', async () => {
    const { user, container } = await loadPainted();
    await user.click(container.querySelector('.rowhead')!);
    await pickOther(user);
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(
      screen.getByRole('menuitem', { name: /^Undo Custom mix/ }),
    ).not.toHaveAttribute('aria-disabled');
    expect(screen.getByRole('menuitem', { name: /^Redo/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Custom mix (Ctrl+Z)',
    );
    await user.click(
      screen.getByRole('menuitem', { name: /^Undo Custom mix/ }),
    );
    await user.click(screen.getByRole('menuitem', { name: 'Edit' }));
    expect(
      screen.getByRole('menuitem', { name: /^Redo Custom mix/ }),
    ).not.toHaveAttribute('aria-disabled');
  });

  it('a slider drag is one undo step', async () => {
    await loadPainted();
    const slider = screen.getByRole('slider', {
      name: /Simpler mixes or closer colour/,
    }) as HTMLInputElement;
    const before = slider.value;
    fireEvent.pointerDown(slider);
    for (const v of ['1.5', '1', '0.5', '0'])
      fireEvent.change(slider, { target: { value: v } });
    fireEvent.pointerUp(slider);
    const undo = screen.getByRole('button', { name: 'Undo' });
    expect(undo).toHaveAttribute('data-tip', 'Undo Simpler mixes (Ctrl+Z)');
    fireEvent.click(undo);
    expect(
      (
        screen.getByRole('slider', {
          name: /Simpler mixes or closer colour/,
        }) as HTMLInputElement
      ).value,
    ).toBe(before);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Open model (Ctrl+Z)',
    );
  });

  it('Ctrl+Z does not reach the palette while a dialog is open or when another handler took the key', async () => {
    const { user, container } = await loadPainted();
    await user.click(container.querySelector('.rowhead')!);
    await pickOther(user);
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    await user.keyboard('{Control>}z{/Control}');
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
    dialog.remove();
    const owner = document.createElement('button');
    owner.addEventListener('keydown', (e) => e.preventDefault());
    document.body.append(owner);
    owner.focus();
    await user.keyboard('{Control>}z{/Control}');
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
    owner.remove();
    document.body.focus();
    await user.keyboard('{Control>}z{/Control}');
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'false');
  });

  it('loading another model is one undo step: Undo brings the first one back with its colours', async () => {
    const { user, container } = await loadPainted();
    await user.click(container.querySelector('.rowhead')!);
    await pickOther(user);
    const mixes = [0, 1, 2].map((i) => recipeOf(container, i));
    await user.upload(fileInput(container), fixtureFile('unpainted_cube.3mf'));
    await waitFor(() =>
      expect(container.querySelectorAll('.palette .row')).toHaveLength(1),
    );
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Open model (Ctrl+Z)',
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
    expect([0, 1, 2].map((i) => recipeOf(container, i))).toEqual(mixes);
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
    // and once more: the empty start
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByText(/Drop a model to start/)).toBeInTheDocument();
  });

  it('a load still running when Undo is pressed is dropped: no "Open model" step lands afterwards', async () => {
    const { container } = await loadPainted();
    fireEvent.click(lockOf(container, 0));
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(fileInput(container), {
      target: { files: [fixtureFile('unpainted_cube.3mf')] },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(lockOf(container, 0)).toHaveAttribute('aria-pressed', 'false');
    await new Promise((r) => setTimeout(r, 1500));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Open model (Ctrl+Z)',
    );
    // the lock is still there to redo: the dropped load did not clear the redo steps
    expect(screen.getByRole('button', { name: 'Redo' })).toBeEnabled();
    expect(screen.queryByText('Loading…')).toBeNull();
  });

  afterEach(async () => {
    await Sets.resetSetupForTests();
  });

  const cmy = {
    id: 'cmy-undo',
    name: 'CMY',
    filaments: [
      ['Cyan', '#0086D6'],
      ['Magenta', '#EC008C'],
      ['Yellow', '#F4EE2A'],
    ].map(([name, h], i) => ({ slot: i + 1, name, hex: h, td: 3 })),
  };
  const settled = () =>
    waitFor(() => expect(Sets.isApplyingSetup()).toBe(false));

  it('a filament set that cannot draw the palette changes it in one labelled step that keeps the edits', async () => {
    const { user, container } = await loadPainted();
    // a colour the user chose and two rows the user merged
    await user.click(container.querySelector('.rowhead')!);
    const hex = screen.getByLabelText('Target colour hex');
    await user.clear(hex);
    await user.type(hex, '#336699{Enter}');
    const boxes =
      container.querySelectorAll<HTMLInputElement>('.palette input.sel');
    await user.click(boxes[1]);
    await user.click(boxes[2]);
    await user.click(screen.getByRole('button', { name: 'Merge selected' }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(2);
    const stepsBefore = screen
      .getByRole('button', { name: 'Undo' })
      .getAttribute('data-tip');
    const mixes = () =>
      [...container.querySelectorAll('.palette .mixbar')].map((m) =>
        m.getAttribute('aria-label'),
      );
    const mixesBefore = mixes();
    // the built-in P3C table uses black and white slots that a three-filament set does not have
    await act(() => Sets.saveSet(cmy));
    await act(() => Sets.selectSet('cmy-undo'));
    // the set change and the colours it made stale are one step, named after the change
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
        'data-tip',
        'Undo Edit filament set (Ctrl+Z)',
      ),
    );
    await settled();
    const mixesAfter = mixes();
    expect(mixesAfter).not.toEqual(mixesBefore);
    // what the user decided is still there
    expect(container.querySelectorAll('.palette .row')).toHaveLength(2);
    expect(screen.getByLabelText('Target colour hex')).toHaveValue('#336699');
    // Undo brings back the set AND the palette in one step, and never solves
    solveSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await settled();
    expect(Sets.activeSet().builtin).toBe(true);
    expect(Sets.activeSet().filaments).toHaveLength(5);
    expect(mixes()).toEqual(mixesBefore);
    expect(screen.getByRole('button', { name: 'Redo' })).toHaveAttribute(
      'data-tip',
      'Redo Edit filament set (Shift+Ctrl+Z)',
    );
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      stepsBefore,
    );
    expect(solveSpy).not.toHaveBeenCalled();
    // Redo puts the three-filament set and its colours back, also without solving
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    await settled();
    expect(Sets.activeSet().id).toBe('cmy-undo');
    expect(mixes()).toEqual(mixesAfter);
    expect(solveSpy).not.toHaveBeenCalled();
  });

  it('choosing a filament set is a step of its own: Undo restores the earlier set', async () => {
    const { user } = await loadPainted();
    await act(() => Sets.saveSet(cmy, false));
    await settled();
    const first = Sets.activeSet().id;
    await act(() => Sets.selectSet('cmy-undo'));
    await settled();
    expect(Sets.activeSet().id).toBe('cmy-undo');
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
        'data-tip',
        'Undo Change filament set (Ctrl+Z)',
      ),
    );
    solveSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await settled();
    expect(Sets.activeSet().id).toBe(first);
    expect(solveSpy).not.toHaveBeenCalled();
  });

  it('choosing a printer is a step: Undo restores the earlier printer', async () => {
    const { user } = await loadPainted();
    const first = Sets.activePrinter().id;
    await act(() => Sets.selectModel('bambu-x1-carbon'));
    await settled();
    expect(Sets.activePrinter().id).not.toBe(first);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Change printer (Ctrl+Z)',
    );
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await settled();
    expect(Sets.activePrinter().id).toBe(first);
    await user.click(screen.getByRole('button', { name: 'Redo' }));
    await settled();
    expect(Sets.activePrinter().id).not.toBe(first);
  });

  it('a filament edit in a set of your own is a step: Undo restores the filament and the palette without solving', async () => {
    const { user, container } = await loadPainted();
    await act(() => Sets.saveSet(cmy));
    await settled();
    const mixes = () =>
      [...container.querySelectorAll('.palette .mixbar')].map((m) =>
        m.getAttribute('aria-label'),
      );
    const hexOf = () => Sets.activeSet().filaments[0].hex;
    const before = { mixes: mixes(), hex: hexOf() };
    await act(() =>
      Sets.editActiveSet((fs) =>
        fs.map((f, i) => (i === 0 ? { ...f, hex: '#00A0A0' } : f)),
      ),
    );
    await settled();
    expect(hexOf()).toBe('#00A0A0');
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Edit filaments (Ctrl+Z)',
    );
    solveSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await settled();
    expect(hexOf().toLowerCase()).toBe(before.hex.toLowerCase());
    expect(mixes()).toEqual(before.mixes);
    expect(solveSpy).not.toHaveBeenCalled();
  });
});

describe('calibration state per filament in the app', () => {
  afterEach(async () => {
    await Sets.resetSetupForTests();
  });

  it('the shipped set has no fit of its own (0B-B): the one status chip says estimate only and the rows are marked', async () => {
    const { container, user } = await loadPainted();
    await user.click(
      within(screen.getByTestId('trust-chip')).getByRole('button'),
    );
    expect(screen.getByTestId('cal-count')).toHaveTextContent(
      '0 of 5 filaments calibrated',
    );
    expect(
      container.querySelectorAll('.palette .calmark').length,
    ).toBeGreaterThan(0);
  });

  it('a custom set has no calibrated filament: the count, the rows and the Printer panel say it', async () => {
    await Sets.saveSet({
      id: 'cmy-b2',
      name: 'CMY',
      filaments: [
        ['Cyan', '#0086D6'],
        ['Magenta', '#EC008C'],
        ['Yellow', '#F4EE2A'],
      ].map(([name, hex], i) => ({ slot: i + 1, name, hex, td: 3 })),
    });
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.upload(fileInput(container), fixtureFile('painted_cube.3mf'));
    await screen.findByRole('heading', { name: 'Palette' });
    await user.click(
      within(screen.getByTestId('trust-chip')).getByRole('button'),
    );
    expect(screen.getByTestId('cal-count')).toHaveTextContent(
      '0 of 3 filaments calibrated',
    );
    expect(
      container.querySelectorAll('.palette .calmark').length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText(/less certain: .* not calibrated/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Printer' }));
    await user.click(
      screen.getByRole('menuitem', { name: /Printer and filaments/ }),
    );
    const dlg = screen.getByRole('dialog', { name: 'Printer and filaments' });
    expect(within(dlg).getByTestId('set-cal-count')).toHaveTextContent(
      '0 of 3 calibrated',
    );
    for (const b of within(dlg).getAllByRole('button', { name: /^Slot \d:/ }))
      expect(b).toHaveAccessibleName(/, estimate\./);
    await user.click(
      within(dlg).getByRole('button', { name: 'Hide printer and filaments' }),
    );
    expect(
      screen.queryByRole('dialog', { name: 'Printer and filaments' }),
    ).toBeNull();
  });
});

describe('textured import', () => {
  for (const kind of ['glb', 'gltf', 'obj', 'ply', 'fbx'] as const) {
    it(`${kind}: shows clusters and the Textured model controls, then exports`, async () => {
      const user = userEvent.setup();
      const { container } = render(<App />);
      await user.upload(fileInput(container), TEXTURED_FILES[kind]());
      await screen.findByRole(
        'heading',
        { name: 'Textured model' },
        { timeout: 15000 },
      );
      await waitFor(() =>
        expect(
          container.querySelectorAll('.palette .row').length,
        ).toBeGreaterThanOrEqual(3),
      );
      expect(screen.getByText(/painted facets/)).toBeInTheDocument();
      expect(screen.getByLabelText(/Size \(longest side/)).toHaveValue(80);
      await user.click(screen.getByRole('button', { name: /^Export 3MF/ }));
      await toDownloadStep(user);
      // the file is built when the dialog opens; a large textured model takes a moment
      const download = await screen.findByRole('button', {
        name: /^Download .*_P3C\.3mf$/,
      });
      await waitFor(() => expect(download).toBeEnabled(), { timeout: 15000 });
      await user.click(download);
      await waitFor(() => expect(dl.saved).toHaveLength(1));
      expect(dl.saved[0].filename).toMatch(/_P3C\.3mf$/);
      const zip = await JSZip.loadAsync(await blobBytes(dl.saved[0].blob));
      expect(zip.file('3D/3dmodel.model')).toBeTruthy();
      expect(zip.file('Metadata/project_settings.config')).toBeTruthy();
    }, 30000);
  }

  async function openGlb() {
    const user = userEvent.setup();
    const { container } = render(<App />);
    await user.upload(fileInput(container), TEXTURED_FILES.glb());
    await screen.findByRole('heading', { name: 'Textured model' });
    await waitFor(() =>
      expect(container.querySelectorAll('.palette .row')).toHaveLength(4),
    );
    return container;
  }
  const rows = (c: HTMLElement) => c.querySelectorAll('.palette .row').length;
  const setPaletteSize = (n: number) =>
    fireEvent.change(screen.getByLabelText(/Palette colours/), {
      target: { value: String(n) },
    });

  it('changing the palette size reduces the number of colours (debounced re-run)', async () => {
    const container = await openGlb();
    setPaletteSize(3); // two successive changes: the last one wins
    await new Promise((r) => setTimeout(r, 500));
    setPaletteSize(2);
    expect(screen.getByText('2', { selector: 'b' })).toBeInTheDocument();
    await waitFor(() => expect(rows(container)).toBeLessThanOrEqual(2), {
      timeout: 5000,
    });
  }, 30000);

  it('the palette slider goes up to physical slots + 64 (P3C: 69)', async () => {
    await openGlb();
    const slider = screen.getByLabelText(/Palette colours/) as HTMLInputElement;
    expect(slider.max).toBe('69');
    setPaletteSize(69);
    expect(screen.getByText('69', { selector: 'b' })).toBeInTheDocument();
  }, 30000);

  it('a slider drag with pauses is one undo step: Undo brings the first colours back', async () => {
    const container = await openGlb();
    const slider = screen.getByLabelText(/Palette colours/) as HTMLInputElement;
    const first = slider.value;
    fireEvent.pointerDown(slider);
    setPaletteSize(3);
    await waitFor(() => expect(rows(container)).toBeLessThanOrEqual(3), {
      timeout: 5000,
    });
    // a pause longer than the debounce: a second re-reduction in the same drag
    await new Promise((r) => setTimeout(r, 500));
    setPaletteSize(2);
    await waitFor(() => expect(rows(container)).toBeLessThanOrEqual(2), {
      timeout: 5000,
    });
    await waitFor(() =>
      expect(screen.queryByText('Processing…')).not.toBeInTheDocument(),
    );
    fireEvent.pointerUp(slider);
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Change texture colours (Ctrl+Z)',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(screen.getByRole('button', { name: 'Undo' })).toHaveAttribute(
      'data-tip',
      'Undo Open model (Ctrl+Z)',
    );
    expect(rows(container)).toBe(4);
    expect(
      (screen.getByLabelText(/Palette colours/) as HTMLInputElement).value,
    ).toBe(first);
  }, 30000);

  // Regression: the first palette-size change after a load used to be swallowed.
  it('the first palette-size change after loading is applied', async () => {
    const container = await openGlb();
    setPaletteSize(2);
    await waitFor(() => expect(rows(container)).toBeLessThanOrEqual(2), {
      timeout: 3000,
    });
  }, 30000);
});

describe('Show transparency toggle', () => {
  afterEach(async () => {
    await Sets.resetSetupForTests();
  });

  it('is off for the opaque built-in set and can be switched on', async () => {
    const { user } = await loadPainted();
    const box = screen.getByRole('button', { name: 'Show transparency' });
    expect(box).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-transparency',
      'false',
    );
    await user.click(box);
    expect(box).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-transparency',
      'true',
    );
  });

  it('defaults to on when the filament set has a clear filament, and can be switched off', async () => {
    await Sets.saveSet({
      id: 'cmyk-clear',
      name: 'CMYK + clear',
      filaments: [
        ['Cyan', '#0086D6', 3],
        ['Magenta', '#EC008C', 3],
        ['Yellow', '#F4EE2A', 3],
        ['Black', '#111111', 0.5],
        ['Clear', '#F4F4F4', 80],
      ].map(([name, hex, td], i) => ({
        slot: i + 1,
        name: name as string,
        hex: hex as string,
        td: td as number,
      })),
    });
    const { user } = await loadPainted();
    const box = screen.getByRole('button', { name: 'Show transparency' });
    expect(box).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-transparency',
      'true',
    );
    await user.click(box);
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-transparency',
      'false',
    );
  });
});

describe('see-through parts', () => {
  const CLEAR_SET = {
    id: 'cmyk-clear-see',
    name: 'CMYK + clear',
    filaments: [
      ['Cyan', '#0086D6', 3],
      ['Magenta', '#EC008C', 3],
      ['Yellow', '#F4EE2A', 3],
      ['Black', '#111111', 0.5],
      ['Clear', '#F4F4F4', 80],
    ].map(([name, hex, td], i) => ({
      slot: i + 1,
      name: name as string,
      hex: hex as string,
      td: td as number,
      ...(i === 4
        ? { transparency: { kind: 'clear' as const, attenuationMm: 20 } }
        : {}),
    })),
  };
  afterEach(async () => {
    Sets.configureEstimate({ auto: false, options: {} });
    await Sets.resetSetupForTests();
  });
  async function openCube() {
    const user = userEvent.setup();
    const r = render(<App />);
    await user.upload(
      fileInput(r.container),
      fixtureFile('unpainted_cube.3mf'),
    );
    await screen.findByRole('heading', { name: 'Palette' });
    await user.click(r.container.querySelector('.rowhead')!);
    return { user, ...r };
  }
  const colour = () =>
    screen.getByTestId('viewer').getAttribute('data-seethrough')!;

  it('marking a part see-through changes the preview colour; background and thickness change it again', async () => {
    await Sets.saveSet(CLEAR_SET);
    const { user } = await openCube();
    expect(colour()).toBe('');
    await user.selectOptions(screen.getByLabelText('See-through'), 'clear');
    // the estimate is calculated after the paint: first a status, then the colour
    await waitFor(() => expect(colour()).toMatch(/^\{"1":\[/));
    const white = colour();
    expect(
      await screen.findByText(/Estimate, not calibrated/),
    ).toBeInTheDocument();
    expect(screen.getByText('see-through (estimate)')).toBeInTheDocument();
    // the cube is 20 mm: its thickness is measured from the mesh
    expect(screen.getByText(/Estimate, not calibrated/)).toHaveTextContent(
      '20.0 mm (measured on the model)',
    );
    await user.selectOptions(
      screen.getByLabelText('See-through background'),
      'black',
    );
    await waitFor(() => expect(colour()).not.toBe(white));
    const black = colour();
    expect(black).not.toBe(white);
    await user.selectOptions(
      screen.getByLabelText('See-through background'),
      'white',
    );
    await waitFor(() => expect(colour()).toBe(white));
    await user.type(screen.getByLabelText('See-through thickness in mm'), '2');
    await waitFor(() => expect(colour()).not.toBe(white));
    // opaque again: back to the recipe colours
    await user.selectOptions(screen.getByLabelText('See-through'), 'opaque');
    expect(colour()).toBe('');
  });

  it('the group takes the clear slot as one single slot, not an optimised mix', async () => {
    await Sets.saveSet(CLEAR_SET);
    const { user, container } = await openCube();
    await user.selectOptions(screen.getByLabelText('See-through'), 'clear');
    expect(container.querySelector('.rowhead .mixbar')).toHaveAttribute(
      'aria-label',
      'Clear 100 percent',
    );
  });

  it('without a clear or tinted filament it says what to add and the export checklist warns it is exported opaque', async () => {
    const { user } = await openCube();
    await user.selectOptions(screen.getByLabelText('See-through'), 'clear');
    expect(
      screen.getByText(
        'Add a clear or tinted filament to print this see-through.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByTestId('viewer')).toHaveAttribute('data-seethrough', '');
    await user.click(screen.getByRole('button', { name: /^Export 3MF/ }));
    expect(await screen.findByTestId('cl-see-through-none')).toHaveTextContent(
      'exported opaque',
    );
  });

  it('the exported 3mf marks the part with 100% infill and the clear slot', async () => {
    // The export bakes the recipes the assignment needs, then the full estimate goes on in the background (here on the
    // test's own thread: no workers). The full table of the five-filament set is 1905 recipes, 12 s on one busy core and
    // four times that on a CI runner, which starved the file build. A set of cyan, black and clear is 231 recipes (1.5 s)
    // and has the same see-through part, so the test needs no long timeout.
    Sets.configureEstimate({
      auto: false,
      options: { photons: 100, workers: 0 },
    });
    await Sets.saveSet({
      id: 'cbc-clear-see',
      name: 'Cyan, black, clear',
      filaments: CLEAR_SET.filaments
        .filter((f) => [1, 4, 5].includes(f.slot))
        .map((f, i) => ({ ...f, slot: i + 1 })),
    });
    const { user } = await openCube();
    await user.selectOptions(screen.getByLabelText('See-through'), 'clear');
    await user.click(screen.getByRole('button', { name: /^Export 3MF/ }));
    expect(
      await screen.findByTestId('cl-see-through', {}, { timeout: 60_000 }),
    ).toHaveTextContent('100% infill');
    await toDownloadStep(user);
    await user.click(
      await screen.findByRole('button', {
        name: /^Download unpainted_cube_P3C\.3mf$/,
      }),
    );
    await waitFor(() => expect(dl.saved.length).toBeGreaterThan(0));
    const z = await JSZip.loadAsync(
      await blobBytes(dl.saved[dl.saved.length - 1].blob),
    );
    const ms = await z.file('Metadata/model_settings.config')!.async('string');
    expect(ms).toContain('key="sparse_infill_density" value="100%"');
    expect(ms).toContain('key="extruder" value="3"');
  });
});
