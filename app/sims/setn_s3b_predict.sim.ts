// Plate A' set N, Amendment 7 (stage 3B preview question): frozen predictions of the flat tops and 45 degree roofs
// under the CURRENT production estimate, written before any set N photo is read, clicked or measured
// (project/research/s3b-setN-prereg-2026-12-18.md). Reads no photo and no measurement.
// Arms (all from the shipped generic estimate of the built-in CMYKW set, no owner fit):
//   T10  tops: the shipped table's 10 degree entry (assets/generic_table.json; the flat-face preview with ?toprecipe off)
//   TL   tops: the shipped flat-top column (assets/generic_top_lin.json; adding-doubling, printed sub-layer order)
//   TLg  tops, descriptive: adding-doubling of the same model over plate A''s as-printed top chain (5 shell layers,
//        6 mm cavity, 1 mm far wall, mean of the 4 mm K and W core chains, 1 mm K, paper 0.9)
//   R90  roofs: the shipped table's 90 degree entry (today's rule: faces at 30 degrees or more are walls, roof weight 0)
//   E45  roofs: the engine's Monte Carlo of the same model on the 45 degree roof geometry (geometric mirror), 200000
//        photons per seed, seeds 7 and 13, mean; nominal camera (psiF = psiT = 0), recomputed at the fitted psi at
//        scoring time with this file at its commit (registered method of Amendment 1)
// Per cell and arm: Rx (the cell) and the arm's own RK and RW (same-geometry K and W pins; for T10, TL and R90 the
// table entries of the single filaments K and W at the same face class). Linear sRGB, white-normalised (0.85 scale).
// PMODE: all (default; small PHOTONS for a smoke test) | shard (SHARD=i/n SIM_OUT=dir) | merge (SHARDS=dir OUT=dir).
//   npx vitest run -c sims/vitest.sims.config.ts sims/setn_s3b_predict.sim.ts
import { createHash } from 'node:crypto';
import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import type { RGB } from '../src/lib/color';
import { adPredict } from '../src/lib/lightmodel/v2/hybrid';
import type { ObsGeometry, RecipeRef } from '../src/lib/lightmodel/v2/types';
import {
  basePredictedLin,
  recipeKey,
  setRoofWeight,
  setTable,
} from '../src/lib/optimizer';
import table from '../src/assets/generic_table.json' with { type: 'json' };
import topCol from '../src/assets/generic_top_lin.json' with { type: 'json' };
import { PHOTON_SEEDS } from './plateALib';
import {
  K_MAT,
  SCORABLE,
  W_MAT,
  genericModel,
  isNominal,
  label,
  mc as mcLib,
  mcItems as mcItemsLib,
  mcKey,
  parts,
  plan as planLib,
  psiFromEnv,
  r5,
} from './setnPredictLib';

const MODE = process.env.PMODE ?? 'all';
const OUT = process.env.OUT ?? '../project/research/s3b-setN';
const PHOTONS = Number(process.env.PHOTONS ?? 200000);
// Camera angle option (degrees): PSI_F elevation of the F photos, PSI_T tilt of the T photos. The default 0 is the
// registered nominal camera; it writes predictions.json. Another angle writes predictions_psiF<a>_psiT<b>.json and
// never touches the frozen file. ACCEPTED_PHOTOS=<accepted_photos.json> computes both angles from the registered cameras
// by the rule of setnPsiLib.ts (Amendment 8 (5c)) and always writes the angle-named file.
const PSI = psiFromEnv();
const plan = () => planLib(PSI);
const mcItems = () => mcItemsLib(PSI);
const mc = (r: RecipeRef, g: ObsGeometry) => mcLib(r, g, PHOTONS);

function withCore(g: ObsGeometry, mat: number): ObsGeometry {
  const b = g.backing;
  if (b.kind !== 'cavity' || b.then.kind !== 'solid')
    throw new Error('unexpected top backing');
  return {
    ...g,
    backing: {
      ...b,
      then: { kind: 'solid', material: mat, thickness: 4, then: b.then },
    },
  };
}

it('shard', () => {
  if (MODE !== 'shard') return;
  const [si, sn] = (process.env.SHARD ?? '0/1').split('/').map(Number);
  const res: { key: string; value: RGB }[] = [];
  mcItems().forEach(([r, g], i) => {
    if (i % sn !== si) return;
    const value = mc(r, g);
    res.push({ key: mcKey(r, g), value });
    console.log(
      'PRED ' + JSON.stringify({ key: mcKey(r, g), photons: PHOTONS, value }),
    );
  });
  const dir = process.env.SIM_OUT ?? '.';
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    join(dir, `shard_${si}.json`),
    JSON.stringify({ photons: PHOTONS, seeds: PHOTON_SEEDS, res }),
  );
}, 21_600_000);

it('all or merge', () => {
  if (MODE === 'shard') return;
  const t0 = performance.now();
  const store = new Map<string, RGB>();
  if (MODE === 'merge')
    for (const f of readdirSync(process.env.SHARDS!))
      if (/^shard_\d+\.json$/.test(f)) {
        const d = JSON.parse(
          readFileSync(join(process.env.SHARDS!, f), 'utf8'),
        );
        if (d.photons !== PHOTONS) throw new Error('photon count mismatch');
        for (const r of d.res) store.set(r.key, r.value);
      }
  const mcValue = (r: RecipeRef, g: ObsGeometry): RGB => {
    const k = mcKey(r, g);
    if (!store.has(k)) {
      if (MODE === 'merge') throw new Error('missing MC item ' + k);
      store.set(k, mc(r, g));
    }
    return store.get(k)!;
  };
  // shipped table and its flat-top column, keyed like the optimizer
  setTable(table as Parameters<typeof setTable>[0]);
  setRoofWeight(0);
  const col = topCol as { table: string; top_lin: number[][] };
  if (
    col.table !== table.version ||
    col.top_lin.length !== table.recipes.length
  )
    throw new Error('top column does not belong to the shipped table');
  const topLin = new Map(
    table.recipes.map((r, i) => [
      recipeKey({ slots: r.c, ratios: r.r }),
      col.top_lin[i] as RGB,
    ]),
  );
  const slots = (r: RecipeRef) => ({
    slots: r.comps.map((c) => c + 1),
    ratios: [...r.ratios],
  });
  const t10 = (r: RecipeRef) => basePredictedLin(slots(r), 0);
  const w90 = (r: RecipeRef) => basePredictedLin(slots(r), 45);
  const tl = (r: RecipeRef) => {
    const v = topLin.get(recipeKey(slots(r)));
    if (!v) throw new Error('no top_lin for ' + label(r));
    return v;
  };
  const ad = (r: RecipeRef, g: ObsGeometry, coreKW: boolean): RGB => {
    const m = genericModel();
    if (!coreKW) {
      const a = adPredict(m, r, g);
      if (!a.exact) throw new Error('inexact AD ' + label(r));
      return a.value as RGB;
    }
    const [kv, wv] = [K_MAT, W_MAT].map((mat) => {
      const a = adPredict(m, r, withCore(g, mat));
      if (!a.exact) throw new Error('inexact AD ' + label(r));
      return a.value;
    });
    return [0, 1, 2].map((c) => 0.5 * (kv[c] + wv[c])) as RGB;
  };
  const tri = (v: RGB[]) => ({
    Rx: v[0].map(r5),
    RK: v[1].map(r5),
    RW: v[2].map(r5),
  });
  const cells = plan().map((o) => {
    const ps = parts(o);
    const rs = ps.map(([r]) => r);
    const arms: Record<string, ReturnType<typeof tri>> =
      o.feature === 'top'
        ? {
            T10: tri(rs.map(t10)),
            TL: tri(rs.map(tl)),
            TLg: tri(ps.map(([r, g], i) => ad(r, g, i === 0))),
          }
        : {
            R90: tri(rs.map(w90)),
            E45: tri(ps.map(([r, g]) => mcValue(r, g))),
          };
    return {
      id: o.id,
      unit: o.unit,
      piece: o.piece,
      feature: o.feature,
      scorable: SCORABLE(o.id, o.unit ?? -1),
      recipe: label(o.recipe),
      comps: o.recipe.comps,
      ratios: o.recipe.ratios,
      psi: o.geometry.psi,
      theta: o.geometry.theta,
      arms,
    };
  });
  const sha = (f: string) =>
    createHash('sha256').update(readFileSync(f)).digest('hex');
  const out = {
    frozen: new Date().toISOString().slice(0, 10),
    note: 'Amendment 7 of the set N registration. Frozen before any set N photo is read, clicked or measured. No print data entered these numbers.',
    appCommit: execSync('git rev-parse HEAD').toString().trim(),
    inputs: {
      'app/src/assets/generic_table.json': sha('src/assets/generic_table.json'),
      'app/src/assets/generic_top_lin.json': sha(
        'src/assets/generic_top_lin.json',
      ),
    },
    model:
      'modelFromSet(BUILTIN_SET, engine kernel, mcTarget BAKE_TARGET_DE00, seed ESTIMATE_SEED) -> v1ToV2, physical black, NO_BLACK, deposit 0 (the model of generic_top_lin.json)',
    arms: {
      T10: 'tops: shipped table 10 degree entry (flat-face preview, ?toprecipe off); pins: 10 degree entries of K and W',
      TL: 'tops: shipped flat-top column top_lin; pins: top_lin of K and W',
      TLg: 'tops, descriptive: adding-doubling over the as-printed plate A prime top chain (mean of K and W core chains); pins: adding-doubling of the pin geometry',
      R90: 'roofs: shipped table 90 degree entry (rule: 45 degree face = wall, roof weight 0); pins: 90 degree entries of K and W',
      E45: 'roofs: engine Monte Carlo on the 45 degree roof geometry, nominal psi; pins: same geometry',
    },
    photons: PHOTONS,
    seeds: PHOTON_SEEDS,
    seconds: Math.round((performance.now() - t0) / 1000),
    cells,
  };
  mkdirSync(OUT, { recursive: true });
  // angles from the registration (ACCEPTED_PHOTOS) never write the frozen file name, even at exactly 0 and 0
  const frozen = isNominal(PSI) && !process.env.ACCEPTED_PHOTOS;
  const name = frozen
    ? 'predictions.json'
    : `predictions_psiF${PSI.psiF}_psiT${PSI.psiT}.json`;
  writeFileSync(
    join(OUT, name),
    JSON.stringify(frozen ? out : { ...out, psi: PSI }, null, 1),
  );
}, 21_600_000);
