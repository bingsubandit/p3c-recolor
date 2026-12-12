// @vitest-environment jsdom
// The expanded row has three sections and each changes only what its heading says (Maia, Dec 12: "it isn't
// clear which control changes the target and which changes the mix"). Real palette state, wired as App wires it.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { PalettePanel, type Row } from '../../src/components/PalettePanel';
import * as C from '../../src/lib/corrections';
import {
  assignmentFor,
  DEFAULT_PARAMS,
  recipeKey,
} from '../../src/lib/optimizer';
import {
  buildGroups,
  editTarget,
  emptyState,
  groupDe,
  meanTarget,
  resetCustomMix,
  restoreTargets,
  setCustomMix,
  setRecipe,
  solve,
  toggleLock,
  type PaletteState,
} from '../../src/lib/palette';
import './setup';

const FILS = [
  { slot: 1, name: 'Cyan', hex: '#0086D6' },
  { slot: 2, name: 'Magenta', hex: '#EC008C' },
  { slot: 3, name: 'Yellow', hex: '#F4EE2A' },
  { slot: 4, name: 'Black', hex: '#101010' },
  { slot: 5, name: 'White', hex: '#FFFFFF' },
];
const MODEL = { 1: '#D8402A', 2: '#3A7BC8' };
const areas = { 1: 0.6, 2: 0.4 };

let state!: PaletteState;
function Harness() {
  const [pal, setPal] = useState<PaletteState>(() => {
    const s = emptyState([1, 2], MODEL);
    return {
      ...s,
      recipes: solve(s, areas, undefined, { force: true }).recipes,
    };
  });
  state = pal;
  const groups = buildGroups(pal, areas);
  const apply = (n: PaletteState) =>
    setPal({ ...n, recipes: solve(n, areas).recipes });
  const rows: Row[] = groups.map((g) => ({
    id: g.id,
    members: g.members,
    area: g.area,
    target: g.target,
    modelTarget: meanTarget(g.members, MODEL, areas),
    recipe: pal.recipes[g.id],
    previewHex: assignmentFor(g.id, pal.recipes[g.id]).previewHex,
    de: groupDe(g, pal, areas, pal.recipes[g.id]),
    locked: g.locked,
    custom: g.custom,
  }));
  return (
    <PalettePanel
      rows={rows}
      params={DEFAULT_PARAMS}
      selected={[]}
      onSelect={() => {}}
      onPick={(id, r) => setPal(setRecipe(pal, groups, id, r))}
      onTarget={(id, hex) => {
        const g = groups.find((x) => x.id === id)!;
        apply(editTarget(pal, g.members, hex));
      }}
      onResetTarget={(id) => {
        const g = groups.find((x) => x.id === id)!;
        apply(restoreTargets(pal, g.members, MODEL));
      }}
      onLock={(id) => setPal(toggleLock(pal, groups, id))}
      onUnmerge={() => {}}
      mixFilaments={FILS}
      onCustomMix={(id, r) => setPal(setCustomMix(pal, groups, id, r))}
      onResetMix={(id) => apply(resetCustomMix(pal, groups, id))}
    />
  );
}

const open = () => userEvent.click(screen.getAllByText(/#1/)[0]);
const names = (r: { slots: number[]; ratios: number[] }) =>
  r.slots.map((s) => FILS[s - 1].name);

describe('the row header', () => {
  it('shows two labelled, bordered swatches and the recipe with filament names', () => {
    render(<Harness />);
    const grp = screen.getAllByRole('group', {
      name: 'Target colour and what will print',
    })[0];
    expect(within(grp).getByText('Target colour')).toBeInTheDocument();
    expect(within(grp).getByText('Will print')).toBeInTheDocument();
    for (const sw of within(grp).getAllByRole('img'))
      expect(sw).toHaveClass('bordered');
    const text = document.querySelector('.rowtext .recipe')!.textContent!;
    expect(text).toMatch(/(Cyan|Magenta|Yellow|Black|White) \d+%/);
    expect(text).not.toMatch(/\b[CMYKW] \d+%/);
  });
});

describe('Target colour changes only the target', () => {
  it('a typed colour sets the target and the mix is solved again', async () => {
    render(<Harness />);
    await open();
    const before = recipeKey(state.recipes[1]);
    const hex = screen.getByLabelText('Target colour hex');
    await userEvent.clear(hex);
    await userEvent.type(hex, '#00AA33{Enter}');
    expect(state.targets[1]).toBe('#00AA33');
    expect(state.targets[2]).toBe(MODEL[2]); // other rows untouched
    expect(recipeKey(state.recipes[1])).not.toBe(before);
    expect(state.locked).toEqual([]);
  });

  it('Back to model colour restores the model colour, unpins and re-solves', async () => {
    render(<Harness />);
    await open();
    const back = screen.getByRole('button', { name: 'Back to model colour' });
    expect(back).toBeDisabled(); // nothing to go back from
    const optimiser = recipeKey(state.recipes[1]);
    const hex = screen.getByLabelText('Target colour hex');
    await userEvent.clear(hex);
    await userEvent.type(hex, '#00AA33{Enter}');
    expect(state.separated).toContain(1);
    expect(back).toBeEnabled();
    await userEvent.click(back);
    expect(state.targets[1]).toBe(MODEL[1]);
    expect(state.separated).not.toContain(1);
    expect(recipeKey(state.recipes[1])).toBe(optimiser);
    expect(back).toBeDisabled();
  });
});

describe("How it's printed changes only the mix", () => {
  it('shows five mix options first, the current one marked, more on request', async () => {
    render(<Harness />);
    await open();
    const list = screen.getByRole('list', { name: 'Mix options' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(list.querySelector('li.sel')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(5);
  });

  it('clicking a mix option uses it and locks the row as custom; the target is unchanged', async () => {
    render(<Harness />);
    await open();
    const list = screen.getByRole('list', { name: 'Mix options' });
    const other = within(list)
      .getAllByRole('listitem')
      .find((li) => !li.classList.contains('sel'))!;
    const wanted = other.querySelector('.recipe')!.textContent!;
    await userEvent.click(within(other as HTMLElement).getByRole('button'));
    expect(names(state.recipes[1]).join(' ')).toBeTruthy();
    expect(
      state.recipes[1].slots
        .map(
          (s, i) =>
            `${FILS[s - 1].name} ${Math.round(state.recipes[1].ratios[i] * 100)}%`,
        )
        .join(' · '),
    ).toBe(wanted);
    expect(state.targets[1]).toBe(MODEL[1]);
    expect(state.locked).toContain(1);
    expect(state.custom).toContain(1);
    expect(screen.getByText('custom mix')).toBeInTheDocument();
  });

  it('Fine-tune is collapsed until asked and changes the mix, not the target', async () => {
    render(<Harness />);
    await open();
    expect(screen.queryByRole('slider', { name: 'Mix White' })).toBeNull();
    await userEvent.click(
      screen.getByRole('button', { name: 'Fine-tune mix' }),
    );
    const slider = screen.getByRole('slider', { name: 'Mix White' });
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(slider, { target: { value: '60' } });
    expect((slider as HTMLInputElement).value).toBe('60');
    expect(state.targets[1]).toBe(MODEL[1]);
    expect(state.custom).toContain(1);
  });

  it('Back to automatic unlocks and gives the optimiser mix back, target unchanged', async () => {
    render(<Harness />);
    await open();
    const auto = screen.getByRole('button', { name: 'Back to automatic' });
    expect(auto).toBeDisabled();
    const optimiser = recipeKey(state.recipes[1]);
    const list = screen.getByRole('list', { name: 'Mix options' });
    const other = within(list)
      .getAllByRole('listitem')
      .find((li) => !li.classList.contains('sel'))!;
    await userEvent.click(within(other as HTMLElement).getByRole('button'));
    expect(auto).toBeEnabled();
    await userEvent.click(auto);
    expect(state.locked).toEqual([]);
    expect(state.custom ?? []).toEqual([]);
    expect(recipeKey(state.recipes[1])).toBe(optimiser);
    expect(state.targets[1]).toBe(MODEL[1]);
  });
});

describe('After printing changes only the prediction of the mix', () => {
  it('is collapsed; a nudge records a correction, leaves target and mix alone, and is explained', async () => {
    render(<Harness />);
    await open();
    expect(screen.queryByRole('button', { name: 'Lighter' })).toBeNull();
    await userEvent.click(
      screen.getByRole('button', {
        name: /After printing: my print looks different/,
      }),
    );
    expect(
      screen.getByText(/does not change the wanted colour/),
    ).toBeInTheDocument();
    const key = recipeKey(state.recipes[1]);
    const mix = key;
    const grid = screen.getByRole('group', { name: 'Nudge the print colour' });
    expect(within(grid).getAllByRole('button')).toHaveLength(6);
    expect(C.isCorrected(key)).toBe(false);
    await userEvent.click(
      within(grid).getByRole('button', { name: 'Lighter' }),
    );
    expect(C.isCorrected(key)).toBe(true);
    expect(state.targets[1]).toBe(MODEL[1]);
    expect(recipeKey(state.recipes[1])).toBe(mix);
    expect(state.locked).toEqual([]);
  });
});
