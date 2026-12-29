// REHEARSAL of the whole evaluation chain of plan step 3A.3 with the files that will be printed
// (project/test-prints/s3a/) and the live calibration, on SYNTHETIC photos only: two photos of the calibration card per
// capture set -> read as the dialog reads them -> `fitCard` -> freeze with every other method -> photos of the two
// evaluation cards -> score. No photo, measurement or frozen file is read, and nothing is written under data/ or
// project/. The synthetic truth is the estimate of the set with every TD scaled by TRUTH_TD (the card's and the plate's
// colours are its predictions plus noise), so the errors it prints say that the chain works and nothing about accuracy.
// Env: SIM_OUT = output folder (without it the test is skipped); PHOTONS = smoke photons of the estimate tables, the
// fits and their bake; absent: the app's own.
// Actions (one job):
//   gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=<branch> \
//     -f 'inputs[command]=npx vitest run -c sims/vitest.sims.config.ts sims/eval_rehearsal.sim.ts' \
//     -f 'inputs[variants]=["FULL=1"]' -f 'inputs[label]=eval-rehearsal'
import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { installMemStorage } from '../tests/helpers/memStorage';
import { renderCardPhoto } from '../tests/helpers/cardPhoto';
import { decodePng, renderPlatePhotos } from '../tests/helpers/platePhoto';
import { estimateTable, REFERENCE_PHOTONS } from '../src/lib/benchmark/arms';
import { mulberry32 } from '../src/lib/benchmark/calibratedArm';
import {
  freezeEval,
  type EvalCalibration,
  type EvalConfig,
} from '../src/lib/benchmark/evalFreeze';
import { LIVE_SEED, liveCalibration } from '../src/lib/benchmark/evalLive';
import { runEvalScore } from '../src/lib/benchmark/evalScore';
import {
  captureCard,
  evalCards,
  evalRecipes,
} from '../src/lib/benchmark/evalSet';
import { published3a, set3a } from '../src/lib/benchmark/evalSet3a';
import { sha256Hex } from '../src/lib/benchmark/registrationCache';
import {
  planCard,
  rebuildCardPlan,
  serializeCardPlan,
} from '../src/lib/calibration/card';
import { calibrationInputs } from '../src/lib/calibration/inputs';
import { currentModel } from '../src/lib/calibration/store';
import { linToHex, type RGB } from '../src/lib/color';
import { DEFAULT_TD, type FilamentSet } from '../src/lib/filaments';
import { predictedLin, setTable } from '../src/lib/optimizer';
import { setActiveFilamentSet } from '../src/lib/printers';

const ROOT = resolve(__dirname, '../..');
const FILES = join(ROOT, 'project/test-prints/s3a');
const PHOTONS = process.env.PHOTONS ? Number(process.env.PHOTONS) : undefined;
/** synthetic truth: a set that differs from the published values, so that a fit has something to find */
const TRUTH_TD = 1.6;
const NOISE_SD = 0.005;

const gauss = (rnd: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
  Math.cos(2 * Math.PI * rnd());

it.skipIf(!process.env.SIM_OUT)(
  'rehearsal of the 3A evaluation chain',
  async () => {
    const out = resolve(process.env.SIM_OUT!);
    mkdirSync(out, { recursive: true });
    const summary: Record<string, unknown> = { photons: PHOTONS ?? 'app' };
    const note = (k: string, v: unknown) => {
      summary[k] = v;
      writeFileSync(
        join(out, 'summary.json'),
        `${JSON.stringify(summary, null, 1)}\n`,
      );
      console.log(k, JSON.stringify(v));
    };
    const file = (f: string) => readFileSync(join(FILES, f), 'utf8');
    const hashes = JSON.parse(file('files.json')) as Record<string, string>;
    for (const f of Object.keys(hashes).filter((x) => x.endsWith('.json')))
      expect(sha256Hex(file(f)), f).toBe(hashes[f]);

    installMemStorage();
    const set = set3a();
    setActiveFilamentSet(set);
    const truthSet: FilamentSet = {
      ...set,
      filaments: set.filaments.map((f) => ({
        ...f,
        td: (f.td ?? DEFAULT_TD) * TRUTH_TD,
      })),
    };
    const truth = await estimateTable(truthSet, {
      photons: PHOTONS ?? REFERENCE_PHOTONS,
    });
    const estimate = await estimateTable(set, {
      photons: PHOTONS ?? REFERENCE_PHOTONS,
    });
    const truthLin = (slots: number[], ratios: number[]) => {
      setTable(truth);
      const v = predictedLin({ slots, ratios }, 90) as RGB;
      setTable(estimate);
      return v;
    };

    // 1. the printed calibration card: the committed plan, which must be what the app plans for this set
    setTable(estimate);
    const card = rebuildCardPlan(file('plan_calibration.json'));
    const ids = (p: typeof card) =>
      p.nubs.map((n) => [n.kind, n.recipe.slots, n.recipe.ratios]);
    expect(ids(card)).toEqual(ids(planCard()));
    expect(serializeCardPlan(card)).toBe(file('plan_calibration.json'));
    note('card', { cells: card.cells, footWidth: card.footWidth });

    // 2. two capture sets of three synthetic photos each
    const rnd = mulberry32(1);
    const cardTruth = card.nubs.map((n) =>
      truthLin(n.recipe.slots, n.recipe.ratios),
    );
    const bases = calibrationInputs(currentModel(), set).bases;
    const captures = ['session1', 'session2'].map((id, s) =>
      captureCard(
        id,
        card,
        [0, 1, 2].map((p) => {
          const plan = structuredClone(card);
          plan.nubs.forEach((n, i) => {
            n.hex = linToHex(
              i < plan.cells
                ? (cardTruth[i].map((v) =>
                    Math.min(0.98, Math.max(0.005, v + NOISE_SD * gauss(rnd))),
                  ) as RGB)
                : cardTruth[i],
            );
          });
          return {
            name: `${id}_${p + 1}.png`,
            bytes: new Uint8Array(
              renderCardPhoto(plan, {
                gradientX: 0.08 + 0.02 * (3 * s + p),
              }).png,
            ),
          };
        }),
        bases,
        decodePng,
      ),
    );
    note(
      'capture',
      captures.map((c) => ({
        id: c.id,
        photos: c.photos.length,
        cells: c.readings.length,
      })),
    );

    // 3. the live fit of each capture set
    const calibrations: EvalCalibration[] = [];
    const fits: unknown[] = [];
    for (const capture of captures) {
      const t = Date.now();
      const got = await liveCalibration({
        set,
        estimate,
        plan: card,
        capture,
        photons: PHOTONS,
      });
      calibrations.push(got.calibration);
      fits.push({
        set: capture.id,
        free: got.free,
        references: got.references,
        fitted: !!got.calibration.table,
        seconds: Math.round((Date.now() - t) / 1000),
      });
      note('fits', fits);
    }

    // 4. the evaluation cards: the committed recipes and plans, which must be what the seed draws
    setTable(estimate);
    const listed = JSON.parse(file('recipes.json')) as {
      seed: number;
      recipes: EvalConfig['recipes'];
    };
    expect(
      evalRecipes(set, card, { nPrimary: 28, nRepeat: 4, seed: listed.seed }),
    ).toEqual(listed.recipes);
    const cards = evalCards(set, listed.recipes, listed.seed).map((c) => {
      const text = file(`plan_${c.name}.json`);
      expect(ids(rebuildCardPlan(text))).toEqual(ids(c.plan));
      return { name: c.name, plan: rebuildCardPlan(text), text };
    });

    // 5. freeze every arm, before the plate's photos are made
    const freezeDir = join(out, 'freeze');
    const config: EvalConfig = {
      id: 'rehearsal-3a',
      set,
      recipes: listed.recipes,
      methods: ['lmmap'],
      shipped: 'lmmap',
      captureSets: captures.map((c) => ({ id: c.id, photos: c.photos })),
      seeds: [LIVE_SEED],
      calibrationCardPlanSha256: sha256Hex(serializeCardPlan(card)),
      publishedHex: published3a(),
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
      plate3mfSha256: hashes['s3a-evaluation.3mf'],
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
