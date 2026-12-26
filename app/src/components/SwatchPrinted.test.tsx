// @vitest-environment jsdom
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import JSZip from 'jszip';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import { hexToLin } from '../lib/color';
import {
  importSwatchPlan,
  printedSwatches,
  recordPrintedSwatch,
} from '../lib/calibration/cardPlanStore';
import {
  buildSwatchPrint,
  planSwatch,
  SWATCH_PLAN_FILE,
  swatchId,
  swatchLegendMarkdown,
  type SwatchColor,
} from '../lib/calibration/swatch';
import * as Corr from '../lib/corrections';
import { BUILTIN_SET } from '../lib/filaments';
import * as Sets from '../lib/sets';
import { exportUserStateText, readUserStateFile } from '../lib/userState/file';
import { recipeKey } from '../lib/optimizer';
import { CalibrationDialog } from './CalibrationDialog';
import { saveSwatch } from './SwatchPrint';

vi.mock('../lib/download', () => ({
  saveFile: vi.fn(async (filename: string) => ({ filename })),
}));
// the photo step, without a photo: one reading for the first cell of the card
vi.mock('./CardPhotos', () => ({
  CardPhotos: ({
    onMeasured,
  }: {
    onMeasured: (n: { index: number; lin: number[] }[]) => void;
  }) => (
    <button
      onClick={() => onMeasured([{ index: 0, lin: hexToLin('#808080') }])}
    >
      read photo
    </button>
  ),
}));

afterEach(async () => {
  cleanup();
  Corr.clearAll();
  localStorage.clear();
  await Sets.resetSetupForTests({ old: true });
});

const colour = (ratio: number): SwatchColor => ({
  id: 1,
  target: '#aabbcc',
  recipe: { slots: [1, 5], ratios: [ratio, 1 - ratio] },
});

beforeEach(async () => {
  await Sets.resetSetupForTests({ old: true });
});

describe('photo of a printed swatch', () => {
  it('records under the printed recipe after the palette changed', async () => {
    const printed = colour(0.4),
      today = colour(0.6);
    await saveSwatch(planSwatch([printed])!, 'duck');
    render(
      <CalibrationDialog onClose={() => {}} swatch={planSwatch([today])} />,
    );
    fireEvent.click(screen.getByText('read photo'));
    fireEvent.click(screen.getByText('Next'));
    fireEvent.click(screen.getByText('Apply measured colours'));
    expect(Corr.isCorrected(recipeKey(today.recipe))).toBe(false);
    expect(Corr.isCorrected(recipeKey(printed.recipe))).toBe(true);
  });
});

/** Read the (stand-in) photo and go on to the result step. */
const readAndNext = () => {
  fireEvent.click(screen.getByText('read photo'));
  fireEvent.click(screen.getByText('Next'));
};
const apply = () =>
  screen.getByText('Apply measured colours') as HTMLButtonElement;
const dialog = (current: ReturnType<typeof planSwatch>) =>
  render(<CalibrationDialog onClose={() => {}} swatch={current} />);

describe('which swatch a photo is read as', () => {
  it('keeps the printed mixes when the palette yields none, and lets the user pick', () => {
    const a = planSwatch([colour(0.4)])!,
      b = planSwatch([colour(0.6), { ...colour(0.2), id: 2 }])!;
    recordPrintedSwatch(a, new Date('2026-12-01T10:00:00Z'));
    recordPrintedSwatch(b, new Date('2026-12-02T10:00:00Z'));
    dialog(null);
    expect(screen.getByTestId('swatch-source').textContent).toContain(
      '2 mixes',
    );
    fireEvent.change(screen.getByLabelText('Printed swatch'), {
      target: { value: swatchId(a) },
    });
    expect(screen.getByTestId('swatch-source').textContent).toContain('1 mix,');
    readAndNext();
    fireEvent.click(apply());
    expect(Corr.isCorrected(recipeKey(colour(0.4).recipe))).toBe(true);
  });

  it('asks to confirm the listed mixes when none is saved', () => {
    dialog(planSwatch([colour(0.6)]));
    readAndNext();
    expect(screen.getByTestId('swatch-unsaved').textContent).toContain('60%');
    expect(apply().disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/mixes on my card/));
    expect(apply().disabled).toBe(false);
  });

  it('offers the one-cell layout of an older one-mix swatch', () => {
    dialog(planSwatch([colour(0.6)]));
    expect(
      screen.getByTestId('card-example').querySelectorAll('rect').length,
    ).toBeGreaterThan(0);
    const cells = () => screen.getByText(/only one patch/);
    fireEvent.click(cells());
    expect(planSwatch([colour(0.6)], 1)!.cards[0].plan.cols).toBe(1);
    readAndNext();
    fireEvent.click(screen.getByLabelText(/mixes on my card/));
    fireEvent.click(apply());
    expect(Corr.isCorrected(recipeKey(colour(0.6).recipe))).toBe(true);
  });

  it('records nothing from a swatch printed with other filaments', async () => {
    recordPrintedSwatch(planSwatch([colour(0.4)])!);
    const other = structuredClone(BUILTIN_SET);
    await Sets.saveSet({
      ...other,
      id: 'other',
      name: 'Other',
      builtin: undefined,
      filaments: other.filaments.map((f) =>
        f.slot === 1 ? { ...f, name: 'Teal', brand: 'Other' } : f,
      ),
    });
    dialog(null);
    fireEvent.change(screen.getByLabelText('Printed swatch'), {
      target: { value: printedSwatches()[0].id },
    });
    expect(screen.getByTestId('swatch-other-set').textContent).toContain(
      'slot 1, now Teal',
    );
    expect(screen.queryByText('Apply measured colours')).toBeNull();
  });

  it('offers no legend download', () => {
    dialog(planSwatch([colour(0.6)]));
    expect(screen.queryByText(/legend/i)).toBeNull();
    expect(printedSwatches()).toEqual([]);
  });

  it('keeps the plan exported from the dialog, without losing the reading', async () => {
    dialog(planSwatch([colour(0.6)]));
    fireEvent.click(screen.getByText('read photo'));
    fireEvent.click(screen.getByText('Back'));
    fireEvent.click(screen.getByText('Download card'));
    await waitFor(() => expect(printedSwatches()).toHaveLength(1));
    fireEvent.click(screen.getByText('Next', { selector: 'button' }));
    fireEvent.click(screen.getByText('Next', { selector: 'button' }));
    await waitFor(() => expect(apply().disabled).toBe(false));
  });
});

describe('a swatch plan on another device', () => {
  const plan = () =>
    planSwatch([colour(0.4), { ...colour(0.7), id: 2, members: [2, 3] }])!;

  it('loads from the legend and from the 3MF with the same name', async () => {
    const s = plan();
    const { bytes } = await buildSwatchPrint(s);
    expect((await JSZip.loadAsync(bytes)).file(SWATCH_PLAN_FILE)).toBeTruthy();
    for (const [name, data] of [
      ['x_swatch_legend.md', swatchLegendMarkdown(s)],
      ['x_swatch.3mf', bytes],
    ] as const) {
      localStorage.clear();
      expect(await importSwatchPlan(name, data)).toBe(swatchId(s));
      const [rec] = printedSwatches();
      expect(rec.imported).toBe(true);
      expect(rec.plan.entries.map((e) => e.nub)).toEqual(
        s.entries.map((e) => e.nub),
      );
    }
    await expect(importSwatchPlan('a.md', '# nothing')).rejects.toThrow(
      /does not say which swatch/,
    );
  });

  it('travels in the setup file', async () => {
    recordPrintedSwatch(plan());
    const state = readUserStateFile(await exportUserStateText());
    expect(state.printedSwatches?.map((r) => r.id)).toEqual([swatchId(plan())]);
  });
});
