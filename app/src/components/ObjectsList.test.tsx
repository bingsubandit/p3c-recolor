// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ObjectsList, type ObjectEntry } from './ObjectsList';

afterEach(cleanup);

const list = (
  objects: ObjectEntry[],
  selected: number | null,
  more: Partial<Parameters<typeof ObjectsList>[0]> = {},
) => {
  const handlers = {
    onSelect: vi.fn(),
    onRemove: vi.fn(),
    onSplit: vi.fn(),
    onFocused: vi.fn(),
  };
  render(
    <ObjectsList
      objects={objects}
      selected={selected}
      {...handlers}
      {...more}
    />,
  );
  return handlers;
};
const split = () => screen.queryByRole('button', { name: 'Split' });
const bin = () => screen.queryByRole('button', { name: 'Remove' });

describe('the objects list', () => {
  it('a lone object that can be split has Split and no bin', () => {
    const on = list([{ id: 1, name: 'vase', splittable: true }], null);
    expect(bin()).toBeNull();
    fireEvent.click(split()!);
    expect(on.onSplit).toHaveBeenCalledWith(1);
    // the button does not also select the row
    expect(on.onSelect).not.toHaveBeenCalled();
  });

  it('of several, only the selected row has Split (if it can be split) and the bin', () => {
    const two = [
      { id: 1, name: 'vase', splittable: true },
      { id: 2, name: 'lid' },
    ];
    list(two, null);
    expect(split()).toBeNull();
    expect(bin()).toBeNull();
    cleanup();
    list(two, 1);
    expect(split()).not.toBeNull();
    expect(bin()).not.toBeNull();
    cleanup();
    list(two, 2);
    expect(split()).toBeNull();
    expect(bin()).not.toBeNull();
  });

  it('gives the row asked for the keyboard focus', () => {
    const on = list(
      [
        { id: 1, name: 'Body' },
        { id: 2, name: 'Lid' },
      ],
      null,
      { focus: 1 },
    );
    expect(document.activeElement).toBe(
      screen.getByRole('button', { name: 'Body' }),
    );
    expect(on.onFocused).toHaveBeenCalled();
  });
});
