// Fit guard: is a calibration fit stalled, and can the app tell? project/research/fit-guard-2026-12.md.
//
// GATE_MODE=card  SET=<capture set>  DIAGNOSIS ONLY on the opened Dec 13 card (development data): the dialog's path
//   (clean start, dialog bases, coverage gate, `coord` with 2 rounds) with SEEDS fit seeds, against the same search
//   repeated until its misfit stops falling and against `lm`. Nothing is selected and no accuracy is claimed.
//   The benchmark's calibrated arm leaves out the K and W references; the dialog fits them too (cardCells.ts), so they
//   are added here at their base values, as measureCard returns them. Writes card-<SET>.json into SIM_OUT.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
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
import type { TargetTable } from '../src/lib/benchmark/targets';
import { planCard } from '../src/lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../src/lib/calibration/cardCoverageRun';
import { cleanStartModel } from '../src/lib/calibration/inputs';
import { toModelScale } from '../src/lib/calibration/measure';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { BUILTIN_SET } from '../src/lib/filaments';
import {
  fitAll,
  type FitOptions,
  type Observation,
} from '../src/lib/lightmodel/calibrate';
import {
  engineModel,
  engineObs,
  engineRgb,
} from '../src/lib/lightmodel/engine';
import {
  modelFromJson,
  type Model,
  type ModelJson,
} from '../src/lib/lightmodel/model';

const ROOT = resolve(__dirname, '../..');
const OUT = resolve(process.env.SIM_OUT ?? '/tmp/fit-guard');
/** photons and seed of the confirmation misfit: never the draws a fit has seen (fit seeds are 11 + 101 s) */
const CONFIRM_PHOTONS = 60000;
const CONFIRM_SEED = 770011;
/** a safety cap of the repeated search; a run that reaches it says so */
const MAX_REPEATS = 15;

const engineLin = (
  m: Model,
  slots: number[],
  ratios: number[],
  n: number,
  seed: number,
) => {
  const em = engineModel(m);
  return engineRgb(em, engineObs(em, slots, ratios), n, seed).value as RGB;
};

/** dE00 of every mixture cell between the model (fresh photons) and its reading; solid cells are met by construction */
const misfit = (m: Model, obs: Observation[]) =>
  obs.flatMap((o, i) =>
    o.slots.length < 2
      ? []
      : [
          deltaE00(
            linToLab(
              engineLin(
                m,
                o.slots,
                o.ratios,
                CONFIRM_PHOTONS,
                CONFIRM_SEED + 7 * i,
              ),
            ),
            linToLab(o.measuredLin),
          ),
        ],
  );
const sum = (v: number[]) => v.reduce((a, b) => a + b, 0);

/** the default search again from where it stopped, until the confirmation misfit no longer falls; the best is kept */
function repeatCoord(first: Model, obs: Observation[], opts: FitOptions) {
  let best = first;
  let bestV = sum(misfit(first, obs));
  const trace = [bestV];
  while (trace.length <= MAX_REPEATS) {
    const m = fitAll(best, obs, opts).model;
    const v = sum(misfit(m, obs));
    trace.push(v);
    if (v >= bestV) return { model: best, trace, capped: false };
    best = m;
    bestV = v;
  }
  return { model: best, trace, capped: true };
}

async function card() {
  const cs = CAPTURE_SETS.find((s) => s.id === process.env.SET);
  if (!cs) throw new Error(`unknown capture set ${process.env.SET}`);
  const nSeeds = Number(process.env.SEEDS ?? 8);
  const targets = JSON.parse(
    loadFrozen(ROOT, FROZEN_FILES_V2).targetsJson,
  ) as TargetTable;
  const list = JSON.parse(
    readFileSync(
      resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
      'utf8',
    ),
  ) as RecipeList;
  resetOptimizerState();
  const start = calibratedStart(BUILTIN_SET);
  const plan = planCard();
  const readings = readingsOf(targets, cs.photos);
  const refs = [plan.refs.black!, plan.refs.white!];
  const obsWith = (bases: typeof start.bases): Observation[] => [
    ...fitObservations(readings, plan, bases),
    ...refs.map((i, k) => ({
      slots: plan.nubs[i].recipe.slots.map((s) => s - 1),
      ratios: [1],
      angle: 90,
      measuredLin: toModelScale(k ? [1, 1, 1] : [0, 0, 0], 'kw', bases) as RGB,
    })),
  ];
  const obs = obsWith(start.bases);
  const accepted = new Set([...readings.map((r) => r.index), ...refs]);
  const ses = readingSes(
    readings.map((r) => ({
      index: r.index,
      relSe: r.relSe,
      whiteBase: start.bases.whiteBase,
      blackBase: start.bases.blackBase,
    })),
  );
  const free = (
    await runCoverage(
      await cleanEstimate(BUILTIN_SET),
      plan,
      accepted,
      ['limited', 'accepted'],
      undefined,
      { relSe: ses },
    )
  ).accepted!.calibrated;
  const from = await cleanStartModel(start.model, BUILTIN_SET, free);
  const recipes = [...list.card, ...list.sample];
  const predict = (m: Model) =>
    recipes.map((x) =>
      engineLin(
        m,
        x.c.map((v) => v - 1),
        x.r,
        20000,
        7,
      ),
    );
  const describe = (m: Model) => ({
    misfit: misfit(m, obs),
    mut: m.filaments.map((f) => f.mut),
    lin: predict(m),
  });
  const owner = modelFromJson(
    (
      JSON.parse(
        readFileSync(
          resolve(ROOT, 'project/calibrations/owner-p3c-2026-12-10.json'),
          'utf8',
        ),
      ) as { model: ModelJson }
    ).model,
  );
  const ownerObs = obsWith({
    whiteBase: owner.measuredBase?.[4],
    blackBase: owner.measuredBase?.[3],
  });
  const out = {
    set: cs.id,
    free,
    cells: readings.length,
    estimate: describe(from),
    ownerMisfit: misfit(owner, ownerObs),
    fits: [] as unknown[],
  };
  for (let s = 0; s < nSeeds; s++) {
    const seed = 11 + 101 * s;
    const opts = { ...start.fitOptions(free), seed };
    const t0 = Date.now();
    const one = fitAll(from, obs, opts).model;
    const t1 = Date.now();
    const rep = repeatCoord(one, obs, opts);
    const t2 = Date.now();
    const lm = fitAll(from, obs, { ...opts, search: 'lm' }).model;
    out.fits.push({
      seed,
      coord: describe(one),
      repeated: {
        ...describe(rep.model),
        trace: rep.trace,
        capped: rep.capped,
      },
      lm: describe(lm),
      seconds: [t1 - t0, t2 - t1, Date.now() - t2].map((x) => x / 1000),
    });
    writeFileSync(`${OUT}/card-${cs.id}.json`, JSON.stringify(out));
    console.log(`${cs.id} seed ${seed} done, ${(Date.now() - t0) / 1000} s`);
  }
}

it('fit guard', async () => {
  mkdirSync(OUT, { recursive: true });
  const mode = process.env.GATE_MODE ?? 'card';
  if (mode === 'card') await card();
  else throw new Error(`GATE_MODE ${mode}`);
});
