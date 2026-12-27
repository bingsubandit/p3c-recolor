// The preview's flat tops (lib/flatTopPreview.ts) against the registered adding-doubling predictions of the flat top
// print, and on the app's route: which tables get it, and that the export does not change.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import * as Cal from '../../src/lib/calibration/store';
import {
  BUILTIN_SET,
  GENERIC_SET,
  modelFromSet,
} from '../../src/lib/filaments';
import { ESTIMATE_SEED } from '../../src/lib/genericOptics';
import {
  flatGeometry,
  flatTopColour,
  installFlatTop,
  previewFlatTop,
} from '../../src/lib/flatTopPreview';
import { BAKE_TARGET_DE00 } from '../../src/lib/lightmodel/photonBudget';
import { BED_REFLECTANCE } from '../../src/lib/lightmodel/v2/backing';
import type { ModelV2 } from '../../src/lib/lightmodel/v2/types';
import {
  assignmentFor,
  defaultTable,
  predictedLin,
  predictedLinUnder,
  previewHex,
  resetTable,
  setTable,
  type Table,
} from '../../src/lib/optimizer';
import { exportP3C } from '../../src/lib/threemf/export';
import { load } from '../../src/lib/threemf/load';
import { flatTopModel } from '../../src/lib/topColumnBake';
import { shippedTopColumn } from '../../src/lib/topRecipe';
import type { Recipe } from '../../src/lib/types';
import { fixtureBytes } from '../helpers';

const ROOT = resolve(__dirname, '../../..');
const json = (p: string) => JSON.parse(readFileSync(resolve(ROOT, p), 'utf8'));
const frozen = json('project/test-prints/s3b-flat-tops/predictions.json') as {
  arms: Record<
    'estimate' | 'card',
    {
      optics: { mut: number[][]; alb: number[][] };
      model_sha256: string;
      tiles: { id: string; half: string; top_ad: number[] }[];
    }
  >;
};
const layout = json('project/research/s3b-flat-tops/layout.json') as {
  floor: number;
  thickness: number;
  tiles: { id: string; half: string; recipe: [number, number][] }[];
};

const estimate = modelFromSet(BUILTIN_SET, {
  kernel: 'engine',
  mcTarget: BAKE_TARGET_DE00,
  seed: ESTIMATE_SEED,
});

describe.each(['estimate', 'card'] as const)(
  'registered R tiles, %s arm',
  (arm) => {
    const f = frozen.arms[arm];
    const m: ModelV2 = flatTopModel({
      ...estimate,
      filaments: estimate.filaments.map((x, i) => ({
        ...x,
        mut: f.optics.mut[i] as [number, number, number],
        alb: f.optics.alb[i] as [number, number, number],
      })),
    });

    it('uses the registered model', () => {
      expect(createHash('sha256').update(JSON.stringify(m)).digest('hex')).toBe(
        f.model_sha256,
      );
    });

    it('gives the registered colours over the tile geometry', () => {
      const rs = layout.tiles.filter((t) => t.half === 'R');
      expect(rs).toHaveLength(9);
      for (const t of rs) {
        const got = flatTopColour(
          m,
          {
            slots: t.recipe.map(([s]) => s),
            ratios: t.recipe.map(([, r]) => r),
          },
          {
            mode: 'top',
            theta: 0,
            psi: 0,
            depth: layout.thickness,
            layer: 0.2,
            backing: {
              kind: 'solid',
              material: 3,
              thickness: layout.floor,
              then: { kind: 'lambert', r: BED_REFLECTANCE },
            },
          },
        )!;
        const want = f.tiles.find((x) => x.id === t.id)!.top_ad;
        got.forEach((v, c) => expect(Math.abs(v - want[c])).toBeLessThan(1e-9));
      }
    });
  },
);

// the registered tiles are about the old spools; the shipped column is the unbranded set's
const engineModel = flatTopModel(
  modelFromSet(GENERIC_SET, {
    kernel: 'engine',
    mcTarget: BAKE_TARGET_DE00,
    seed: ESTIMATE_SEED,
  }),
);
// the undersides describe the unbranded set: its model, also where a table is computed
const engineEstimate = modelFromSet(GENERIC_SET, {
  kernel: 'engine',
  mcTarget: BAKE_TARGET_DE00,
  seed: ESTIMATE_SEED,
});
const under = () =>
  defaultTable.recipes.map((r) =>
    flatTopColour(
      engineModel,
      { slots: r.c, ratios: r.r },
      undefined,
      'under',
    )!.map((v) => Math.round(v * 1e5) / 1e5),
  );
const UNDER_ASSET = resolve(ROOT, 'app/src/assets/generic_under_lin.json');

describe('shipped underside column', () => {
  it.skipIf(!process.env.WRITE_UNDER_COLUMN)(
    'writes the asset',
    () => {
      writeFileSync(
        UNDER_ASSET,
        JSON.stringify({
          table: defaultTable.version,
          under_lin: under(),
        }),
      );
    },
    600_000,
  );

  it('belongs to the shipped table and is the bake of the estimate model', () => {
    const a = json('app/src/assets/generic_under_lin.json') as {
      table: string;
      under_lin: number[][];
    };
    expect(a.table).toBe(defaultTable.version);
    expect(a.under_lin).toHaveLength(defaultTable.recipes.length);
    under().forEach((v, i) =>
      v.forEach((x, c) =>
        expect(Math.abs(x - a.under_lin[i][c])).toBeLessThan(1e-4),
      ),
    );
  }, 600_000);
});

describe('undersides', () => {
  const MIX: Recipe = { slots: [1, 3], ratios: [0.5, 0.5] };
  const colour = (r: Recipe, side: 'top' | 'under', depth: number) =>
    flatTopColour(
      engineModel,
      r,
      { ...flatGeometry(engineModel, r, side), depth },
      side,
    )!;

  it('a single filament is the same formula with only the shell depth differing', () => {
    const one: Recipe = { slots: [3], ratios: [1] };
    expect(flatGeometry(engineModel, one, 'top').depth).toBeCloseTo(1, 12);
    expect(flatGeometry(engineModel, one, 'under').depth).toBeCloseTo(0.6, 12);
    for (const d of [0.6, 1])
      expect(colour(one, 'under', d)).toEqual(colour(one, 'top', d));
  });

  it('a two-filament mix differs as the sub-layer order says', () => {
    const from = { up: colour(MIX, 'top', 1), down: colour(MIX, 'under', 1) };
    expect(from.down).not.toEqual(from.up);
    // the outer sub-layer weighs most: cyan (lowest slot, outermost from below) absorbs red, yellow absorbs blue
    expect(from.down[0]).toBeLessThan(from.up[0]);
    expect(from.down[2]).toBeGreaterThan(from.up[2]);
  });

  it('down faces show it on the shipped and on a computed table, down to the wall at 90 degrees', async () => {
    const off = installFlatTop();
    try {
      for (const computed of [false, true]) {
        if (computed)
          await Cal.applyCalibration(
            {
              model: engineEstimate,
              table: { ...defaultTable, version: 'another bake' },
              meta: { fittedAt: '2026-12-25' },
            },
            false,
          );
        const want = flatTopColour(engineModel, MIX, undefined, 'under')!;
        predictedLinUnder(MIX, 0).forEach((v, c) =>
          expect(Math.abs(v - want[c])).toBeLessThan(1e-4),
        );
        expect(predictedLinUnder(MIX, 0)).not.toEqual(predictedLin(MIX, 0));
        expect(predictedLinUnder(MIX, 90)).toEqual(predictedLin(MIX, 90));
        for (const a of [30, 45])
          expect(predictedLinUnder(MIX, a)).not.toEqual(predictedLin(MIX, a));
      }
    } finally {
      off();
      await Cal.resetCalibration();
      resetTable();
    }
  });
});

describe('between a flat face and a wall', () => {
  it('stays between the two knots around it, from above and from below, and ends at the wall', () => {
    const off = installFlatTop();
    try {
      const recipes: Recipe[] = [
        { slots: [5], ratios: [1] },
        { slots: [1], ratios: [1] },
        { slots: [2], ratios: [1] },
        { slots: [3], ratios: [1] },
        { slots: [1, 3], ratios: [0.5, 0.5] },
      ];
      for (const r of recipes)
        for (const at of [predictedLin, predictedLinUnder])
          for (const [lo, hi] of [
            [0, 15],
            [15, 30],
            [30, 60],
            [60, 90],
          ]) {
            const from = at(r, lo);
            const to = at(r, hi);
            let last = from;
            for (let a = lo; a <= hi; a += 0.5) {
              const v = at(r, a);
              v.forEach((x, c) => {
                const towards = Math.sign(to[c] - from[c]);
                expect((x - last[c]) * towards).toBeGreaterThanOrEqual(-1e-12);
                expect((to[c] - x) * towards).toBeGreaterThanOrEqual(-1e-12);
              });
              last = v;
            }
            last.forEach((x, c) => expect(x).toBeCloseTo(to[c], 12));
          }
    } finally {
      off();
    }
  });
});

describe('the app route', () => {
  let off = () => {};
  afterEach(async () => {
    off();
    off = () => {};
    await Cal.resetCalibration();
    resetTable();
  });
  const WHITE: Recipe = { slots: [5], ratios: [1] };
  const MIX: Recipe = { slots: [1, 3], ratios: [0.5, 0.5] };
  // a table as a calibration or a custom set's estimate holds it: no top column of its own
  const other = (): Table => ({ ...defaultTable, version: 'another bake' });
  const fitted = {
    ...estimate,
    filaments: estimate.filaments.map((f, i) => ({
      ...f,
      alb: f.alb.map((a) => (i === 0 ? a * 0.9 : a)) as typeof f.alb,
    })),
  };

  it('shows the shipped columns on flat and sloped faces of the shipped table, the walls as before', () => {
    const before = predictedLin(MIX, 90);
    const slope = predictedLin(MIX, 60);
    const flat = predictedLin(MIX, 0);
    off = installFlatTop();
    const want = shippedTopColumn()!.get('1+3@0.5000/0.5000')!;
    expect(predictedLin(MIX, 0)).toEqual(want);
    expect(predictedLin(MIX, 0)).not.toEqual(flat);
    expect(predictedLin(MIX, 60)).not.toEqual(slope);
    expect(predictedLin(MIX, 90)).toEqual(before);
    off();
    expect(predictedLin(MIX, 0)).toEqual(flat);
  });

  it('computes a calibrated table from the model it was baked from', async () => {
    off = installFlatTop();
    await Cal.applyCalibration(
      { model: fitted, table: other(), meta: { fittedAt: '2026-12-25' } },
      false,
    );
    for (const r of [WHITE, MIX]) {
      const want = flatTopColour(flatTopModel(fitted), r)!;
      expect(predictedLin(r, 0)).toEqual(want);
    }
    expect(predictedLin(MIX, 0)).not.toEqual(
      shippedTopColumn()!.get('1+3@0.5000/0.5000'),
    );
  });

  it('leaves a table without a model behind it as it is', () => {
    setTable(other());
    const flat = predictedLin(MIX, 0);
    off = installFlatTop();
    expect(previewFlatTop(MIX, 'top')).toBeUndefined();
    expect(previewFlatTop(MIX, 'under')).toBeUndefined();
    expect(predictedLin(MIX, 0)).toEqual(flat);
  });

  it('exports the same bytes with and without it', async () => {
    const parts = async () => {
      const m = await load(fixtureBytes('painted_cube.3mf'));
      const recipes = [
        MIX,
        WHITE,
        { slots: [2, 3, 5], ratios: [0.5, 0.3, 0.2] },
      ];
      const zip = await JSZip.loadAsync(
        await exportP3C(
          m,
          m.usedExtruders.map((e, i) => assignmentFor(e, recipes[i % 3])),
        ),
      );
      const out: Record<string, string> = {};
      for (const n of Object.keys(zip.files).sort())
        if (!zip.files[n].dir)
          out[n] = createHash('sha256')
            .update(await zip.file(n)!.async('uint8array'))
            .digest('hex');
      return out;
    };
    const hexes = () =>
      defaultTable.recipes.map((r) => previewHex({ slots: r.c, ratios: r.r }));
    const a = [await parts(), hexes()];
    off = installFlatTop();
    expect([await parts(), hexes()]).toEqual(a);
  });
});
