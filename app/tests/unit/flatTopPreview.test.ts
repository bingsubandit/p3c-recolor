// The preview's flat tops (lib/flatTopPreview.ts) against the registered adding-doubling predictions of the flat top
// print, and on the app's route: which tables get it, and that the export does not change.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import JSZip from 'jszip';
import { afterEach, describe, expect, it } from 'vitest';
import * as Cal from '../../src/lib/calibration/store';
import { BUILTIN_SET, modelFromSet } from '../../src/lib/filaments';
import { ESTIMATE_SEED } from '../../src/lib/genericOptics';
import {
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

  it('shows the shipped column on flat faces of the shipped table, the walls as before', () => {
    const before = [45, 60, 90].map((a) => predictedLin(MIX, a));
    const flat = predictedLin(MIX, 0);
    off = installFlatTop();
    const want = shippedTopColumn()!.get('1+3@0.5000/0.5000')!;
    expect(predictedLin(MIX, 0)).toEqual(want);
    expect(predictedLin(MIX, 10)).toEqual(want);
    expect(predictedLin(MIX, 0)).not.toEqual(flat);
    expect([45, 60, 90].map((a) => predictedLin(MIX, a))).toEqual(before);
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
    expect(previewFlatTop(MIX)).toBeUndefined();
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
