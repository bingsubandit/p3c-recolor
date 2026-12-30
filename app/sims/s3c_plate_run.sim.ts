// The registered steps of the see-through test on real files (project/test-prints/s3c-seethrough/REGISTRATION.md).
// STEP=manifest | preview | overlay | h1 | read | h2 | h3 | score. manifest: writes DIR/manifest.json with the nine photos, named
// 1.dng .. 9.dng in the order of the instructions, and no clicks. preview: writes DIR/<id>.ppm in the pixel frame the
// readout uses, on which an agent marks the corners. overlay: after marking, writes DIR/<id>-overlay.ppm with the
// believed outlines and numbers and prints the which-way-round checks (registration, Amendment 1); read, h2 and score
// refuse a session that fails one.
// DIR: photo folder with manifest.json (read, h2, score). OUT: output file.
// H1=<file> H2=<file> H3=<file>: earlier predictions. UNLOCK_PURE / UNLOCK_MIXTURES: the commits that froze H2 / H3
// (score). CAL=<file>: the calibrated model (h3, a ModelV2 json with `filaments`, cyan first, white fifth).
// Run: STEP=h1 OUT=<file> npx vitest run -c sims/vitest.sims.config.ts sims/s3c_plate_run.sim.ts
import { it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeDngPhoto } from '../src/lib/benchmark/intake';
import { quantile } from '../src/lib/benchmark/score';
import { srgbToLinear } from '../src/lib/color';
import {
  MANIFEST,
  SESSION,
  readSession,
  type PlateManifest,
  type PlateMeasurements,
  type Unlock,
} from '../src/lib/calibration/s3c/s3cPlateReadout';
import {
  FACES,
  checkOrientation,
  drawBelief,
} from '../src/lib/calibration/s3c/s3cOrientation';
import type { ImageLike } from '../src/lib/calibration/measure';
import {
  predictH1,
  predictH2,
  predictH3,
  score,
  type Predictions,
} from './lib/s3cPlateSteps';

const env = (k: string) => {
  const v = process.env[k];
  if (!v) throw new Error(`set ${k}`);
  return v;
};
const json = <T>(f: string) => JSON.parse(readFileSync(f, 'utf8')) as T;

/** The decoded picture; the decoder's warnings are printed and decide nothing (Amendment 2). */
function decodePhoto(file: string): ImageLike {
  const { image, warnings } = decodeDngPhoto(readFileSync(file));
  for (const w of warnings) console.log(`${file}: decoder warning: ${w}`);
  return image;
}

/** A commit that exists and holds the given predictions file unchanged. */
function frozen(commit: string | undefined, file: string | undefined) {
  if (!commit) return undefined;
  if (!file) throw new Error('an unlock needs the predictions file it froze');
  const root = '..';
  const repoPath = execFileSync('git', ['ls-files', '--full-name', file])
    .toString()
    .trim();
  const then = execFileSync('git', ['show', `${commit}:${repoPath}`], {
    cwd: root,
    maxBuffer: 1 << 28,
  });
  if (!then.equals(readFileSync(file)))
    throw new Error(`${file} differs from the one in ${commit}`);
  return commit;
}

async function read(unlock: Unlock): Promise<PlateMeasurements> {
  const dir = env('DIR');
  const manifest = json<PlateManifest>(join(dir, 'manifest.json'));
  if (manifest.rehearsal && !process.env.OUT)
    throw new Error('a rehearsal needs an explicit scratch OUT');
  const images = new Map<string, ImageLike>();
  for (const p of manifest.photos)
    images.set(p.id, decodePhoto(join(dir, p.file)));
  const failed = checkOrientation(manifest, (p) => images.get(p.id)!).filter(
    (c) => !c.pass,
  );
  if (failed.length)
    throw new Error(
      `marked the wrong way round, mark again:\n${failed.map((c) => `${c.photo} ${c.face}: ${c.detail}`).join('\n')}`,
    );
  return readSession(manifest, (p) => images.get(p.id)!, unlock);
}

/** Gamma-encoded copies of the photos, brightest 0.5 % clipped so that the dark frames can be seen. */
async function preview(dir: string, believed = false) {
  for (const p of json<PlateManifest>(join(dir, 'manifest.json')).photos) {
    const img = decodePhoto(join(dir, p.file));
    const n = img.width * img.height;
    const at = (i: number, c: number) =>
      img.dataF32
        ? img.dataF32[4 * i + c]
        : srgbToLinear(img.data[4 * i + c] / 255);
    const sample: number[] = [];
    for (let i = 0; i < n; i += 997) sample.push(at(i, 1));
    const top = Math.max(1e-6, quantile(sample, 0.995));
    const px = Buffer.alloc(3 * n);
    for (let i = 0; i < n; i++)
      for (let c = 0; c < 3; c++)
        px[3 * i + c] = Math.round(
          255 * Math.min(1, at(i, c) / top) ** (1 / 2.2),
        );
    if (believed)
      for (const [face, clicks] of Object.entries(p.clicks))
        if (face in FACES)
          drawBelief(
            px,
            img.width,
            img.height,
            face as keyof typeof FACES,
            clicks,
          );
    writeFileSync(
      join(dir, believed ? `${p.id}-overlay.ppm` : `${p.id}.ppm`),
      Buffer.concat([Buffer.from(`P6\n${img.width} ${img.height}\n255\n`), px]),
    );
  }
}

const write = (v: unknown) =>
  writeFileSync(env('OUT'), JSON.stringify(v, null, 1) + '\n');

it('see-through test step', async () => {
  const step = env('STEP');
  if (step === 'manifest')
    writeFileSync(
      join(env('DIR'), 'manifest.json'),
      JSON.stringify(
        {
          schema: MANIFEST,
          rehearsal: false,
          photos: SESSION.map((p, i) => ({
            ...p,
            file: `${i + 1}.dng`,
            clicks: {},
          })),
        },
        null,
        1,
      ) + '\n',
      { flag: 'wx' },
    );
  else if (step === 'preview') await preview(env('DIR'));
  else if (step === 'overlay') {
    const dir = env('DIR');
    await preview(dir, true);
    const manifest = json<PlateManifest>(join(dir, 'manifest.json'));
    const images = new Map<string, ImageLike>();
    for (const p of manifest.photos)
      images.set(p.id, decodePhoto(join(dir, p.file)));
    for (const c of checkOrientation(manifest, (p) => images.get(p.id)!))
      console.log(c.pass ? 'pass' : 'FAIL', c.photo, c.face, c.detail);
  } else if (step === 'h1') write(predictH1());
  else if (step === 'read') write(await read({}));
  else if (step === 'h2')
    write(predictH2(json<Predictions>(env('H1')), await read({})));
  else if (step === 'h3') {
    const cal = json<{ filaments: { mut: number[]; alb: number[] }[] }>(
      env('CAL'),
    ).filaments;
    const optics = (i: number) => ({
      mut: cal[i].mut as [number, number, number],
      alb: cal[i].alb as [number, number, number],
      g: 0,
    });
    write(
      predictH3(json<Predictions>(env('H2')), {
        cyan: optics(0),
        white: optics(4),
      }),
    );
  } else if (step === 'score') {
    const unlock = {
      pure: frozen(process.env.UNLOCK_PURE, process.env.H2),
      mixtures: frozen(process.env.UNLOCK_MIXTURES, process.env.H3),
    };
    const result = score(
      json<Predictions>(env('H1')),
      json<Predictions>(env('H2')),
      process.env.H3 ? json<Predictions>(env('H3')) : undefined,
      await read(unlock),
    );
    if (!result.whiteBoard) console.log('grey card not read');
    write(result);
  } else throw new Error(`unknown STEP ${step}`);
}, 3_600_000);
