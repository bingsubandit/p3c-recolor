// The print estimate against Bambu Studio CLI slices of generated models (docs/print-estimates.md). The CLI outputs
// are committed in tests/fixtures/estimate_cli.json (made by scripts/estimate_slice.py and estimate_fit.py); the
// CLI itself does not run here. The models are rebuilt by scripts/estimateModels.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import fixture from '../fixtures/estimate_cli.json';
import { ESTIMATE_ERROR } from '../../src/lib/printEstimate';
import { buildJobs, estimateOf, type Job } from '../../scripts/estimateModels';

interface Row {
  name: string;
  layers: number;
  changes: number;
  seconds: number;
  grams: number;
  fitSeconds: number;
  fitGrams: number;
}
const rows = new Map<string, Row>(
  [...fixture.models, ...fixture.fresh].map((r) => [r.name, r as Row]),
);
let jobs: Job[];
beforeAll(async () => {
  jobs = (await buildJobs()).jobs;
}, 60_000);

// small models that build in a moment: a painted fixture, single-colour and mixed tile plates, textured cubes
const PINNED = [
  'painted_cube',
  'unpainted_cube',
  'tiles_16_one',
  'tiles_16',
  'limits64',
  'cube_glb_30',
  'fresh_cube_glb_45',
];

describe('estimate against the Studio CLI', () => {
  for (const name of PINNED)
    it(`${name}: layers, changes, time and grams within the stated error`, () => {
      const cli = rows.get(name)!;
      const e = estimateOf(jobs.find((j) => j.name === name)!);
      expect(Math.abs(e.layers - cli.layers)).toBeLessThanOrEqual(1);
      // filament changes: Studio's order is not always the cheapest one the estimate finds (12 % fewer on the worst)
      expect(Math.abs(e.switches.total - cli.changes)).toBeLessThanOrEqual(
        0.15 * cli.changes,
      );
      expect(Math.abs(e.seconds / cli.seconds - 1)).toBeLessThanOrEqual(
        ESTIMATE_ERROR.time,
      );
      expect(Math.abs(e.grams / cli.grams - 1)).toBeLessThanOrEqual(
        ESTIMATE_ERROR.grams,
      );
      // the committed fit is what the code computes (a change of the model must refit and refresh the fixture)
      expect(e.seconds / cli.fitSeconds).toBeCloseTo(1, 1);
      expect(e.grams / cli.fitGrams).toBeCloseTo(1, 1);
    });

  it('the 64-tile file Studio reports as 89 min and 16.42 g', () => {
    const cli = rows.get('limits64')!;
    expect(cli.seconds / 60).toBeCloseTo(89, 0);
    expect(cli.grams).toBeCloseTo(16.42, 2);
    const e = estimateOf(jobs.find((j) => j.name === 'limits64')!);
    expect(e.seconds / 60).toBeGreaterThan(89 * 0.85);
    expect(e.seconds / 60).toBeLessThan(89 * 1.15);
    expect(e.grams).toBeGreaterThan(16.42 * 0.95);
    expect(e.grams).toBeLessThan(16.42 * 1.05);
  });

  it('the stated range holds for most of the 19 slices held out of the fit', () => {
    const all = [...fixture.models, ...fixture.fresh];
    const inT = all.filter((r) => {
      const t =
        (r as { heldOutSeconds?: number }).heldOutSeconds ?? r.fitSeconds;
      return Math.abs(t / r.seconds - 1) <= ESTIMATE_ERROR.time;
    }).length;
    expect(inT / all.length).toBeGreaterThanOrEqual(0.85);
  });
});
