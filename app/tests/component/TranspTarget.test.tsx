// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  orderRows,
  rowFar,
  seeSwatch,
  wantedDark,
  type Row,
} from '../../src/components/PalettePanel';
import type { Recipe } from '../../src/lib/types';
import { SplitSwatch } from '../../src/ui';
import { Workspace } from './workspace';
import { DEFAULT_PARAMS } from '../../src/lib/optimizer';
import './setup';

const R: Recipe = { slots: [1], ratios: [1] };
const part = (
  id: number,
  percent: number,
  reached: number,
  over: Partial<Row> = {},
): Row => ({
  id,
  members: [id],
  area: 0.5,
  target: '#4F8FD0',
  recipe: R,
  previewHex: '#4F8FD0',
  previewDark: reached ? '#335577' : undefined,
  de: 0.5,
  locked: false,
  kind: 'part',
  transparency: percent ? { kind: 'clear', percent } : undefined,
  seeThrough: percent
    ? {
        candidates: reached ? [{ slot: 2, name: 'Clear' }] : [],
        slot: reached ? 2 : undefined,
        wish: percent,
        reached,
      }
    : undefined,
  ...over,
});

const list = (rows: Row[]) =>
  render(
    <Workspace
      rows={rows}
      params={DEFAULT_PARAMS}
      selected={[]}
      onSelect={() => {}}
      onPick={() => {}}
      onTarget={() => {}}
      onLock={() => {}}
      onUnmerge={() => {}}
    />,
  );

describe('the transparency of the target beside the print', () => {
  it('both halves are over the checker, and say both percentages', () => {
    const r = part(1, 50, 22);
    render(
      <SplitSwatch
        model={r.target}
        print={r.previewHex}
        printDark={r.previewDark}
        {...seeSwatch(r)}
      />,
    );
    const model = screen.getByRole('img', {
      name: 'Colour to match #4F8FD0, 50 percent transparent',
    });
    const print = screen.getByRole('img', {
      name: 'Will print #4F8FD0, 22 percent transparent',
    });
    for (const half of [model, print]) expect(half).toHaveClass('ui-checker');
    expect(model.style.getPropertyValue('--checker-light')).toBe(r.target);
    expect(model.style.getPropertyValue('--checker-dark')).toBe(
      wantedDark(r.target, 50),
    );
  });

  it('without a transparent filament the print half is solid beside a see-through model half', () => {
    const r = part(1, 50, 0);
    render(
      <SplitSwatch model={r.target} print={r.previewHex} {...seeSwatch(r)} />,
    );
    expect(screen.getByRole('img', { name: /Colour to match/ })).toHaveClass(
      'ui-checker',
    );
    const print = screen.getByRole('img', { name: /Will print .*, 0 percent/ });
    expect(print).not.toHaveClass('ui-checker');
  });

  it('an opaque target keeps its plain swatch', () => {
    const r = part(1, 0, 0);
    expect(seeSwatch(r)).toEqual({});
  });

  it('the row shows wanted and reached only where they look different', () => {
    list([part(1, 50, 22), part(2, 50, 50, { members: [2] })]);
    const off = screen.getByRole('img', {
      name: 'Transparency 50 percent wanted, print reaches 22 percent',
    });
    expect(off.textContent!.replace(/\s/g, '')).toBe('50%22%');
    const same = screen.getByRole('img', {
      name: 'Transparency 50 percent',
    });
    expect(within(same).getByText('50%')).toBeInTheDocument();
    expect(same.textContent!.trim()).toBe('50%');
  });

  it('counts in the worst-match sort and the far filter', () => {
    const rows = [part(1, 50, 50), part(2, 50, 0)];
    expect(rows.map(rowFar)).toEqual([false, true]);
    expect(orderRows(rows, 'match').map((r) => r.id)).toEqual([2, 1]);
  });
});
