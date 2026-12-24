// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { type Row } from '../../src/components/PalettePanel';
import { toggleKeepMix } from '../../src/lib/keepMix';
import { Workspace } from './workspace';
import { assignmentFor, DEFAULT_PARAMS } from '../../src/lib/optimizer';
import {
  buildGroups,
  emptyState,
  groupDe,
  setCustomMix,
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
  { slot: 6, name: 'PETG clear', hex: '#EEEEEE', material: 'PETG' },
];
const areas = { 1: 0.6, 2: 0.4 };

/** Real palette state with the same wiring App uses for the mix editor. */
function Harness({ onState }: { onState?: (s: PaletteState) => void }) {
  const [pal, setPal] = useState<PaletteState>(() => {
    const s = emptyState([1, 2], { 1: '#D8402A', 2: '#3A7BC8' });
    return {
      ...s,
      recipes: solve(s, areas, undefined, { force: true }).recipes,
    };
  });
  onState?.(pal);
  const groups = buildGroups(pal, areas);
  const rows: Row[] = groups.map((g) => ({
    id: g.id,
    members: g.members,
    area: g.area,
    target: g.target,
    recipe: pal.recipes[g.id],
    previewHex: assignmentFor(g.id, pal.recipes[g.id]).previewHex,
    de: groupDe(g, pal, areas, pal.recipes[g.id]),
    locked: g.locked,
    custom: g.custom,
  }));
  return (
    <>
      <Workspace
        rows={rows}
        params={DEFAULT_PARAMS}
        selected={[]}
        onSelect={() => {}}
        onPick={() => {}}
        onTarget={() => {}}
        onLock={(id) =>
          setPal((p) => {
            const r = toggleKeepMix(p, groups, id);
            return r.solve
              ? {
                  ...r.state,
                  recipes: {
                    ...r.state.recipes,
                    ...solve(r.state, areas).recipes,
                  },
                }
              : r.state;
          })
        }
        onUnmerge={() => {}}
        mixFilaments={FILS}
        onCustomMix={(id, r) => setPal(setCustomMix(pal, groups, id, r))}
      />
      <button
        onClick={() =>
          setPal((p) => ({
            ...p,
            recipes: solve(p, areas, undefined, { force: true }).recipes,
          }))
        }
      >
        Re-optimise all
      </button>
    </>
  );
}

const open = async () => {
  await userEvent.click(screen.getByText('Colour 1'));
};
const lock = () =>
  within(document.querySelector('.inspector') as HTMLElement).getByRole(
    'button',
    {
      name: 'Keep this mix',
    },
  );
const slider = (name: string) =>
  screen.getByRole('slider', { name: `Mix ${name}` }) as HTMLInputElement;
// the inspector header shows what will print and its match; both follow the sliders
const swatch = () =>
  (
    within(document.querySelector('.inshead') as HTMLElement).getByRole('img', {
      name: /^Will print/,
    }) as HTMLElement
  ).style.background;
// the dE00 number is in the meter's tooltip
const de = () =>
  document.querySelector('.insmatch .meter')!.getAttribute('data-tip');

describe('custom mix editor', () => {
  it('one slider per filament of the same material, all showing the current mix', async () => {
    render(<Harness />);
    await open();
    // the PETG filament is a different material: no slider
    expect(screen.queryByRole('slider', { name: 'Mix PETG clear' })).toBeNull();
    const sum = FILS.slice(0, 5)
      .map((f) => +slider(f.name).value)
      .reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
  });

  it('dragging updates the swatch and the match; sliders still sum to 100', async () => {
    render(<Harness />);
    await open();
    const sw0 = swatch();
    const de0 = de();
    fireEvent.change(slider('White'), { target: { value: '60' } });
    expect(slider('White').value).toBe('60');
    expect(swatch()).not.toBe(sw0);
    expect(de()).not.toBe(de0);
    const sum = FILS.slice(0, 5)
      .map((f) => +slider(f.name).value)
      .reduce((a, b) => a + b, 0);
    expect(sum).toBe(100);
  });

  it('a hand-set mix locks the row; Re-optimise keeps it', async () => {
    render(<Harness />);
    await open();
    expect(lock()).toHaveAttribute('aria-pressed', 'false');
    fireEvent.change(slider('White'), { target: { value: '60' } });
    expect(lock()).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByText('Mix kept. Click the lock for automatic.'),
    ).toBeTruthy();
    const before = slider('White').value;
    await userEvent.click(screen.getByText('Re-optimise all'));
    expect(slider('White').value).toBe(before);
    expect(lock()).toHaveAttribute('aria-pressed', 'true');
  });

  it('a fourth filament cannot be raised; clicking the lock unlocks and re-solves', async () => {
    let state!: PaletteState;
    render(<Harness onState={(s) => (state = s)} />);
    await open();
    const optimiser = JSON.stringify(state.recipes[1]);
    fireEvent.change(slider('White'), { target: { value: '40' } });
    fireEvent.change(slider('Black'), { target: { value: '20' } });
    fireEvent.change(slider('Cyan'), { target: { value: '20' } });
    const nonzero = FILS.slice(0, 5).filter((f) => +slider(f.name).value > 0);
    expect(nonzero.length).toBeLessThanOrEqual(3);
    for (const f of FILS.slice(0, 5))
      if (+slider(f.name).value === 0)
        expect(slider(f.name).disabled).toBe(nonzero.length >= 3);
    await userEvent.click(lock());
    expect(
      screen.queryByText('Mix kept. Click the lock for automatic.'),
    ).toBeNull();
    expect(state.locked).toEqual([]);
    expect(JSON.stringify(state.recipes[1])).toBe(optimiser);
  });
});
