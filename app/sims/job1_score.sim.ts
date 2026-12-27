// THE JOB-1 SCORING (stage 2 step S10, after the photos; app/src/lib/benchmark/job1Score.ts). IT IS DONE ONCE.
// Pre-registration: project/research/s9-amend-lmmap-arm-2026-12-17.md section 3.1 and Amendment 2; this script and
// job1Score.ts are committed before any job-1 photo exists (the void rule). It
//  1. verifies manifest.sha256, every freeze file and recipes-v2.json against the manifest, and refuses a rehearsal freeze;
//  2. requires job1Score.ts, this file, the freeze folder and the plate folder to be committed and unmodified;
//  3. refuses to run when <freeze folder>/../score/job1_score.json exists (written with flag 'wx', never overwritten);
//  4. reads the photos (A_<n>.dng, B_<n>.dng, or the phone's own names with a sheet.csv `file,card`; grey_A/grey_B.dng are left out) through the app's card pipeline, scores every frozen prediction, and writes
//     job1_score.json (errors and decisions, no colour value), analyse_input.json and analyse_input_dark28.json.
// Then: npx tsx scripts/job1_analysis.ts analyse <score folder>/analyse_input.json <out>.json (from app/).
// Amendment 7: FREEZE_DIR is freeze-3 (targets-v4); two sensitivities are always scored beside it and decide nothing:
// the first freeze (eval-2b/freeze) with card-rel-v1 readings (job1_score_oldreader.json) and freeze-2 with
// card-rel-v2 readings (job1_score_v2reader.json), each with its analyse_input_*.json.
// Env: FREEZE_DIR (data/benchmark/production/eval-2b/freeze-3), PLATE_DIR (the folder of eval2b_final_plate.sim.ts' output),
//   PHOTO_DIR (the owner's DNGs, outside the repository). Run (from app/):
//   FREEZE_DIR=... PLATE_DIR=... PHOTO_DIR=... npx vitest run -c sims/vitest.sims.config.ts sims/job1_score.sim.ts
// Run sims/job1_check.sim.ts first: this one refuses unless it says "ready" (Amendment 6). Without PHOTO_DIR the test is
// skipped.
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { runJob1Score } from '../src/lib/benchmark/job1Score';

const ROOT = resolve(__dirname, '../..');

it.skipIf(!process.env.PHOTO_DIR)(
  'job 1 scoring, once',
  () => {
    expect(process.env.FREEZE_DIR, 'FREEZE_DIR is required').toBeTruthy();
    expect(process.env.PLATE_DIR, 'PLATE_DIR is required').toBeTruthy();
    const r = runJob1Score({
      freezeDir: resolve(process.env.FREEZE_DIR!),
      plateDir: resolve(process.env.PLATE_DIR!),
      photoDir: resolve(process.env.PHOTO_DIR!),
      repoRoot: ROOT,
      sensitivityFreezeDir: resolve(
        ROOT,
        'data/benchmark/production/eval-2b/freeze',
      ),
      sensitivityV2FreezeDir: resolve(
        ROOT,
        'data/benchmark/production/eval-2b/freeze-2',
      ),
    });
    console.log(`result ${r.resultFile} sha256 ${r.resultSha256}`);
    console.log(`analyse input ${r.analyseInputFile}`);
  },
  3_600_000,
);
