// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { type Row } from '../../src/components/PalettePanel';
import { PICK_IDLE_MS } from '../../src/components/RowEditor';
import { Workspace as PalettePanel } from './workspace';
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
  it('shows each model once and counts the other objects', () => {
    const user = (id: number, name: string) => ({
      id,
      name,
      picture: `data:,${name}`,
    });
    const { container } = setup([
      row({
        users: [1, 2, 3, 4].map((i) => user(i, 'lighthouse')),
      }),
      row({
        id: 2,
        members: [2],
        users: [user(1, 'lighthouse'), user(5, 'cube'), user(2, 'lighthouse')],
      }),
      row({
        id: 3,
        members: [3],
        users: [user(1, 'lighthouse'), user(5, 'cube')],
      }),
    ]);
    const shown = [...container.querySelectorAll('.rowusers')].map((u) => [
      u.querySelectorAll('img').length,
      u.textContent,
    ]);
    expect(shown).toEqual([
      [1, '+3'],
      [2, '+1'],
      [2, ''],
    ]);
  });

  it('renders nothing for no rows', () => {
    const { container } = setup([]);
    expect(container.querySelectorAll('.row')).toHaveLength(0);
  });

  it('a row has a name, the target and will-print swatches, a mix bar and a meter; no inline editor', () => {
    const { container } = setup([
      row({ id: 1, members: [1, 4], area: 0.5, de: 7.5 }),
      row({ id: 2, members: [2], area: 0.0123, recipe: R2, de: 0.4 }),
      row({ id: 3, members: [3], area: 0.0004, recipe: R2, de: 3 }),
    ]);
    expect(
      [...container.querySelectorAll('.rowname .name')].map(
        (n) => n.textContent,
      ),
    ).toEqual(['Colour 1', 'Colour 2', 'Colour 3']);
    // the meter is five bars; the words are only in the accessible name and the tooltip
    // dE 7.5 is past twice the print tolerance (Different, 1 bar); dE 0.4 is Exact (5); dE 3 is Close (3)
    expect(
      screen.getByRole('img', { name: 'Different, level 1 of 5' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Exact, level 5 of 5' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('img', { name: 'Close, level 3 of 5' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Exact')).toBeNull();
    expect(container.querySelector('.meter[data-bars="1"]')).toHaveAttribute(
      'data-tip',
      expect.stringContaining('ΔE00 7.5'),
    );
    expect(
      screen.getByRole('button', { name: '1 colour poorly matched' }),
    ).toBeInTheDocument();
    // a row is the same fixed block whatever it holds: no editor, no options, no slider
    expect(container.querySelector('.inspector')).toBeNull();
    expect(container.querySelector('ul.alts')).toBeNull();
    expect(screen.queryByRole('slider')).toBeNull();
    expect(
      screen.getAllByRole('img', { name: /^Colour to match #/ }),
    ).toHaveLength(3);
    expect(screen.getAllByRole('img', { name: /^Will print #/ })).toHaveLength(
      3,
    );
  });

  it('a target the gamut map moved is called out of reach in the inspector; rows carry only the match bars', async () => {
    const user = userEvent.setup();
    const { container } = setup([
      row({ id: 1, mapped: 6.4 }),
      row({ id: 2, members: [2] }),
    ]);
    expect(screen.queryByTestId('out-of-reach')).toBeNull();
    expect(screen.queryByRole('img', { name: /cannot print/ })).toBeNull();
    const heads = container.querySelectorAll('.rowhead');
    await user.click(heads[0]);
    expect(screen.getByTestId('out-of-reach')).toHaveTextContent(
      'Out of reach',
    );
    await user.click(heads[1]);
    expect(screen.queryByTestId('out-of-reach')).toBeNull();
  });

  it('the area share is in the inspector, with its formats', async () => {
    const user = userEvent.setup();
    const { container } = setup([
      row({ id: 1, area: 0.5 }),
      row({ id: 2, members: [2], area: 0.0123, recipe: R2 }),
      row({ id: 3, members: [3], area: 0.0004, recipe: R2 }),
    ]);
    const share = () =>
      container.querySelector('.inspector .share')!.textContent;
    const heads = container.querySelectorAll('.rowhead');
    await user.click(heads[0]);
    expect(share()).toContain('50% of surface');
    await user.click(heads[1]);
    expect(share()).toContain('1.2% of surface');
    await user.click(heads[2]);
    expect(share()).toContain('<0.1% of surface');
  });

  it('ticking a row calls onSelect without expanding it', async () => {
    const { h, container } = setup([row()]);
    await userEvent.setup().click(container.querySelector('.sel input')!);
    expect(h.onSelect).toHaveBeenCalledWith(1);
    expect(container.querySelector('.row.open')).toBeNull();
  });

  it('reflects selected rows as checked', () => {
    const { container } = setup(
      [row({ id: 1 }), row({ id: 2, members: [2] })],
      [2],
    );
    const boxes = container.querySelectorAll<HTMLInputElement>('.sel input');
    expect([boxes[0].checked, boxes[1].checked]).toEqual([false, true]);
  });

  it('wanted colour picker calls onTarget with an uppercase hex; the hex field takes #abc and rejects junk', async () => {
    const user = userEvent.setup();
    const { h, container } = setup([row()]);
    await user.click(container.querySelector('.rowhead')!);
    fireEvent.change(screen.getByLabelText('Colour to match'), {
      target: { value: '#ff8800' },
    });
    expect(h.onTarget).toHaveBeenLastCalledWith(1, '#FF8800');
    const hex = screen.getByLabelText('Colour to match, hex');
    await user.clear(hex);
    await user.type(hex, 'zz12{Enter}');
    expect(hex).toHaveAttribute('aria-invalid', 'true');
    expect(h.onTarget).toHaveBeenCalledTimes(1);
    await user.clear(hex);
    await user.type(hex, '#1a2{Enter}');
    expect(h.onTarget).toHaveBeenLastCalledWith(1, '#11AA22');
  });

  it('clicking a row selects it and the inspector shows it; the lock does not select; unmerge is in the inspector', async () => {
    const user = userEvent.setup();
    const { h, container, rerender } = setup([row({ members: [1, 2] })]);
    expect(container.querySelector('.inspector')).toBeNull();
    // the lock sits in the row and does not select it
    await user.click(screen.getByRole('button', { name: 'Keep this mix' }));
    expect(h.onLock).toHaveBeenCalledWith(1);
    expect(container.querySelector('.inspector')).toBeNull();
    await user.click(container.querySelector('.rowhead')!);
    expect(container.querySelector('.row.active')).not.toBeNull();
    expect(
      within(container.querySelector('.inspector') as HTMLElement).getByRole(
        'heading',
        { name: 'Colour 1' },
      ),
    ).toBeInTheDocument();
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
    for (const b of screen.getAllByRole('button', { name: 'Keep this mix' }))
      expect(b).toHaveAttribute('aria-pressed', 'true');
    // clicking the selected row again deselects it: the inspector closes
    await user.click(container.querySelector('.rowhead')!);
    expect(container.querySelector('.inspector')).toBeNull();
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
        name: /^After printing/,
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

  it('shows the print-correction badge for a recipe with an observation', async () => {
    C.setObservedHex(recipeKey(R1), '#336699');
    const { container } = setup([row()]);
    // the row itself carries no badge; the inspector says so for the selected row
    expect(container.querySelector('.badge.corr')).toBeNull();
    await userEvent.setup().click(container.querySelector('.rowhead')!);
    const head = container.querySelector('.inshead') as HTMLElement;
    expect(within(head).getByText('matched to your print')).toBeInTheDocument();
    expect(within(head).queryByText('corrected')).toBeNull();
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
        name: /^After printing/,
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
    expect(screen.getByRole('button', { name: 'Show colour' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(
      screen.getByRole('button', { name: 'Hide colour' }),
    ).toBeInTheDocument();
  });

  it('the eye toggles hiding without selecting the row; eye and lock are right-aligned buttons', async () => {
    const user = userEvent.setup();
    const onToggleHidden = vi.fn();
    const { container } = setup2([row()], { onToggleHidden });
    await user.click(screen.getByRole('button', { name: 'Hide colour' }));
    expect(onToggleHidden).toHaveBeenCalledWith(1);
    expect(container.querySelector('.inspector')).toBeNull();
    const btns = container.querySelectorAll('.rowhead > .rowbtns > button');
    expect([...btns].map((b) => b.getAttribute('aria-label'))).toEqual([
      'Hide colour',
      'Keep this mix',
    ]);
  });

  it('a solid part has a see-through control; a paint colour has none', async () => {
    const user = userEvent.setup();
    const onTransparency = vi.fn();
    const { container } = setup2(
      [row({ kind: 'part' }), row({ id: 2, members: [2], kind: 'paint' })],
      { onTransparency, active: 1 },
    );
    expect(container.querySelectorAll('.seethrough')).toHaveLength(1);
    expect(
      screen.getByRole('checkbox', { name: 'Transparent' }),
    ).not.toBeChecked();
    expect(screen.getByText('solid part')).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Transparent' }));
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

  it('shows the see-through badge and unticking clears the setting', async () => {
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
    expect(screen.getByText('transparent')).toBeInTheDocument();
    const box = screen.getByRole('checkbox', { name: 'Transparent' });
    expect(box).toBeChecked();
    await user.click(box);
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
    expect(screen.getByTestId('see-estimate')).toBeInTheDocument();
    expect(
      screen.getByLabelText('Transparency thickness in mm'),
    ).toHaveAttribute('placeholder', '12.3');
    expect(screen.getByText('mm, auto')).toBeInTheDocument();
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
    await user.type(screen.getByLabelText('Transparency thickness in mm'), '3');
    expect(onTransparency).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ thicknessMm: 3 }),
    );
    await user.selectOptions(
      screen.getByLabelText('Transparency background'),
      'black',
    );
    expect(onTransparency).toHaveBeenLastCalledWith(
      1,
      expect.objectContaining({ background: 'black' }),
    );
    await user.selectOptions(
      screen.getByLabelText('Transparency filament'),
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
    expect(screen.getByText('Needs a transparent spool')).toBeInTheDocument();
    expect(screen.getByText('transparent')).toBeInTheDocument();
    expect(screen.queryByTestId('see-estimate')).toBeNull();
  });

  it('a region picked in the viewer (active) shows its colour in the inspector', () => {
    const { container } = setup2([row(), row({ id: 2, members: [2] })], {
      active: 2,
    });
    expect(
      container.querySelector('.row[data-layer="2"].active'),
    ).not.toBeNull();
    expect(container.querySelector('.row[data-layer="1"].active')).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Colour 2' }),
    ).toBeInTheDocument();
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
    const sort = async (name: string) => {
      await user.click(screen.getByRole('button', { name: 'Sort colours' }));
      await user.click(screen.getByRole('menuitemradio', { name }));
    };
    await sort('Largest first');
    expect(ids()).toEqual(['2', '3', '1']);
    await user.click(screen.getByRole('button', { name: 'Sort colours' }));
    expect(
      screen.getByRole('menuitemradio', { name: 'Largest first' }),
    ).toHaveAttribute('aria-checked', 'true');
    await user.click(
      screen.getByRole('menuitemradio', { name: 'Worst match first' }),
    );
    expect(ids()).toEqual(['3', '2', '1']);
    // the far filter lists only the colours the set cannot reach, and toggles back
    const far = screen.getByRole('button', {
      name: '1 colour poorly matched',
    });
    expect(far).toHaveAttribute('aria-pressed', 'false');
    await user.click(far);
    expect(far).toHaveAttribute('aria-pressed', 'true');
    expect(ids()).toEqual(['3']);
    await user.click(far);
    expect(ids()).toEqual(['3', '2', '1']);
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
    await user.click(
      screen.getByRole('button', { name: 'Show all hidden colours' }),
    );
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
        name: /^After printing/,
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
    const el = screen.getByLabelText<HTMLInputElement>('Colour to match');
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
    fireEvent.click(screen.getByRole('button', { name: 'Sort colours' }));
    fireEvent.click(
      screen.getByRole('menuitemradio', { name: 'Worst match first' }),
    );
    const order = () =>
      [...container.querySelectorAll('.row')].map((e) =>
        e.getAttribute('data-layer'),
      );
    expect(order()).toEqual(['2', '1']);
    fireEvent.click(container.querySelector('.row[data-layer="2"] .rowhead')!);
    const el = screen.getByLabelText<HTMLInputElement>('Colour to match');
    dragPicker(el, ['#101010'], false);
    rerender(<PalettePanel rows={mk(9)} {...props} />);
    expect(order()).toEqual(['2', '1']);
    fireEvent.change(el);
    expect(order()).toEqual(['1', '2']);
  });

  it('target picker: a drag sends nothing until it rests or ends, then the newest colour; the swatches follow', () => {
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
    const el = screen.getByLabelText<HTMLInputElement>('Colour to match');
    const swatch = () =>
      el.closest<HTMLElement>('.ui-swatch')!.style.background;
    vi.useFakeTimers();
    try {
      // moving: only the picker's own swatch follows, nothing is solved
      fireEvent.input(el, { target: { value: '#101010' } });
      fireEvent.input(el, { target: { value: '#406080' } });
      expect(seen).toEqual([]);
      expect(swatch()).toBe('rgb(64, 96, 128)');
      // the pointer rests: the newest colour is sent once
      act(() => vi.advanceTimersByTime(PICK_IDLE_MS));
      expect(seen).toEqual(['#406080']);
      // released: the last colour goes at once
      fireEvent.input(el, { target: { value: '#8040c0' } });
      fireEvent.input(el, { target: { value: '#12ab34' } });
      act(() => void el.dispatchEvent(new Event('change')));
      expect(seen).toEqual(['#406080', '#12AB34']);
      act(() => vi.advanceTimersByTime(PICK_IDLE_MS));
      expect(seen).toEqual(['#406080', '#12AB34']);
    } finally {
      vi.useRealTimers();
    }
    expect(el.value).toBe('#12ab34');
    // the row swatch, the inspector swatch and the picker's own swatch follow the row
    for (const sw of screen.getAllByRole('img', {
      name: 'Colour to match #12AB34',
    }))
      expect(sw.style.background).toBe('rgb(18, 171, 52)');
    expect(el.closest<HTMLElement>('.ui-swatch')!.style.background).toBe(
      'rgb(18, 171, 52)',
    );
  });

  it('a see-through part has no tint or distance of its own, also from an older project', () => {
    setup2(
      [
        row({
          kind: 'part',
          transparency: {
            kind: 'tinted',
            tintHex: '#112233',
            attenuationMm: 3,
          },
        }),
      ],
      { onTransparency: vi.fn(), active: 1 },
    );
    expect(screen.queryByLabelText(/Transparency (tint|distance)/)).toBeNull();
  });
});
