// THE STAGE 3B TOPS SCORING, ONCE (app/src/lib/calibration/tops/topsScore.ts). Frozen readout and guard:
// project/test-prints/s3b-tops/READOUT-FREEZE.md (with AMENDMENT1). This runner and topsScore.ts are committed before any
// photo of the tops print exists (the void rule). It
//  1. verifies SHA256SUMS (the frozen readout, geometry, layout, predictions, the 3MF);
//  2. requires the readout, geometry, predictions, freeze notes and the runner files to be committed and unmodified;
//  3. refuses to run when project/test-prints/s3b-tops/scores.json exists (written with flag 'wx');
//  4. refuses a rehearsal manifest, rehearsal click files and photos that are not DNGs;
//  5. reads every capture (photo + clicks file, k = 3 per view), applies the frozen guard, scores D1-D3 (D4 descriptive)
//     and writes scores.json (dE scores, decisions, hashes, per window status; no colour value). It commits nothing.
// A face that fails is listed under `reshoot` and is never substituted.
// Env: MANIFEST (the manifest JSON, s3b-tops-manifest-v1; photo and clicks paths are relative to it).
//   STOP_RESHOOTS=1 only after the lead has stopped the reshoots (AMENDMENT2): with windows still unreadable, the decisions
//   whose own windows are complete are scored and the others are listed under `notScored`. That file is final.
//   SCRATCH_OUT=<dir> is for the rehearsal only (app/sims/s3b_tops_rehearsal.sim.ts); the real run leaves it unset.
// Run (from app/): MANIFEST=... npx vitest run -c sims/vitest.sims.config.ts sims/s3b_tops_score.sim.ts
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { runTopsScore } from '../src/lib/calibration/tops/topsScore';

const ROOT = resolve(__dirname, '../..');

it.skipIf(!process.env.MANIFEST)(
  's3b tops scoring, once',
  () => {
    const r = runTopsScore({
      repoRoot: ROOT,
      manifestFile: resolve(process.env.MANIFEST!),
      scratchOut: process.env.SCRATCH_OUT
        ? resolve(process.env.SCRATCH_OUT)
        : undefined,
      reshootsStopped: process.env.STOP_RESHOOTS === '1',
    });
    console.log(`result ${r.resultFile} sha256 ${r.resultSha256}`);
    console.log(`complete ${r.complete}`);
    console.log(
      `not scored: ${Object.keys(r.scores.notScored ?? {}).join(' ') || '-'}`,
    );
    expect(r.resultFile).toBeTruthy();
  },
  3_600_000,
);
