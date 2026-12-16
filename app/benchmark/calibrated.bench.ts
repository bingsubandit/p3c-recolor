// One calibration of the calibrated arm (stage 1 step 9; project/research/stage1-plan-2026-12-15.md, section 5, row 9).
// Env: SET = capture set id (calibratedArm.ts CAPTURE_SETS), PHOTONS = bake photons (D2: 2800 reference, 2000 lower
// bound), SIM_OUT = output directory. SMOKE_FIT_PHOTONS (a code-path test only, marks the run `smoke`) fixes the fit's photons.
// Input: the committed frozen targets (per-photo reference-relative readings of the four DNGs, decoded locally, D3);
// no photo, no LFS file. The run starts from the clean generic estimate (not `currentModel()`, risk R1), takes the
// dialog's bases and fit options (`calibrationInputs`), runs the dialog's coverage gate, then `fitAndBake`.
// The prediction file of the committed recipe list is written and hashed before anything reads it.
// The card is fit data: nothing here scores a prediction against a measurement.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  CAPTURE_SETS,
  fitObservations,
  readingsOf,
  type ListedRecipe,
  type PredictionRecipe,
  type RecipeList,
} from '../src/lib/benchmark/calibratedArm';
import { resetOptimizerState } from '../src/lib/benchmark/arms';
import {
  FROZEN_FILES_V2,
  loadFrozen,
  loadPiece,
} from '../src/lib/benchmark/frozen';
import { REFERENCE_WORKERS } from '../src/lib/benchmark/photons';
import { sha256Hex } from '../src/lib/benchmark/registrationCache';
import { canonicalJson, type TargetTable } from '../src/lib/benchmark/targets';
import { planCard } from '../src/lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../src/lib/calibration/cardCoverageRun';
import { fitAndBake } from '../src/lib/calibration/fit';
import { BUILTIN_SET } from '../src/lib/filaments';
import { ESTIMATE_SEED, PREBAKED_PHOTONS } from '../src/lib/genericOptics';
import { DEFAULT_ANGLES, type RecipeTable } from '../src/lib/lightmodel/bake';
import { bakeRecord, bakeSnapshot } from '../src/lib/lightmodel/bakeCore';
import { defaultFitSearch } from '../src/lib/lightmodel/calibrate';
import { calibratedStart } from '../src/lib/benchmark/arms';
import {
  defaultTable,
  predictedLin,
  setTable,
  type Table,
} from '../src/lib/optimizer';

const ROOT = resolve(__dirname, '../..');
const SET_ID = process.env.SET ?? 'pairA';
const PHOTONS = Number(process.env.PHOTONS ?? 2800);
const SMOKE = process.env.SMOKE_FIT_PHOTONS
  ? Number(process.env.SMOKE_FIT_PHOTONS)
  : null;
const OUT = resolve(
  process.env.SIM_OUT ?? resolve(ROOT, 'app/benchmark/out-cal'),
);

const predictAll = (list: ListedRecipe[]): PredictionRecipe[] =>
  list.map((x) => ({
    c: x.c,
    r: x.r,
    lin: predictedLin({ slots: x.c, ratios: x.r }, 90),
  }));

it(`calibrated arm: ${SET_ID} at ${PHOTONS} photons`, async () => {
  const t0 = Date.now();
  const cs = CAPTURE_SETS.find((s) => s.id === SET_ID);
  if (!cs) throw new Error(`unknown capture set ${SET_ID}`);
  mkdirSync(OUT, { recursive: true });

  const frozen = loadFrozen(ROOT, FROZEN_FILES_V2); // throws when a committed file differs from HASHES.md
  const targets = JSON.parse(frozen.targetsJson) as TargetTable;
  const listText = readFileSync(
    resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
    'utf8',
  );
  const list = JSON.parse(listText) as RecipeList;
  expect(list.card).toHaveLength(16);
  expect(list.sample).toHaveLength(64);
  const piece = loadPiece(ROOT);
  expect(list.pieceId).toBe(piece.pieceId);

  // the start: the clean generic estimate of the built-in set, and the dialog's bases and fit options
  resetOptimizerState();
  const start = calibratedStart(BUILTIN_SET, { photons: PREBAKED_PHOTONS });
  const plan = planCard();
  const readings = readingsOf(targets, cs.photos);
  const obs = fitObservations(readings, plan, start.bases);
  const accepted = new Set(readings.map((r) => r.index));

  // the dialog's coverage gate decides which filaments are fitted (CalibrationDialog.tsx `run`)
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

  const base: Record<string, unknown> = {
    schema: 'calibrated-run-v1',
    set: cs.id,
    group: cs.group,
    photos: cs.photos,
    cellsRead: readings.map((r) => r.index + 1),
    nObservations: obs.length,
    photons: PHOTONS,
    workers: REFERENCE_WORKERS,
    executedOn: 'main-thread',
    seed: ESTIMATE_SEED,
    startPhotons: PREBAKED_PHOTONS,
    startSnapshotId: bakeSnapshot(start.model).id,
    smoke: SMOKE,
    // the search of the fit: the library default (the dialog's options set none), recorded because the default may change
    fitSearch: defaultFitSearch(),
    free,
    route:
      'benchmark/calibratedArm (frozen per-photo rel -> toModelScale with calibrationInputs bases) -> runCoverage -> calibration/fit.fitAndBake from the clean generic estimate -> optimizer.predictedLin at 90 deg; local decode + Actions fit',
    targetsSha256: frozen.targetsSha256,
    maskSha256: frozen.maskSha256,
    recipeListSha256: sha256Hex(listText),
    node: process.version,
    commit: process.env.COMMIT ?? gitHead(),
  };
  const stem = `${cs.id}-${PHOTONS}`;
  if (!free.length) {
    writeFileSync(
      `${OUT}/run-${stem}.json`,
      `${canonicalJson({ ...base, status: 'no-fit', note: 'the accepted cells determine no filament' })}\n`,
    );
    return;
  }

  const t1 = Date.now();
  let res: Awaited<ReturnType<typeof fitAndBake>>;
  try {
    res = await fitAndBake(
      start.model,
      obs,
      defaultTable as unknown as RecipeTable,
      {
        fit: start.fitOptions(free, SMOKE),
        photons: PHOTONS,
        engine90: SMOKE ? { photons: SMOKE } : {},
        workers: 0,
      },
    );
  } finally {
    resetOptimizerState();
  }
  const fitBakeMs = Date.now() - t1;

  // predictions of the fitted table and of the generic table, on the committed list
  const all = [...list.card, ...list.sample];
  setTable(res.table as unknown as Table);
  const calibrated = predictAll(all);
  resetOptimizerState();
  const generic = predictAll(all);

  const predictions = canonicalJson({
    schema: 'calibrated-predictions-v1',
    set: cs.id,
    photons: PHOTONS,
    angleDeg: 90,
    scale: 'model scale (white-normalised linear), the table value',
    nCard: list.card.length,
    calibrated,
    generic,
  });
  const file = `predictions-${stem}.json`;
  writeFileSync(`${OUT}/${file}`, predictions);
  const sha = sha256Hex(predictions);
  // read back by hash: a prediction that is not on disk under its hash is not used
  const back = readFileSync(`${OUT}/${file}`, 'utf8');
  expect(sha256Hex(back)).toBe(sha);

  writeFileSync(
    `${OUT}/run-${stem}.json`,
    `${canonicalJson({
      ...base,
      status: 'ok',
      predictionsFile: file,
      predictionsSha256: sha,
      // 1A M5: the predict route, snapshot id (of the FITTED optics) and photon knob of the bake behind the table;
      // the 90-degree column is the engine's planned photons, `photons` is the knob of the slope columns only
      predict: bakeRecord(bakeSnapshot(res.fit.model), {
        photons: PHOTONS,
        angles: DEFAULT_ANGLES,
        engine90: SMOKE ? { photons: SMOKE } : {},
      }),
      fitPredict: {
        route: 'engine-kernel',
        angles: [90],
        photonKnob:
          'FitOptions.photons when set (smoke), else planned per observation to mcTarget',
        photons: SMOKE,
        mcTarget: res.fit.mcTarget ?? null,
      },
      tableVersion: res.table.version,
      fitSummary: res.summary,
      msFitAndBake: fitBakeMs,
      msTotal: Date.now() - t0,
    })}\n`,
  );
  console.log(
    `calibrated ${stem}: free ${JSON.stringify(free)}, ${obs.length} cells, fit+bake ${(fitBakeMs / 1000).toFixed(0)} s, predictions ${sha.slice(0, 12)}`,
  );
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
