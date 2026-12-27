// A background refinement still running (calibration/refine.ts) must not write its table back into a slot that a loaded
// file or a forgotten calibration is just replacing.
import '../../tests/legacyFiles';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { forgetSet } from '../../tests/helpers/filamentCalibrations';
import * as Sets from './sets';
import * as Cal from './calibration/store';
import {
  clearRefineCache,
  getRefine,
  requestRefine,
  setRefineDeps,
  tick,
} from './calibration/refine';
import type { RGB } from './color';
import { quickTable } from './filaments';
import { cloneModel } from './lightmodel/model';
import type { Recipe } from './types';
import { installMemStorage } from '../../tests/helpers/memStorage';
import { installFakeIdb, removeFakeIdb } from '../../tests/helpers/fakeIdb';

const mem = installMemStorage({ enumerable: true });
installFakeIdb();
afterAll(removeFakeIdb);

const SLOT = 'p3c-recolor.calibration.v1.set.mine';
const recipe: Recipe = { slots: [1], ratios: [1] };
const filaments = [
  { slot: 1, name: 'Cyan', hex: '#0086d6' },
  { slot: 2, name: 'Magenta', hex: '#ec008c' },
];

let finish: () => void;
let restore: () => void;
const remove = localStorage.removeItem;

/** a calibrated set with a refinement of its table under way */
async function refining(): Promise<Cal.Calibration> {
  await Sets.resetSetupForTests();
  mem.clear();
  await Sets.saveSet({ id: 'mine', name: 'mine', filaments });
  const model = cloneModel(Cal.currentModel());
  await Sets.recordFit(model);
  const c: Cal.Calibration = {
    model,
    table: quickTable(Sets.activeSet()),
    meta: {
      fittedAt: new Date().toISOString(),
      identity: Sets.setIdentity(),
    },
  };
  await Cal.applyCalibration(c);
  requestRefine([recipe]);
  void tick();
  expect(getRefine()).not.toBeNull();
  return c;
}
/** the refinement ends as soon as the stored table is removed, while the caller is still waiting */
const endOnRemoval = () => {
  localStorage.removeItem = (k: string) => {
    remove(k);
    if (k === SLOT) finish();
  };
};
const settled = async () => {
  await Sets.setupSettled();
  for (let i = 0; i < 20; i++) await new Promise((r) => setTimeout(r, 0));
};

beforeEach(() => {
  clearRefineCache();
  restore = setRefineDeps({
    debounceMs: 1e9,
    bake: (_m, specs) =>
      new Promise((res) => {
        finish = () => res(specs.map(() => [0.5, 0.5, 0.5] as RGB));
      }),
  });
});
afterEach(async () => {
  localStorage.removeItem = remove;
  restore();
  finish();
  await settled();
});

describe('a running refinement', () => {
  it('does not bring back the old table when a calibration file replaces it', async () => {
    const c = await refining();
    // the same filaments in the other order: the file's table is not taken, the set's own is baked again
    const identity = JSON.stringify(
      (JSON.parse(c.meta.identity!) as unknown[]).toReversed(),
    );
    endOnRemoval();
    await Sets.importCalibration({
      ...c,
      model: {
        ...c.model,
        filaments: c.model.filaments.toReversed(),
        measuredBase: c.model.measuredBase?.toReversed(),
      },
      meta: { fittedAt: '2030-01-01T00:00:00.000Z', identity },
    });
    await settled();
    expect(mem.get(SLOT) ?? null).toBeNull();
    expect(Cal.currentCalibration()).toBeNull();
  });

  it('does not write a forgotten calibration back', async () => {
    await refining();
    endOnRemoval();
    await forgetSet();
    await settled();
    expect(mem.get(SLOT) ?? null).toBeNull();
    expect(Cal.currentCalibration()).toBeNull();
  });
});

describe('a running refinement and an edited filament', () => {
  it('does not bring back the table that the edit removed', async () => {
    await refining();
    endOnRemoval();
    await Sets.saveSet({
      id: 'mine',
      name: 'mine',
      filaments: [filaments[0], { slot: 2, name: 'Green', hex: '#00aa00' }],
    });
    await settled();
    expect(mem.get(SLOT) ?? null).toBeNull();
  });
});
