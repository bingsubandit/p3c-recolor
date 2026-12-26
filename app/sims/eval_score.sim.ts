// THE SCORING of an evaluation print of any filament set (benchmark/evalScore.ts). DONE ONCE, after the photos, on a
// committed freeze. Env: FREEZE_DIR, PHOTO_DIR (the owner's DNGs, outside the repository). Run (from app/):
//   FREEZE_DIR=... PHOTO_DIR=... npx vitest run -c sims/vitest.sims.config.ts sims/eval_score.sim.ts
// Without PHOTO_DIR the test is skipped.
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { runEvalScore } from '../src/lib/benchmark/evalScore';

it.skipIf(!process.env.PHOTO_DIR)(
  'evaluation scoring, once',
  () => {
    expect(process.env.FREEZE_DIR, 'FREEZE_DIR is required').toBeTruthy();
    const r = runEvalScore({
      freezeDir: resolve(process.env.FREEZE_DIR!),
      photoDir: resolve(process.env.PHOTO_DIR!),
      repoRoot: resolve(__dirname, '../..'),
    });
    console.log(`result ${r.resultFile}`);
  },
  3_600_000,
);
