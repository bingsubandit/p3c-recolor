// The flat top print: the scoring runner (node only). It applies flatReadout.ts to the photos and click files and writes
// `scores.json`, the path tools/release_status.py reads. Sim entry: app/sims/s3b_flat_tops_score.sim.ts.
//
// Before it reads anything it
//  1. verifies every hash in SHA256SUMS and that the frozen code, layout and predictions are among them;
//  2. requires those, the freeze notes and the runner itself to be committed and unmodified (the void rule);
//  3. refuses a second run: the result is written with flag 'wx' and a run refuses when it exists;
//  4. refuses a rehearsal input (manifest flag, a click file of the rehearsal, a photo that is not a DNG).
// A scratch run (`scratchOut`) is for the rehearsal only, as in topsScore.ts.
//
// Input: a manifest {schema, captures: [{photo, clicks}]}, paths relative to it, one entry per photo (reshoots are
// simply further entries). Output: no colour value, only dE00 scores, decisions, hashes and the per window status.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, relative, resolve } from 'node:path';
import { calibratedStart } from '../../benchmark/arms';
import { decodeDngPhoto } from '../../benchmark/intake';
import { BUILTIN_SET } from '../../filaments';
import { NO_BLACK } from '../../lightmodel/v2/materials';
import { v1ToV2 } from '../../lightmodel/v2/model';
import type { ModelV2 } from '../../lightmodel/v2/types';
import type { ImageLike } from '../measure';
import {
  ARMS,
  FLAT_LAYOUT,
  FLAT_PLATE_NAME,
  FLAT_SLOT,
  combineFlat,
  flatClickWorlds,
  normaliseFlat,
  readFlatWindows,
  roundsOf,
  scoreFlat,
  type ArmName,
  type FlatPredictions,
  type FlatReading,
  type FlatScores,
} from './flatReadout';
import { checkFlatOrientation } from './flatOrientation';
import { K_CAPTURES, type FaceClicks, type WindowMeasure } from './topsReadout';
import { decodeLinF32, gitCommittedAndClean, sha256 } from './topsScore';

export const FLAT_SCORE_SCHEMA = 's3b-flat-tops-score-v1';
export const FLAT_MANIFEST_SCHEMA = 's3b-flat-tops-manifest-v1';
export const FLAT_DIR = 'project/test-prints/s3b-flat-tops';
export const FLAT_SCORES = `${FLAT_DIR}/scores.json`;
const TOPS = 'app/src/lib/calibration/tops';
export const FLAT_RUNNER_FILES = [
  `${TOPS}/flatScore.ts`,
  `${TOPS}/topsScore.ts`,
  'app/sims/s3b_flat_tops_score.sim.ts',
];
/** Must all appear in SHA256SUMS (paths from the repo root). */
export const FLAT_FROZEN_FILES = [
  `${TOPS}/flatReadout.ts`,
  `${TOPS}/flatOptics.ts`,
  `${TOPS}/flatLayout.json`,
  `${TOPS}/flatOrientation.ts`,
  `${TOPS}/topsReadout.ts`,
  'project/research/s3b-flat-tops/layout.json',
  `${FLAT_DIR}/predictions.json`,
];
export const FLAT_GUARDED_FILES = [
  ...FLAT_FROZEN_FILES,
  `${FLAT_DIR}/SHA256SUMS`,
  `${FLAT_DIR}/READOUT-FREEZE.md`,
  `${FLAT_DIR}/PREREGISTRATION-2026-12-23.md`,
];

/** The amendment whose hashes a real run must match. */
export const FLAT_AMENDMENT = '# AMENDMENT1';

/** A real run only: every frozen file's verified hash is one the amendment in READOUT-FREEZE.md names. */
export function verifyAmendment(
  repoRoot: string,
  hashes: Record<string, string>,
): void {
  const notes = readFileSync(
    join(repoRoot, FLAT_DIR, 'READOUT-FREEZE.md'),
    'utf8',
  );
  const at = notes.indexOf(FLAT_AMENDMENT);
  if (at < 0) throw new Error('READOUT-FREEZE.md has no AMENDMENT1');
  const amendment = notes.slice(at);
  for (const f of FLAT_FROZEN_FILES)
    if (!amendment.includes(hashes[f]))
      throw new Error(`${f} is not the file AMENDMENT1 froze`);
}

export function verifyFlatSums(repoRoot: string): Record<string, string> {
  const dir = join(repoRoot, FLAT_DIR);
  const ok: Record<string, string> = {};
  for (const line of readFileSync(join(dir, 'SHA256SUMS'), 'utf8')
    .split('\n')
    .filter((x) => x.trim())) {
    const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (!m) throw new Error(`SHA256SUMS: cannot read the line "${line}"`);
    const file = resolve(dir, m[2]);
    const got = sha256(readFileSync(file));
    if (got !== m[1])
      throw new Error(`${m[2]} hashes to ${got}, SHA256SUMS says ${m[1]}`);
    ok[relative(repoRoot, file)] = got;
  }
  for (const f of FLAT_FROZEN_FILES)
    if (!ok[f]) throw new Error(`SHA256SUMS does not list ${f}`);
  return ok;
}

interface ArmJson {
  optics: { mut: number[][]; alb: number[][] };
  model_sha256: string;
}
export type FlatPredictionFile = {
  arms: FlatPredictions & Record<ArmName, ArmJson>;
};

/** An arm's engine model as the predictions were made with it, rebuilt from the frozen optics and checked by hash. */
export function armModel(arm: ArmJson): ModelV2 {
  const start = calibratedStart(BUILTIN_SET).model;
  const m: ModelV2 = {
    ...v1ToV2({
      ...start,
      filaments: arm.optics.mut.map((mut, i) => ({
        mut: mut as [number, number, number],
        alb: arm.optics.alb[i] as [number, number, number],
      })),
    }),
    blackModel: 'physical',
    black: { ...NO_BLACK },
    deposit: 0,
  };
  if (sha256(JSON.stringify(m)) !== arm.model_sha256)
    throw new Error('the model rebuilt from predictions.json is not its model');
  return m;
}

export interface FlatManifest {
  schema: typeof FLAT_MANIFEST_SCHEMA;
  rehearsal?: boolean;
  captures: { photo: string; clicks: string }[];
}
interface ClicksJson {
  format: string;
  appVersion: string;
  plate: string;
  slot: string;
  image: { sha256: string; width: number; height: number };
  points: { world: number[]; raw: [number, number] }[];
  overlayConfirmed?: boolean;
}
// `renumbered` in the file is a record only: the points are already in the final numbering, and the runner applies the
// orientation check itself.

/** The two rounds of one click file, or why the photo gives nothing. */
export function clicksFromFile(j: ClicksJson): {
  clicks?: FaceClicks;
  problem?: string;
} {
  const want = flatClickWorlds();
  if (j.points.length !== want.length)
    return { problem: `${j.points.length} clicks, ${want.length} expected` };
  const bad = want.findIndex((w, i) =>
    w.some((v, c) => Math.abs(v - j.points[i].world[c]) > 1e-3),
  );
  if (bad >= 0)
    return {
      problem: `click ${bad + 1} is not the corner the step order expects`,
    };
  if (j.overlayConfirmed !== true)
    return { problem: 'the outlines were not confirmed' };
  return {
    clicks: roundsOf(j.points.map((p) => ({ x: p.raw[0], y: p.raw[1] }))),
  };
}

export interface LoadedPhoto {
  id: string;
  image: ImageLike;
  clicks?: FaceClicks;
  photoSha256: string;
  clicksSha256: string;
  problems: string[];
}

export function loadFlatPhoto(
  dir: string,
  c: FlatManifest['captures'][number],
  real: boolean,
): LoadedPhoto {
  const path = resolve(dir, c.photo);
  const ext = path.slice(path.lastIndexOf('.')).toLowerCase();
  if (real && ext !== '.dng')
    throw new Error(
      `${c.photo}: a real scoring reads DNG photos only (rehearsal input refused)`,
    );
  if (!real && ext !== '.linf32')
    throw new Error(
      `${c.photo}: a scratch run reads rehearsal photos (.linf32) only`,
    );
  const bytes = new Uint8Array(readFileSync(path));
  const photoSha256 = sha256(bytes);
  const image =
    ext === '.dng' ? decodeDngPhoto(bytes).image : decodeLinF32(bytes);
  const text = readFileSync(resolve(dir, c.clicks), 'utf8');
  const j = JSON.parse(text) as ClicksJson;
  if (j.format !== 'p3c-v3-clicks')
    throw new Error(`${c.clicks}: not a clicks file`);
  if (j.plate !== FLAT_PLATE_NAME || j.slot !== FLAT_SLOT)
    throw new Error(`${c.clicks}: not a click file of the flat top print`);
  if (real && j.appVersion === 'rehearsal')
    throw new Error(
      `${c.clicks}: a rehearsal click file (real scoring refused)`,
    );
  if (!real && j.appVersion !== 'rehearsal')
    throw new Error(
      `${c.clicks}: a scratch run takes rehearsal click files only`,
    );
  if (j.image.sha256 !== photoSha256)
    throw new Error(
      `${c.clicks}: the clicks were made on another image (hash differs from ${c.photo})`,
    );
  if (j.image.width !== image.width || j.image.height !== image.height)
    throw new Error(
      `${c.clicks}: click grid ${j.image.width}x${j.image.height} is not the decoded photo ${image.width}x${image.height}`,
    );
  const { clicks, problem } = clicksFromFile(j);
  return {
    id: c.photo,
    image,
    clicks,
    photoSha256,
    clicksSha256: sha256(text),
    problems: problem ? [`${problem}: no window of this photo is read`] : [],
  };
}

export interface FlatScoreOptions {
  repoRoot: string;
  manifestFile: string;
  /** rehearsal only: a directory (not the real one) to write scores.json into; absent = the real path */
  scratchOut?: string;
  /** AMENDMENT2: the lead has stopped the reshoots; score the decisions whose tiles are complete (final run) */
  reshootsStopped?: boolean;
}
export interface FlatScoreResult {
  resultFile: string;
  resultSha256: string;
  complete: boolean;
  scores: FlatScores;
}

export function runFlatScore(o: FlatScoreOptions): FlatScoreResult {
  const real = !o.scratchOut;
  const realFile = resolve(o.repoRoot, FLAT_SCORES);
  const resultFile = real ? realFile : resolve(o.scratchOut!, 'scores.json');
  if (!real && resultFile === realFile)
    throw new Error('scratch mode may not write the real scores.json');
  if (existsSync(resultFile))
    throw new Error(
      `${resultFile} exists: the scoring is done once (no overwrite)`,
    );
  if (
    !real &&
    relative(resolve(o.repoRoot, FLAT_DIR), resolve(o.scratchOut!)).split(
      '/',
    )[0] !== '..'
  )
    throw new Error(
      'scratch mode may not write into the real s3b-flat-tops folder',
    );
  const manifestText = readFileSync(o.manifestFile, 'utf8');
  const manifest = JSON.parse(manifestText) as FlatManifest;
  if (manifest.schema !== FLAT_MANIFEST_SCHEMA)
    throw new Error(
      `manifest schema ${manifest.schema} is not ${FLAT_MANIFEST_SCHEMA}`,
    );
  if (real && manifest.rehearsal)
    throw new Error('the manifest is a REHEARSAL; the real scoring refuses it');
  if (!real && !manifest.rehearsal)
    throw new Error('a scratch run takes a rehearsal manifest only');
  const hashes = verifyFlatSums(o.repoRoot);
  if (real) {
    gitCommittedAndClean(o.repoRoot, [
      ...FLAT_GUARDED_FILES,
      ...FLAT_RUNNER_FILES,
    ]);
    verifyAmendment(o.repoRoot, hashes);
  }
  const preds = JSON.parse(
    readFileSync(join(o.repoRoot, FLAT_DIR, 'predictions.json'), 'utf8'),
  ) as FlatPredictionFile;
  const cardModel = armModel(preds.arms.card);
  const dir = dirname(resolve(o.manifestFile));
  const loaded = manifest.captures.map((c) => loadFlatPhoto(dir, c, real));
  const seen = new Set<string>();
  for (const p of loaded) {
    if (seen.has(p.photoSha256))
      throw new Error(`photo ${p.id} is listed twice`);
    seen.add(p.photoSha256);
  }
  const readings = {} as Record<ArmName, FlatReading[]>;
  const measures = {} as Record<ArmName, Record<string, WindowMeasure>>;
  // AMENDMENT3: the orientation check of flatOrientation.ts in place of the readout's own; nothing else changes
  const reads = loaded.flatMap((p) =>
    p.clicks
      ? [
          {
            ...readFlatWindows({ id: p.id, image: p.image, clicks: p.clicks }),
            orientation: checkFlatOrientation(p.image, p.clicks),
          },
        ]
      : [],
  );
  for (const a of ARMS) {
    readings[a] = reads.map((r) => normaliseFlat(r, preds.arms[a].bases));
    measures[a] = combineFlat(readings[a]);
  }
  const scores = scoreFlat(
    measures,
    preds.arms,
    cardModel,
    K_CAPTURES,
    o.reshootsStopped,
  );
  const text = `${JSON.stringify(
    {
      schema: FLAT_SCORE_SCHEMA,
      rehearsal: !real,
      complete: scores.complete,
      ...(o.reshootsStopped && !scores.complete
        ? { reshootsStopped: true }
        : {}),
      frozenSha256: hashes,
      manifestSha256: sha256(manifestText),
      commit: real
        ? execFileSync('git', ['rev-parse', 'HEAD'], {
            cwd: o.repoRoot,
            encoding: 'utf8',
          }).trim()
        : null,
      photos: loaded.map((p) => {
        // guards and the orientation check do not depend on the arm's bases
        const r = readings.card.find((x) => x.captureId === p.id);
        return {
          id: p.id,
          photoSha256: p.photoSha256,
          clicksSha256: p.clicksSha256,
          problems: p.problems,
          orientation: r?.orientation,
          reshoot: r?.reshoot,
        };
      }),
      tiles: Object.fromEntries(
        ARMS.map((a) => [
          a,
          Object.fromEntries(
            FLAT_LAYOUT.tiles.map((t) => {
              const m = measures[a][t.id];
              return [
                t.id,
                {
                  ok: m.ok,
                  used: m.used.length,
                  setAside: m.setAside.map((s) => s.reason),
                },
              ];
            }),
          ),
        ]),
      ),
      scores,
    },
    null,
    2,
  )}\n`;
  mkdirSync(dirname(resultFile), { recursive: true });
  writeFileSync(resultFile, text, { flag: 'wx' });
  return {
    resultFile,
    resultSha256: sha256(text),
    complete: scores.complete,
    scores,
  };
}
