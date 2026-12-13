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
  }) => (
    <div
      data-testid="viewer"
      data-mode={p.mode}
      data-transparency={String(!!p.transparency)}
      data-seethrough={p.seeThrough ? JSON.stringify(p.seeThrough) : ''}
      data-assignments={p.assignments.length}
    />
  ),
}));

const solveSpy = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/palette', async (orig) => {
  const m = await orig<typeof import('../../src/lib/palette')>();
  solveSpy.mockImplementation(m.solve);
  return { ...m, solve: solveSpy };
});

import App from '../../src/App';
import * as Corr from '../../src/lib/corrections';
import * as Sets from '../../src/lib/sets';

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
  await screen.findByRole('heading', { name: 'Colors' });
  return { user, ...r };
}

describe('App shell', () => {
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
    expect(
      screen.getByText(/Load a model to see its colors/),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('viewer')).toBeNull();
  });

  it('?stub loads the built-in stub model', async () => {
    window.history.pushState({}, '', '/?stub');
    render(<App />);
    expect(
      await screen.findByRole('heading', { name: 'Colors' }),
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
    expect(screen.queryByRole('heading', { name: 'Colors' })).toBeNull();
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
  it('lists the 3 paint colors with recipes, area shares and a viewer', async () => {
    const { container } = await loadPainted();
    expect(screen.getByTestId('viewer')).toHaveAttribute(
      'data-mode',
      'predicted',
    );
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
    expect(screen.getByText(/3 colors/)).toBeInTheDocument();
    for (const e of ['#1', '#2', '#3'])
      expect(screen.getByText(e)).toBeInTheDocument();
    // every layer shows a match level in words (the ΔE00 number is its tooltip), never a percentage
    const levels = [...container.querySelectorAll('.palette .rowtext .badge')]
      .map((b) => b.textContent ?? '')
      .filter((t) =>
        /Very close|Noticeable difference|Different|Close|Exact/.test(t),
      );
    expect(levels.length).toBeGreaterThanOrEqual(3);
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
      screen.queryByRole('checkbox', { name: /Allow black in colored mixes/ }),
    ).toBeNull();
    expect(screen.queryByText(/Max black in colors/)).toBeNull();
    expect(screen.queryByText(/Color table v?\d/)).toBeNull();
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
      screen.getByRole('menuitemradio', { name: 'Show painted colors' }),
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
      await screen.findByRole('dialog', { name: 'Before you export' }),
    ).toBeInTheDocument();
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
      screen.queryByRole('checkbox', { name: /Allow black in colored mixes/ }),
    ).toBeNull();
    expect(screen.queryByText(/Max black in colors/)).toBeNull();
  });

  it('merge and cap controls sit in a closed Advanced fold under the switch slider', async () => {
    const { container } = await loadPainted();
    const fold =
      container.querySelector<HTMLDetailsElement>('details.advanced')!;
    expect(fold).not.toBeNull();
    expect(fold.open).toBe(false);
    expect(fold.textContent).toMatch(/Advanced/);
    expect(
      fold.querySelector('input[aria-label="Max mixed filaments"]'),
    ).not.toBeNull();
    expect(screen.queryByText('Merge and limit')).toBeNull();
  });

  it('Advanced: max mixed filaments cap and "No cap" reset', async () => {
    const { user } = await loadPainted();
    const cap = screen.getByRole('spinbutton', { name: 'Max mixed filaments' });
    await user.type(cap, '0');
    expect(cap).toHaveValue(0);
    expect(screen.getByRole('button', { name: 'No cap' })).toBeInTheDocument();
    expect(screen.getByText(/0 mixed filaments/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'No cap' }));
    expect(cap).toHaveValue(null);
    expect(screen.queryByRole('button', { name: 'No cap' })).toBeNull();
  });

  it('the switch slider re-solves once after the drag stops; locked rows stay', async () => {
    const { user, container } = await loadPainted();
    const rows = () =>
      [...container.querySelectorAll('.palette .row')].map(
        (r) => r.textContent,
      );
    await user.click(screen.getAllByRole('button', { name: 'Lock recipe' })[0]);
    const lockedBefore = rows()[0];
    solveSpy.mockClear();
    const slider = screen.getByRole('slider', { name: /Fewer filament/ });
    // a drag: several changes in quick succession
    for (const v of ['5', '3', '1', '0']) {
      fireEvent.change(slider, { target: { value: v } });
    }
    expect(solveSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(solveSpy).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    const [, , params, opts] = solveSpy.mock.calls[0] as unknown as [
      unknown,
      unknown,
      { simplicityPenalty: number },
      { force: boolean },
    ];
    expect(params.simplicityPenalty).toBe(6);
    expect(opts.force).toBe(true);
    expect(rows()[0]).toBe(lockedBefore);
    await new Promise((r) => setTimeout(r, 600));
    expect(solveSpy).toHaveBeenCalledTimes(1);
  });

  it('a by-eye correction re-solves without pressing Re-optimize', async () => {
    const { user, container } = await loadPainted();
    await user.click(container.querySelector('.rowhead')!);
    await user.click(
      screen.getByRole('button', {
        name: /After printing: my print looks different/,
      }),
    );
    solveSpy.mockClear();
    await user.click(screen.getByRole('button', { name: 'Lighter' }));
    await user.click(screen.getByRole('button', { name: 'Lighter' }));
    expect(solveSpy).not.toHaveBeenCalled();
    await waitFor(() => expect(solveSpy).toHaveBeenCalledTimes(1), {
      timeout: 3000,
    });
    expect(solveSpy.mock.calls[0][3]).toMatchObject({ force: true });
    Corr.clearAll();
  });

  it('Re-optimize all keeps the palette; Clear model returns to the drop zone', async () => {
    const { user, container } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Re-optimize all' }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Clear model' }));
    await user.click(screen.getByRole('button', { name: 'Really clear?' }));
    expect(screen.getByText(/Drop a model to start/)).toBeInTheDocument();
    expect(screen.queryByTestId('viewer')).toBeNull();
  });

  it('Clear model needs a second click to confirm', async () => {
    const { user, container } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Clear model' }));
    expect(container.querySelectorAll('.palette .row')).toHaveLength(3);
    expect(
      screen.getByRole('button', { name: 'Really clear?' }),
    ).toBeInTheDocument();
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
    await loadPainted();
    expect(
      screen.queryByRole('button', { name: 'Print palette strip' }),
    ).toBeNull();
    expect(
      screen.getByRole('button', { name: /Print a swatch of this model/ }),
    ).toBeInTheDocument();
  });

  it('exports a valid P3C 3mf download', async () => {
    const { user } = await loadPainted();
    await user.click(screen.getByRole('button', { name: 'Export 3MF' }));
    // Export first opens the checklist; the download is its button
    expect(dl.saved).toHaveLength(0);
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
      name: 'Before you export',
    });
    expect(
      within(dlg).getByRole('list', { name: 'Filaments to load' }).children,
    ).toHaveLength(5);
    expect(within(dlg).getByText('Layer height')).toBeInTheDocument();
    expect(within(dlg).getByText('0.2 mm')).toBeInTheDocument();
    await user.click(within(dlg).getAllByRole('button', { name: 'Cancel' })[0]);
    expect(
      screen.queryByRole('dialog', { name: 'Before you export' }),
    ).toBeNull();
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
    await user.click(screen.getByRole('button', { name: 'Really clear?' }));
    await user.upload(fileInput(container), fixtureFile('unpainted_cube.3mf'));
    // the second model's name replaces the first (Export 3MF exists without a model too, so it cannot prove the load)
    expect(await screen.findByText('unpainted_cube')).toBeInTheDocument();
    await waitFor(() =>
      expect(container.querySelectorAll('.palette .row')).toHaveLength(1),
    );
    expect(screen.getByRole('button', { name: 'Export 3MF' })).toBeEnabled();
  });
});

describe('textured import', () => {
  for (const kind of ['glb', 'gltf', 'obj', 'ply'] as const) {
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
      await user.click(
        await screen.findByRole('button', { name: /^Download .*_P3C\.3mf$/ }),
      );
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
    fireEvent.change(screen.getByLabelText(/Palette colors/), {
      target: { value: String(n) },
    });

  it('changing the palette size reduces the number of colors (debounced re-run)', async () => {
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
    const slider = screen.getByLabelText(/Palette colors/) as HTMLInputElement;
    expect(slider.max).toBe('69');
    setPaletteSize(69);
    expect(screen.getByText('69', { selector: 'b' })).toBeInTheDocument();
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
    await Sets.resetSetupForTests();
  });
  async function openCube() {
    const user = userEvent.setup();
    const r = render(<App />);
    await user.upload(
      fileInput(r.container),
      fixtureFile('unpainted_cube.3mf'),
    );
    await screen.findByRole('heading', { name: 'Colors' });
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
    expect(container.querySelector('.rowhead .recipe')).toHaveTextContent(
      /Cl\w* 100%/,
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
    await Sets.saveSet(CLEAR_SET);
    const { user } = await openCube();
    await user.selectOptions(screen.getByLabelText('See-through'), 'clear');
    await user.click(screen.getByRole('button', { name: /^Export 3MF/ }));
    expect(await screen.findByTestId('cl-see-through')).toHaveTextContent(
      '100% infill',
    );
    await user.click(
      screen.getByRole('button', {
        name: /^Download unpainted_cube_P3C\.3mf$/,
      }),
    );
    await waitFor(() => expect(dl.saved.length).toBeGreaterThan(0));
    const z = await JSZip.loadAsync(
      await blobBytes(dl.saved[dl.saved.length - 1].blob),
    );
    const ms = await z.file('Metadata/model_settings.config')!.async('string');
    expect(ms).toContain('key="sparse_infill_density" value="100%"');
    expect(ms).toContain('key="extruder" value="5"');
  });
});
