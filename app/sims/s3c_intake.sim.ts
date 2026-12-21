// Stage 3C job 1: coupon intake from the owner's photos and clicks (library `src/lib/calibration/s3c/`). Reads a folder with
// `manifest.json` and the DNG files it names, writes `project/test-prints/s3c-job1/measurements.json` (the path
// `tools/release_status.py` reads) only when the intake is complete; an incomplete run writes
// `measurements.INCOMPLETE.json` and lists what to reshoot. Refuses a rehearsal manifest on the real path. Reserved coupons
// are read only with RESERVED_UNLOCK=<commit of their frozen predictions>.
// Run (from app/): S3C_PHOTO_DIR=<folder> [OUT=<file>] [RESERVED_UNLOCK=<commit>] \
//   npx vitest run -c sims/vitest.sims.config.ts sims/s3c_intake.sim.ts
// Without S3C_PHOTO_DIR the test is skipped. The rehearsal on synthetic data is `s3c_intake_rehearsal.sim.ts`.
import { it } from 'vitest';
import { resolve } from 'node:path';
import { runIntakeFolder } from './lib/s3cIntakeFolder';

it.skipIf(!process.env.S3C_PHOTO_DIR)(
  's3c coupon intake',
  () => {
    const r = runIntakeFolder({
      dir: resolve(process.env.S3C_PHOTO_DIR!),
      root: resolve(__dirname, '../..'),
      out: process.env.OUT,
      reservedUnlock: process.env.RESERVED_UNLOCK,
    });
    const m = r.measurements;
    console.log(`complete: ${m.complete}; written: ${r.outPath}`);
    for (const [k, v] of Object.entries(m.reshoot))
      console.log(`reshoot ${k}: ${v}`);
    for (const p of m.problems) console.log(`problem: ${p}`);
  },
  3_600_000,
);
