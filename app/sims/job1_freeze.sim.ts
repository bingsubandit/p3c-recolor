// Job-1 S10 freeze (benchmark/job1Freeze.ts): after all the calibrations (eval2b_calibrations.sim.ts) and before any
// photo of plate 2. Fills the 4 optimizer slots, predicts every slot recipe from each saved fitted table, writes
// recipes-v2.json, one predictions file per arm and calibration, the estimate, P4 and scorecard comparator
// predictions, and the manifest (every hash, the config hash, the commit, S_a per arm, reported only; R = S_coord; no gate or tie-break order, Amendment 2). It refuses to
// overwrite any file it would freeze. It scores nothing and opens no photo. The plate 3MF with the real slot
// recipes is a later step (manifest.rebuild3mf).
// Amendment 5: the calibrations are those from targets-v3, and the slot recipes are the printed ones
// (PRINTED = eval-2b/freeze/recipes-v2.json, copied byte for byte).
// Env: CAL_DIR = the folder with all run-*.json, predictions-*.json and table-*.json.gz (45, or 30 without cloth1);
//   CLOTH1 = cloth1.json (the one the calibrations used; the two existing photo pairs come from the committed
//   targets-v2); SIM_OUT = a NEW output folder (default
//   app/sims/out-freeze); PHOTONS = estimate slope photons (default the production reference). Without CAL_DIR the
//   test is skipped. Needs python3 for the scorecard comparators (tools/bench/comparators.py).
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { runFreeze } from '../src/lib/benchmark/job1Freeze';
import { BUILTIN_SET } from '../src/lib/filaments';

const ROOT = resolve(__dirname, '../..');
const sh = (cmd: string) => execSync(cmd, { cwd: ROOT }).toString().trim();

it.skipIf(!process.env.CAL_DIR)(
  'job 1 S10 freeze',
  async () => {
    expect(process.env.CLOTH1, 'CLOTH1 (cloth1.json) is required').toBeTruthy();
    const r = await runFreeze({
      calDir: resolve(process.env.CAL_DIR!),
      cloth1Text: readFileSync(resolve(process.env.CLOTH1!), 'utf8'),
      targetsText: readFileSync(
        resolve(
          ROOT,
          'data/benchmark/production/targets/dec13/targets-v3.json',
        ),
        'utf8',
      ),
      printedRecipesText: readFileSync(
        resolve(
          ROOT,
          'data/benchmark/production/eval-2b/freeze/recipes-v2.json',
        ),
        'utf8',
      ),
      outDir: resolve(
        process.env.SIM_OUT ?? resolve(ROOT, 'app/sims/out-freeze'),
      ),
      recipesText: readFileSync(
        resolve(ROOT, 'data/benchmark/production/eval-2b/recipes-v1.json'),
        'utf8',
      ),
      calibratedListText: readFileSync(
        resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
        'utf8',
      ),
      commit: sh('git rev-parse HEAD'),
      treeClean: sh('git status --porcelain').length === 0,
      set: BUILTIN_SET,
      // the slot recipes are refined on each calibration's saved model (calibration/refine.ts)
      requireSlotRefine: true,
      photons: process.env.PHOTONS ? Number(process.env.PHOTONS) : undefined,
    });
    console.log(`manifest ${r.manifestFile} sha256 ${r.manifestSha256}`);
    console.log(
      `recipes-v2 sha256 ${r.recipesV2Sha256}; ${r.files.length} files`,
    );
  },
  21_600_000,
);
