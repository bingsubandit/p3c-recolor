// Plate A' set N: frozen predictions of the flat tops and 45 degree roofs under four candidates, written BEFORE any set N
// photo is read (project/test-prints/plate-A-prime/setN-predictions/README.md). Reads no photo, no measurement.
//   a  v1 as shipped: the baked table of recipes.json through the optimiser (flat face -> the 10 degree entry, 45 degree
//      roof -> the 90 degree wall entry, as `predictedLin` does with the shipped roof weight 0);
//   b  the frozen v2 fit project/research/v2-takeover-fit/parameters.json (cavity interior, no dark patch);
//   c  the shipped optics in the v2 engine with every v2-only term null (scripts/flat_top_lin.ts): physical black model,
//      NO_BLACK, deposit 0, planar top backing exactly as the 3MF slices (hollow tower, 3 walls, 5 shell layers);
//   d  routing: roofs (>= 30 degrees) from a, flat tops from c.
// Cells: the 16 T tops, 16 F roofs and 16 T roofs of plate A' (the observation builder of the app, nominal camera
// psiF = psiT = 0). Per cell and candidate: Rx (the cell), RK and RW (the model's reference pins of the same geometry);
// the scorer forms v = RK + q (RW - RK) from the photo and scores dE00(Rx, v) (project/test-prints/plate-v3-A/predictions.md).
//   OUT=<dir> PHOTONS=200000 npx vitest run -c sims/vitest.sims.config.ts sims/flat_top_predict.sim.ts
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { linToHex, type RGB } from '../src/lib/color';
import { predictedLin } from '../src/lib/optimizer';
import { modelFromJson, type ModelJson } from '../src/lib/lightmodel/model';
import modelJson from '../src/assets/model_cone.json' with { type: 'json' };
import { adPredict } from '../src/lib/lightmodel/v2/hybrid';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import type {
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import { flatTopModel } from '../scripts/flat_top_lin';
import {
  PHOTON_SEEDS,
  plateAPlan,
  plateObservations,
  predKeyOf,
  syntheticPhotos,
} from './plateALib';

const OUT =
  process.env.OUT ?? '../project/test-prints/plate-A-prime/setN-predictions';
const PHOTONS = Number(process.env.PHOTONS ?? 200000);
const PARAMS = '../project/research/v2-takeover-fit/parameters.json';
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** (b): the frozen fit on the shipped v2 base, as scripts/v2_takeover_predict.ts builds it. */
function frozenFit(): ModelV2 {
  const fit = JSON.parse(readFileSync(PARAMS, 'utf8'));
  const base: ModelV2 = {
    ...v1ToV2(modelFromJson(modelJson as unknown as ModelJson)),
    interior: { kind: 'cavity' },
    dark: [],
  };
  ['C', 'M', 'Y', 'K', 'W'].forEach((n, f) => {
    const o = fit.optics_value_sd_per_channel_rgb[n];
    base.filaments[f].mut = o.mut.map((v: number[]) => v[0]) as RGB;
    base.filaments[f].alb = o.alb.map((v: number[]) => v[0]) as RGB;
    base.filaments[f].g = 0;
  });
  base.ri = fit.ri[0];
  base.deposit = fit.deposit[0];
  return base;
}

/** Exact adding-doubling where the stack allows it, else the Monte Carlo mean of PHOTON_SEEDS seeds. */
function v2Value(
  m: ModelV2,
  recipe: RecipeRef,
  geometry: ObsGeometry,
): { value: RGB; route: string } {
  const ad = adPredict(m, recipe, geometry);
  if (ad.exact) return { value: ad.value, route: 'ad' };
  const runs = PHOTON_SEEDS.map(
    (seed) => predictObs(m, recipe, geometry, { photons: PHOTONS, seed }).value,
  );
  const value = [0, 1, 2].map(
    (c) => runs.reduce((s, r) => s + r[c], 0) / runs.length,
  ) as RGB;
  return { value, route: `mc ${PHOTONS} x seeds ${PHOTON_SEEDS.join(',')}` };
}

const v1Value = (recipe: RecipeRef, flat: boolean): RGB =>
  predictedLin(
    { slots: recipe.comps.map((c) => c + 1), ratios: [...recipe.ratios] },
    flat ? 0 : 45,
  );

const SLOT = ['C', 'M', 'Y', 'K', 'W'];
const label = (r: RecipeRef) =>
  r.comps
    .map((c, i) => `${SLOT[c]}${Math.round(r.ratios[i] * 100)}`)
    .join('')
    .replace(/^([CMYKW])100$/, '$1');

it('flat top predictions of plate A prime (set N)', () => {
  const plan = plateAPlan();
  const obs = plateObservations(plan, syntheticPhotos(plan), {
    psiF: 0,
    psiT: 0,
  }).filter((o) => ['top', 'roofF', 'roofT'].includes(o.feature));
  const models = { b: frozenFit(), c: flatTopModel() };
  const cache = new Map<string, { value: RGB; route: string }>();
  const v2 = (k: 'b' | 'c', recipe: RecipeRef, geometry: ObsGeometry) => {
    const key = k + predKeyOf({ recipe, geometry });
    if (!cache.has(key)) cache.set(key, v2Value(models[k], recipe, geometry));
    return cache.get(key)!;
  };
  const cells = obs.map((o) => {
    const flat = o.feature === 'top';
    const parts = { x: o.recipe, k: o.ref!.k.recipe, w: o.ref!.w.recipe };
    const geoms = { x: o.geometry, k: o.ref!.k.geometry, w: o.ref!.w.geometry };
    const tri = (f: (r: RecipeRef, g: ObsGeometry) => RGB) => ({
      Rx: f(parts.x, geoms.x).map(r5),
      RK: f(parts.k, geoms.k).map(r5),
      RW: f(parts.w, geoms.w).map(r5),
    });
    const a = tri((r) => v1Value(r, flat));
    const b = tri((r, g) => v2('b', r, g).value);
    const c = tri((r, g) => v2('c', r, g).value);
    const d = flat ? c : a;
    return {
      id: o.id,
      unit: o.unit,
      piece: o.piece,
      feature: o.feature,
      recipe: label(o.recipe),
      comps: o.recipe.comps,
      ratios: o.recipe.ratios,
      psi: o.geometry.psi,
      theta: o.geometry.theta,
      routes: {
        b: v2('b', parts.x, geoms.x).route,
        c: v2('c', parts.x, geoms.x).route,
      },
      candidates: { a, b, c, d },
      hex: {
        a: linToHex(a.Rx as RGB),
        b: linToHex(b.Rx as RGB),
        c: linToHex(c.Rx as RGB),
        d: linToHex(d.Rx as RGB),
      },
    };
  });
  const sha = (f: string) =>
    createHash('sha256').update(readFileSync(f)).digest('hex');
  const out = {
    registered: new Date().toISOString().slice(0, 10),
    note: 'Frozen before any set N photo is read. Nominal camera (psiF = psiT = 0); v1 (a) does not depend on the camera.',
    appCommit: execSync('git rev-parse HEAD').toString().trim(),
    inputs: {
      'app/src/assets/model_cone.json': sha('src/assets/model_cone.json'),
      'app/src/assets/recipes.json': sha('src/assets/recipes.json'),
      'project/research/v2-takeover-fit/parameters.json': sha(PARAMS),
    },
    candidates: {
      a: 'v1 as shipped: recipes.json via predictedLin (flat -> 10 deg entry, 45 deg roof -> 90 deg wall entry)',
      b: 'frozen v2 fit (parameters.json), cavity interior, no dark patch, deposit and ri as fitted',
      c: 'shipped optics in the v2 engine, physical black model, NO_BLACK, deposit 0, no interface reflectance',
      d: 'routing: roofs from a, flat tops from c',
    },
    geometry:
      'observation builder of plate A prime (buildObservationsV3): top = cavity 6 mm + 1 mm far wall of the recipe + 1 mm K + paper 0.9; roofs = 45 deg face, 3 loops 1.26 mm, cavity 5.48 mm, escape; references = pins of the same geometry',
    photons: PHOTONS,
    seeds: PHOTON_SEEDS,
    cells,
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'predictions.json'), JSON.stringify(out, null, 1));
}, 21_600_000);
