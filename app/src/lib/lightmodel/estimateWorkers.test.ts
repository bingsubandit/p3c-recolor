// S1 acceptance (a), L8: the estimate table does not depend on the number of workers (the device).
import { describe, expect, it } from 'vitest';
import { buildSetTable, modelFromSet, type FilamentSet } from '../filaments';
import {
  bakeSnapshot,
  bakeSnapshotRecipes,
  type BakeOptions,
} from './bakeCore';
import { BAKE_TARGET_DE00 } from './photonBudget';

const SET: FilamentSet = {
  id: 'two',
  name: 'two',
  filaments: [
    { slot: 1, name: 'Black', hex: '#0D110E', td: 0.3 },
    { slot: 2, name: 'Blue', hex: '#1F4FBF' },
  ],
};

const part2Specs = [
  { comps: [0], ratios: [1] },
  { comps: [1], ratios: [1] },
  { comps: [0, 1], ratios: [0.5, 0.5] },
];

describe('estimate table without a dependence on the device', () => {
  it('the table, its photons and its record are identical for workers 1, 3 and 7', async () => {
    const built = await Promise.all(
      [1, 3, 7].map((workers) =>
        buildSetTable(SET, { workers, seed: 7 }).then((b) => ({
          ...b.table,
          // the version carries the build date only
          version: '',
        })),
      ),
    );
    expect(built[1]).toEqual(built[0]);
    expect(built[2]).toEqual(built[0]);
    expect(built[0].prediction).toMatchObject({
      photons: 4000,
      mcTargetDE00: BAKE_TARGET_DE00,
    });
  }, 300_000);

  it('chunks dealt to 1, 3 or 7 workers in any order give the same entries', () => {
    const model = modelFromSet(SET, { seed: 7 });
    const snap = bakeSnapshot(model);
    const specs = [
      { comps: [0], ratios: [1] },
      { comps: [1], ratios: [1] },
      { comps: [0, 1], ratios: [0.05, 0.95] },
      { comps: [0, 1], ratios: [0.5, 0.5] },
      { comps: [0, 1], ratios: [0.9, 0.1] },
      { comps: [0, 1], ratios: [0.25, 0.75] },
    ];
    const opts: BakeOptions = {
      photons: 1500,
      angles: [90, 60, 30, 10],
      seed: 7,
      engine90: { mcTarget: BAKE_TARGET_DE00 },
    };
    const whole = bakeSnapshotRecipes(snap, specs, opts);
    for (const w of [1, 3, 7]) {
      const out = new Array(specs.length);
      for (let k = w - 1; k >= 0; k--)
        specs.forEach((s, i) => {
          if (i % w !== k) return;
          out[i] = bakeSnapshotRecipes(snap, [s], opts)[0];
        });
      expect(out).toEqual(whole);
    }
  }, 300_000);

  // S1 review, finding 1: a partly calibrated set (one filament with optics) has its estimated filament inverted and
  // baked on the engine at the planned budget, as composeModel (the current model) does, whatever the worker count
  it('a partly calibrated set: the estimated filament and its recipes do not depend on workers, and the model equals composeModel', async () => {
    const part: FilamentSet = {
      ...SET,
      filaments: [
        {
          ...SET.filaments[0],
          optics: { mut: [3, 3, 3], alb: [0.2, 0.2, 0.2] },
        },
        SET.filaments[1],
      ],
    };
    const built = await Promise.all(
      [1, 3].map((workers) =>
        buildSetTable(part, { workers, seed: 7, specs: part2Specs }),
      ),
    );
    expect(built[1].model).toEqual(built[0].model);
    const est = (b: (typeof built)[number]) =>
      b.table.recipes.filter((r) => r.c.includes(2));
    expect(est(built[0])).toHaveLength(2);
    expect(est(built[1])).toEqual(est(built[0]));
    // the table's model is the one `composeModel` gives the same set: it calls modelFromSet with the default kernel,
    // target and seed (sets.ts)
    expect(built[0].model.filaments[1].alb).toEqual(
      modelFromSet(part, { seed: 7 }).filaments[1].alb,
    );
    expect(built[0].table.version).toContain('engine 90 deg');
    expect(built[0].table.version).toContain('calibrated-only recipes');
  }, 300_000);
});

// Stage 2 S8 (lead, Dec 21): a set of calibrated filaments only bakes at the fixed CALIBRATED_PHOTONS, byte-equal for any
// number of workers; a set with an uncalibrated filament keeps its former route (fixture captured before the change).
import fixture from './fixtures/partly-calibrated-before-photon-change.json';
import newFixture from './fixtures/partly-calibrated-engine90.json';
import { CALIBRATED_PHOTONS } from './bakeCore';

describe('calibrated table without a dependence on the device', () => {
  const cal: FilamentSet = {
    ...SET,
    filaments: [
      { ...SET.filaments[0], optics: { mut: [3, 3, 3], alb: [0.2, 0.2, 0.2] } },
      { ...SET.filaments[1], optics: { mut: [1, 2, 4], alb: [0.5, 0.6, 0.8] } },
    ],
  };
  const strip = (t: { version: string }) => ({
    ...t,
    version: t.version.replace(/^\d{4}-\d\d-\d\d/, 'DATE'),
  });

  it('1, 2 and 4 workers give byte-equal tables at CALIBRATED_PHOTONS (3700)', async () => {
    expect(CALIBRATED_PHOTONS).toBe(3700);
    const tables = await Promise.all(
      [1, 2, 4].map((workers) =>
        buildSetTable(cal, { workers, seed: 7, specs: part2Specs }).then((b) =>
          JSON.stringify(strip(b.table)),
        ),
      ),
    );
    expect(tables[1]).toBe(tables[0]);
    expect(tables[2]).toBe(tables[0]);
    expect(JSON.parse(tables[0]).prediction.photons).toBe(CALIBRATED_PHOTONS);
  }, 300_000);

  it('a set with an uncalibrated filament is unchanged when the old path is forced (fixture from before the change)', async () => {
    const part: FilamentSet = {
      ...SET,
      filaments: [
        {
          ...SET.filaments[0],
          optics: { mut: [3, 3, 3], alb: [0.2, 0.2, 0.2] },
        },
        SET.filaments[1],
      ],
    };
    for (const w of [1, 4]) {
      const b = await buildSetTable(part, {
        workers: w,
        seed: 7,
        specs: part2Specs,
        legacyCalibrated90: true,
      });
      expect(strip(b.table)).toEqual(
        (fixture as Record<string, unknown>)[`w${w}`],
      );
    }
  }, 300_000);

  // Lead decision Dec 21 (project/decisions.md, "partly estimated sets: engine90 for calibrated-only recipes"): this
  // supersedes the earlier "uncalibrated-set behaviour unchanged" requirement for the 90-degree column only. Slopes stay
  // on v1 and the estimated filament's recipes stay exactly as in the old fixture.
  it('a partly estimated set bakes its calibrated-only recipes on engine90 (new default); estimated recipes unchanged', async () => {
    const part: FilamentSet = {
      ...SET,
      filaments: [
        {
          ...SET.filaments[0],
          optics: { mut: [3, 3, 3], alb: [0.2, 0.2, 0.2] },
        },
        SET.filaments[1],
      ],
    };
    const old = fixture as unknown as Record<
      string,
      { recipes: { c: number[] }[] }
    >;
    for (const w of [1, 4]) {
      const b = await buildSetTable(part, {
        workers: w,
        seed: 7,
        specs: part2Specs,
      });
      expect(strip(b.table)).toEqual(
        (newFixture as Record<string, unknown>)[`w${w}`],
      );
      const est = (r: { c: number[] }) => r.c.includes(2);
      expect(b.table.recipes.filter(est)).toEqual(
        old[`w${w}`].recipes.filter(est),
      );
      const calOnly = b.table.recipes.filter((r) => !est(r));
      expect(calOnly).not.toEqual(old[`w${w}`].recipes.filter((r) => !est(r)));
    }
  }, 300_000);
});
