// @vitest-environment jsdom
// Step 2 pieces: the match meter, the mix bar, the lock look of a row, calibration state per filament, the
// print summary and the status bar.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  CalCount,
  FilamentChip,
  FilamentDots,
} from '../../src/components/FilamentStatus';
import { Meter, MixBar, mixLabel } from '../../src/ui/Meter';
import { Inspector } from '../../src/components/Inspector';
import { DEFAULT_PARAMS } from '../../src/lib/optimizer';
import { PalettePanel, type Row } from '../../src/components/PalettePanel';
import { PrintSummary } from '../../src/components/PrintSummary';
import type { PrintEstimate } from '../../src/lib/printEstimate';
import type { FilamentRow } from '../../src/lib/printSummary';
import { SetupChip } from '../../src/components/SetupChip';
import { setupStatus } from '../../src/lib/setupStatus';
import { filamentCalStates } from '../../src/lib/filamentStatus';
import type { FilamentStatus } from '../../src/lib/sets';
import './setup';

const FILS = [
  { slot: 1, name: 'Cyan', hex: '#0086D6' },
  { slot: 2, name: 'Magenta', hex: '#EC008C' },
  { slot: 3, name: 'Yellow', hex: '#F4EE2A' },
  { slot: 4, name: 'Black', hex: '#101010' },
  { slot: 5, name: 'White', hex: '#F4F3EE' },
];
const st = (
  slot: number,
  over: Partial<FilamentStatus> = {},
): FilamentStatus => ({
  slot,
  name: FILS[slot - 1].name,
  calibrated: true,
  ...over,
});
const CAL = filamentCalStates(
  [st(1), st(2), st(3), st(4, { calibrated: false }), st(5)],
  'bambu-p3c',
);

describe('Meter', () => {
  const cases: [number, number, string, string][] = [
    [0.4, 5, 'good', 'Exact'],
    [1.2, 5, 'good', 'Very close'],
    [3, 3, 'good', 'Close'],
    [5, 2, 'mid', 'Noticeable difference'],
    [8, 1, 'bad', 'Different'],
  ];
  for (const [de, bars, tone, label] of cases)
    it(`dE00 ${de}: ${bars} filled bars, ${tone}, "${label}" only in the accessible name and tooltip`, () => {
      const { container } = render(<Meter de={de} />);
      const m = container.querySelector('.meter')!;
      expect(m).toHaveClass(tone);
      expect(m.querySelectorAll('.bars i')).toHaveLength(5);
      expect(m.querySelectorAll('.bars i.on')).toHaveLength(bars);
      expect(
        screen.getByRole('img', { name: `${label}, level ${bars} of 5` }),
      ).toBeInTheDocument();
      expect(m.getAttribute('data-tip')).toContain(label);
      expect(m.getAttribute('data-tip')).toContain(`ΔE00 ${de.toFixed(1)}`);
      expect(container.textContent).toBe('');
    });

  it('the bars rise and the label is shown only on request', () => {
    const { container, rerender } = render(<Meter de={0.4} />);
    const h = [...container.querySelectorAll<HTMLElement>('.bars i')].map((i) =>
      parseInt(i.style.height),
    );
    expect(h).toEqual([...h].sort((a, b) => a - b));
    expect(new Set(h).size).toBe(5);
    rerender(<Meter de={0.4} withLabel />);
    expect(container.textContent).toBe('Exact');
  });

  it('extra tooltip text (less certain) is appended', () => {
    const { container } = render(
      <Meter de={1} extra="Black is not calibrated." />,
    );
    expect(container.querySelector('.meter')!.getAttribute('data-tip')).toMatch(
      /Black is not calibrated\.$/,
    );
  });
});

describe('MixBar', () => {
  const r = { slots: [2, 3], ratios: [0.65, 0.35] };
  it('names the mix for assistive technology and in each segment tooltip', () => {
    expect(mixLabel(r, FILS)).toBe('Magenta 65 percent, Yellow 35 percent');
    const { container } = render(<MixBar recipe={r} filaments={FILS} />);
    expect(screen.getByRole('img')).toHaveAccessibleName(
      'Magenta 65 percent, Yellow 35 percent',
    );
    const segs = container.querySelectorAll('.seg');
    expect([...segs].map((s) => s.getAttribute('title'))).toEqual([
      'Magenta 65%',
      'Yellow 35%',
    ]);
    expect((segs[0] as HTMLElement).style.background).toBe('rgb(236, 0, 140)');
  });

  it('the large bar writes the shares inside the segments; the small one does not', () => {
    const { container, rerender } = render(
      <MixBar recipe={r} filaments={FILS} />,
    );
    expect(container.textContent).toBe('');
    rerender(<MixBar recipe={r} filaments={FILS} large />);
    expect(container.textContent).toBe('65%35%');
  });

  it('a filament unknown to the set still gets a name', () => {
    expect(mixLabel({ slots: [9], ratios: [1] })).toBe(
      'Filament 9 100 percent',
    );
  });
});

const row = (over: Partial<Row> = {}): Row => ({
  id: 1,
  members: [1],
  area: 0.5,
  target: '#2E8B57',
  recipe: { slots: [1, 3], ratios: [0.5, 0.5] },
  previewHex: '#3A8A55',
  de: 1.2,
  locked: false,
  ...over,
});
const panel = (
  rows: Row[],
  extra: Partial<React.ComponentProps<typeof PalettePanel>> = {},
) =>
  render(
    <PalettePanel
      rows={rows}
      selected={[]}
      onSelect={vi.fn()}
      onLock={vi.fn()}
      mixFilaments={FILS}
      calStates={CAL}
      {...extra}
    />,
  );

describe('palette rows and calibration state', () => {
  it('a row that mixes an uncalibrated filament carries a marker and its meter says the prediction is less certain', () => {
    const { container } = panel([
      row({ id: 1 }),
      row({
        id: 2,
        members: [2],
        recipe: { slots: [2, 4], ratios: [0.7, 0.3] },
      }),
    ]);
    const rows = container.querySelectorAll('.row');
    expect(rows[0].querySelector('.calmark')).toBeNull();
    const mark = rows[1].querySelector('.calmark')!;
    expect(mark).toHaveAccessibleName('Less certain: Black not calibrated');
    expect(mark.getAttribute('data-tip')).toBe(
      'Black not calibrated: less certain.',
    );
    expect(rows[1].querySelector('.meter')!.getAttribute('data-tip')).toMatch(
      /not calibrated: less certain\.$/,
    );
    expect(
      rows[0].querySelector('.meter')!.getAttribute('data-tip'),
    ).not.toMatch(/less certain/);
  });

  it('every row keeps the same parts (the marker slot stays, empty), so the row height never changes', () => {
    const { container } = panel([
      row({ id: 1 }),
      row({
        id: 2,
        members: [2],
        recipe: { slots: [4], ratios: [1] },
        locked: true,
      }),
    ]);
    for (const r of container.querySelectorAll('.row'))
      expect(
        [...r.querySelectorAll('.rowhead > *')].map(
          (e) => e.className.split(' ')[0],
        ),
      ).toEqual([
        'ui-rowopen',
        'ui-split',
        'rowtext',
        'calslot',
        'meterslot',
        'rowbtns',
      ]);
  });

  it('a locked row has a filled lock, a lock badge on the swatch pair and the hatch class; an automatic row has none', () => {
    const { container } = panel([
      row({ id: 1 }),
      row({ id: 2, members: [2], locked: true }),
    ]);
    const [a, b] = container.querySelectorAll('.row');
    expect(a).not.toHaveClass('locked');
    expect(a.querySelector('.lockbadge')).toBeNull();
    expect(a.querySelector('.lockbtn')).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(a.querySelector('.lockbtn')).not.toHaveClass('on');
    expect(b).toHaveClass('locked');
    expect(b.querySelector('.ui-split-lock')).not.toBeNull();
    expect(b.querySelector('.lockbtn')).toHaveAttribute('aria-pressed', 'true');
    expect(b.querySelector('.lockbtn')).toHaveClass('on');
  });

  it('the selected row has the active class (the accent left edge) and aria-current', () => {
    const { container } = panel(
      [row({ id: 1 }), row({ id: 2, members: [2] })],
      { active: 2 },
    );
    const [a, b] = container.querySelectorAll('.row');
    expect(a).not.toHaveClass('active');
    expect(b).toHaveClass('active');
    expect(
      within(b as HTMLElement).getByRole('button', { name: 'Colour 2' }),
    ).toHaveAttribute('aria-current', 'true');
  });

  it('a transparent part shows its percentage beside the meter', () => {
    const { container } = panel([
      row({
        kind: 'part',
        transparency: { kind: 'clear', percent: 80 },
        seeThrough: { candidates: [], slot: 5, wish: 80, reached: 66 },
      }),
    ]);
    expect(container.querySelector('.meter')).not.toBeNull();
    expect(
      screen.getByRole('img', {
        name: 'Transparency 80 percent wanted, print reaches 66 percent',
      }),
    ).toBeInTheDocument();
  });
});

describe('calibration state per filament', () => {
  it('chips: icon, state class, accessible name and tooltip for the three states', () => {
    const cal = filamentCalStates(
      [
        st(1),
        st(2, { calibrated: false }),
        st(3, { printer: 'bambu-x1-carbon' }),
      ],
      'bambu-p3c',
    );
    const { container } = render(
      <>
        {cal.map((c) => (
          <FilamentChip key={c.slot} cal={c} filament={FILS[c.slot - 1]} />
        ))}
      </>,
    );
    const chips = container.querySelectorAll('.calchip');
    expect([...chips].map((c) => c.getAttribute('data-state'))).toEqual([
      'calibrated',
      'uncalibrated',
      'elsewhere',
    ]);
    expect(chips[0]).toHaveAccessibleName('Cyan: calibrated');
    expect(chips[1]).toHaveAccessibleName('Magenta: not calibrated');
    expect(chips[2]).toHaveAccessibleName(
      'Yellow: calibrated on another printer',
    );
    expect(chips[1].getAttribute('data-tip')).toMatch(
      /not calibrated.*less certain/,
    );
    expect(chips[2].getAttribute('data-tip')).toMatch(
      /calibrated on a X1 Carbon/,
    );
    for (const c of chips) expect(c.querySelector('.calic svg')).not.toBeNull();
  });

  it('the dots strip has one dot per filament with its state', () => {
    render(<FilamentDots cal={CAL} filaments={FILS} />);
    const items = within(
      screen.getByRole('list', { name: 'Filament calibration' }),
    ).getAllByRole('listitem');
    expect(items).toHaveLength(5);
    expect(items[3]).toHaveAccessibleName('Black: not calibrated');
    expect(items[0]).toHaveAccessibleName('Cyan: calibrated');
  });

  it('"N of M filaments calibrated" with a link to calibrate the rest, absent when all are done', async () => {
    const user = userEvent.setup();
    const onCalibrate = vi.fn();
    const { rerender } = render(
      <CalCount cal={CAL} filaments={FILS} onCalibrate={onCalibrate} />,
    );
    expect(screen.getByTestId('cal-count')).toHaveTextContent(
      '4 of 5 filaments calibrated',
    );
    await user.click(
      screen.getByRole('button', { name: 'Calibrate the rest' }),
    );
    expect(onCalibrate).toHaveBeenCalled();
    rerender(
      <CalCount
        cal={filamentCalStates(
          FILS.map((_, i) => st(i + 1)),
          'bambu-p3c',
        )}
        filaments={FILS}
        onCalibrate={onCalibrate}
      />,
    );
    expect(screen.getByTestId('cal-count')).toHaveTextContent(
      '5 of 5 filaments calibrated',
    );
    expect(
      screen.queryByRole('button', { name: 'Calibrate the rest' }),
    ).toBeNull();
  });

  it('counts a filament calibrated on another printer as calibrated', () => {
    const cal = filamentCalStates(
      [st(1, { printer: 'bambu-x1-carbon' }), st(2, { calibrated: false })],
      'bambu-p3c',
    );
    render(<CalCount cal={cal} filaments={FILS} onCalibrate={vi.fn()} />);
    expect(screen.getByTestId('cal-count')).toHaveTextContent(
      '1 of 2 filaments calibrated',
    );
  });

  it('the setup chip shows one spool per filament with its ring, the name and the state', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn();
    const status = setupStatus({
      setName: 'Starter set',
      cal: CAL,
      keys: CAL.map((c) => c.name),
      notSaved: false,
      updating: null,
      notInUse: false,
      rough: false,
    });
    render(
      <SetupChip
        status={status}
        hexes={new Map(FILS.map((f) => [f.slot, f.hex]))}
        open={false}
        onToggle={onToggle}
      />,
    );
    const chip = screen.getByRole('button', {
      name: `Setup: Starter set, ${status.words}`,
    });
    expect(chip.querySelectorAll('.spool.solid')).toHaveLength(4);
    expect(chip.querySelectorAll('.spool.dashed')).toHaveLength(1);
    expect(screen.getByTestId('setup-state')).toHaveTextContent(status.words);
    expect(status.words).toMatch(/4 of 5/);
    await user.click(chip);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });
});

describe('PrintSummary', () => {
  const estimate = {
    layers: 5,
    seconds: 3 * 3600,
    grams: 20,
    modelGrams: 18,
    wasteGrams: 2,
    filaments: [],
    switches: {
      perLayer: Uint16Array.from([0, 1, 2, 2, 1]),
      total: 6,
      mean: 1.2,
      max: 2,
      into: new Map<number, number>(),
    },
  } as unknown as PrintEstimate;
  const rows: FilamentRow[] = [
    { head: 1, name: 'Cyan', hex: '#0086d6', grams: 10, share: 0.5 },
    { head: 3, name: 'Yellow', hex: '#f4ee2a', grams: 9, share: 0.45 },
    { head: 4, name: 'Black', hex: '#000000', grams: 1, share: 0.05 },
  ];
  it('shows time and weight as one value with ≈, layers, switches, filament use with grams and per-layer bars', () => {
    render(<PrintSummary estimate={estimate} rows={rows} layerHeight={0.2} />);
    const sum = screen.getByTestId('print-summary');
    expect(screen.getByTestId('estimate-time')).toHaveTextContent('≈ 3 h');
    expect(screen.getByTestId('estimate-grams')).toHaveTextContent('≈ 20 g');
    expect(screen.getByTestId('estimate-grams')).toHaveTextContent('3 spools');
    expect(screen.getByTestId('estimate-layers')).toHaveTextContent('5');
    expect(screen.getByTestId('estimate-layers')).toHaveTextContent('0.20 mm');
    expect(within(sum).getByText('Cyan').nextSibling).toHaveTextContent(
      '≈ 10.0 g',
    );
    expect(within(sum).getByText('Cyan').parentElement).toHaveTextContent(
      '50%',
    );
    expect(within(sum).getByText('Black').parentElement).toHaveTextContent(
      '<10%',
    );
    expect(
      screen.getByRole('img', {
        name: 'Cyan 50 percent, Yellow 45 percent, Black 5 percent',
      }),
    ).toBeInTheDocument();
    expect(screen.getByTestId('switch-tile')).toHaveTextContent('6');
    expect(screen.getByTestId('switch-tile')).toHaveTextContent(
      '1.2 per layer',
    );
    expect(sum.querySelectorAll('.ui-spark i')).toHaveLength(5);
  });

  it('with no colours it says so and draws no bars', () => {
    render(<PrintSummary estimate={null} rows={[]} />);
    expect(screen.getByText('No colours yet.')).toBeInTheDocument();
    expect(screen.getByTestId('switch-tile')).toHaveTextContent('–');
    expect(screen.getByTestId('estimate-time')).toHaveTextContent('–');
    expect(document.querySelector('.ui-spark')).toBeNull();
  });
});

describe('Inspector', () => {
  const inspector = (
    r: Row,
    extra: Partial<React.ComponentProps<typeof Inspector>> = {},
  ) =>
    render(
      <Inspector
        row={r}
        rows={[r]}
        params={DEFAULT_PARAMS}
        mixFilaments={FILS}
        calStates={CAL}
        onClose={vi.fn()}
        onLock={vi.fn()}
        onPick={vi.fn()}
        onTarget={vi.fn()}
        onEditing={vi.fn()}
        onCustomMix={vi.fn()}
        onUnmerge={vi.fn()}
        {...extra}
      />,
    );

  it('has the three sections; the first two are open, After printing is folded until asked', async () => {
    const user = userEvent.setup();
    inspector(row());
    const t = screen.getByRole('button', { name: /Colour to match/ });
    const h = screen.getByRole('button', { name: /How it's printed/ });
    const a = screen.getByRole('button', { name: /^After printing/ });
    expect([t, h, a].map((b) => b.getAttribute('aria-expanded'))).toEqual([
      'true',
      'true',
      'false',
    ]);
    expect(screen.getByLabelText('Colour to match, hex')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Lighter' })).toBeNull();
    await user.click(a);
    expect(screen.getByRole('button', { name: 'Lighter' })).toBeInTheDocument();
    await user.click(t);
    expect(screen.queryByLabelText('Colour to match, hex')).toBeNull();
    expect(
      screen.getByRole('slider', { name: 'Mix Cyan' }),
    ).toBeInTheDocument();
  });

  it('the header has the name, share, level word and the close, hide and lock buttons; close calls onClose', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const onLock = vi.fn();
    const onToggleHidden = vi.fn();
    inspector(row({ de: 1.2 }), { onClose, onLock, onToggleHidden });
    const head = document.querySelector('.inshead') as HTMLElement;
    expect(
      within(head).getByRole('heading', { name: 'Colour 1' }),
    ).toBeInTheDocument();
    expect(head).toHaveTextContent('50% of surface');
    expect(head).toHaveTextContent('Very close');
    await user.click(
      within(head).getByRole('button', { name: 'Close inspector' }),
    );
    await user.click(
      within(head).getByRole('button', { name: 'Hide colour in the viewer' }),
    );
    await user.click(
      within(head).getByRole('button', { name: 'Keep this mix' }),
    );
    expect(onClose).toHaveBeenCalled();
    expect(onToggleHidden).toHaveBeenCalledWith(1);
    expect(onLock).toHaveBeenCalledWith(1);
  });

  it('shows the mix kept mark only for a locked colour', () => {
    const { unmount } = inspector(row());
    expect(screen.queryByText('mix kept')).toBeNull();
    unmount();
    inspector(row({ locked: true }));
    expect(screen.getByText('mix kept')).toBeInTheDocument();
  });

  it('an uncalibrated filament in the mix is marked in the header, in the meter tooltip and on the options that use it', () => {
    inspector(row({ recipe: { slots: [2, 4], ratios: [0.7, 0.3] } }));
    const head = document.querySelector('.inshead') as HTMLElement;
    expect(head.querySelector('.calmark')).toHaveAccessibleName(
      'Less certain: Black not calibrated',
    );
    expect(head.querySelector('.meter')!.getAttribute('data-tip')).toMatch(
      /less certain/,
    );
    // options: some of the five mix black; their meters carry the note, the others do not
    const tips = [...document.querySelectorAll('ul.alts .meter')].map((m) =>
      m.getAttribute('data-tip')!,
    );
    expect(tips.length).toBe(5);
    expect(tips.some((t) => /less certain/.test(t))).toBe(
      [...document.querySelectorAll('ul.alts button')].some((b) =>
        /Black/.test(b.getAttribute('aria-label')!),
      ),
    );
  });
});
