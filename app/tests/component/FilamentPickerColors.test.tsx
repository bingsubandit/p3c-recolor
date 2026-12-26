// @vitest-environment jsdom
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FilamentPicker } from '../../src/components/FilamentPicker';
import type { SetFilament } from '../../src/lib/filaments';
import { resetFilamentColors } from '../../src/lib/filaments/filamentcolors';
import { resetFullOpenPrintTag } from '../../src/lib/filaments/openprinttag';
import './setup';

const read = (f: string) =>
  readFileSync(resolve(process.cwd(), 'public', f), 'utf8');
const fullText = read('openprinttag-full.json');
const fc = JSON.parse(read('filamentcolors.json'));
const current = {
  slot: 2,
  name: 'White',
  hex: '#FFFFFF',
  td: 1,
} as SetFilament;

let colorsOk: boolean;
const fetchMock = vi.fn(async (url: string) => {
  if (String(url).includes('filamentcolors'))
    return colorsOk
      ? ({ ok: true, status: 200, json: async () => fc } as Response)
      : ({ ok: false, status: 500 } as Response);
  return {
    ok: true,
    status: 200,
    json: async () => JSON.parse(fullText),
  } as Response;
});

beforeEach(() => {
  colorsOk = true;
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  resetFullOpenPrintTag();
  resetFilamentColors();
});
afterEach(() => {
  vi.unstubAllGlobals();
  resetFullOpenPrintTag();
  resetFilamentColors();
});

const attached = fc.attach.find(
  (r: [string, string, string, number, number]) => r[0] === 'SUNLU' && !r[4],
);
const own100 = fc.entries.find((r: number[]) => r[5] === 1);

const open = (onApply = vi.fn()) => {
  render(
    <FilamentPicker
      slot={2}
      current={current}
      canRemove={false}
      onApply={onApply}
      onRemove={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  // TD and its source are shown on demand
  fireEvent.click(screen.getByRole('checkbox', { name: 'Show TD' }));
  return onApply;
};
const list = () => screen.getByRole('list', { name: 'Matching filaments' });

describe('FilamentPicker with filamentcolors TDs', () => {
  it('shows the source of a TD taken from filamentcolors and fills it on picking', async () => {
    const user = userEvent.setup();
    const onApply = open();
    await user.type(
      screen.getByLabelText('Search filaments'),
      `sunlu ${attached[2]}`,
    );
    const row = await within(list()).findByRole('button', {
      name: `SUNLU ${attached[2]}`,
    });
    await vi.waitFor(() =>
      expect(row.textContent).toContain('filamentcolors.xyz (community)'),
    );
    expect(row.textContent).toContain(`TD ${attached[3]}`);
    await user.click(
      within(list()).getByRole('button', { name: `SUNLU ${attached[2]}` }),
    );
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({ td: attached[3], tdSource: 'filamentcolors' }),
    );
  });

  it('labels the top of the scale as at least 100 and carries the flag', async () => {
    const user = userEvent.setup();
    const onApply = open();
    const name = own100[2] as string;
    await user.type(screen.getByLabelText('Search filaments'), name);
    const row = await within(list()).findByRole('button', {
      name: new RegExp(`${name}$`),
    });
    await vi.waitFor(() =>
      expect(row.textContent).toContain('TD at least 100'),
    );
    await user.click(row);
    expect(onApply).toHaveBeenCalledWith(
      expect.objectContaining({
        td: 100,
        tdAtLeast: true,
        tdSource: 'filamentcolors',
      }),
    );
  });

  it('works as before, with no TD from it and no error note, when the file cannot load', async () => {
    colorsOk = false;
    const user = userEvent.setup();
    open();
    await user.type(
      screen.getByLabelText('Search filaments'),
      `sunlu ${attached[2]}`,
    );
    const row = await within(list()).findByRole('button', {
      name: `SUNLU ${attached[2]}`,
    });
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(row.textContent).toContain('TD unknown');
    expect(row.textContent).not.toContain('filamentcolors');
    expect(screen.queryByText(/full list failed to load/)).toBeNull();
  });
});
