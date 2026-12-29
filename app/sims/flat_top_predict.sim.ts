// Plate A' set N: frozen predictions of the flat tops and 45 degree roofs, written BEFORE any set N photo is read
// (project/test-prints/plate-A-prime/setN-predictions/README.md). Reads no photo and no measurement.
// Arms:
//   A   v1 as shipped: recipes.json through the optimiser (flat face -> the 10 degree entry, 45 degree roof -> the
//       90 degree wall entry, as `predictedLin` does with the shipped roof weight 0);
//   B   the shipped optics in the v2 engine with every v2-only term null (scripts/flat_top_lin.ts: v1ToV2, physical
//       black model, NO_BLACK, deposit 0), flat tops by adding-doubling in the planar top geometry of the 3MF
//       (hollow tower, 3 walls, 5 shell layers), roofs by the engine's Monte Carlo (the old plan's candidate c);
//   Cp  the same optics and model as B, the engine's Monte Carlo at 10 degrees (the v1 wall geometry at 10 degrees,
//       mirror interior) for the flat tops; roofs as B;
//   b   the frozen v2 fit project/research/v2-takeover-fit/parameters.json (cavity interior, no dark patch);
//   d   routing: roofs from A, flat tops from B.
// Amendment 4 (AMEND4=1, same PMODE values, the registered file is not touched): the arms with the geometric sawtooth mirror
//   Bg  = B-geo, the same call as B (the engine now traces the mirror backing of a sloped face geometrically); roofs by
//         the engine's Monte Carlo, flat tops by adding-doubling (identical to B);
//   Cg  = Cp-geo, the same call as Cp (flat tops by the engine's Monte Carlo at 10 degrees over the mirror interior,
//         where the old per-layer fold acted); roofs as Bg.
//   Writes predictions_amendment4.json with the two new arms and their distance to the registered B and Cp.
// Cells: the 16 T tops, 16 F roofs and 16 T roofs of plate A' (observation builder of the app, nominal camera psiF = psiT
// = 0). Per cell and arm: Rx (the cell), RK and RW (the model's reference pins of the same geometry); the scorer forms
// v = RK + q (RW - RK) from the photo and scores dE00(Rx, v) (project/test-prints/plate-v3-A/predictions.md).
// Monte Carlo items (roofs, Cp) are 200000 photons with seeds 7 and 13, averaged. PMODE:
//   all    (default) every item in one process (smoke test with a small PHOTONS);
//   shard  SHARD=i/n SIM_OUT=<dir>: the MC items with index % n == i; prints one `PRED {json}` line per item, writes shard_i.json;
//   merge  PRED_FILE=<concatenated PRED lines> and/or SHARDS=<dir with shard_*.json> OUT=<dir>: writes predictions.json.
//   npx vitest run -c sims/vitest.sims.config.ts sims/flat_top_predict.sim.ts
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToHex, linToLab, type RGB } from '../src/lib/color';
import { predictedLin } from '../src/lib/optimizer';
import { modelFromJson, type ModelJson } from '../src/lib/lightmodel/model';
import modelJson from '../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import { bakeGeometry } from '../src/lib/lightmodel/v2/backing';
import { adPredict } from '../src/lib/lightmodel/v2/hybrid';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import { NO_BLACK } from '../src/lib/lightmodel/v2/materials';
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

const MODE = process.env.PMODE ?? 'all';
const OUT =
  process.env.OUT ?? '../project/test-prints/plate-A-prime/setN-predictions';
const PHOTONS = Number(process.env.PHOTONS ?? 200000);
const PARAMS = '../project/research/v2-takeover-fit/parameters.json';
const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

type Arm = 'b' | 'B' | 'Cp' | 'Bg' | 'Cg';
const AMEND4 = process.env.AMEND4 === '1';
const SLOT = ['C', 'M', 'Y', 'K', 'W'];
const label = (r: RecipeRef) =>
  r.comps
    .map((c, i) => `${SLOT[c]}${Math.round(r.ratios[i] * 100)}`)
    .join('')
    .replace(/^([CMYKW])100$/, '$1');

/** b: the frozen fit on the shipped v2 base (scripts/v2_takeover_predict.ts), physical black model with no terms. */
function frozenFit(): ModelV2 {
  const fit = JSON.parse(readFileSync(PARAMS, 'utf8'));
  const base: ModelV2 = {
    ...v1ToV2(modelFromJson(modelJson as unknown as ModelJson)),
    interior: { kind: 'cavity' },
    blackModel: 'physical',
    black: { ...NO_BLACK },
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
const MODELS: Record<Arm, ModelV2> = {
  b: frozenFit(),
  B: flatTopModel(),
  Cp: flatTopModel(),
  Bg: flatTopModel(),
  Cg: flatTopModel(),
};

interface Item {
  arm: Arm;
  recipe: RecipeRef;
  geometry: ObsGeometry;
  /** flat top over the 4 mm K|W core halves (amendment 1): the mean of the K-core and the W-core chains */
  coreKW?: boolean;
}
const CORE = (process.env.CORE ?? 'printed') as 'printed' | 'none';
const K_MAT = 3;
const W_MAT = 4;
/** The top chain with the 4 mm core of material `mat` inserted between the bottom shell and the 1 mm K base. */
function withCore(g: ObsGeometry, mat: number): ObsGeometry {
  const b = g.backing;
  if (!('kind' in b) || b.kind !== 'cavity' || b.then.kind !== 'solid')
    throw new Error('unexpected top backing');
  return {
    ...g,
    backing: {
      ...b,
      then: { kind: 'solid', material: mat, thickness: 4, then: b.then },
    },
  };
}
const keyOf = (it: Item) => it.arm + predKeyOf(it);
const isAd = (it: Item) =>
  adPredict(MODELS[it.arm], it.recipe, it.geometry).exact;
const mcOf = (it: Item): RGB => {
  const runs = PHOTON_SEEDS.map(
    (seed) =>
      predictObs(MODELS[it.arm], it.recipe, it.geometry, {
        photons: PHOTONS,
        seed,
      }).value,
  );
  return [0, 1, 2].map(
    (c) => runs.reduce((s, r) => s + r[c], 0) / runs.length,
  ) as RGB;
};

const v1Value = (recipe: RecipeRef, flat: boolean): RGB =>
  predictedLin(
    { slots: recipe.comps.map((c) => c + 1), ratios: [...recipe.ratios] },
    flat ? 0 : 45,
  );

/** The cells and, per cell and arm, the three items (cell, K pin, W pin). */
function plan() {
  const p = plateAPlan();
  const obs = plateObservations(p, syntheticPhotos(p), {
    psiF: 0,
    psiT: 0,
  }).filter((o) => ['top', 'roofF', 'roofT'].includes(o.feature));
  const itemsOf = (o: (typeof obs)[number], arm: Arm) => {
    const parts = [
      [o.recipe, o.geometry],
      [o.ref!.k.recipe, o.ref!.k.geometry],
      [o.ref!.w.recipe, o.ref!.w.geometry],
    ] as [RecipeRef, ObsGeometry][];
    return parts.map(
      ([recipe, geometry], i): Item => ({
        arm,
        recipe,
        geometry:
          arm === 'Cp' || arm === 'Cg'
            ? bakeGeometry(MODELS[arm], recipe, 10)
            : geometry,
        // the cell window (x 2 to 8.5 of a 10.5 mm unit) lies half over the K half and half over the W half of the core
        ...(CORE === 'printed' &&
        i === 0 &&
        o.feature === 'top' &&
        arm !== 'Cp' &&
        arm !== 'Cg'
          ? { coreKW: true }
          : {}),
      }),
    );
  };
  return { obs, itemsOf };
}

function uniqueMc(): Item[] {
  const { obs, itemsOf } = plan();
  const seen = new Set<string>();
  const out: Item[] = [];
  for (const o of obs)
    for (const arm of (AMEND4
      ? o.feature === 'top'
        ? ['Bg', 'Cg']
        : ['Bg']
      : o.feature === 'top'
        ? ['b', 'B', 'Cp']
        : ['b', 'B']) as Arm[])
      for (const it of itemsOf(o, arm)) {
        const k = keyOf(it);
        if (seen.has(k)) continue;
        seen.add(k);
        if (arm === 'Cp' || arm === 'Cg' || !isAd(it)) out.push(it);
      }
  return out;
}

it('shard', () => {
  if (MODE !== 'shard') return;
  const [si, sn] = (process.env.SHARD ?? '0/1').split('/').map(Number);
  const res: { key: string; value: RGB }[] = [];
  uniqueMc().forEach((it, idx) => {
    if (idx % sn !== si) return;
    const value = mcOf(it);
    res.push({ key: keyOf(it), value });
    console.log(
      'PRED ' + JSON.stringify({ key: keyOf(it), photons: PHOTONS, value }),
    );
  });
  const dir = process.env.SIM_OUT ?? '.';
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `shard_${si}.json`),
    JSON.stringify({ photons: PHOTONS, seeds: PHOTON_SEEDS, res }),
  );
}, 21_600_000);

/** Amendment 4: the two arms with the geometric mirror, and their distance to the registered B and Cp (a check, no data). */
function writeAmendment4(
  obs: ReturnType<typeof plan>['obs'],
  itemsOf: ReturnType<typeof plan>['itemsOf'],
  value: (it: Item) => RGB,
) {
  const reg = JSON.parse(
    readFileSync(join(OUT, 'predictions.json'), 'utf8'),
  ) as {
    cells: {
      id: string;
      arms: Record<string, { Rx: RGB; RK: RGB; RW: RGB }>;
    }[];
  };
  const tri = (vals: RGB[]) => ({
    Rx: vals[0].map(r5),
    RK: vals[1].map(r5),
    RW: vals[2].map(r5),
  });
  const lab = (v: RGB) => linToLab(v.map((x) => Math.max(1e-4, x)) as RGB);
  const dist: Record<string, number[]> = {
    'B-geo vs B': [],
    'Cp-geo vs Cp': [],
  };
  const maxAbs: Record<string, number> = { 'B-geo vs B': 0, 'Cp-geo vs Cp': 0 };
  const cells = obs.map((o) => {
    const flat = o.feature === 'top';
    const bg = tri(itemsOf(o, 'Bg').map(value));
    const cg = flat ? tri(itemsOf(o, 'Cg').map(value)) : bg;
    const old = reg.cells.find((c) => c.id === o.id)!.arms;
    for (const [name, mine, theirs] of [
      ['B-geo vs B', bg, old.B],
      ['Cp-geo vs Cp', cg, old.Cp],
    ] as [string, typeof bg, typeof bg][]) {
      dist[name].push(deltaE00(lab(mine.Rx as RGB), lab(theirs.Rx as RGB)));
      for (const k of ['Rx', 'RK', 'RW'] as const)
        for (let c = 0; c < 3; c++)
          maxAbs[name] = Math.max(
            maxAbs[name],
            Math.abs(mine[k][c] - theirs[k][c]),
          );
    }
    return {
      id: o.id,
      feature: o.feature,
      arms: { 'B-geo': bg, 'Cp-geo': cg },
      hex: {
        'B-geo': linToHex(bg.Rx as RGB),
        'Cp-geo': linToHex(cg.Rx as RGB),
      },
    };
  });
  const q = (v: number[], f: number) =>
    [...v].sort((a, b) => a - b)[Math.floor(f * (v.length - 1))];
  const out = {
    registered: new Date().toISOString().slice(0, 10),
    note: 'Amendment 4 arms, computed from code only (no print data). The registered predictions.json is not changed.',
    appCommit: execSync('git rev-parse HEAD').toString().trim(),
    arms: {
      'B-geo':
        'the call of B ({...v1ToV2(m), blackModel physical, black NO_BLACK, deposit 0}) in the engine with the geometric sawtooth mirror; roofs by engine Monte Carlo, flat tops by adding-doubling',
      'Cp-geo':
        'the call of Cp in the engine with the geometric sawtooth mirror: flat tops by the engine Monte Carlo at 10 degrees (v1 wall geometry, mirror interior), roofs as B-geo',
    },
    photons: PHOTONS,
    seeds: PHOTON_SEEDS,
    distanceToRegistered: Object.fromEntries(
      Object.keys(dist).map((k) => [
        k,
        {
          dE00Median: q(dist[k], 0.5),
          dE00Max: q(dist[k], 1),
          maxAbsDifferenceAnyValue: maxAbs[k],
          byClass: Object.fromEntries(
            ['top', 'roofF', 'roofT'].map((f) => {
              const v = dist[k].filter((_, i) => obs[i].feature === f);
              return [f, { n: v.length, median: q(v, 0.5), max: q(v, 1) }];
            }),
          ),
        },
      ]),
    ),
    cells,
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(
    join(OUT, 'predictions_amendment4.json'),
    JSON.stringify(out, null, 1),
  );
}

it('all or merge', () => {
  if (MODE === 'shard') return;
  const store = new Map<string, RGB>();
  if (MODE === 'merge') {
    const add = (r: { key: string; photons: number; value: RGB }) => {
      if (r.photons !== PHOTONS) throw new Error('photon count mismatch');
      store.set(r.key, r.value);
    };
    if (process.env.PRED_FILE)
      for (const l of readFileSync(process.env.PRED_FILE, 'utf8').split('\n')) {
        const m = l.match(/PRED (\{.*\})/);
        if (m) add(JSON.parse(m[1]));
      }
    if (process.env.SHARDS)
      for (const f of readdirSync(process.env.SHARDS))
        if (/^shard_\d+\.json$/.test(f)) {
          const d = JSON.parse(
            readFileSync(join(process.env.SHARDS, f), 'utf8'),
          );
          for (const r of d.res) add({ ...r, photons: d.photons });
        }
  }
  const value = (it: Item): RGB => {
    const k = keyOf(it);
    if (it.coreKW) {
      const [kv, wv] = [K_MAT, W_MAT].map(
        (mat) =>
          adPredict(MODELS[it.arm], it.recipe, withCore(it.geometry, mat))
            .value,
      );
      return [0, 1, 2].map((c) => 0.5 * (kv[c] + wv[c])) as RGB;
    }
    if (it.arm !== 'Cp' && it.arm !== 'Cg' && isAd(it))
      return adPredict(MODELS[it.arm], it.recipe, it.geometry).value;
    if (!store.has(k)) {
      if (MODE === 'merge') throw new Error('missing MC item ' + k);
      store.set(k, mcOf(it));
    }
    return store.get(k)!;
  };
  const { obs, itemsOf } = plan();
  if (AMEND4) {
    writeAmendment4(obs, itemsOf, value);
    return;
  }
  const cells = obs.map((o) => {
    const flat = o.feature === 'top';
    const tri = (vals: RGB[]) => ({
      Rx: vals[0].map(r5),
      RK: vals[1].map(r5),
      RW: vals[2].map(r5),
    });
    const parts = [o.recipe, o.ref!.k.recipe, o.ref!.w.recipe];
    const arms: Record<string, ReturnType<typeof tri>> = {
      A: tri(parts.map((r) => v1Value(r, flat))),
      b: tri(itemsOf(o, 'b').map(value)),
      B: tri(itemsOf(o, 'B').map(value)),
    };
    if (flat) arms.Cp = tri(itemsOf(o, 'Cp').map(value));
    // Cp changes only the flat tops; its roofs are B's
    else arms.Cp = arms.B;
    arms.d = flat ? arms.B : arms.A;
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
      arms,
      hex: Object.fromEntries(
        Object.entries(arms).map(([k, v]) => [k, linToHex(v.Rx as RGB)]),
      ),
    };
  });
  const sha = (f: string) =>
    createHash('sha256').update(readFileSync(f)).digest('hex');
  const out = {
    registered: new Date().toISOString().slice(0, 10),
    note: 'Frozen before any set N photo is read. Nominal camera (psiF = psiT = 0); arm A does not depend on the camera.',
    appCommit: execSync('git rev-parse HEAD').toString().trim(),
    inputs: {
      'app/tests/fixtures/historical/model_cone.json': sha(
        'tests/fixtures/historical/model_cone.json',
      ),
      'app/tests/fixtures/historical/recipes.json': sha(
        'tests/fixtures/historical/recipes.json',
      ),
      'project/research/v2-takeover-fit/parameters.json': sha(PARAMS),
    },
    arms: {
      A: 'v1 as shipped (recipes.json via predictedLin: flat -> 10 deg entry, 45 deg roof -> 90 deg wall entry)',
      B: 'shipped optics in the v2 engine, {...v1ToV2(m), blackModel physical, black NO_BLACK, deposit 0}; flat tops by adding-doubling in the planar top geometry of the 3MF; roofs by engine Monte Carlo',
      Cp: 'same model as B; flat tops by the engine Monte Carlo at 10 degrees (v1 wall geometry, mirror interior); roofs as B',
      b: 'frozen v2 fit (parameters.json): cavity interior, physical black model with no terms, deposit and ri as fitted; tops by adding-doubling, roofs by Monte Carlo',
      d: 'routing: roofs from A, flat tops from B',
    },
    geometry:
      'observation builder of plate A prime (buildObservationsV3): top = cavity 6 mm + 1 mm far wall of the recipe + 1 mm K + paper 0.9; roofs = 45 deg face, 3 loops 1.26 mm, cavity 5.48 mm, escape; references = pins of the same geometry',
    core:
      CORE === 'printed'
        ? 'amendment 1 (2026-12-13): flat tops of arms b, B and d over the as-printed core: the mean of the chains with a 4 mm K core and a 4 mm W core under the 1 mm bottom shell, then the 1 mm K base and paper'
        : 'original: 1 mm K then paper under the bottom shell',
    photons: PHOTONS,
    seeds: PHOTON_SEEDS,
    cells,
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'predictions.json'), JSON.stringify(out, null, 1));
}, 21_600_000);
