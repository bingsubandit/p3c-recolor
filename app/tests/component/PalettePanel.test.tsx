// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { PalettePanel, type Row } from '../../src/components/PalettePanel';
import * as C from '../../src/lib/corrections';
import { DEFAULT_PARAMS, recipeKey } from '../../src/lib/optimizer';
import type { Recipe } from '../../src/lib/types';
import './setup';

const R1: Recipe = { slots: [1, 3], ratios: [0.5, 0.5] };
const R2: Recipe = { slots: [2], ratios: [1] };
const row = (over: Partial<Row> = {}): Row => ({
  id: 1,
  members: [1],
  area: 0.5,
  target: '#2E8B57',
  recipe: R1,
  previewHex: '#3A8A55',
  de: 1.2,
  locked: false,
  ...over,
});

function setup(rows: Row[], selected: number[] = []) {
  const h = {
    onSelect: vi.fn(),
    onPick: vi.fn(),
    onTarget: vi.fn(),
    onLock: vi.fn(),
    onUnmerge: vi.fn(),
  };
  const r = render(
    <PalettePanel
      rows={rows}
      params={DEFAULT_PARAMS}
      selected={selected}
      {...h}
    />,
  );
  return { h, ...r };
}

describe('PalettePanel', () => {
  it('renders nothing for no rows', () => {
    const { container } = setup([]);
    expect(container.querySelectorAll('.row')).toHaveLength(0);
  });

  it('shows members, recipe, badge and area share formats', () => {
    setup([
      row({ id: 1, members: [1, 4], area: 0.5, de: 7.5 }),
      row({ id: 2, members: [2], area: 0.0123, recipe: R2, de: 0.4 }),
      row({ id: 3, members: [3], area: 0.0004, recipe: R2, de: 3 }),
    ]);
    expect(screen.getByText('#1 #4')).toBeInTheDocument();
    // dE 7.5 is past twice the print tolerance: Different, flagged out of reach; the number is in the tooltip
    const different = screen.getByText('Different');
    expect(different).toHaveAttribute(
      'title',
      expect.stringContaining('ΔE00 7.5'),
    );
    expect(screen.getByLabelText('out of reach')).toBeInTheDocument();
    // dE 0.4 is Exact and dE 3 is Close: no cap by the accuracy of the prediction
    expect(screen.getByText('Exact')).toBeInTheDocument();
    expect(screen.getByText('Close')).toBeInTheDocument();
    expect(screen.queryByText(/% match/)).toBeNull();
    expect(screen.getByText('50%')).toBeInTheDocument();
    expect(screen.getByText('1.2%')).toBeInTheDocument();
    expect(screen.getByText('<0.1%')).toBeInTheDocument();
  });

  it('ticking a row calls onSelect without expanding it', async () => {
    const { h, container } = setup([row()]);
    await userEvent.setup().click(container.querySelector('input.sel')!);
    expect(h.onSelect).toHaveBeenCalledWith(1);
    expect(container.querySelector('.row.open')).toBeNull();
  });

  it('reflects selected rows as checked', () => {
    const { container } = setup(
      [row({ id: 1 }), row({ id: 2, members: [2] })],
      [2],
    );
    const boxes = container.querySelectorAll<HTMLInputElement>('input.sel');
    expect([boxes[0].checked, boxes[1].checked]).toEqual([false, true]);
  });

  it('wanted colour picker calls onTarget with an uppercase hex; the hex field takes #abc and rejects junk', async () => {
    const user = userEvent.setup();
    const { h, container } = setup([row()]);
    await user.click(container.querySelector('.rowhead')!);
    fireEvent.change(screen.getByLabelText('Target colour picker'), {
      target: { value: '#ff8800' },
    });
    expect(h.onTarget).toHaveBeenLastCalledWith(1, '#FF8800');
    const hex = screen.getByLabelText('Target colour hex');
    await user.clear(hex);
    await user.type(hex, 'zz12{Enter}');
    expect(hex).toHaveAttribute('aria-invalid', 'true');
    expect(h.onTarget).toHaveBeenCalledTimes(1);
    await user.clear(hex);
    await user.type(hex, '#1a2{Enter}');
    expect(h.onTarget).toHaveBeenLastCalledWith(1, '#11AA22');
  });

  it('clicking the row opens lock / alternatives; lock, unlock label and unmerge fire callbacks', async () => {
    const user = userEvent.setup();
    const { h, container, rerender } = setup([row({ members: [1, 2] })]);
    await user.click(container.querySelector('.rowhead')!);
    expect(container.querySelector('.row.open')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Lock recipe' }));
    // the lock icon button sits in the row head and does not toggle the row
    expect(container.querySelector('.row.open')).not.toBeNull();
    expect(h.onLock).toHaveBeenCalledWith(1);
    await user.click(screen.getByRole('button', { name: 'Unmerge (2)' }));
    expect(h.onUnmerge).toHaveBeenCalledWith(1);
    rerender(
      <PalettePanel
        rows={[row({ members: [1, 2], locked: true })]}
        params={DEFAULT_PARAMS}
        selected={[]}
        {...h}
      />,
    );
    expect(
      screen.getByRole('button', { name: 'Unlock recipe' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Unlock recipe' }),
    ).toHaveAttribute('aria-pressed', 'true');
    // clicking the head again collapses
    await user.click(container.querySelector('.rowhead')!);
    expect(container.querySelector('.row.open')).toBeNull();
  });

  it('single-member rows have no Unmerge button', async () => {
    const user = userEvent.setup();
    const { container } = setup([row()]);
    await user.click(container.querySelector('.rowhead')!);
    expect(screen.queryByRole('button', { name: /Unmerge/ })).toBeNull();
  });

  it('lists alternatives and picking one calls onPick with its recipe', async () => {
    const user = userEvent.setup();
    const { h, container } = setup([row()]);
    await user.click(container.querySelector('.rowhead')!);
    const alts = container.querySelectorAll('ul.alts li');
    expect(alts.length).toBeGreaterThan(1);
    await user.click(alts[1].querySelector('button')!);
    expect(h.onPick).toHaveBeenCalledTimes(1);
    const [id, picked] = h.onPick.mock.calls[0];
    expect(id).toBe(1);
    expect(picked.slots.length).toBeGreaterThan(0);
    expect(alts[0].className).toBe(
      recipeKey(picked) === recipeKey(R1) ? 'sel' : alts[0].className,
    );
  });

  it('After printing: nudges and the picker record corrections, Reset clears them', async () => {
    const user = userEvent.setup();
    const { container, rerender } = setup([row()]);
    await user.click(container.querySelector('.rowhead')!);
    await user.click(
      screen.getByRole('button', {
        name: /After printing: my print looks different/,
      }),
    );
    const key = recipeKey(R1);
    expect(C.isCorrected(key)).toBe(false);
    expect(screen.queryByRole('button', { name: 'Reset' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Lighter' }));
    expect(C.isCorrected(key)).toBe(true);
    const lin1 = C.getObserved(key)!;
    await user.click(screen.getByRole('button', { name: 'Darker' }));
    expect(C.getObserved(key)![1]).toBeLessThan(lin1[1]);
    for (const n of ['Warmer', 'Cooler', 'More saturated', 'Less saturated'])
      await user.click(screen.getByRole('button', { name: n }));
    fireEvent.change(screen.getByLabelText('Colour on my print'), {
      target: { value: '#112233' },
    });
    expect(C.count()).toBe(1);
    // the panel does not subscribe to corrections itself (App re-renders it); simulate that
    rerender(
      <PalettePanel
        rows={[row()]}
        params={DEFAULT_PARAMS}
        selected={[]}
        onSelect={vi.fn()}
        onPick={vi.fn()}
        onTarget={vi.fn()}
        onLock={vi.fn()}
        onUnmerge={vi.fn()}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Reset' }));
    expect(C.isCorrected(key)).toBe(false);
  });

  it('shows the print-correction badge for a recipe with an observation', () => {
    C.setObservedHex(recipeKey(R1), '#336699');
    const { container } = setup([row()]);
    const badges = container.querySelector('.badges')!;
    expect(
      within(badges as HTMLElement).getByText('print correction applied'),
    ).toBeInTheDocument();
    expect(within(badges as HTMLElement).queryByText('corrected')).toBeNull();
  });

  it('no correction appears without an action: expanding, opening After printing and focusing its picker record nothing', async () => {
    // Guard for a "corrected" badge on a row the user never corrected. Corrections are global and keyed by
    // recipe (corrections.ts): a stored one (an earlier project, a swatch photo) shows on every row with that
    // mix. This pins that merely looking at the controls, tabbing through them and focusing or blurring the
    // picker without picking never creates one.
    const user = userEvent.setup();
    const { container } = setup([row()]);
    expect(container.querySelector('.badge.corr')).toBeNull();
    await user.click(container.querySelector('.rowhead')!);
    await user.click(
      screen.getByRole('button', {
        name: /After printing: my print looks different/,
      }),
    );
    const picker = screen.getByLabelText('Colour on my print');
    picker.focus();
    picker.blur();
    expect(C.count()).toBe(0);
    await user.tab();
    expect(C.count()).toBe(0);
    expect(container.querySelector('.badge.corr')).toBeNull();
  });

  it('hover reports the row to highlight; click selects it (sticky) and toggles it', async () => {
    const user = userEvent.setup();
    const onHover = vi.fn();
    const onActive = vi.fn();
    const { container } = setup2([row(), row({ id: 2, members: [2] })], {
      onHover,
      onActive,
    });
    const rows = container.querySelectorAll('.row');
    await user.hover(rows[1]);
    expect(onHover).toHaveBeenLastCalledWith(2);
    await user.unhover(rows[1]);
    expect(onHover).toHaveBeenLastCalledWith(null);
    await user.click(rows[0].querySelector('.rowhead')!);
    expect(onActive).toHaveBeenCalledWith(1);
  });

  it('marks the active row and hidden rows', () => {
    const { container } = setup2([row(), row({ id: 2, members: [2] })], {
      active: 2,
      hidden: [1],
    });
    const rows = container.querySelectorAll('.row');
    expect(rows[1].className).toContain('active');
    expect(rows[0].className).toContain('hid');
    expect(screen.getByRole('button', { name: 'Show color' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.getByRole('button', { name: 'Hide color' }),
    ).toBeInTheDocument();
  });

  it('the eye toggles hiding without opening the row; eye and lock are right-aligned buttons', async () => {
    const user = userEvent.setup();
    const onToggleHidden = vi.fn();
    const { container } = setup2([row()], { onToggleHidden });
    await user.click(screen.getByRole('button', { name: 'Hide color' }));
    expect(onToggleHidden).toHaveBeenCalledWith(1);
    expect(container.querySelector('.row.open')).toBeNull();
    const btns = container.querySelectorAll('.rowhead > .rowbtns > button');
    expect([...btns].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Hide color',
      'Lock recipe',
    ]);
  });

  it('a solid part has a see-through control; a paint color has none', async () => {
    const user = userEvent.setup();
    const onTransparency = vi.fn();
    const { container } = setup2(
      [row({ kind: 'part' }), row({ id: 2, members: [2], kind: 'paint' })],
      { onTransparency, active: 1 },
    );
    expect(container.querySelectorAll('.seethrough')).toHaveLength(1);
    expect(screen.getByText(/Pick Clear or Tinted/)).toBeInTheDocument();
    expect(screen.queryByText(/Preview only for now/)).toBeNull();
    expect(screen.getByText('solid part')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('See-through'), 'clear');
    expect(onTransparency).toHaveBeenCalledWith(
      1,
      expect.objectContaining({ kind: 'clear' }),
    );
  });

  const info = (over: Partial<NonNullable<Row['seeThrough']>> = {}) => ({
    candidates: [{ slot: 5, name: 'Clear PETG' }],
    slot: 5,
    thicknessMm: 12.3,
    auto: true,
    hex: '#C8CCD0',
    ...over,
  });

  it('shows the see-through badge and clears the setting with Opaque', async () => {
    const user = userEvent.setup();
    const onTransparency = vi.fn();
    setup2(
      [
        row({
          kind: 'part',
          transparency: { kind: 'tinted' },
          seeThrough: info(),
        }),
      ],
      { onTransparency, active: 1 },
    );
    expect(screen.getByText('see-through (estimate)')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('See-through'), 'opaque');
    expect(onTransparency).toHaveBeenCalledWith(1, undefined);
  });

  it('labels the see-through colour as an estimate and shows the measured thickness', () => {
    setup2(
      [
        row({
          kind: 'part',
          transparency: { kind: 'clear', thicknessMm: 'auto' },
          seeThrough: info(),
        }),
      ],
      { onTransparency: vi.fn(), active: 1 },
    );
    expect(screen.getByText(/Estimate, not calibrated/)).toHaveTextContent(
      '12.3 mm (measured on the model)',
    );
    expect(
      screen.getByLabelText('See-through thickness in mm'),
    ).toHaveAttribute('placeholder', 'auto (12.3)');
    // no match badge for a part that is not matched to its painted colour
    expect(screen.queryByText(/^Match:/)).toBeNull();
  });

  it('thickness, background and filament edits go to the setting', async () => {
    const user = userEvent.setup();
    const onTransparency = vi.fn();
    setup2(
      [
        row({
          kind: 'part',
          transparency: { kind: 'clear' },
          seeThrough: info({
            candidates: [
              { slot: 5, name: 'Clear PETG' },
              { slot: 6, name: 'Clear PLA' },
            ],
          }),
        }),
      ],
      { onTransparency, active: 1 },
    );
    await user.type(screen.getByLabelText('See-through thickness in mm'), '3');
    expect(onTransparency).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ thicknessMm: 3 }),
    );
    await user.selectOptions(
      screen.getByLabelText('See-through background'),
      'black',
    );
    expect(onTransparency).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ background: 'black' }),
    );
    await user.selectOptions(
      screen.getByLabelText('See-through filament'),
      '6',
    );
    expect(onTransparency).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ slot: 6 }),
    );
  });

  it('without a clear or tinted filament it says so, plainly, and stays opaque', () => {
    setup2(
      [
        row({
          kind: 'part',
          transparency: { kind: 'clear' },
          seeThrough: { candidates: [] },
        }),
      ],
      { onTransparency: vi.fn(), active: 1 },
    );
    expect(
      screen.getByText(
        'Add a clear or tinted filament to print this see-through.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('see-through (no filament)')).toBeInTheDocument();
    expect(screen.queryByText(/Estimate, not calibrated/)).toBeNull();
  });

  it('a region picked in the viewer (active) opens its layer', () => {
    const { container } = setup2([row(), row({ id: 2, members: [2] })], {
      active: 2,
    });
    expect(container.querySelector('.row[data-layer="2"].open')).not.toBeNull();
    expect(container.querySelector('.row[data-layer="1"].open')).toBeNull();
  });

  it('orders the layers by size or by worst match without touching the rows', async () => {
    const user = userEvent.setup();
    const rows = [
      row({ id: 1, area: 0.1, de: 1 }),
      row({ id: 2, members: [2], area: 0.6, de: 3 }),
      row({ id: 3, members: [3], area: 0.3, de: 9 }),
    ];
    const { container } = setup2(rows, {});
    const ids = () =>
      [...container.querySelectorAll('.row')].map((r) =>
        r.getAttribute('data-layer'),
      );
    expect(ids()).toEqual(['1', '2', '3']);
    await user.selectOptions(
      screen.getByLabelText('Order of the layers'),
      'area',
    );
    expect(ids()).toEqual(['2', '3', '1']);
    await user.selectOptions(
      screen.getByLabelText('Order of the layers'),
      'match',
    );
    expect(ids()).toEqual(['3', '2', '1']);
    expect(
      screen.getByText(/1 far from the painted color/),
    ).toBeInTheDocument();
  });

  it('merge bar: needs two ticked layers, Show all appears when something is hidden', async () => {
    const user = userEvent.setup();
    const onMerge = vi.fn();
    const onShowAll = vi.fn();
    const { rerender } = setup2([row(), row({ id: 2, members: [2] })], {
      onMerge,
      onShowAll,
      hidden: [1],
      selected: [1],
    });
    expect(
      screen.getByRole('button', { name: 'Merge selected' }),
    ).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Show all' }));
    expect(onShowAll).toHaveBeenCalled();
    rerender(
      <PalettePanel
        rows={[row(), row({ id: 2, members: [2] })]}
        params={DEFAULT_PARAMS}
        selected={[1, 2]}
        onSelect={vi.fn()}
        onPick={vi.fn()}
        onTarget={vi.fn()}
        onLock={vi.fn()}
        onUnmerge={vi.fn()}
        onMerge={onMerge}
      />,
    );
    await user.click(screen.getByRole('button', { name: 'Merge selected' }));
    expect(onMerge).toHaveBeenCalled();
  });

  it('has no swap option', () => {
    setup([row()]);
    expect(screen.queryByText(/swap/i)).toBeNull();
  });
});

function setup2(
  rows: Row[],
  extra: Partial<React.ComponentProps<typeof PalettePanel>>,
) {
  return render(
    <PalettePanel
      rows={rows}
      params={DEFAULT_PARAMS}
      selected={[]}
      onSelect={vi.fn()}
      onPick={vi.fn()}
      onTarget={vi.fn()}
      onLock={vi.fn()}
      onUnmerge={vi.fn()}
      {...extra}
    />,
  );
}

/** What a real colour picker does: many `input` events while dragging, then `change` when it closes. */
const DRAG = ['#101010', '#406080', '#8040c0', '#12ab34'];
function dragPicker(el: HTMLInputElement, steps = DRAG, change = true) {
  for (const h of steps) fireEvent.input(el, { target: { value: h } });
  if (change) fireEvent.change(el);
}

describe('colour pickers: a pick must stay picked', () => {
  const openAfter = async (
    user: ReturnType<typeof userEvent.setup>,
    c: HTMLElement,
  ) => {
    await user.click(c.querySelector('.rowhead')!);
    await user.click(
      screen.getByRole('button', {
        name: /After printing: my print looks different/,
      }),
    );
  };

  it('After printing: the pick survives the recipe changing under the open picker, and is committed once on close', async () => {
    const user = userEvent.setup();
    const { container, rerender } = setup([row()]);
    await openAfter(user, container);
    const picker = () =>
      screen.getByLabelText<HTMLInputElement>('Colour on my print');
    const rerow = (recipe: Recipe) =>
      rerender(
        <PalettePanel
          rows={[row({ recipe })]}
          params={DEFAULT_PARAMS}
          selected={[]}
          onSelect={vi.fn()}
          onPick={vi.fn()}
          onTarget={vi.fn()}
          onLock={vi.fn()}
          onUnmerge={vi.fn()}
        />,
      );
    dragPicker(picker(), DRAG, false);
    // the picker is still open: nothing recorded yet, so no re-solve can start, and the swatch shows the pick
    expect(C.count()).toBe(0);
    expect(picker().value).toBe('#12ab34');
    // a re-solve that switches the recipe (the old behaviour re-solved on every input event) must not revert it
    rerow(R2);
    expect(picker().value).toBe('#12ab34');
    fireEvent.change(picker());
    expect(C.count()).toBe(1);
    expect(C.getObserved(recipeKey(R2))).toBeDefined();
  });

  it('After printing: an input-only picker (no change event) commits on blur', async () => {
    const user = userEvent.setup();
    const { container } = setup([row()]);
    await openAfter(user, container);
    const el = screen.getByLabelText<HTMLInputElement>('Colour on my print');
    dragPicker(el, DRAG, false);
    fireEvent.blur(el);
    expect(C.getObserved(recipeKey(R1))).toBeDefined();
    expect(C.count()).toBe(1);
  });

  it('target picker: a merged row never writes its mean back into the open picker', async () => {
    const mean = '#0009F7';
    const props = {
      params: DEFAULT_PARAMS,
      selected: [] as number[],
      onSelect: vi.fn(),
      onPick: vi.fn(),
      onTarget: vi.fn(),
      onLock: vi.fn(),
      onUnmerge: vi.fn(),
    };
    const { container, rerender } = render(
      <PalettePanel
        rows={[row({ members: [1, 2], target: '#00FF00' })]}
        {...props}
      />,
    );
    fireEvent.click(container.querySelector('.rowhead')!);
    const el = screen.getByLabelText<HTMLInputElement>('Target colour picker');
    dragPicker(el, ['#0010f0'], false);
    // the parent re-derives the row's target as a mean of its members
    rerender(
      <PalettePanel
        rows={[row({ members: [1, 2], target: mean })]}
        {...props}
      />,
    );
    expect(el.value).toBe('#0010f0');
    fireEvent.change(el);
    expect(el.value).toBe(mean.toLowerCase());
  });

  it('target picker: rows keep their order while a picker is open under "Worst match first"', () => {
    const props = {
      params: DEFAULT_PARAMS,
      selected: [] as number[],
      onSelect: vi.fn(),
      onPick: vi.fn(),
      onTarget: vi.fn(),
      onLock: vi.fn(),
      onUnmerge: vi.fn(),
    };
    const mk = (de1: number) => [
      row({ id: 1, members: [1], de: de1 }),
      row({ id: 2, members: [2], de: 3 }),
    ];
    const { container, rerender } = render(
      <PalettePanel rows={mk(1)} {...props} />,
    );
    fireEvent.change(screen.getByLabelText('Order of the layers'), {
      target: { value: 'match' },
    });
    const order = () =>
      [...container.querySelectorAll('.row')].map((e) =>
        e.getAttribute('data-layer'),
      );
    expect(order()).toEqual(['2', '1']);
    fireEvent.click(container.querySelector('.row[data-layer="2"] .rowhead')!);
    const el = screen.getByLabelText<HTMLInputElement>('Target colour picker');
    dragPicker(el, ['#101010'], false);
    rerender(<PalettePanel rows={mk(9)} {...props} />);
    expect(order()).toEqual(['2', '1']);
    fireEvent.change(el);
    expect(order()).toEqual(['1', '2']);
  });

  it('target picker: every input event and the change reach onTarget; the swatch follows the row', () => {
    const seen: string[] = [];
    // a parent that keeps the target in state, like App
    function Host() {
      const [target, setTarget] = useState('#2E8B57');
      return (
        <PalettePanel
          rows={[row({ target })]}
          params={DEFAULT_PARAMS}
          selected={[]}
          onSelect={vi.fn()}
          onPick={vi.fn()}
          onTarget={(_id, hex) => {
            seen.push(hex);
            setTarget(hex);
          }}
          onLock={vi.fn()}
          onUnmerge={vi.fn()}
        />
      );
    }
    const { container } = render(<Host />);
    fireEvent.click(container.querySelector('.rowhead')!);
    const el = screen.getByLabelText<HTMLInputElement>('Target colour picker');
    dragPicker(el);
    // the closing `change` may repeat the last value (harmless: the same target)
    expect([...new Set(seen)]).toEqual([
      '#101010',
      '#406080',
      '#8040C0',
      '#12AB34',
    ]);
    expect(el.value).toBe('#12ab34');
    // both the header swatch and the picker's own swatch follow the row
    expect(
      screen.getByRole('img', { name: 'Target colour #12AB34' }).style
        .background,
    ).toBe('rgb(18, 171, 52)');
    expect(el.closest<HTMLElement>('.sw')!.style.background).toBe(
      'rgb(18, 171, 52)',
    );
  });

  it('see-through tint picker: a drag reaches onTransparency with the last tint', () => {
    const onTransparency = vi.fn();
    setup2([row({ kind: 'part', transparency: { kind: 'tinted' } })], {
      onTransparency,
      active: 1,
    });
    dragPicker(screen.getByLabelText('See-through tint') as HTMLInputElement);
    expect(onTransparency).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ kind: 'tinted', tintHex: '#12AB34' }),
    );
  });
});
