// @vitest-environment jsdom
// these tests are about the old built-in spools: their set and its shipped table
import '../helpers/oldTable';
// Swatch photo flow: measured card cells become per-recipe corrections and the palette is solved again (no optics refit).
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi, beforeEach } from 'vitest';
import type { MeasuredNub } from '../../src/lib/calibration/measure';
import { planSwatch, swatchNub } from '../../src/lib/calibration/swatch';
import * as Corr from '../../src/lib/corrections';
import { basePredictedLin, recipeKey } from '../../src/lib/optimizer';
import { linToHex } from '../../src/lib/color';
import './setup';

// a stand-in card marker: its button reports every cell of its card as measured, a bit darker than predicted
vi.mock('../../src/components/CardMarker', async (orig) => {
  const { basePredictedLin: base } = await import('../../src/lib/optimizer');
  const real = await orig<typeof import('../../src/components/CardMarker')>();
  return {
    ...real,
    CardMarker: (p: {
      plan: { nubs: { index: number; recipe: never }[] };
      onMeasured: (m: MeasuredNub[]) => void;
    }) => (
      <button
        onClick={() =>
          p.onMeasured(
            p.plan.nubs.map((n, i) => {
              const lin = base(n.recipe, 90).map((x) => x * 0.8);
              return { index: i, raw: lin, lin } as unknown as MeasuredNub;
            }),
          )
        }
      >
        fake measure
      </button>
    ),
  };
});

import * as Sets from '../../src/lib/sets';
import { CalibrationDialog } from '../../src/components/CalibrationDialog';

afterEach(() => {
  cleanup();
  Corr.clearAll();
});

beforeEach(async () => {
  await Sets.resetSetupForTests({ old: true });
});

describe('swatch photo flow', () => {
  const swatch = () =>
    planSwatch([
      {
        id: 1,
        target: '#336699',
        recipe: { slots: [1, 5], ratios: [0.3, 0.7] },
      },
      {
        id: 2,
        target: '#993366',
        recipe: { slots: [2, 5], ratios: [0.2, 0.8] },
      },
    ])!;

  it('records each measured card cell as a correction, re-solves, and needs no minimum cell count', async () => {
    const user = userEvent.setup();
    const onApplied = vi.fn();
    const sw = swatch();
    render(
      <CalibrationDialog
        onClose={() => {}}
        swatch={sw}
        onApplied={onApplied}
      />,
    );
    const dlg = screen.getByRole('dialog', { name: 'Calibrate' });
    expect(dlg.textContent).not.toMatch(/at least 10/);
    expect(
      screen.queryByRole('button', { name: /Fit and rebuild/ }),
    ).toBeNull();
    const next = screen.getByRole('button', {
      name: 'Next',
    }) as HTMLButtonElement;
    expect(next.disabled).toBe(true);
    await user.click(screen.getByRole('button', { name: 'fake measure' }));
    await user.click(next);
    const apply = screen.getByRole('button', {
      name: 'Apply measured colours',
    }) as HTMLButtonElement;
    const table = screen.getByRole('table', { name: 'Swatch measurements' });
    expect(table.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(Corr.count()).toBe(0);
    // no swatch was exported: the user confirms the listed mixes first
    expect(apply.disabled).toBe(true);
    await user.click(screen.getByLabelText(/mixes on my card/));
    await user.click(apply);
    expect(onApplied).toHaveBeenCalledTimes(1);
    expect(Corr.count()).toBe(2);
    for (const e of sw.entries) {
      const r = swatchNub(sw, e.nub)!.nub.recipe;
      const lin = Corr.getObserved(recipeKey(r))!;
      expect(linToHex(lin)).toBe(
        linToHex(basePredictedLin(r, 90).map((x) => x * 0.8) as never),
      );
    }
  });
});
