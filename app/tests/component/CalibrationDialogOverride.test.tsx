// @vitest-environment jsdom
// "Fit anyway": the fit, and the readings saved with it, use the cells the dialog accepts when the button is pressed.
// The photo step, the coverage and the fit are stood in for; a blocking photo issue names half of the cells.
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalibrationDialog } from '../../src/components/CalibrationDialog';
import type { CardPhotosProps } from '../../src/components/CardPhotos';
import { planCard } from '../../src/lib/calibration/card';
import type { QualityIssue } from '../../src/lib/calibration/photoQuality';
import * as Sets from '../../src/lib/sets';
import './setup';

const CELLS = planCard().cells;
const ALL = planCard().nubs.map((n) => n.index);
const FLAGGED = ALL.slice(0, CELLS / 2);

type Report = (issues: QualityIssue[]) => void;
/** Report a photo's cells and issues, as CardPhotos does when a photo has been read (both in one commit). */
let report: Report;
vi.mock('../../src/components/CardPhotos', () => ({
  CardPhotos: ({ onMeasured, onPhotos, onQuality }: CardPhotosProps) => {
    const send: Report = (issues) => {
      const nubs = ALL.map((index) => ({
        index,
        raw: [0.3, 0.3, 0.3] as [number, number, number],
        lin: [0.3, 0.3, 0.3] as [number, number, number],
      }));
      onMeasured(nubs);
      onPhotos?.([nubs], []);
      onQuality?.(issues);
    };
    report = send;
    useEffect(() => send([]), []);
    return null;
  },
}));

const used: { coverage?: number[]; fit?: number; saved?: number[] } = {};
/** the filaments the coverage stand-in calls determined: not all, so the fit takes every accepted cell */
let determined = [0, 1];
vi.mock('../../src/lib/calibration/cardCoverageRun', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/calibration/cardCoverageRun')>()),
  // the two Monte Carlo estimates before the fit: any model will do
  cleanEstimate: async () =>
    (await import('../../src/lib/calibration/store')).currentModel(),
  runCoverage: async (
    _model: unknown,
    _plan: unknown,
    accepted: ReadonlySet<number>,
  ) => {
    used.coverage = [...accepted].sort((a, b) => a - b);
    return { accepted: { calibrated: determined, materials: [] } };
  },
}));
vi.mock('../../src/lib/calibration/inputs', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/calibration/inputs')>()),
  cleanStartModel: async (model: unknown) => model,
}));
vi.mock('../../src/lib/calibration/fit', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/calibration/fit')>()),
  fitAndBake: async (model: unknown, obs: unknown[], table: unknown) => {
    used.fit = obs.length;
    return {
      fit: { model },
      table,
      summary: { before: 3, after: 1, perFilament: [] },
    };
  },
}));

beforeEach(() => {
  determined = [0, 1];
  vi.spyOn(Sets, 'recordFit').mockImplementation(async (...args) => {
    used.saved = args[5]?.readings.map((r) => r.cell).sort((a, b) => a - b);
  });
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  delete used.coverage;
  delete used.fit;
  delete used.saved;
  localStorage.clear();
  await Sets.resetSetupForTests();
});

const block: QualityIssue = {
  code: 'cell-unreadable',
  severity: 'block',
  nubs: FLAGGED,
  message: 'half the cells could not be read from this photo',
  retake: 'retake',
};

/**
 * The photo step. Half of the cells flagged leaves too few to confirm the card, so the blocking issue gets here
 * the way it can in the dialog: from a further photo that is read after the card was confirmed.
 */
async function toPhoto(issues: QualityIssue[]) {
  const user = userEvent.setup();
  render(<CalibrationDialog onClose={() => {}} />);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  if (issues.length) act(() => report(issues));
  return user;
}
const fitButton = () =>
  screen.getByRole<HTMLButtonElement>('button', {
    name: 'Next',
  });
const box = () => screen.getByRole('checkbox', { name: /Use it anyway/ });

async function expectFitOn(cells: number[]) {
  await screen.findByText(/Calibration applied/);
  expect(used.coverage).toEqual(cells);
  expect(used.fit).toBe(cells.length);
  expect(used.saved).toEqual(cells);
}

describe('CalibrationDialog: the cells that reach the fit', () => {
  it('box ticked: the flagged cells are fitted and saved with the calibration', async () => {
    const user = await toPhoto([block]);
    await user.click(box());
    await user.click(fitButton());
    await expectFitOn(ALL);
  });

  it('every filament determined: the flagged cells are among the colour cells fitted', async () => {
    determined = [0, 1, 2, 3, 4];
    const user = await toPhoto([block]);
    await user.click(box());
    await user.click(fitButton());
    await expectFitOn(ALL.slice(0, CELLS));
  });

  it('box ticked then unticked: nothing is fitted', async () => {
    const user = await toPhoto([block]);
    await user.click(box());
    await user.click(box());
    expect(fitButton().disabled).toBe(true);
    await user.click(fitButton());
    expect(used).toEqual({});
  });

  it('no tick: a blocked photo cannot be fitted', async () => {
    await toPhoto([block]);
    expect(fitButton().disabled).toBe(true);
  });

  it('no tick: a good photo is fitted on every cell', async () => {
    const user = await toPhoto([]);
    await user.click(fitButton());
    await expectFitOn(ALL);
  });
});
