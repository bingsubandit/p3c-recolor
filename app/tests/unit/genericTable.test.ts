// 0B-C: the built-in set's first table is the generic, TD-aware estimate (assets/generic_table.json), never the
// owner's fit, and the shipped file equals what the in-browser path computes at the same seed and budget.
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SET,
  modelFromSet,
  recipePlanFor,
} from '../../src/lib/filaments';
import { ESTIMATE_SEED, PREBAKED_PHOTONS } from '../../src/lib/genericOptics';
import { bakeTable } from '../../src/lib/lightmodel/bake';
import { BAKE_TARGET_DE00 } from '../../src/lib/lightmodel/photonBudget';
import { ownerTable } from '../fixtures/historical/ownerFit';
import { defaultTable } from '../../src/lib/optimizer';
import { FOGRA39_PROCESS_HEX } from '../../src/lib/publishedFilaments';
import * as Cal from '../../src/lib/calibration/store';
import * as Sets from '../../src/lib/sets';

describe('the built-in set starts from the generic estimate', () => {
  it('the default table is the pre-baked generic estimate, not recipes.json', async () => {
    expect(defaultTable.prediction).toMatchObject({
      source: expect.stringContaining('generic estimate'),
      seed: ESTIMATE_SEED,
      photons: PREBAKED_PHOTONS,
      mcTargetDE00: BAKE_TARGET_DE00,
      prebaked: true,
    });
    expect(defaultTable.version).not.toContain('joint wall+wedge fit');
    expect(defaultTable.recipes.length).toBe(recipePlanFor(BUILTIN_SET).count);
    expect(defaultTable.uncalibrated).toBe(true);
    // pure cyan, 90 degrees: the owner table has 0.0539 in red, the generic estimate inverts the FOGRA39 hex
    expect(defaultTable.recipes[0].lin[0][0]).not.toBeCloseTo(
      ownerTable.recipes[0].lin[0][0],
      2,
    );
    // the active table at start (and after a reset to the built-in set) is that table
    await Sets.resetSetupForTests();
    expect(Cal.currentTable()).toBe(defaultTable);
    expect(Cal.currentCalibration()).toBeNull();
    expect(Sets.getEstimateState()).toBe('finished');
  });

  it('C, M and Y hexes come from the app metadata, not from a fitted table', () => {
    BUILTIN_SET.filaments
      .slice(0, 3)
      .forEach((f, i) => expect(f.hex).toBe(FOGRA39_PROCESS_HEX[i]));
  });

  it('equals the in-browser path (modelFromSet + bakeTable) at the same seed and noise target', async () => {
    // the whole model, then a spread of recipes (single, pairs, triples, black mixes): the bake is
    // deterministic for a seed, so the sampled entries must be identical, not merely close
    const model = modelFromSet(BUILTIN_SET, { seed: ESTIMATE_SEED });
    const plan = recipePlanFor(BUILTIN_SET);
    const pick = [0, 4, 7, 40, 200, 600, 1200, plan.count - 1].filter(
      (i) => i < plan.count,
    );
    const fresh = await bakeTable(model, {
      specs: pick.map((i) => plan.specs[i]),
      photons: PREBAKED_PHOTONS,
      engine90: { mcTarget: BAKE_TARGET_DE00 },
      seed: ESTIMATE_SEED,
      workers: 0,
    });
    fresh.recipes.forEach((r, k) => {
      const shipped = defaultTable.recipes[pick[k]];
      expect(shipped.c).toEqual(r.c);
      expect(shipped.r).toEqual(r.r);
      expect(shipped.lin).toEqual(r.lin);
    });
  }, 300_000);
});
