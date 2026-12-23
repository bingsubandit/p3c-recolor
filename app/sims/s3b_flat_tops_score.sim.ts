// THE FLAT TOP PRINT SCORING, ONCE (app/src/lib/calibration/tops/flatScore.ts). Rules:
// project/test-prints/s3b-flat-tops/PREREGISTRATION-2026-12-23.md; frozen hashes: READOUT-FREEZE.md and SHA256SUMS there.
// Env: MANIFEST ({"schema":"s3b-flat-tops-manifest-v1","captures":[{"photo":"a.dng","clicks":"flat_a.clicks.json"}]},
//   paths relative to it). STOP_RESHOOTS=1 only after the lead has stopped the reshoots (that file is final).
//   SCRATCH_OUT=<dir> is for the rehearsal only; the real run leaves it unset.
// Run (from app/): MANIFEST=... npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops_score.sim.ts
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { runFlatScore } from '../src/lib/calibration/tops/flatScore';

const ROOT = resolve(__dirname, '../..');

it.skipIf(!process.env.MANIFEST)(
  'flat top print scoring, once',
  () => {
    const r = runFlatScore({
      repoRoot: ROOT,
      manifestFile: resolve(process.env.MANIFEST!),
      scratchOut: process.env.SCRATCH_OUT
        ? resolve(process.env.SCRATCH_OUT)
        : undefined,
      reshootsStopped: process.env.STOP_RESHOOTS === '1',
    });
    console.log(
      JSON.stringify({ file: r.resultFile, sha256: r.resultSha256 }, null, 1),
    );
    console.log(JSON.stringify(r.scores, null, 1));
    expect(r.resultFile).toContain('scores.json');
  },
  3_600_000,
);
