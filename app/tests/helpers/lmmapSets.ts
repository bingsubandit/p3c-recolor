// The body of the lmmapSets*.slow.test.ts files: one case each, so that they run in parallel. Each file mocks
// `bake` itself (vi.mock works per test file).
import { describe, expect, it } from 'vitest';
import './oldTable';
import { renderScene } from './cardScene';
import { installMemStorage } from './memStorage';
import { linToHex, type RGB } from '../../src/lib/color';
import type { FilamentSet } from '../../src/lib/filaments';
import { predict, type Model } from '../../src/lib/lightmodel/model';
import * as Sets from '../../src/lib/sets';
import { planCard } from '../../src/lib/calibration/card';
import { planCoverage } from '../../src/lib/calibration/cardCoverage';
import {
  cleanEstimate,
  readingSes,
} from '../../src/lib/calibration/cardCoverageRun';
import { measureCard } from '../../src/lib/calibration/cardMeasure';
import { combineMeasurements } from '../../src/lib/calibration/combine';
import { calibrationInputs } from '../../src/lib/calibration/inputs';
import { fitCard } from '../../src/lib/calibration/runCalibration';
import { currentTable } from '../../src/lib/calibration/store';

installMemStorage();

async function run(set: FilamentSet, sparse: number) {
  const plan = planCard();
  const estimate = Sets.composeModel(set);
  const truth: Model = {
    ...estimate,
    filaments: estimate.filaments.map((f) => ({
      mut: f.mut.map((v) => v * 1.3) as RGB,
      alb: [...f.alb] as RGB,
    })),
  };
  const wall = (m: Model, slots: number[], ratios: number[]) =>
    predict(
      m,
      slots.map((s) => s - 1),
      ratios,
      90,
      4000,
    ) as RGB;
  const { image, corners } = renderScene(plan, {
    width: 2400,
    height: 700,
    size: 0.875,
    noise: 0,
    cells: plan.nubs
      .slice(0, plan.cells)
      .map((n) => linToHex(wall(truth, n.recipe.slots, n.recipe.ratios))),
  });
  const { bases } = calibrationInputs(estimate, set);
  const cov = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => (i === j ? 0.09 : 0)),
  );
  const m = measureCard(
    { image, corners, cornerCov: cov, missing: { black: false, white: false } },
    plan,
    bases,
  );
  const accepted = new Set(
    m.nubs
      .map((n) => n.index)
      .filter((i) => !sparse || i >= plan.cells || i % sparse === 0),
  );
  const fitted = combineMeasurements([m.nubs]).nubs.filter((n) =>
    accepted.has(n.index),
  );
  // what the coverage rule determines from these readings, whichever form the fit then takes
  const determined = planCoverage(await cleanEstimate(set), plan, accepted, {
    stages: ['accepted'],
    relSe: new Map(readingSes(fitted)),
  }).accepted!.calibrated;
  const fit = async () =>
    fitCard({
      set,
      base: currentTable,
      plan,
      fitted,
      accepted,
      cardPhotos: { photos: [m.nubs], dropped: [] },
      workers: 0,
      signal: new AbortController().signal,
    });
  const first = await fit();
  const again = await fit();
  return {
    determined,
    covered: first ? [...first.free, ...first.references] : [],
    optics: first?.res.fit.model.filaments ?? [],
    again: again?.res.fit.model.filaments ?? [],
  };
}

/** `sparse`: every `sparse`th colour cell only is on the partial card; 0: all. `chosen` undefined: the built-in set. */
export function lmmapSetCase(
  name: string,
  chosen: FilamentSet | undefined,
  sparse: number,
): void {
  describe(name, () => {
    it('fits every filament the coverage determines, finite and reproducibly', async () => {
      if (chosen) await Sets.saveSet(chosen);
      else await Sets.resetSetupForTests();
      const r = await run(chosen ?? Sets.activeSet(), sparse);
      expect(r.determined.length).toBeGreaterThan(0);
      expect(r.covered).toEqual(expect.arrayContaining(r.determined));
      for (const f of r.optics)
        expect([...f.mut, ...f.alb].every(Number.isFinite)).toBe(true);
      expect(r.again).toEqual(r.optics);
    });
  });
}
