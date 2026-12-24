// The production scorecard (stage 1 plan, steps 7 and 8; npm run benchmark:production).
//   MODE=quick (default): the frozen targets-v2 and mask-v2 of the Dec 13 card (targets-v1 stays loadable: loadFrozen(ROOT)) (data/benchmark/production/targets,
//                         pinned by HASHES.md); no photo, no LFS.
//   MODE=full:            the four accepted DNGs of data/photos are decoded and measured (Git LFS; the run stops
//                         with a clear message when they are pointer files).
// Outputs (targets, mask, predictions, manifest.json, report.md) go to OUT, default app/benchmark/out (gitignored).
// The card is opened development data: nothing here scores it as validation, and no cell colour is written.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { execSync } from 'node:child_process';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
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
import {
  assignArms,
  assignmentArms,
  loadAssignTargets,
  ASSIGN_TARGETS_FILE,
} from '../src/lib/benchmark/assign';
import { comparatorArms } from '../src/lib/benchmark/comparators';
import { exportCubes, CUBE_FILE } from '../src/lib/benchmark/exportRun';
import { calibratedRunInput } from '../src/lib/benchmark/calibratedRun';
import { defaultFitSearch } from '../src/lib/lightmodel/calibrate';
import { predictionConfigRecord } from '../src/lib/predictionConfig';
import { canonicalJson } from '../src/lib/benchmark/targets';
import { intakePhoto, type PhotoReading } from '../src/lib/benchmark/intake';
import { memoryCache } from '../src/lib/benchmark/registrationCache';
import { guardedRead, loadRegistry } from '../src/lib/benchmark/registry';
import {
  buildManifest,
  renderReport,
  validateManifest,
} from '../src/lib/benchmark/report';
import {
  FROZEN_FILES_V2,
  HASHES_FILE,
  loadFrozen,
} from '../src/lib/benchmark/frozen';
import type { TargetTable } from '../src/lib/benchmark/targets';
import { buildTargetsV2 } from '../src/lib/benchmark/targetsV2';

const ROOT = resolve(__dirname, '../..');
// vitest overwrites MODE with "test", so the package script copies MODE into BENCH_MODE; anything but full is quick.
const MODE =
  [process.env.BENCH_MODE, process.env.MODE].find(
    (m) => m === 'quick' || m === 'full',
  ) ?? 'quick';
const OUT = resolve(process.env.OUT ?? resolve(ROOT, 'app/benchmark/out'));
const PIECE_ID = 'card-2026-12-13';
const read = guardedRead((p: string) => readFileSync(p, 'utf8'));

/** A path inside the repository as written in the manifest (relative), so a committed manifest names no machine. */
const repoPath = (p: string): string =>
  p.startsWith(`${ROOT}/`) ? p.slice(ROOT.length + 1) : p;

const CALIBRATED_ROOT = 'data/benchmark/production/calibrated';

/**
 * The calibrated run merged into the scorecard (step 9, Actions): CALIBRATED_RUN (a directory name under
 * data/benchmark/production/calibrated), else the last run-* directory by name. None: the calibrated slots read unknown.
 */
export function calibratedRunDir(root: string): string | null {
  const base = resolve(root, CALIBRATED_ROOT);
  if (!existsSync(base)) return null;
  const want = process.env.CALIBRATED_RUN;
  const dirs = readdirSync(base)
    .filter((d) => /^run-/.test(d))
    .sort();
  const pick = want ?? dirs[dirs.length - 1];
  return pick ? `${CALIBRATED_ROOT}/${pick}` : null;
}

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

  mkdirSync(OUT, { recursive: true });
  let targets: TargetTable;
  let frozenFiles: {
    targets: { path: string; sha256: string };
    mask: { path: string; sha256: string };
  };
  let targetsSha256: string;
  let maskSha256: string;
  let targetsInput: string;
  if (MODE === 'full') {
    const names = piece.photos
      .map((p) => p.name!)
      .filter((n) => n !== 'APC_0058.dng');
    const paths = requireDngs(names);
    const cache = memoryCache();
    const plan = planCard();
    const readings: PhotoReading[] = names.map((name, i) =>
      intakePhoto(
        piece,
        piece.photos.find((p) => p.name === name)!,
        new Uint8Array(readFileSync(paths[i])),
        { plan, cache },
      ),
    );
    const built = buildTargetsV2(piece, readings);
    const targetsPath = `${OUT}/targets.json`;
    const maskPath = `${OUT}/mask.json`;
    writeFileSync(targetsPath, built.targetsJson);
    writeFileSync(maskPath, built.maskJson);
    targets = built.targets;
    targetsSha256 = built.targetsSha256;
    maskSha256 = built.maskSha256;
    frozenFiles = {
      targets: { path: targetsPath, sha256: targetsSha256 },
      mask: { path: maskPath, sha256: maskSha256 },
    };
    targetsInput = `decoded and measured in this run from ${names.join(', ')} (end to end); not the frozen files (targets sha256 ${targetsSha256}, mask sha256 ${maskSha256})`;
  } else {
    const f = loadFrozen(ROOT, FROZEN_FILES_V2); // throws when a committed file differs from HASHES.md
    targets = JSON.parse(f.targetsJson) as TargetTable;
    targetsSha256 = f.targetsSha256;
    maskSha256 = f.maskSha256;
    frozenFiles = {
      targets: {
        path: resolve(ROOT, FROZEN_FILES_V2.targets),
        sha256: targetsSha256,
      },
      mask: { path: resolve(ROOT, FROZEN_FILES_V2.mask), sha256: maskSha256 },
    };
    targetsInput = `frozen targets-v2 ${FROZEN_FILES_V2.targets} sha256 ${targetsSha256} and mask-v2 ${FROZEN_FILES_V2.mask} sha256 ${maskSha256} (pinned by ${HASHES_FILE}; ${targets.header.photos.length} accepted photos, detector ${targets.header.detectorVersion}), no photo read`;
  }

  const comparators = comparatorArms(BUILTIN_SET);
  const runs = await runArms({
    piece,
    arms: [
      estimateArm(BUILTIN_SET, piece),
      quickArm(BUILTIN_SET),
      ...comparators,
    ],
    frozen: frozenFiles,
    strata: strataContextFor(BUILTIN_SET, 0.2),
    outDir: OUT,
    io: { read: (p) => read(p), write: (p, t) => writeFileSync(p, t) },
  });

  // stage 1 step 10: gamut and assignment error on the fixed list, and the export of the bundled painted cube, per arm
  // (the calibrated arm of step 9 is added to `assignmentArms(set, [calibrated])` by its builder)
  const aArms = assignmentArms(BUILTIN_SET, comparators);
  const list = loadAssignTargets(ROOT);
  const assigned = await assignArms(aArms, list.targets);
  for (const a of assigned)
    if (a.ok)
      writeFileSync(
        `${OUT}/assign-${a.arm}.json`,
        canonicalJson({
          schema: 'assign-rows-v1',
          targetsSha256: list.sha256,
          summary: a.result.summary,
          rows: a.result.rows,
        }),
      );
  const exports = await exportCubes(ROOT, aArms, OUT, BUILTIN_SET);

  const calDir = calibratedRunDir(ROOT);
  const calibratedRun = calDir
    ? calibratedRunInput(
        calDir,
        read(resolve(ROOT, calDir, 'manifest.json')),
        read(resolve(ROOT, calDir, 'repeatability.json')),
      )
    : undefined;

  const manifest = buildManifest({
    mode: MODE,
    fitSearch: defaultFitSearch(),
    predictionConfig: predictionConfigRecord(),
    calibratedRun,
    commit: commit(),
    targetsInput,
    pieces: [
      {
        piece,
        targets,
        targetsSha256,
        maskSha256,
      },
    ],
    assignment: {
      targetsFile: ASSIGN_TARGETS_FILE,
      targetsSha256: list.sha256,
      arms: assigned.flatMap((a) => (a.ok ? [a.result.summary] : [])),
      failed: assigned.flatMap((a) =>
        a.ok ? [] : [{ arm: a.arm, error: a.error }],
      ),
    },
    exports: {
      file: CUBE_FILE,
      attempts: exports.map((e) => ({
        ...e,
        file: e.file === null ? null : repoPath(e.file),
      })),
    },
    arms: runs.map((r) => ({
      score: r.score,
      predictionsPath: repoPath(r.predictionsPath),
      predictionsSha256: r.predictionsSha256,
      buildMs: r.buildMs,
      predict: r.predict,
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
