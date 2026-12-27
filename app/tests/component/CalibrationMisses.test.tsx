// @vitest-environment jsdom
// What the photo step shows and recommends for patches and strip sections a photo did not read. The marker is
// stood in for (each file name is a synthetic photo, read by the real reader); the coverage is stood in for.
import {
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CalibrationDialog } from '../../src/components/CalibrationDialog';
import type { CardMarkerProps } from '../../src/components/CardMarker';
import { planCard } from '../../src/lib/calibration/card';
import { cardReadings } from '../../src/lib/calibration/cardMeasure';
import type { ShotInput } from '../../src/lib/calibration/photos';
import * as Readings from '../../src/lib/calibration/readings';
import { shotFacts } from '../../src/lib/calibration/photos';
import {
  damagedShot,
  shadowOnPatch,
  shadowOnWhite,
  type Spot,
} from '../helpers/damagedCard';
import './setup';

const plan = planCard();
const white = plan.strips.findIndex((s) => s.kind === 'white');
const PHOTOS: Record<string, Spot[]> = {
  clean: [],
  patch5: [shadowOnPatch(4)],
  white: [shadowOnWhite(white, 0)],
  three: [shadowOnPatch(1), shadowOnPatch(4), shadowOnPatch(6)],
};
const shots = new Map<string, ShotInput>();
const shotOf = (name: string): ShotInput => {
  let s = shots.get(name);
  if (!s) shots.set(name, (s = damagedShot(PHOTOS[name], plan)));
  return s;
};

vi.mock('../../src/components/CardMarker', async (orig) => ({
  ...(await orig<typeof import('../../src/components/CardMarker')>()),
  CardMarker: (p: CardMarkerProps) => {
    const read = (name: string) => {
      const s = shotOf(name);
      const result = s.result as Exclude<ShotInput['result'], string>;
      p.onShot?.(s);
      p.onMeasured(cardReadings(result, p.plan));
      p.onQuality?.([...s.issues]);
      p.onInfo?.({ thumb: null, state: 'found', cells: result.nubs.length });
    };
    const { file } = p;
    useEffect(() => {
      if (file) read(file.name);
    }, [file]);
    return (
      <>
        {Object.keys(PHOTOS).map((name) => (
          <button key={name} onClick={() => read(name)}>
            {`${p.canvasLabel}: ${name}`}
          </button>
        ))}
      </>
    );
  },
}));

let estimates: string[] = [];
vi.mock('../../src/lib/calibration/cardCoverageRun', async (orig) => ({
  ...(await orig<typeof import('../../src/lib/calibration/cardCoverageRun')>()),
  cleanEstimate: async () => ({}),
  runCoverage: async () => ({
    accepted: {
      calibrated: [],
      materials: estimates.map((name) => ({ name, state: 'estimated' })),
    },
  }),
}));

beforeEach(() => {
  localStorage.clear();
  estimates = [];
  vi.stubGlobal('Worker', class {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function open() {
  const user = userEvent.setup();
  render(<CalibrationDialog onClose={() => {}} />);
  await user.click(screen.getByRole('button', { name: 'Next' }));
  const photo = async (n: number, name: string) => {
    if (n > 1)
      await user.click(
        screen.getByRole('button', { name: /Add another photo/ }),
      );
    const label =
      n > 1 ? `Extra photo ${n}, Photo of the card` : 'Photo of the card';
    await user.click(
      screen.getByRole('button', { name: `${label}: ${name}`, hidden: false }),
    );
  };
  return { user, photo };
}
const button = (name: string) =>
  screen.queryByRole<HTMLButtonElement>('button', { name });
const settled = () =>
  waitFor(() => expect(screen.queryByText(/Checking filaments/)).toBeNull());

describe('unread patches and sections on the photo step', () => {
  it('shows nothing and recommends nothing when everything was read', async () => {
    const { photo } = await open();
    await photo(1, 'clean');
    await settled();
    expect(screen.queryByTestId('misses')).toBeNull();
    expect(button('Next')?.disabled).toBe(false);
    expect(button('Take another photo')).toBeNull();
  });

  it('shows one patch missed in one of three photos, without recommending', async () => {
    const { photo } = await open();
    await photo(1, 'clean');
    await photo(2, 'patch5');
    await photo(3, 'clean');
    await settled();
    const two = within(screen.getByTestId('misses-photo-2'));
    expect(two.getByRole('img', { name: /Photo 2/ })).toBeTruthy();
    expect(two.getByRole('listitem').textContent).toBe('Shadow edge: patch 5');
    expect(screen.getByTestId('misses-clean').textContent).toBe(
      'Photos 1, 3: everything read',
    );
    expect(screen.getByTestId('misses-all').textContent).toContain(
      'Read in another photo (dashed): patch 5',
    );
    expect(button('Next')?.disabled).toBe(false);
    expect(button('Calibrate anyway')).toBeNull();
  });

  it('shows a missed white section with the patches beside it', async () => {
    const { photo } = await open();
    await photo(1, 'white');
    await settled();
    expect(screen.getByTestId('misses-photo-1').textContent).toMatch(
      /Shadow edge: patches 1, 2; white strip (left|right) of \d+/,
    );
    expect(button('Take another photo')).toBeTruthy();
  });

  it('recommends another photo for patches no photo gave, and keeps the earlier one', async () => {
    const { user, photo } = await open();
    await photo(1, 'three');
    await settled();
    expect(screen.getByTestId('misses-photo-1').textContent).toContain(
      'Shadow edge: patches 2, 5, 7',
    );
    expect(button('Take another photo')?.className).toContain('primary');
    expect(button('Calibrate anyway')?.disabled).toBe(false);
    expect(button('Next')).toBeNull();
    await user.upload(
      screen.getByLabelText('Take another photo', { selector: 'input' }),
      new File(['x'], 'clean', { type: 'image/png' }),
    );
    await settled();
    expect(screen.getByRole('button', { name: /Photo 2/ })).toBeTruthy();
    // now covered: shown, nothing recommended
    expect(screen.getByTestId('misses-all').textContent).toContain(
      'Read in another photo (dashed): patches 2, 5, 7',
    );
    expect(button('Next')).toBeTruthy();
    expect(button('Take another photo')).toBeNull();
  });

  it('names the filaments that would stay estimates', async () => {
    estimates = ['Cyan', 'Magenta'];
    const { photo } = await open();
    await photo(1, 'clean');
    expect(
      await screen.findByText(
        'Without another photo, Cyan and Magenta stay estimates.',
      ),
    ).toBeTruthy();
    expect(button('Take another photo')).toBeTruthy();
    expect(button('Calibrate anyway')).toBeTruthy();
  });

  it('keeps the misses of a saved calibration in view', async () => {
    const shot = shotFacts(shotOf('patch5'), 1, plan);
    const block = {
      schema: 1,
      id: 'b',
      fittedAt: '2026-12-27T00:00:00.000Z',
      plan,
      shots: [shot],
      readings: [
        { cell: 0, photos: [{ photo: 1, used: false, why: 'glare' }] },
      ],
    };
    vi.spyOn(Readings, 'readingsText').mockResolvedValue('x');
    vi.spyOn(Readings, 'readingsOfText').mockReturnValue([block as never]);
    const Sets = await import('../../src/lib/sets');
    vi.spyOn(Sets, 'calibrationStatus').mockReturnValue([
      {
        slot: 1,
        name: 'Cyan',
        calibrated: true,
        fittedAt: block.fittedAt,
      } as never,
    ]);
    render(<CalibrationDialog onClose={() => {}} />);
    const saved = await screen.findByTestId('misses');
    expect(saved.textContent).toContain('Not read for your calibration');
    expect(saved.textContent).toContain('Shadow edge: patch 5');
    expect(saved.textContent).toContain('Glare: patch 1');
  });
});
