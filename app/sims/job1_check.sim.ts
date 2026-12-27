// THE STATUS CHECK of the job-1 photos, run before the scoring and as often as photos are added (Amendment 6). It prints,
// per photo, accepted or refused with the reason, per card the cells no photo reads, and "ready" or "take again". It
// prints no colour, error or method result and writes nothing.
// Env as for job1_score.sim.ts. Run (from app/):
//   FREEZE_DIR=... PLATE_DIR=... PHOTO_DIR=... npx vitest run -c sims/vitest.sims.config.ts sims/job1_check.sim.ts
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { checkJob1Photos, statusText } from '../src/lib/benchmark/job1Score';

const ROOT = resolve(__dirname, '../..');

it.skipIf(!process.env.PHOTO_DIR)(
  'job 1 photo status',
  () => {
    expect(process.env.FREEZE_DIR, 'FREEZE_DIR is required').toBeTruthy();
    expect(process.env.PLATE_DIR, 'PLATE_DIR is required').toBeTruthy();
    const status = checkJob1Photos({
      freezeDir: resolve(process.env.FREEZE_DIR!),
      plateDir: resolve(process.env.PLATE_DIR!),
      photoDir: resolve(process.env.PHOTO_DIR!),
      repoRoot: ROOT,
    });
    process.stdout.write(`${statusText(status)}\n`);
  },
  3_600_000,
);
