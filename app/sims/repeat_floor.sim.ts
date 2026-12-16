// Step B of project/research/repeatability-diagnosis-2026-12.md: noise floor of the default `coord` fit search on the
// Dec 13 card (opened development data, descriptive only; nothing is selected on it).
// One job per capture set (env SET); for each of SEEDS fit seeds (11 + 101 s, s = 0..SEEDS-1; 11 is the default seed)
// the fit only (no table bake) from the clean generic estimate, the dialog's bases, coverage gate and fit options,
// exactly as app/benchmark/calibrated.bench.ts, on the committed frozen targets-v2 readings. The fitted model then
// predicts the committed recipe list (card + sample, 80 recipes) at 90 degrees on the engine (PRED_PHOTONS, seed 7),
// so the seed spread is a fit effect, not a bake effect. Env: SET, SEEDS (5), SEARCH (coord), PRED_PHOTONS (20000),
// SMOKE_FIT_PHOTONS (code path test only: fixes the fit photons), SIM_OUT.
// Table: node sims/repeat_floor_table.mjs DIR.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  CAPTURE_SETS,
  fitObservations,
  readingsOf,
  type RecipeList,
} from '../src/lib/benchmark/calibratedArm';
import {
  calibratedStart,
  resetOptimizerState,
} from '../src/lib/benchmark/arms';
import { FROZEN_FILES_V2, loadFrozen } from '../src/lib/benchmark/frozen';
import { canonicalJson, type TargetTable } from '../src/lib/benchmark/targets';
import { planCard } from '../src/lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../src/lib/calibration/cardCoverageRun';
import { BUILTIN_SET } from '../src/lib/filaments';
import { PREBAKED_PHOTONS } from '../src/lib/genericOptics';
import { fitAll } from '../src/lib/lightmodel/calibrate';
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../src/lib/lightmodel/engine';

const ROOT = resolve(__dirname, '../..');
const SET_ID = process.env.SET ?? 'pairA';
const SEEDS = Number(process.env.SEEDS ?? 5);
const SEARCH = process.env.SEARCH ?? 'coord';
const PRED_PHOTONS = Number(process.env.PRED_PHOTONS ?? 20000);
const SMOKE = process.env.SMOKE_FIT_PHOTONS
  ? Number(process.env.SMOKE_FIT_PHOTONS)
  : null;
const OUT = resolve(process.env.SIM_OUT ?? resolve(ROOT, 'app/sims/out-floor'));

it(`repeat floor: ${SET_ID}, ${SEARCH}, ${SEEDS} seeds`, async () => {
  const cs = CAPTURE_SETS.find((s) => s.id === SET_ID);
  if (!cs) throw new Error(`unknown capture set ${SET_ID}`);
  mkdirSync(OUT, { recursive: true });
  const frozen = loadFrozen(ROOT, FROZEN_FILES_V2);
  const targets = JSON.parse(frozen.targetsJson) as TargetTable;
  const list = JSON.parse(
    readFileSync(
      resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
      'utf8',
    ),
  ) as RecipeList;
  expect(list.card).toHaveLength(16);
  expect(list.sample).toHaveLength(64);
  const all = [...list.card, ...list.sample];

  resetOptimizerState();
  const start = calibratedStart(BUILTIN_SET, { photons: PREBAKED_PHOTONS });
  const plan = planCard();
  const readings = readingsOf(targets, cs.photos);
  const obs = fitObservations(readings, plan, start.bases);
  const accepted = new Set(readings.map((r) => r.index));
  const cov = (
    await runCoverage(
      await cleanEstimate(BUILTIN_SET),
      plan,
      accepted,
      ['limited', 'accepted'],
      undefined,
      {
        relSe: readingSes(
          readings.map((r) => ({
            index: r.index,
            relSe: r.relSe,
            whiteBase: start.bases.whiteBase,
            blackBase: start.bases.blackBase,
          })),
        ),
      },
    )
  ).accepted!;
  const free = cov.calibrated;
  resetOptimizerState();

  const fits: unknown[] = [];
  for (let s = 0; s < SEEDS; s++) {
    const seed = 11 + 101 * s;
    const t0 = Date.now();
    const fo = start.fitOptions(free, SMOKE);
    const res = fitAll(start.model, obs, {
      ...fo,
      seed,
      search: SEARCH as 'coord',
    });
    const em = engineModel(res.model);
    const lin = all.map(
      (x) =>
        engineRgb(
          em,
          engineObs(
            em,
            x.c.map((v) => v - 1),
            x.r,
          ),
          PRED_PHOTONS,
          7,
        ).value,
    );
    fits.push({
      seed,
      seconds: (Date.now() - t0) / 1000,
      steps: res.steps,
      lin,
    });
    console.log(
      `${SET_ID} seed ${seed}: ${((Date.now() - t0) / 1000).toFixed(0)} s`,
    );
  }
  writeFileSync(
    `${OUT}/floor-${SET_ID}-${SEARCH}.json`,
    `${canonicalJson({
      schema: 'repeat-floor-v1',
      set: cs.id,
      group: cs.group,
      search: SEARCH,
      free,
      nObservations: obs.length,
      targetsSha256: frozen.targetsSha256,
      predPhotons: PRED_PHOTONS,
      smoke: SMOKE,
      nCard: list.card.length,
      fits,
    })}\n`,
  );
}, 21_600_000);
