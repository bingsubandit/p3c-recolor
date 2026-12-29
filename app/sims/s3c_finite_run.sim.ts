// The second registered analysis of the see-through test on the real files, beside s3c_plate_run.sim.ts
// (project/research/s3c-finite-tile-registration-2026-12-28.md). It uses the same marked photos and readings.
// STEP=f2: after the frozen H2 file is written and before either is committed; reads the fit pieces only.
//   DIR, H2=<frozen H2 file>, OUT
// STEP=f3: beside the frozen H3. F2=<file>, CAL=<calibrated model>, OUT
// STEP=score: after the frozen score. DIR, SCORE=<frozen score file>, H2, F2, UNLOCK_PURE=<commit that holds both>,
//   H3, F3, UNLOCK_MIXTURES=<commit that holds both> (optional until stage 2 has its calibration), OUT
// Run from app/: STEP=... npx vitest run -c sims/vitest.sims.config.ts sims/s3c_finite_run.sim.ts
import { it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeDngPhoto } from '../src/lib/benchmark/intake';
import type { Table } from '../src/lib/benchmark/s3cFinite';
import {
  readSession,
  type PlateManifest,
  type Unlock,
} from '../src/lib/calibration/s3c/s3cPlateReadout';
import { checkOrientation } from '../src/lib/calibration/s3c/s3cOrientation';
import type { ImageLike } from '../src/lib/calibration/measure';
import type { Predictions } from './lib/s3cPlateSteps';
import {
  outcome,
  predictF2,
  predictF3,
  scoreFinite,
  type FinitePredictions,
} from './lib/s3cFiniteSteps';

const TABLE = '../project/research/s3c-finite-tile/table.json';
const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`set ${k}`);
  return v;
};
const json = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

/** The commit, if it holds every given file unchanged. */
function frozen(commit: string | undefined, files: string[]) {
  if (!commit) return undefined;
  for (const file of files) {
    const name = execFileSync('git', ['ls-files', '--full-name', file])
      .toString()
      .trim();
    if (!name) throw new Error(`${file} is not committed`);
    const then = execFileSync('git', ['show', `${commit}:${name}`], {
      cwd: '..',
      maxBuffer: 1 << 28,
    });
    if (!then.equals(readFileSync(file)))
      throw new Error(`${file} differs from the one in ${commit}`);
  }
  return commit;
}

async function read(unlock: Unlock) {
  const dir = env('DIR');
  const manifest = json<PlateManifest>(join(dir, 'manifest.json'));
  const images = new Map<string, ImageLike>();
  for (const p of manifest.photos)
    images.set(p.id, decodeDngPhoto(readFileSync(join(dir, p.file))).image);
  const image = (p: { id: string }) => images.get(p.id)!;
  const failed = checkOrientation(manifest, image).filter((c) => !c.pass);
  if (failed.length)
    throw new Error(
      `marked the wrong way round: ${failed.map((c) => `${c.photo} ${c.face}`).join(', ')}`,
    );
  return readSession(manifest, image, unlock);
}

const write = (v: unknown) =>
  writeFileSync(env('OUT'), JSON.stringify(v, null, 1) + '\n');

it('see-through test, finite-tile step', async () => {
  const step = env('STEP');
  if (step === 'f2') {
    const h2 = json<Predictions>(env('H2'));
    if (h2.stage !== 'H2') throw new Error('H2 is not the frozen H2 file');
    write(predictF2(json<Table>(TABLE), h2.estimate, await read({})));
  } else if (step === 'f3') {
    const cal = json<{ filaments: { mut: number[]; alb: number[] }[] }>(
      env('CAL'),
    ).filaments;
    const optics = (i: number) => ({
      mut: cal[i].mut as [number, number, number],
      alb: cal[i].alb as [number, number, number],
      g: 0,
    });
    write(
      predictF3(json<FinitePredictions>(env('F2')), {
        cyan: optics(0),
        white: optics(4),
      }),
    );
  } else if (step === 'score') {
    // the registered result exists first and is reported first
    const first = json<Parameters<typeof outcome>[0]>(env('SCORE'));
    const f3 = process.env.F3;
    const unlock = {
      pure: frozen(env('UNLOCK_PURE'), [env('H2'), env('F2')]),
      mixtures: f3
        ? frozen(process.env.UNLOCK_MIXTURES, [env('H3'), f3])
        : undefined,
    };
    const second = scoreFinite(
      json<FinitePredictions>(env('F2')),
      f3 ? json<FinitePredictions>(f3) : undefined,
      await read(unlock),
    );
    write({
      registered: first,
      finite: second,
      outcome: outcome(first, second),
    });
  } else throw new Error(`unknown STEP ${step}`);
}, 3_600_000);
