// @vitest-environment jsdom
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilamentPicker } from '../../src/components/FilamentPicker';
import type { SetFilament } from '../../src/lib/filaments';
import { resetFullOpenPrintTag } from '../../src/lib/filaments/openprinttag';
import './setup';

const fullText = readFileSync(
  resolve(process.cwd(), 'public/openprinttag-full.json'),
  'utf8',
);
const current = {
  slot: 5,
  name: 'White',
  hex: '#FFFFFF',
  td: 1,
} as SetFilament;

type Gate = { resolve: () => void; reject: () => void };
let gates: Gate[];
const fetchMock = vi.fn();

beforeEach(() => {
  gates = [];
  fetchMock.mockReset();
  fetchMock.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        gates.push({
          resolve: () =>
            resolve({
              ok: true,
              status: 200,
              json: async () => JSON.parse(fullText),
            }),
          reject: () => reject(new TypeError('offline')),
        });
      }),
  );
  vi.stubGlobal('fetch', fetchMock);
  resetFullOpenPrintTag();
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetFullOpenPrintTag();
});

const open = () =>
  render(
    <FilamentPicker
      slot={5}
      current={current}
      canRemove={false}
      onApply={vi.fn()}
      onRemove={vi.fn()}
      onClose={vi.fn()}
    />,
  );
const rows = () =>
  within(
    screen.getByRole('list', { name: 'Matching filaments' }),
  ).queryAllByRole('button');

describe('FilamentPicker full list', () => {
  it('shows the short list at once, then finds a brand only the full list has, keeping query and focus', async () => {
    const user = userEvent.setup();
    open();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const box = screen.getByLabelText('Search filaments');
    await user.type(box, 'fiberlogy');
    expect(rows()).toHaveLength(0);
    await act(async () => gates[0].resolve());
    expect(
      await screen.findAllByRole('button', { name: /^Fiberlogy / }),
    ).not.toHaveLength(0);
    expect(box).toHaveValue('fiberlogy');
    expect(box).toHaveFocus();
    expect(screen.queryByText(/couldn't be loaded/)).toBeNull();
  });

  it('keeps the rows on screen in place when the full list arrives', async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByLabelText('Search filaments'), 'pla basic');
    const before = rows().map((b) => b.getAttribute('aria-label'));
    expect(before.length).toBeGreaterThan(0);
    await act(async () => gates[0].resolve());
    await screen.findByText(/filaments, showing the first 60/);
    const after = rows().map((b) => b.getAttribute('aria-label'));
    expect(after.slice(0, before.length)).toEqual(before);
  });

  it('shows one line and a retry when the fetch fails, keeps the short list, and recovers', async () => {
    const user = userEvent.setup();
    open();
    await user.type(screen.getByLabelText('Search filaments'), 'prusament');
    const n = rows().length;
    expect(n).toBeGreaterThan(0);
    await act(async () => gates[0].reject());
    expect(
      await screen.findByText(
        "Showing the short list. The full list couldn't be loaded.",
        { exact: false },
      ),
    ).toBeInTheDocument();
    expect(rows()).toHaveLength(n);
    expect(screen.getByLabelText('Search filaments')).toHaveValue('prusament');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => gates[1].resolve());
    await vi.waitFor(() =>
      expect(screen.queryByText(/couldn't be loaded/)).toBeNull(),
    );
    await user.clear(screen.getByLabelText('Search filaments'));
    await user.type(screen.getByLabelText('Search filaments'), 'fiberlogy');
    expect(
      await screen.findAllByRole('button', { name: /^Fiberlogy / }),
    ).not.toHaveLength(0);
  });

  it('does not fetch again for a second picker once loaded', async () => {
    const { unmount } = open();
    await act(async () => gates[0].resolve());
    await vi.waitFor(() =>
      expect(screen.getByLabelText('Brand')).toBeInTheDocument(),
    );
    unmount();
    open();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
