// REHEARSAL of the whole evaluation chain of plan step 3A.3 for the 3A set, on SYNTHETIC readings only: calibration
// card -> fit by each of the three calibration methods -> evaluation mixes, cards and plate -> freeze -> photos ->
// score. No photo, measurement or frozen file is read (lmeb's alpha comes from its committed run A, as in job 1), and
// nothing is written under data/ or project/. The synthetic truth is the estimate of the set with every TD scaled by
// TRUTH_TD (the card's and the plate's colours are its predictions plus noise), so the errors it prints say that the
// chain works and nothing about accuracy.
// Env: SIM_OUT = output folder (without it the test is skipped); METHODS (default coord,lmeb,lmmap); SEEDS (number of
// fit seeds, default 2); PHOTONS = smoke photons of the estimate tables, the fits and their bake (default 200);
// FIT=full fits and bakes with the production photons instead (a sanity check that a fit moves towards the truth).
// Actions (one job):
//   gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=<branch> \
//     -f 'inputs[command]=npx vitest run -c sims/vitest.sims.config.ts sims/eval_rehearsal.sim.ts' \
//     -f 'inputs[variants]=["SEEDS=2"]' -f 'inputs[label]=eval-rehearsal'
import { execFileSync, execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { installMemStorage } from '../tests/helpers/memStorage';
import { renderCardPhoto } from '../tests/helpers/cardPhoto';
import { decodePng, renderPlatePhotos } from '../tests/helpers/platePhoto';
import { SET_3A } from '../tests/helpers/set3a';
import {
  calibratedStart,
  estimateTable,
  resetOptimizerState,
} from '../src/lib/benchmark/arms';
import {
  calibratedArmDef,
  calibratedFitOptions,
  fitObservations,
  JOB1_FIT_SEEDS,
  lmebAlphaFromRunA,
  mulberry32,
  type Job1Search,
} from '../src/lib/benchmark/calibratedArm';
import {
  freezeEval,
  type EvalCalibration,
  type EvalConfig,
} from '../src/lib/benchmark/evalFreeze';
import {
  captureCard,
  evalCards,
  evalPlate3mf,
  evalRecipes,
} from '../src/lib/benchmark/evalSet';
import { runEvalScore } from '../src/lib/benchmark/evalScore';
import { sha256Hex } from '../src/lib/benchmark/registrationCache';
import { planCard, serializeCardPlan } from '../src/lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../src/lib/calibration/cardCoverageRun';
import { fitAndBake } from '../src/lib/calibration/fit';
import { hexToLin, linToHex, type RGB } from '../src/lib/color';
import type { FilamentSet } from '../src/lib/filaments';
import type { RecipeTable } from '../src/lib/lightmodel/bake';
import { CALIBRATED_PHOTONS } from '../src/lib/lightmodel/bakeCore';
import { predictedLin, setTable, type Table } from '../src/lib/optimizer';
import { setActiveFilamentSet } from '../src/lib/printers';

const ROOT = resolve(__dirname, '../..');
const METHODS = (process.env.METHODS ?? 'coord,lmeb,lmmap').split(
  ',',
) as Job1Search[];
const SEEDS = JOB1_FIT_SEEDS.slice(0, Number(process.env.SEEDS ?? 2));
const PHOTONS = Number(process.env.PHOTONS ?? 200);
/** synthetic truth: a set that differs from the published values, so that a fit has something to find */
const TRUTH_TD = 1.6;
const NOISE_SD = 0.005;
const FULL = process.env.FIT === 'full';

const gauss = (rnd: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
  Math.cos(2 * Math.PI * rnd());

it.skipIf(!process.env.SIM_OUT)(
  'rehearsal of the 3A evaluation chain',
  async () => {
    const out = resolve(process.env.SIM_OUT!);
    mkdirSync(out, { recursive: true });
    const summary: Record<string, unknown> = { methods: METHODS, seeds: SEEDS };
    const note = (k: string, v: unknown) => {
      summary[k] = v;
      writeFileSync(
        join(out, 'summary.json'),
        `${JSON.stringify(summary, null, 1)}\n`,
      );
      console.log(k, JSON.stringify(v));
    };
    installMemStorage();
    setActiveFilamentSet(SET_3A);
    const truthSet: FilamentSet = {
      ...SET_3A,
      filaments: SET_3A.filaments.map((f) => ({
        ...f,
        ...(f.td ? { td: f.td * TRUTH_TD } : {}),
      })),
    };
    const truth = await estimateTable(truthSet, { photons: PHOTONS });
    const estimate = await estimateTable(SET_3A, { photons: PHOTONS });
    const truthLin = (slots: number[], ratios: number[]) => {
      setTable(truth);
      const v = predictedLin({ slots, ratios }, 90) as RGB;
      setTable(estimate);
      return v;
    };

    // 1. the calibration card, planned on the set's estimate
    setTable(estimate);
    const card = planCard();
    note('card', {
      cells: card.cells,
      design: card.design,
      refs: card.refs,
      footWidth: card.footWidth,
    });
    // 2. two capture sets of two synthetic photos each
    const rnd = mulberry32(1);
    const cardTruth = card.nubs.map((n) =>
      truthLin(n.recipe.slots, n.recipe.ratios),
    );
    const captures = ['session1', 'session2'].map((id, s) =>
      captureCard(
        id,
        card,
        [0, 1].map((p) => {
          const plan = structuredClone(card);
          plan.nubs.forEach((n, i) => {
            if (i < plan.cells)
              n.hex = linToHex(
                cardTruth[i].map((v) =>
                  Math.min(0.98, Math.max(0.005, v + NOISE_SD * gauss(rnd))),
                ) as RGB,
              );
            else n.hex = linToHex(cardTruth[i]);
          });
          return {
            name: `${id}_${p}.png`,
            bytes: new Uint8Array(
              renderCardPhoto(plan, {
                gradientX: 0.08 + 0.03 * (2 * s + p),
              }).png,
            ),
          };
        }),
        decodePng,
      ),
    );
    note(
      'capture',
      captures.map((c) => ({ id: c.id, cells: c.readings.length })),
    );

    // 3. the fits, as job 1's (eval2b_calibrations.sim.ts), but on this set, its card and its own recipe table
    const alpha = lmebAlphaFromRunA(
      readFileSync(join(ROOT, 'project/research/lmeb-runA/runA.json'), 'utf8'),
      sha256Hex,
    );
    const calibrations: EvalCalibration[] = [];
    const fits: unknown[] = [];
    for (const method of METHODS) {
      const def = calibratedArmDef(method, alpha);
      for (const cs of captures) {
        resetOptimizerState();
        const start = calibratedStart(SET_3A);
        setTable(estimate);
        const cov = (
          await runCoverage(
            await cleanEstimate(SET_3A),
            card,
            new Set(cs.readings.map((r) => r.index)),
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
        const obs = fitObservations(cs.readings, card, start.bases);
        for (const seed of SEEDS) {
          const t = Date.now();
          let table: Table | null = null;
          let error: string | null = null;
          try {
            const res = await fitAndBake(
              start.model,
              obs,
              estimate as unknown as RecipeTable,
              {
                fit: calibratedFitOptions(
                  def,
                  start.fitOptions(cov.calibrated, FULL ? null : PHOTONS),
                  seed,
                ),
                photons: FULL ? CALIBRATED_PHOTONS : PHOTONS,
                engine90: FULL ? {} : { photons: PHOTONS },
                workers: 0,
              },
            );
            table = res.table as unknown as Table;
          } catch (e) {
            error = String((e as Error).message);
          }
          calibrations.push({ method, set: cs.id, seed, table });
          fits.push({
            method,
            set: cs.id,
            seed,
            free: cov.calibrated,
            error,
            seconds: Math.round((Date.now() - t) / 1000),
          });
          note('fits', fits);
        }
      }
    }

    // 4. the evaluation mixes, cards and plate
    setTable(estimate);
    const recipes = evalRecipes(SET_3A, card, {
      nPrimary: 28,
      nRepeat: 4,
      seed: 2,
    });
    const cards = evalCards(SET_3A, recipes, 3);
    const plate = await evalPlate3mf(cards);
    const plateFile = join(out, 'plate.3mf');
    writeFileSync(plateFile, plate);
    const check = execFileSync(
      'python3',
      [join(ROOT, 'tools/check_3mf.py'), plateFile],
      { encoding: 'utf8' },
    );
    note('plate', {
      check3mf: check.trim().split('\n')[0].slice(0, 2),
      cards: cards.map((c) => ({
        cells: c.plan.cells,
        footWidth: c.plan.footWidth,
        cols: c.plan.cols,
        rows: c.plan.rows,
      })),
      groups: Object.fromEntries(
        [...new Set(recipes.map((r) => r.group))].map((g) => [
          g,
          recipes.filter((r) => r.group === g && r.role === 'primary').length,
        ]),
      ),
    });

    // 5. freeze every arm, before the plate's photos are made
    const freezeDir = join(out, 'freeze');
    const config: EvalConfig = {
      id: 'rehearsal-3a',
      set: SET_3A,
      recipes,
      methods: METHODS,
      shipped: METHODS[0],
      captureSets: captures.map((c) => ({ id: c.id, photos: c.photos })),
      seeds: [...SEEDS],
      calibrationCardPlanSha256: sha256Hex(serializeCardPlan(card)),
      publishedHex: Object.fromEntries(
        SET_3A.filaments.map((f, i) => [
          f.slot ?? i + 1,
          {
            hex: f.hex,
            source: 'rehearsal: the synthetic set itself',
            standIn: false,
          },
        ]),
      ),
    };
    const frozen = await freezeEval({
      config,
      cards,
      calibrations,
      calibrationCard: card,
      captures,
      fallback: estimate,
      outDir: freezeDir,
      commit: execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim(),
      plate3mfSha256: sha256Hex(plate),
      photons: PHOTONS,
      rehearsal: true,
    });
    note('R', frozen.R);

    // 6. synthetic plate photos, then the scorer, once
    const photoDir = join(out, 'photos');
    mkdirSync(photoDir, { recursive: true });
    const plans = { A: cards[0].plan, B: cards[1].plan };
    const relOf = (slots: number[], ratios: number[]) => {
      const [k, w, x] = [
        truthLin([4], [1]),
        truthLin([5], [1]),
        truthLin(slots, ratios),
      ];
      return x.map((v, c) => (v - k[c]) / (w[c] - k[c])) as RGB;
    };
    for (const n of ['A', 'B'] as const)
      for (const x of plans[n].nubs)
        if (x.kind !== 'recipe')
          x.hex = linToHex(truthLin(x.recipe.slots, x.recipe.ratios));
    expect(hexToLin(plans.A.nubs.at(-1)!.hex)).toHaveLength(3);
    for (const p of renderPlatePhotos(plans, {
      rel: (name, i) =>
        relOf(
          plans[name].nubs[i].recipe.slots,
          plans[name].nubs[i].recipe.ratios,
        ),
      noiseSd: NOISE_SD,
      photosPerCard: 3,
      seed: 4,
    }))
      writeFileSync(join(photoDir, p.name), p.bytes);
    const r = runEvalScore({
      freezeDir,
      photoDir,
      repoRoot: null,
      decode: decodePng,
      extensions: ['.png'],
      allowRehearsal: true,
    });
    note(
      'photos',
      r.score.photos.map((p) => `${p.name} ${p.status}`),
    );
    note('analysis', r.analysis);
  },
  21_600_000,
);
