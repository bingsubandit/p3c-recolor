// v2-vs-v1 takeover scoring, step 1: predictions for the P3C ledger sets (calibration check print, model test print),
// written BEFORE any measured value is read (project/research/v2-takeover-registration.md). This file reads no
// measurement: recipes are written out here from the print legends.
//   npx tsx scripts/v2_takeover_predict.ts [outDir]
// v2 = the frozen fit project/research/v2-takeover-fit/parameters.json on the shipped v2 base (model_cone.json as v2,
// dark role cleared as in the fit), deterministic solvers only (adding-doubling or cell). Geometry of every nub: a
// vertical wall face, 3 loops (1.2 mm), cavity behind, 0.2 mm layers (the geometry of the 32 fitted print-1 walls,
// sims/globalRefitLib.ts wallGeom, core -1), seen at 90 degrees. Absolute prediction, no anchor correction.
// v1 = the site model as shipped (model_cone.json, recipes.json, no black patch), the bench method (benchLib.ts
// calibratedLin: baked table on the 5% grid, else Monte Carlo at 20000 photons, seed 7), angle 90.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { linToLab, type RGB } from '../src/lib/color.ts';
import { calibratedLin, shippedModel } from './benchLib.ts';
import { modelFromJson, type ModelJson } from '../src/lib/lightmodel/model.ts';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model.ts';
import modelJson from '../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import type {
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types.ts';
import {
  adPredictGrad,
  cellPredictGrad,
  routeOf,
  CELL_FAST,
} from '../src/lib/lightmodel/v2/hybrid.ts';

const OUT = process.argv[2] ?? '../project/research/v2-takeover-predictions';
const PARAMS = '../project/research/v2-takeover-fit/parameters.json';
const PLATE_LAYER = 0.2;
const WALL_D = 1.2;
const UD = 8; // print V unit depth (blackV/plan.ts VGEOM.UD)
const C = 0,
  M = 1,
  Y = 2,
  K = 3,
  W = 4;
const PHOTONS = 20000;

interface Fit {
  optics_value_sd_per_channel_rgb: Record<
    string,
    { mut: number[][]; alb: number[][] }
  >;
  deposit: number[];
  ri: number[];
}
const fit = JSON.parse(readFileSync(PARAMS, 'utf8')) as Fit;
const v2Model = (): ModelV2 => {
  const base: ModelV2 = {
    ...v1ToV2(modelFromJson(modelJson as unknown as ModelJson)),
    interior: { kind: 'cavity' },
    dark: [],
  };
  ['C', 'M', 'Y', 'K', 'W'].forEach((n, f) => {
    const o = fit.optics_value_sd_per_channel_rgb[n];
    base.filaments[f].mut = o.mut.map((v) => v[0]) as RGB;
    base.filaments[f].alb = o.alb.map((v) => v[0]) as RGB;
    base.filaments[f].g = 0;
  });
  base.ri = fit.ri[0];
  base.deposit = fit.deposit[0];
  return base;
};
const wallGeom = (recipe: RecipeRef): ObsGeometry => ({
  mode: 'face',
  theta: 90,
  psi: 0,
  depth: WALL_D,
  layer: PLATE_LAYER,
  backing: {
    kind: 'cavity',
    gap: UD - 2 * WALL_D,
    farWall: { recipe, depth: WALL_D },
    then: { kind: 'escape' },
  },
});
const predictV2 = (m: ModelV2, recipe: RecipeRef): RGB => {
  const geometry = wallGeom(recipe);
  const route = routeOf(m, recipe, geometry, {}, { cell: true });
  if (route === 'ad')
    return adPredictGrad(m, recipe, geometry, { grad: false }).value;
  if (route === 'cell')
    return cellPredictGrad(m, recipe, geometry, {
      grad: false,
      cell: CELL_FAST,
    }).value;
  throw new Error(`not deterministic: route ${route}`);
};

interface Row {
  id: string;
  recipe: string;
  comps: number[];
  ratios: number[];
}
const mk = (id: string, recipe: string, parts: [number, number][]): Row => ({
  id,
  recipe,
  comps: parts.map((p) => p[0]),
  ratios: parts.map((p) => p[1]),
});
const NAMES = 'CMYKW';

// Calibration check print (legend): 11 mixes, nub 1 to 11
const CHECK: Row[] = [
  mk('1 Sky', 'C25 W75', [
    [C, 0.25],
    [W, 0.75],
  ]),
  mk('2 Pink', 'M20 W80', [
    [M, 0.2],
    [W, 0.8],
  ]),
  mk('3 Orange', 'M30 Y70', [
    [M, 0.3],
    [Y, 0.7],
  ]),
  mk('4 Leaf', 'C35 Y65', [
    [C, 0.35],
    [Y, 0.65],
  ]),
  mk('5 Purple', 'C40 M60', [
    [C, 0.4],
    [M, 0.6],
  ]),
  mk('6 Brown', 'C15 M35 Y50', [
    [C, 0.15],
    [M, 0.35],
    [Y, 0.5],
  ]),
  mk('7 Olive', 'C20 M10 Y70', [
    [C, 0.2],
    [M, 0.1],
    [Y, 0.7],
  ]),
  mk('8 Navy', 'C85 M10 K5', [
    [C, 0.85],
    [M, 0.1],
    [K, 0.05],
  ]),
  mk('9 Forest', 'C55 Y40 K5', [
    [C, 0.55],
    [Y, 0.4],
    [K, 0.05],
  ]),
  mk('10 Peach', 'M10 Y30 W60', [
    [M, 0.1],
    [Y, 0.3],
    [W, 0.6],
  ]),
  mk('11 Teal', 'C80 Y20', [
    [C, 0.8],
    [Y, 0.2],
  ]),
]; // fmt: skip

// Model test print (legend): the rows the v1 bench scores (tools/bench.py ledger_datasets): singles C M Y K, the
// black series, CMY equal, the colour pairs and the three W pairs. Walls over cores, 2 walls and W nubs are not scored.
const MODEL: Row[] = [];
const single = (n: number, a: number) =>
  MODEL.push(mk(`Row 1 (back) #${n}`, NAMES[a], [[a, 1]]));
single(1, C);
single(2, M);
single(3, Y);
single(4, K);
[2, 5, 10, 20, 33, 50].forEach((p, i) =>
  MODEL.push(
    mk(`Row 2 (middle) #${i + 1}`, `Y+K ${p}%K`, [
      [Y, 1 - p / 100],
      [K, p / 100],
    ]),
  ),
); // fmt: skip
[5, 10, 20, 33, 50].forEach((p, i) =>
  MODEL.push(
    mk(`Row 2 (middle) #${i + 7}`, `K+W ${p}%K`, [
      [K, p / 100],
      [W, 1 - p / 100],
    ]),
  ),
); // fmt: skip
MODEL.push(
  mk('Row 2 (middle) #12', 'C+M+Y equal', [
    [C, 1 / 3],
    [M, 1 / 3],
    [Y, 1 / 3],
  ]),
);
{
  // fmt: skip
  let k = 1;
  for (const [a, b] of [
    [C, Y],
    [C, M],
    [M, Y],
  ])
    for (const p of [25, 50, 75]) {
      MODEL.push(
        mk(`Row 3 (front) #${k}`, `${NAMES[a]}+${NAMES[b]} ${p}/${100 - p}`, [
          [a, p / 100],
          [b, 1 - p / 100],
        ]),
      ); // fmt: skip
      k++;
    }
  for (const a of [C, M, Y]) {
    MODEL.push(
      mk(`Row 3 (front) #${k}`, `${NAMES[a]}+W 50/50`, [
        [a, 0.5],
        [W, 0.5],
      ]),
    ); // fmt: skip
    k++;
  }
}

const v1 = shippedModel();
const m2 = v2Model();
const lab = (l: RGB) => linToLab(l).map((x) => +x.toFixed(4));
const lin = (l: RGB) => l.map((x) => +x.toFixed(6));
const sets: Record<string, Row[]> = {
  'check-print': CHECK,
  'model-test-print': MODEL,
};
mkdirSync(OUT, { recursive: true });
const files: string[] = [];
for (const [name, rows] of Object.entries(sets)) {
  const body = {
    set: name,
    note: 'predictions only; written before any measured value was read',
    v2: {
      fit: 'project/research/v2-takeover-fit/parameters.json (commit 2465696)',
      geometry:
        'wall face 90 deg, depth 1.2, cavity (gap 5.6), layer 0.2, absolute (no anchor)',
    },
    v1: {
      model:
        'app/tests/fixtures/historical/model_cone.json + recipes.json (patch-free)',
      method: `benchLib.calibratedLin, ${PHOTONS} photons off-grid, seed 7, angle 90`,
    },
    // solo W and K walls under both models: only for a secondary, anchored report (never a verdict input)
    refK: {
      v1: lab(
        calibratedLin(v1, { comps: [K], ratios: [1], angle: 90 }, PHOTONS),
      ),
      v2: lab(predictV2(m2, { comps: [K], ratios: [1] })),
    },
    refW: {
      v1: lab(
        calibratedLin(v1, { comps: [W], ratios: [1], angle: 90 }, PHOTONS),
      ),
      v2: lab(predictV2(m2, { comps: [W], ratios: [1] })),
    },
    rows: rows.map((r) => {
      const l1 = calibratedLin(
        v1,
        { comps: r.comps, ratios: r.ratios, angle: 90 },
        PHOTONS,
      );
      const l2 = predictV2(m2, { comps: r.comps, ratios: r.ratios });
      return {
        id: r.id,
        recipe: r.recipe,
        comps: r.comps,
        ratios: r.ratios.map((x) => +x.toFixed(6)),
        v1: { lin: lin(l1), lab: lab(l1) },
        v2: { lin: lin(l2), lab: lab(l2) },
      };
    }),
  };
  const text = JSON.stringify(body, null, 1) + '\n';
  const f = `predictions-${name}.json`;
  writeFileSync(join(OUT, f), text);
  files.push(f);
  console.log(f, createHash('sha256').update(text).digest('hex'));
}
