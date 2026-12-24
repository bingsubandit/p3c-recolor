// Dec 21, MC noise on the calibrated route: the rebuild path (`buildSetTable`) of a set of calibrated filaments bakes the
// 90-degree column on the engine, as the fit path (`bakeTable` with `engine90`) does; the slope columns stay on v1.
import { describe, expect, it } from 'vitest';
import { buildSetTable, modelFromSet, type FilamentSet } from './filaments';
import { bakeTable } from './lightmodel/bake';
import { BAKE_TARGET_DE00 } from './lightmodel/photonBudget';

const SET: FilamentSet = {
  id: 'two',
  name: 'two',
  filaments: [
    {
      slot: 1,
      name: 'Black',
      hex: '#0D110E',
      td: 0.3,
      optics: { mut: [9, 9, 9], alb: [0.05, 0.05, 0.05] },
    },
    {
      slot: 2,
      name: 'Blue',
      hex: '#1F4FBF',
      td: 4,
      optics: { mut: [3, 3, 3], alb: [0.2, 0.3, 0.8] },
    },
  ],
};
const specs = [
  { comps: [0, 1], ratios: [0.5, 0.5] },
  { comps: [1], ratios: [1] },
];
const PHOTONS = 400;

describe('rebuild path of a calibrated set', () => {
  const model = modelFromSet(SET);
  const col = (
    t: { angles_deg: number[]; recipes: { lin: number[][] }[] },
    a: number,
  ) => t.recipes.map((r) => r.lin[t.angles_deg.indexOf(a)]);

  it('the 90-degree column is the engine bake of the fit path, the slopes are v1', async () => {
    const built = await buildSetTable(SET, {
      specs,
      photons: PHOTONS,
      seed: 5,
      workers: 0,
    });
    const fit = await bakeTable(model, {
      specs,
      photons: PHOTONS,
      engine90: { photons: PHOTONS },
      seed: 5,
      workers: 0,
    });
    const v1 = await bakeTable(model, {
      specs,
      photons: PHOTONS,
      seed: 5,
      workers: 0,
    });
    expect(col(built.table as never, 90)).toEqual(col(fit as never, 90));
    expect(col(built.table as never, 90)).not.toEqual(col(v1 as never, 90));
    for (const a of [60, 30, 10])
      expect(col(built.table as never, a)).toEqual(col(v1 as never, a));
  }, 300_000);

  it('records the engine target of the planned route', async () => {
    const built = await buildSetTable(SET, {
      specs,
      seed: 5,
      workers: 0,
    });
    expect(built.table.prediction).toMatchObject({
      mcTargetDE00: BAKE_TARGET_DE00,
    });
    expect(built.table.version).toContain(
      `90 deg on the engine to ${BAKE_TARGET_DE00} dE00`,
    );
  }, 300_000);
});
