// @vitest-environment jsdom
// The inspector of a colour has three sections and each changes only what its heading says (Maia, Dec 12: "it isn't
// clear which control changes the target and which changes the mix"). Real palette state, wired as App wires it.
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { type Row } from '../../src/components/PalettePanel';
import { toggleKeepMix } from '../../src/lib/keepMix';
import { Workspace } from './workspace';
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
  restoreTargets,
  setCustomMix,
  setRecipe,
  solve,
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
    <Workspace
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
      onLock={(id) => {
        const r = toggleKeepMix(pal, groups, id);
        if (r.solve) apply(r.state);
        else setPal(r.state);
      }}
      onUnmerge={() => {}}
      mixFilaments={FILS}
      onCustomMix={(id, r) => setPal(setCustomMix(pal, groups, id, r))}
    />
  );
}

const open = () => userEvent.click(screen.getByText('Colour 1'));

describe('the row', () => {
  it('shows the bordered target and will-print swatches and the mix as a bar with full filament names', () => {
    render(<Harness />);
    const grp = screen.getAllByRole('group', {
      name: 'Colour to match and what will print',
    })[0];
    const sw = within(grp).getAllByRole('img');
    expect(sw).toHaveLength(2);
    expect(sw[0]).toHaveAccessibleName(/^Colour to match #/);
    expect(sw[1]).toHaveAccessibleName(/^Will print #/);
    for (const s of sw) expect(s.parentElement).toHaveClass('ui-split');
    const bar = document.querySelector('.rowtext .mixbar')!;
    expect(bar.getAttribute('aria-label')).toMatch(
      /^(Cyan|Magenta|Yellow|Black|White) \d+ percent(, (Cyan|Magenta|Yellow|Black|White) \d+ percent)*$/,
    );
    // segment tooltips carry the full name and the share; no one-letter codes anywhere
    const tips = [...bar.querySelectorAll('.seg')].map((x) =>
      x.getAttribute('title')!,
    );
    for (const t of tips)
      expect(t).toMatch(/^(Cyan|Magenta|Yellow|Black|White) \d+%$/);
    expect(document.querySelector('.palette')!.textContent).not.toMatch(
      /\b[CMYKW]\d+\b/,
    );
  });
});

describe('Target colour changes only the target', () => {
  it('a typed colour sets the target and the mix is solved again', async () => {
    render(<Harness />);
    await open();
    const before = recipeKey(state.recipes[1]);
    const hex = screen.getByLabelText('Colour to match, hex');
    await userEvent.clear(hex);
    await userEvent.type(hex, '#00AA33{Enter}');
    expect(state.targets[1]).toBe('#00AA33');
    expect(state.targets[2]).toBe(MODEL[2]); // other rows untouched
    expect(recipeKey(state.recipes[1])).not.toBe(before);
    expect(state.locked).toEqual([]);
  });

  it('Reset is there only when the colour differs from the model, and restores it', async () => {
    render(<Harness />);
    await open();
    const reset = () =>
      within(
        document.querySelector('.inspector .wanted') as HTMLElement,
      ).queryByRole('button', { name: 'Reset' });
    expect(reset()).toBeNull(); // nothing to reset
    const optimiser = recipeKey(state.recipes[1]);
    const hex = screen.getByLabelText('Colour to match, hex');
    await userEvent.clear(hex);
    await userEvent.type(hex, '#00AA33{Enter}');
    expect(state.separated).toContain(1);
    // typed back by hand: gone again
    await userEvent.clear(hex);
    await userEvent.type(hex, `${MODEL[1]}{Enter}`);
    expect(reset()).toBeNull();
    await userEvent.clear(hex);
    await userEvent.type(hex, '#00AA33{Enter}');
    await userEvent.click(reset()!);
    expect(state.targets[1]).toBe(MODEL[1]);
    expect(state.separated).not.toContain(1);
    expect(recipeKey(state.recipes[1])).toBe(optimiser);
    expect(reset()).toBeNull();
  });
});

describe("How it's printed changes only the mix", () => {
  it('shows the current mix bar, the sliders, and five options first with the current one marked, more on request', async () => {
    render(<Harness />);
    await open();
    expect(
      screen.getByRole('slider', { name: 'Mix White' }),
    ).toBeInTheDocument();
    expect(document.querySelector('.inspector .mixbar.large')).not.toBeNull();
    const list = screen.getByRole('list', { name: 'Mix options' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(list.querySelector('li.sel')).not.toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(within(list).getAllByRole('listitem').length).toBeGreaterThan(5);
  });

  it('options are sorted by match, best first, each with a meter', async () => {
    render(<Harness />);
    await open();
    const list = screen.getByRole('list', { name: 'Mix options' });
    const bars = within(list)
      .getAllByRole('img', { name: /level \d of 5/ })
      .map((m) => +/level (\d)/.exec(m.getAttribute('aria-label')!)![1]);
    expect(bars).toEqual([...bars].sort((a, b) => b - a));
  });

  it('clicking a mix option uses it and keeps it (locked, custom); the target is unchanged', async () => {
    render(<Harness />);
    await open();
    const list = screen.getByRole('list', { name: 'Mix options' });
    const other = within(list)
      .getAllByRole('listitem')
      .find((li) => !li.classList.contains('sel'))!;
    const btn = within(other as HTMLElement).getByRole('button');
    const wanted = btn.getAttribute('aria-label')!;
    expect(screen.queryByText('mix kept')).toBeNull();
    await userEvent.click(btn);
    expect(wanted).toBe(
      'Use ' +
        state.recipes[1].slots
          .map(
            (s, i) =>
              `${FILS[s - 1].name} ${Math.round(state.recipes[1].ratios[i] * 100)} percent`,
          )
          .join(', '),
    );
    expect(state.targets[1]).toBe(MODEL[1]);
    expect(state.locked).toContain(1);
    expect(state.custom).toContain(1);
    expect(screen.getByText('mix kept')).toBeInTheDocument();
  });

  it('a slider changes the mix, not the target, and keeps it', async () => {
    render(<Harness />);
    await open();
    const slider = screen.getByRole('slider', { name: 'Mix White' });
    const { fireEvent } = await import('@testing-library/react');
    fireEvent.change(slider, { target: { value: '60' } });
    expect((slider as HTMLInputElement).value).toBe('60');
    expect(state.targets[1]).toBe(MODEL[1]);
    expect(state.custom).toContain(1);
    expect(state.locked).toContain(1);
  });
});

describe('The lock: filled means keep this mix', () => {
  const lock = () =>
    within(document.querySelector('.inspector') as HTMLElement).getByRole(
      'button',
      { name: 'Keep this mix' },
    );
  const pickOther = async () => {
    const list = screen.getByRole('list', { name: 'Mix options' });
    const other = within(list)
      .getAllByRole('listitem')
      .find((li) => !li.classList.contains('sel'))!;
    await userEvent.click(within(other as HTMLElement).getByRole('button'));
  };

  it('there is no "Back to automatic" button any more', async () => {
    render(<Harness />);
    await open();
    expect(
      screen.queryByRole('button', { name: 'Back to automatic' }),
    ).toBeNull();
  });

  it('clicking the lock of an automatic colour keeps its mix as it is', async () => {
    render(<Harness />);
    await open();
    const mix = recipeKey(state.recipes[1]);
    expect(lock()).toHaveAttribute('aria-pressed', 'false');
    await userEvent.click(lock());
    expect(lock()).toHaveAttribute('aria-pressed', 'true');
    expect(state.locked).toEqual([1]);
    expect(recipeKey(state.recipes[1])).toBe(mix);
    expect(screen.getByText('mix kept')).toBeInTheDocument();
  });

  it('a hand-set mix locks the row; clicking the lock gives the automatic mix back, target unchanged', async () => {
    render(<Harness />);
    await open();
    const optimiser = recipeKey(state.recipes[1]);
    await pickOther();
    expect(recipeKey(state.recipes[1])).not.toBe(optimiser);
    expect(lock()).toHaveAttribute('aria-pressed', 'true');
    await userEvent.click(lock());
    expect(lock()).toHaveAttribute('aria-pressed', 'false');
    expect(state.locked).toEqual([]);
    expect(state.custom ?? []).toEqual([]);
    expect(recipeKey(state.recipes[1])).toBe(optimiser);
    expect(state.targets[1]).toBe(MODEL[1]);
    expect(screen.queryByText('mix kept')).toBeNull();
  });
});

describe('After printing changes only the prediction of the mix', () => {
  it('is collapsed; a nudge records a correction and leaves target and mix alone', async () => {
    render(<Harness />);
    await open();
    expect(screen.queryByRole('button', { name: 'Lighter' })).toBeNull();
    await userEvent.click(
      screen.getByRole('button', {
        name: /^After printing/,
      }),
    );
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
