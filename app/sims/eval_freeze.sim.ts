// THE PREDICTION FREEZE of plan step 3A.3 (project/research/s3a-prereg-2026-12-29.md), after the calibration photos and
// before any photo of cards A and B. Env: CARD_PHOTO_DIR = folder with session1/ and session2/ (the owner's DNGs of the
// calibration card, outside the repository); OUT_DIR = the freeze folder, to be committed. Run (from app/):
//   CARD_PHOTO_DIR=... OUT_DIR=... npx vitest run -c sims/vitest.sims.config.ts sims/eval_freeze.sim.ts
// BACK_FACE = the sessions (comma separated) whose photos show the card's back face: they are read mirrored.
// Without CARD_PHOTO_DIR the test is skipped.
import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { freeze3a, setup3a } from './freeze3a';
import { requireSessionPhotos } from './lib/freezeSessions';

it.skipIf(!process.env.CARD_PHOTO_DIR)(
  'evaluation freeze',
  async () => {
    expect(process.env.OUT_DIR, 'OUT_DIR is required').toBeTruthy();
    const dir = resolve(process.env.CARD_PHOTO_DIR!);
    const back = process.env.BACK_FACE?.split(',') ?? [];
    for (const id of back) expect(['session1', 'session2']).toContain(id);
    const sessions = ['session1', 'session2'].map((id) => ({
      id,
      backFace: back.includes(id),
      photos: readdirSync(join(dir, id))
        .filter((f) => f.toLowerCase().endsWith('.dng'))
        .sort()
        .map((f) => ({
          name: `${id}/${f}`,
          bytes: new Uint8Array(readFileSync(join(dir, id, f))),
        })),
    }));
    requireSessionPhotos(sessions);
    await freeze3a(await setup3a(), {
      id: 's3a',
      sessions,
      outDir: resolve(process.env.OUT_DIR!),
    });
  },
  21_600_000,
);
