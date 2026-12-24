// Photo-session intake (stage 2 step S7): reads the owner's photos from a local folder through the frozen intake
// (local decode, D3), computes per-cell rel per capture, applies the T/3 leak rule and writes rel.json, decision.json
// and decision.md. Photos are never copied or committed; only derived rel and sha256 values are written.
// Run (from app/): PHOTO_DIR=<folder with s1_normal_1.dng ...> OUT=<scratch folder> \
//   npx vitest run -c sims/vitest.sims.config.ts sims/photo_session_intake.sim.ts
// Without PHOTO_DIR the test is skipped. See project/calibration/photo-session-2026-12/protocol.md.
import { it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { runPhotoSession } from '../src/lib/benchmark/photoSessionFolder';

const ROOT = resolve(__dirname, '../..');

it.skipIf(!process.env.PHOTO_DIR)(
  'photo session intake',
  () => {
    const r = runPhotoSession({
      dir: resolve(process.env.PHOTO_DIR!),
      out: resolve(process.env.OUT ?? 'photo-session-out'),
      registryText: readFileSync(
        resolve(ROOT, 'data/benchmark/production/pieces.json'),
        'utf8',
      ),
    });
    console.log(`outcome: ${r.outcome}`);
    for (const p of r.problems) console.log(`problem: ${p}`);
    console.log(`written: ${r.relFile}, ${r.decisionFile}`);
  },
  3_600_000,
);
