// The see-through set (three clears beside the references) moved to plan step 3C: here it only has to behave
// sensibly. Colours and TDs are synthetic stand-ins; the TD is high enough that no card patch can show them.
// these tests are about the old built-in spools: their set and its shipped table
import '../../tests/helpers/oldTable';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { afterEach, describe, expect, it } from 'vitest';
import { renderCardPhoto } from '../../tests/helpers/cardPhoto';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { planCard } from './calibration/card';
import { acceptedSet } from './calibration/cardCells';
import { cardQuality, measureCard } from './calibration/cardMeasure';
import { runCalibration } from './calibration/runCalibration';
import { BUILTIN_SET, type FilamentSet } from './filaments';
import { assignmentFor, optimizeColor } from './optimizer';
import * as Sets from './sets';
import { exportP3C } from './threemf/export';
import { load } from './threemf/load';

const [, , , BLACK, WHITE] = BUILTIN_SET.filaments;
const clears: FilamentSet = {
  id: 'clears',
  name: 'clears',
  filaments: [
    ...[
      ['Clear Blue', '#2a6fd0'],
      ['Clear Red', '#d03a3a'],
      ['Clear Orange', '#f08a20'],
    ].map(([name, hex]) => ({
      brand: 'SUNLU',
      name,
      hex,
      td: 30,
      transparency: { kind: 'tinted' as const },
    })),
    { ...BLACK, calibrationOnly: true },
    { ...WHITE, calibrationOnly: true },
  ].map((f, i) => ({ ...f, slot: i + 1 })),
};

const storage = installMemStorage();
afterEach(async () => {
  storage.clear();
  await Sets.resetSetupForTests({ old: true });
});

describe('a set of see-through colours', () => {
  it('estimates and exports, and does not call a colour calibrated that the card cannot show', async () => {
    await Sets.saveSet(clears);
    await Sets.rebuildActiveTable({ photons: 20, workers: 0 });
    const cube = await load(
      new Uint8Array(
        readFileSync(
          join(
            fileURLToPath(
              new URL('../../tests/fixtures/files/', import.meta.url),
            ),
            'painted_cube.3mf',
          ),
        ),
      ),
    );
    const assignments = cube.usedExtruders.map((e) =>
      assignmentFor(e, optimizeColor('#a04060').best.recipe),
    );
    expect(assignments.every((a) => a.recipe.slots.every((s) => s <= 3))).toBe(
      true,
    );
    expect(
      (await exportP3C(cube, assignments, { set: Sets.activeSet() })).length,
    ).toBeGreaterThan(0);

    const plan = planCard();
    const { png, corners } = renderCardPhoto(plan);
    const { width, height, data } = PNG.sync.read(png);
    const m = measureCard({ image: { width, height, data }, corners }, plan);
    const outcome = await runCalibration({
      plan,
      measured: m.nubs,
      accepted: acceptedSet(m.nubs, cardQuality(m, plan), false),
      cardPhotos: { photos: [m.nubs], dropped: [] },
      photons: 20,
      workers: 0,
      signal: new AbortController().signal,
    });
    const calibrated = Sets.calibrationStatus().map((s) => s.calibrated);
    expect(outcome).toBeDefined();
    expect(calibrated.slice(0, 3)).toEqual([false, false, false]);
  }, 240_000);
});
