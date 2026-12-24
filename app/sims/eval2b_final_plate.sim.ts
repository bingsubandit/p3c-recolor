// The FINAL job-1 evaluation plate (benchmark/finalPlate.ts): recipes-v2.json of the S10 freeze (the 28 frozen recipes and
// the 4 optimizer-slot recipes) -> the 3MF with both card plans, tools/check_3mf.py (must print OK), the export template
// rules (slice_info.config, Application version 02.09.02.62, filament_settings_*.config byte-equal to the provisional
// plate), a headless bambu-studio-cli slice with the card slice checks, and the stop rule "re-ask if final slice time
// over approved + 10 %" (approved 3 h 47 m, so 14982 s). Writes plate.json (read by the scorer), plan_A/B.json, layouts.
// It checks recipes-v2.json against the freeze manifest first and refuses to overwrite.
// Env: FREEZE_DIR (the freeze folder), OUT (a NEW folder, e.g. project/test-prints/eval-2b-job1/final).
// Run (from app/): FREEZE_DIR=... OUT=... npx vitest run -c sims/vitest.sims.config.ts sims/eval2b_final_plate.sim.ts
// Without FREEZE_DIR the test is skipped. It reads the 3MF it makes and nothing else; no photo, no measurement.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { buildFinalPlate } from '../src/lib/benchmark/finalPlate';
import { verifyFreeze } from '../src/lib/benchmark/job1Score';

const ROOT = resolve(__dirname, '../..');

it.skipIf(!process.env.FREEZE_DIR)(
  'final job 1 plate',
  async () => {
    expect(process.env.OUT, 'OUT is required').toBeTruthy();
    const dir = resolve(process.env.FREEZE_DIR!);
    const freeze = verifyFreeze((f) => readFileSync(join(dir, f), 'utf8'));
    const r = await buildFinalPlate({
      recipesV2Text: readFileSync(
        join(dir, freeze.manifest.recipesV2.file),
        'utf8',
      ),
      outDir: resolve(process.env.OUT!),
      repoRoot: ROOT,
      cardSliceCheckScript: join(
        ROOT,
        'project/test-prints/card/card_slice_check.py',
      ),
      provisional3mf: join(
        ROOT,
        'project/test-prints/eval-2b-job1/p3c_eval2b_provisional.3mf',
      ),
    });
    console.log(
      `stop rule: ${String(r.record.stopRule.passed)} (${r.record.stopRule.reason})`,
    );
    console.log(
      `check_3mf: ${r.record.check3mf}; problems: ${r.problems.length}`,
    );
    console.log(`plate ${r.plateFile}`);
  },
  3_600_000,
);
