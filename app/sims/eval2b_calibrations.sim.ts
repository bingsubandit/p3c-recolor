// Job-1 calibrations (stage 2, 2B; project/research/s9-amend-lmmap-arm-2026-12-17.md, section 6 item 1): one Actions job
// per (ARM x SET), five fit seeds each, 45 calibrations in all (30 without cloth1). Not run before cloth1 exists and S8 is frozen.
// Env: ARM = coord | lmeb | lmmap; SET = pairA | pairB | cloth1; TARGETS = v4 (default, Amendment 7), or v3 or v2 (the
// earlier freezes' inputs, for a control refit); CAPTURES = path to `cloth1.json`
// (sims/cloth1_intake.sim.ts). benchmark/job1CaptureSets gives the registered sets: the two existing photo pairs from
// the committed targets-v2 and cloth1, with the photo sha256 values, which go into every
// output below. No hand step. bake photons = CALIBRATED_PHOTONS (the app's fixed count); SIM_OUT = output directory; SMOKE_FIT_PHOTONS = code-path test only (marks the run `smoke`).
// Route: the same as benchmark/calibrated.bench.ts (clean estimate, calibrationInputs, runCoverage, fitAndBake, then
// optimizer.predictedLin at 90 degrees). The three arms differ only in search, alpha and priorSigma
// (calibratedFitOptions). The search is passed explicitly; defaultFitSearch() is not recorded.
// Per calibration it writes the predictions of the 28 fixed recipes (24 unseen + 4 repeats), the optimizer's pick for each
// of the 4 reserved targets, and the fitted table (gz) so that the slot recipes, known only after the slot fill, can be
// predicted from it. Predictions are hashed before anything reads them. A failed fit is recorded with its status and the
// start model's predictions (the analysis substitutes them). Nothing here scores a prediction.
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import {
  JOB1_FIT_SEEDS,
  JOB1_SEARCHES,
  calibratedArmDef,
  calibratedFitOptions,
  fitObservations,
  lmebAlphaFromRunA,
  recipeKey,
  type Job1Search,
  type ListedRecipe,
  type PredictionRecipe,
} from '../src/lib/benchmark/calibratedArm';
import {
  calibratedStart,
  resetOptimizerState,
} from '../src/lib/benchmark/arms';
import { job1CaptureSets } from '../src/lib/benchmark/job1CaptureSets';
import { sha256Hex } from '../src/lib/benchmark/registrationCache';
import { canonicalJson } from '../src/lib/benchmark/targets';
import { planCard } from '../src/lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../src/lib/calibration/cardCoverageRun';
import { fitAndBake } from '../src/lib/calibration/fit';
import { refineForTargets } from '../src/lib/calibration/refine';
import { modelToJson } from '../src/lib/calibration/store';
import { BUILTIN_SET } from '../src/lib/filaments';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { DEFAULT_ANGLES, type RecipeTable } from '../src/lib/lightmodel/bake';
import { bakeRecord, bakeSnapshot } from '../src/lib/lightmodel/bakeCore';
import { CALIBRATED_PHOTONS } from '../src/lib/lightmodel/bakeCore';
import { predictionConfigRecord } from '../src/lib/predictionConfig';
import {
  DEFAULT_PARAMS,
  defaultTable,
  optimizeColor,
  setMatchLevel,
  predictedLin,
  setTable,
  type Table,
} from '../src/lib/optimizer';

const ROOT = resolve(__dirname, '../..');
const ARM = (process.env.ARM ?? '') as Job1Search;
const SET_ID = process.env.SET ?? '';
const CAPTURES = process.env.CAPTURES ?? '';
// the same fixed count the app bakes a calibrated set with (S8, Dec 21), not an environment value
const PHOTONS = CALIBRATED_PHOTONS;
const SMOKE = process.env.SMOKE_FIT_PHOTONS
  ? Number(process.env.SMOKE_FIT_PHOTONS)
  : null;
const OUT = resolve(
  process.env.SIM_OUT ?? resolve(ROOT, 'app/sims/out-eval2b'),
);

interface EvalListFile {
  unseen: ListedRecipe[];
  repeats: ListedRecipe[];
  reservedTargets: string[];
}

const predictAll = (list: ListedRecipe[]): PredictionRecipe[] =>
  list.map((x) => ({
    c: x.c,
    r: x.r,
    lin: predictedLin({ slots: x.c, ratios: x.r }, 90),
  }));

it(`job 1 calibrations: ${ARM} on ${SET_ID}, ${JOB1_FIT_SEEDS.length} seeds`, async () => {
  expect(JOB1_SEARCHES).toContain(ARM);
  expect(
    CAPTURES,
    'CAPTURES (path to the intake rel.json) is required',
  ).not.toBe('');
  mkdirSync(OUT, { recursive: true });

  const capText = readFileSync(resolve(CAPTURES), 'utf8');
  const targetsText = readFileSync(
    resolve(
      ROOT,
      `data/benchmark/production/targets/dec13/targets-${process.env.TARGETS ?? 'v4'}.json`,
    ),
    'utf8',
  );
  const cs = job1CaptureSets(capText, targetsText).find((s) => s.id === SET_ID);
  if (!cs) throw new Error(`unknown capture set ${SET_ID}`);
  const listText = readFileSync(
    resolve(ROOT, 'data/benchmark/production/eval-2b/recipes-v1.json'),
    'utf8',
  );
  const list = JSON.parse(listText) as EvalListFile;
  const fixed = [...list.unseen, ...list.repeats].map((x) => ({
    c: x.c,
    r: x.r,
  }));
  expect(fixed).toHaveLength(28);

  // the arm: lmeb gets alpha from the committed run A (checked by sha256), lmmap gets priorSigma = ln 2
  let alpha: number[] | undefined;
  let alphaSha: string | null = null;
  if (ARM === 'lmeb') {
    const runA = readFileSync(
      resolve(ROOT, 'project/research/lmeb-runA/runA.json'),
      'utf8',
    );
    alpha = lmebAlphaFromRunA(runA, sha256Hex);
    alphaSha = sha256Hex(runA);
  }
  const def = calibratedArmDef(ARM, alpha);

  resetOptimizerState();
  const start = calibratedStart(BUILTIN_SET);
  const plan = planCard();
  const obs = fitObservations(cs.readings, plan, start.bases);
  const accepted = new Set(cs.readings.map((r) => r.index));
  // the legacy coverage rule, computed once per capture set, arm-independent
  const cov = (
    await runCoverage(
      await cleanEstimate(BUILTIN_SET),
      plan,
      accepted,
      ['limited', 'accepted'],
      undefined,
      {
        relSe: readingSes(
          cs.readings.map((r) => ({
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
  const generic = predictAll(fixed);

  const common = {
    schema: 'eval2b-calibration-v1',
    arm: def.id,
    search: def.search,
    alpha: def.alpha ?? null,
    alphaSourceSha256: alphaSha,
    priorSigma: def.priorSigma ?? null,
    set: cs.id,
    captureSetsSha256: sha256Hex(capText),
    targetsSha256: sha256Hex(targetsText),
    capturePhotos: cs.photos,
    recipeListSha256: sha256Hex(listText),
    photons: PHOTONS,
    smoke: SMOKE,
    free,
    startSnapshotId: bakeSnapshot(start.model).id,
    configV1: predictionConfigRecord(),
    node: process.version,
    commit: process.env.COMMIT ?? gitHead(),
    estimateSeed: ESTIMATE_SEED,
  };

  for (const seed of JOB1_FIT_SEEDS) {
    const stem = `${def.id}-${cs.id}-${seed}`;
    const t1 = Date.now();
    let record: Record<string, unknown>;
    try {
      if (!free.length)
        throw new Error('the accepted cells determine no filament');
      const res = await fitAndBake(
        start.model,
        obs,
        defaultTable as unknown as RecipeTable,
        {
          fit: calibratedFitOptions(def, start.fitOptions(free, SMOKE), seed),
          photons: PHOTONS,
          engine90: SMOKE ? { photons: SMOKE } : {},
          workers: 0,
        },
      );
      const msFitBake = Date.now() - t1;
      setTable(res.table as unknown as Table);
      const calibrated = predictAll(fixed);
      // the optimizer picks are what the app ships: the near candidates of each reserved target are refined on this
      // fit's model and the choice is made again (calibration/refine.ts, Dec 21). The saved table and `calibrated`
      // (the 28) stay unrefined; the freeze refines the slot recipes from the saved model.
      await refineForTargets(
        res.fit.model,
        res.table as unknown as Table,
        {
          hexes: list.reservedTargets,
          lambda: DEFAULT_PARAMS.simplicityPenalty,
        },
        { photons: SMOKE || undefined },
      );
      // the registered picks were made on unscaled predictions
      setMatchLevel(1);
      const picks = list.reservedTargets.map((t) => {
        const best = optimizeColor(t).best.recipe;
        return {
          target: t,
          c: best.slots,
          r: best.ratios,
          key: recipeKey(best.slots, best.ratios),
        };
      });
      resetOptimizerState();
      const predictions = canonicalJson({
        schema: 'eval2b-predictions-v1',
        arm: def.id,
        set: cs.id,
        seed,
        angleDeg: 90,
        scale: 'model scale (white-normalised linear), the table value',
        calibrated,
        generic,
        picks,
      });
      const file = `predictions-${stem}.json`;
      writeFileSync(`${OUT}/${file}`, predictions);
      const sha = sha256Hex(predictions);
      expect(sha256Hex(readFileSync(`${OUT}/${file}`, 'utf8'))).toBe(sha); // read back by hash
      const tableGz = gzipSync(JSON.stringify(res.table));
      writeFileSync(`${OUT}/table-${stem}.json.gz`, tableGz);
      const modelGz = gzipSync(JSON.stringify(modelToJson(res.fit.model)));
      writeFileSync(`${OUT}/model-${stem}.json.gz`, modelGz);
      record = {
        status: 'ok',
        predictionsFile: file,
        predictionsSha256: sha,
        tableFile: `table-${stem}.json.gz`,
        tableGzSha256: sha256Hex(tableGz),
        modelFile: `model-${stem}.json.gz`,
        modelGzSha256: sha256Hex(modelGz),
        picks: picks.map((p) => p.key),
        predict: bakeRecord(bakeSnapshot(res.fit.model), {
          photons: PHOTONS,
          angles: DEFAULT_ANGLES,
          engine90: SMOKE ? { photons: SMOKE } : {},
        }),
        fitSummary: res.summary,
        msFitAndBake: msFitBake,
      };
    } catch (e) {
      resetOptimizerState();
      // a failed fit: the start model's predictions are what the user keeps; the analysis substitutes them
      const file = `predictions-${stem}.json`;
      const predictions = canonicalJson({
        schema: 'eval2b-predictions-v1',
        arm: def.id,
        set: cs.id,
        seed,
        angleDeg: 90,
        failed: true,
        calibrated: generic,
        generic,
        picks: null,
      });
      writeFileSync(`${OUT}/${file}`, predictions);
      record = {
        status: 'failed',
        error: String((e as Error).message),
        predictionsFile: file,
        predictionsSha256: sha256Hex(predictions),
        msFitAndBake: Date.now() - t1,
      };
    }
    writeFileSync(
      `${OUT}/run-${stem}.json`,
      `${canonicalJson({ ...common, seed, ...record })}\n`,
    );
    console.log(`${stem}: ${String(record.status)}`);
  }
}, 21_600_000);

function gitHead(): string | null {
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT })
      .toString()
      .trim();
  } catch {
    return null;
  }
}
