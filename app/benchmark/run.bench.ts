// The production scorecard (stage 1 plan, steps 7 and 8; npm run benchmark:production).
//   MODE=quick (default): targets are built from the committed readings of the Dec 13 card; no photo, no LFS.
//                         They are PROVISIONAL (step 4's frozen targets-v1 do not exist yet) and labelled so.
//   MODE=full:            the four accepted DNGs of data/photos are decoded and measured (Git LFS; the run stops
//                         with a clear message when they are pointer files).
// Outputs (targets, mask, predictions, manifest.json, report.md) go to OUT, default app/benchmark/out (gitignored).
// The card is opened development data: nothing here scores it as validation, and no cell colour is written.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { readingsFromMeasured } from '../tests/helpers/cardScoring';
import { realLfsFile } from '../tests/helpers/lfsFile';
import { planCard } from '../src/lib/calibration/card';
import { BUILTIN_SET } from '../src/lib/filaments';
import {
  assertSetMatchesPiece,
  estimateArm,
  quickArm,
  runArms,
  strataContextFor,
} from '../src/lib/benchmark/arms';
import { intakePhoto, type PhotoReading } from '../src/lib/benchmark/intake';
import { memoryCache } from '../src/lib/benchmark/registrationCache';
import { guardedRead, loadRegistry } from '../src/lib/benchmark/registry';
import {
  buildManifest,
  renderReport,
  validateManifest,
} from '../src/lib/benchmark/report';
import { buildTargets } from '../src/lib/benchmark/targets';

const ROOT = resolve(__dirname, '../..');
// vitest overwrites MODE with "test", so the package script copies MODE into BENCH_MODE; anything but full is quick.
const MODE =
  [process.env.BENCH_MODE, process.env.MODE].find(
    (m) => m === 'quick' || m === 'full',
  ) ?? 'quick';
const OUT = resolve(process.env.OUT ?? resolve(ROOT, 'app/benchmark/out'));
const PIECE_ID = 'card-2026-12-13';
const PROVISIONAL_SOURCE =
  'project/test-prints/card-2026-12-13/intake/measured-dll.json';
const read = guardedRead((p: string) => readFileSync(p, 'utf8'));

const commit = (): string | null => {
  if (process.env.COMMIT) return process.env.COMMIT;
  try {
    return execSync('git rev-parse --short HEAD', { cwd: ROOT })
      .toString()
      .trim();
  } catch {
    return null;
  }
};

/** MODE=full: the DNGs must be real files. A Git LFS pointer file is a text stub: say how to fetch the bytes. */
export function requireDngs(names: string[]): string[] {
  const paths = names.map((n) => resolve(ROOT, 'data/photos', n));
  const stubs = paths.filter((p) => !realLfsFile(p));
  if (stubs.length)
    throw new Error(
      `MODE=full needs the DNG photos, but ${stubs.length} of ${names.length} are missing or Git LFS pointer files ` +
        `(${stubs.map((p) => p.split('/').pop()).join(', ')}). Fetch them with: git lfs pull --include="data/photos/APC_00*.dng" ` +
        '(LFS bandwidth is limited: ask first), or run MODE=quick.',
    );
  return paths;
}

it(`production scorecard, MODE=${MODE}`, async () => {
  const t0 = Date.now();
  const reg = loadRegistry(
    read(resolve(ROOT, 'data/benchmark/production/pieces.json')),
  );
  const piece = reg.pieces.find((p) => p.pieceId === PIECE_ID)!;
  assertSetMatchesPiece(BUILTIN_SET, piece);

  let readings: PhotoReading[];
  let targetsInput: string;
  if (MODE === 'full') {
    const names = piece.photos
      .map((p) => p.name!)
      .filter((n) => n !== 'APC_0058.dng');
    const paths = requireDngs(names);
    const cache = memoryCache();
    const plan = planCard();
    readings = names.map((name, i) =>
      intakePhoto(
        piece,
        piece.photos.find((p) => p.name === name)!,
        new Uint8Array(readFileSync(paths[i])),
        { plan, cache },
      ),
    );
    targetsInput = `decoded and measured in this run from ${names.join(', ')} (end to end; step 4 freeze pending)`;
  } else {
    readings = readingsFromMeasured(
      JSON.parse(read(resolve(ROOT, PROVISIONAL_SOURCE))),
    );
    targetsInput = `provisional (step 4 pending): built from the committed ${PROVISIONAL_SOURCE} (${readings.length} photos), no photo read`;
  }

  mkdirSync(OUT, { recursive: true });
  const built = buildTargets(piece, readings);
  const targetsPath = `${OUT}/targets.json`;
  const maskPath = `${OUT}/mask.json`;
  writeFileSync(targetsPath, built.targetsJson);
  writeFileSync(maskPath, built.maskJson);

  const runs = await runArms({
    piece,
    arms: [estimateArm(BUILTIN_SET, piece), quickArm(BUILTIN_SET)],
    frozen: {
      targets: { path: targetsPath, sha256: built.targetsSha256 },
      mask: { path: maskPath, sha256: built.maskSha256 },
    },
    strata: strataContextFor(BUILTIN_SET, 0.2),
    outDir: OUT,
    io: { read: (p) => read(p), write: (p, t) => writeFileSync(p, t) },
  });

  const manifest = buildManifest({
    mode: MODE,
    commit: commit(),
    targetsInput,
    pieces: [
      {
        piece,
        targets: built.targets,
        targetsSha256: built.targetsSha256,
        maskSha256: built.maskSha256,
      },
    ],
    arms: runs.map((r) => ({
      score: r.score,
      predictionsPath: r.predictionsPath,
      predictionsSha256: r.predictionsSha256,
      buildMs: r.buildMs,
    })),
  });
  const problems = validateManifest(manifest);
  expect(problems).toEqual([]);
  writeFileSync(
    `${OUT}/manifest.json`,
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
  writeFileSync(`${OUT}/report.md`, renderReport(manifest));
  expect(existsSync(`${OUT}/report.md`)).toBe(true);
  console.log(
    `production scorecard ${MODE}: manifest valid, ${manifest.slots.length} slots, ${runs.length} arms, ${((Date.now() - t0) / 1000).toFixed(1)} s, out ${OUT}`,
  );
}, 1_800_000);
