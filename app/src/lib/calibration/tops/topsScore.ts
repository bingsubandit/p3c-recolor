// Stage 3B tops print: the scoring runner (node only). It applies the frozen readout (topsReadout.ts, AMENDMENT1 in
// project/test-prints/s3b-tops/READOUT-FREEZE.md) to the photos and click files and writes `scores.json`, the path
// tools/release_status.py reads. Design: project/research/s3b-tops-design-2026-12-17.md §5. Sim entry: app/sims/s3b_tops_score.sim.ts.
//
// Before it reads anything it
//  1. verifies every hash in SHA256SUMS (the frozen files, the predictions and the 3MF) and that the four frozen code
//     and layout files, the predictions and the freeze notes are among them;
//  2. requires the readout, the geometry, the predictions, the freeze notes and the runner itself to be committed and
//     unmodified (job1Score.ts: the void rule);
//  3. refuses a second run: the result is written with flag 'wx' and a run refuses when it exists;
//  4. refuses a rehearsal input (manifest flag, a click file of the rehearsal, a photo that is not a DNG).
// A scratch run (`scratchOut`) is for the rehearsal only: it takes a rehearsal manifest, writes to a directory that is
// not the real one, and skips the committed check (it still verifies the hashes). A real path is refused in scratch mode.
//
// A clicks file with scheme 'resection8' (AMENDMENT4) holds 8 corners clicked once: the camera is fitted to them and
// every face corner computed. It is read only when its outlines were confirmed and every window keeps area.
// Input: a manifest {schema, captures: [{photo, clicks, view, capture}]}; photo and clicks are relative to the manifest.
// `capture` is the index 1..k of the repositioning. A click file is one slot of the dev marking task (devTops.ts): the
// clicks of one piece in one view, in the order of `topsSteps`, the second round being the repeat. Nothing is dropped
// or substituted: a face that cannot be read is listed in `reshoot`.
// Output: no colour value (no Lab, no RGB), only dE00 scores, decisions, hashes and the per window status.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import type { ImageLike } from '../measure';
import { decodeDngPhoto } from '../../benchmark/intake';
import { decodeDng } from '../raw/dng';
import { orientLens, type LensWarp } from '../raw/lens';
import geomJson from './topsGeometry.json';
import type { TopsGeometry } from './topsGeometry';
import {
  K_CAPTURES,
  VIEW_FACES,
  checkResection,
  combineCaptures,
  rampWindowIds,
  readCapture,
  scoreTops,
  type Capture,
  type FaceClicks,
  type UnitPrediction,
  type ViewId,
} from './topsReadout';
import {
  RESECTION_SCHEME,
  resect,
  resectionPoints,
  type Resection,
} from './topsResection';
import {
  TOPS_PLATE_NAME,
  TOPS_PASSES,
  parseSlotKey,
  topsSteps,
} from '../../devTops';

export const TOPS_SCORE_SCHEMA = 's3b-tops-score-v1';
export const TOPS_MANIFEST_SCHEMA = 's3b-tops-manifest-v1';
export const TOPS_DIR = 'project/test-prints/s3b-tops';
export const TOPS_SCORES = `${TOPS_DIR}/scores.json`;
/** The runner's own files: a real run requires them committed and unmodified. */
export const RUNNER_FILES = [
  'app/src/lib/calibration/tops/topsScore.ts',
  'app/sims/s3b_tops_score.sim.ts',
  'app/src/lib/devTops.ts',
];
/** Must all appear in SHA256SUMS (paths from the repo root). */
export const FROZEN_FILES = [
  'app/src/lib/calibration/tops/topsReadout.ts',
  'app/src/lib/calibration/tops/topsResection.ts',
  'app/src/lib/calibration/tops/topsGeometry.ts',
  'app/src/lib/calibration/tops/topsGeometry.json',
  'project/research/s3b-tops/job_layout_draft.json',
  `${TOPS_DIR}/predictions.json`,
];
/** Committed and unmodified (the hash-listed ones are also checked against SHA256SUMS). */
export const GUARDED_FILES = [
  ...FROZEN_FILES,
  `${TOPS_DIR}/SHA256SUMS`,
  `${TOPS_DIR}/READOUT-FREEZE.md`,
  `${TOPS_DIR}/PREDICTIONS-FROZEN-2026-12-18.md`,
];

export const sha256 = (b: Uint8Array | string) =>
  createHash('sha256').update(b).digest('hex');

// ---- frozen inputs ---------------------------------------------------------------------------------------------------

export function verifySums(repoRoot: string): Record<string, string> {
  const dir = join(repoRoot, TOPS_DIR);
  const lines = readFileSync(join(dir, 'SHA256SUMS'), 'utf8')
    .split('\n')
    .filter((l) => l.trim());
  const ok: Record<string, string> = {};
  for (const l of lines) {
    const m = /^([0-9a-f]{64}) {2}(.+)$/.exec(l);
    if (!m) throw new Error(`SHA256SUMS: cannot read the line "${l}"`);
    const file = resolve(dir, m[2]);
    const got = sha256(readFileSync(file));
    if (got !== m[1])
      throw new Error(`${m[2]} hashes to ${got}, SHA256SUMS says ${m[1]}`);
    ok[relative(repoRoot, file)] = got;
  }
  for (const f of FROZEN_FILES)
    if (!ok[f]) throw new Error(`SHA256SUMS does not list ${f}`);
  return ok;
}

function git(root: string, ...a: string[]) {
  return execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
}
export function gitCommittedAndClean(root: string, files: string[]) {
  for (const f of files)
    if (!git(root, 'ls-files', '--', f))
      throw new Error(`${f} is not committed: commit it first (the void rule)`);
  const dirty = git(root, 'status', '--porcelain', '--', ...files);
  if (dirty) throw new Error(`modified since the commit:\n${dirty}`);
}

// ---- inputs ------------------------------------------------------------------------------------------------------------

export interface ManifestCapture {
  photo: string;
  clicks: string | string[];
  view: ViewId;
  /** 1..k: which repositioning of the camera */
  capture: number;
}
export interface TopsManifest {
  schema: typeof TOPS_MANIFEST_SCHEMA;
  rehearsal?: boolean;
  captures: ManifestCapture[];
}

/** Rehearsal photos: a float32 linear RGB file (header "P3CLIN32", width, height as uint32 LE, then w*h*3 floats). */
export const LINF32_MAGIC = 'P3CLIN32';
export function encodeLinF32(img: ImageLike): Uint8Array {
  const n = img.width * img.height;
  const out = new Uint8Array(16 + n * 12);
  out.set(Buffer.from(LINF32_MAGIC, 'latin1'), 0);
  const dv = new DataView(out.buffer);
  dv.setUint32(8, img.width, true);
  dv.setUint32(12, img.height, true);
  const f = img.dataF32!;
  for (let i = 0; i < n; i++)
    for (let c = 0; c < 3; c++)
      dv.setFloat32(16 + 12 * i + 4 * c, f[4 * i + c], true);
  return out;
}
export function decodeLinF32(b: Uint8Array): ImageLike {
  if (Buffer.from(b.subarray(0, 8)).toString('latin1') !== LINF32_MAGIC)
    throw new Error('not a rehearsal photo (P3CLIN32)');
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const w = dv.getUint32(8, true),
    h = dv.getUint32(12, true);
  const f32 = new Float32Array(w * h * 4);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) {
      const v = dv.getFloat32(16 + 12 * i + 4 * c, true);
      f32[4 * i + c] = v;
      data[4 * i + c] = 255 * Math.min(1, Math.max(0, v)) ** (1 / 2.2);
    }
    f32[4 * i + 3] = 1;
    data[4 * i + 3] = 255;
  }
  return { width: w, height: h, data, linear: true, dataF32: f32 };
}

interface ClicksPoint {
  world: [number, number, number];
  raw: [number, number];
}
interface ClicksJson {
  format: string;
  appVersion: string;
  plate: string;
  slot: string;
  image: { name: string; sha256: string; width: number; height: number };
  points: ClicksPoint[];
  scheme?: string;
  overlayConfirmed?: boolean;
}

/** The camera of one 8-corner clicks file, or why no face of the file is read. */
export function resectionFromClicks(
  geom: TopsGeometry,
  slot: string,
  j: Pick<ClicksJson, 'image' | 'points' | 'overlayConfirmed'>,
  lens?: LensWarp,
): { resection?: Resection; problems: string[] } {
  const k = parseSlotKey(slot);
  if (!k) throw new Error(`click file slot "${slot}" is not a tops slot`);
  const no = (why: string) => ({
    problems: [`${slot}: ${why}: no face of this file is read`],
  });
  const want = resectionPoints(geom, slot);
  if (j.points.length !== want.length)
    return no(`${j.points.length} clicks, ${want.length} expected`);
  const bad = want.findIndex((p, i) =>
    p.world.some((v, c) => Math.abs(v - j.points[i].world[c]) > 1e-3),
  );
  if (bad >= 0)
    return no(`click ${bad + 1} is not the corner the step order expects`);
  if (j.overlayConfirmed !== true)
    return no('the outlines were not confirmed (mark this photo in full)');
  const resection = resect(
    k.piece,
    j.points.map((p, i) => ({
      world: want[i].world,
      px: { x: p.raw[0], y: p.raw[1] },
    })),
    j.image,
    lens,
  );
  if (!checkResection(geom, k.view, resection).pass)
    return no('the geometry check fails (mark this photo in full)');
  return { resection, problems: [] };
}

/** The faces of one slot as `${element}/${face}` -> clicks, read from the file's points by their order and world corner. */
export function facesFromClicks(
  geom: TopsGeometry,
  slot: string,
  points: ClicksPoint[],
): { clicks: Record<string, FaceClicks>; problems: string[] } {
  const k = parseSlotKey(slot);
  if (!k) throw new Error(`click file slot "${slot}" is not a tops slot`);
  const steps = topsSteps(geom, k.piece, k.view);
  const problems: string[] = [];
  if (points.length !== steps.length)
    return {
      clicks: {},
      problems: [
        `${slot}: ${points.length} clicks, ${steps.length} expected: no face of this file is read`,
      ],
    };
  for (let i = 0; i < steps.length; i++)
    if (steps[i].world.some((v, j) => Math.abs(v - points[i].world[j]) > 1e-3))
      return {
        clicks: {},
        problems: [
          `${slot}: click ${i + 1} is not the corner the step order expects: no face of this file is read`,
        ],
      };
  const per = new Map<string, { x: number; y: number }[][]>();
  steps.forEach((s, i) => {
    const key = `${s.element}/${s.face}`;
    const rounds =
      per.get(key) ?? Array.from({ length: TOPS_PASSES }, () => []);
    rounds[s.pass - 1][s.corner] = { x: points[i].raw[0], y: points[i].raw[1] };
    per.set(key, rounds);
  });
  const clicks: Record<string, FaceClicks> = {};
  for (const [key, r] of per)
    clicks[key] = {
      first: r[0] as unknown as FaceClicks['first'],
      repeat: r[1] as unknown as FaceClicks['repeat'],
    };
  return { clicks, problems };
}

export interface LoadedCapture {
  capture: Capture;
  index: number;
  photoSha256: string;
  clicksSha256: string[];
  piece: number[];
  problems: string[];
}

/** The DNG's lens warp on the decoded, upright grid (decodeDngPhoto drops it). */
function dngLens(bytes: Uint8Array): LensWarp | undefined {
  const buf = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength,
  ) as ArrayBuffer;
  const r = decodeDng(buf, { maxDim: 2400 });
  return (
    r.lens && orientLens(r.lens, r.orientation, r.image.width, r.image.height)
  );
}

export function loadCapture(
  geom: TopsGeometry,
  dir: string,
  m: ManifestCapture,
  real: boolean,
): LoadedCapture {
  const photoPath = resolve(dir, m.photo);
  const ext = photoPath.slice(photoPath.lastIndexOf('.')).toLowerCase();
  if (real && ext !== '.dng')
    throw new Error(
      `${m.photo}: a real scoring reads DNG photos only (rehearsal input refused)`,
    );
  if (!real && ext !== '.linf32')
    throw new Error(
      `${m.photo}: a scratch run reads rehearsal photos (.linf32) only`,
    );
  if (!VIEW_FACES[m.view])
    throw new Error(`${m.photo}: unknown view ${m.view}`);
  if (!Number.isInteger(m.capture) || m.capture < 1)
    throw new Error(`${m.photo}: capture index must be 1, 2, ...`);
  const bytes = new Uint8Array(readFileSync(photoPath));
  const photoSha = sha256(bytes);
  const image =
    ext === '.dng' ? decodeDngPhoto(bytes).image : decodeLinF32(bytes);
  const files = Array.isArray(m.clicks) ? m.clicks : [m.clicks];
  const all: Record<string, FaceClicks> = {};
  const problems: string[] = [];
  const pieces: number[] = [];
  const shas: string[] = [];
  const resections: Resection[] = [];
  const schemes = new Set<boolean>();
  let lens: LensWarp | undefined;
  let lensRead = false;
  for (const f of files) {
    const text = readFileSync(resolve(dir, f), 'utf8');
    shas.push(sha256(text));
    const j = JSON.parse(text) as ClicksJson;
    if (j.format !== 'p3c-v3-clicks')
      throw new Error(`${f}: not a clicks file`);
    if (j.plate !== TOPS_PLATE_NAME)
      throw new Error(`${f}: plate "${j.plate}" is not the tops print task`);
    if (real && j.appVersion === 'rehearsal')
      throw new Error(`${f}: a rehearsal click file (real scoring refused)`);
    if (!real && j.appVersion !== 'rehearsal')
      throw new Error(`${f}: a scratch run takes rehearsal click files only`);
    const k = parseSlotKey(j.slot);
    if (!k || k.view !== m.view)
      throw new Error(`${f}: slot ${j.slot} is not a ${m.view} slot`);
    if (j.image.sha256 !== photoSha)
      throw new Error(
        `${f}: the clicks were made on another image (hash differs from ${m.photo})`,
      );
    if (j.image.width !== image.width || j.image.height !== image.height)
      throw new Error(
        `${f}: click grid ${j.image.width}x${j.image.height} is not the decoded photo ${image.width}x${image.height}`,
      );
    const eight = j.scheme === RESECTION_SCHEME;
    schemes.add(eight);
    if (schemes.size > 1)
      throw new Error(
        `${m.photo}: a photo is read from full clicks or from 8 corners, never both (${f})`,
      );
    pieces.push(k.piece);
    if (eight) {
      if (resections.some((x) => x.piece === k.piece))
        throw new Error(`${f}: piece ${k.piece} is clicked in two files`);
      if (ext === '.dng' && !lensRead) {
        lens = dngLens(bytes);
        lensRead = true;
      }
      const r = resectionFromClicks(geom, j.slot, j, lens);
      problems.push(...r.problems);
      if (r.resection) resections.push(r.resection);
      continue;
    }
    const r = facesFromClicks(geom, j.slot, j.points);
    problems.push(...r.problems);
    for (const key of Object.keys(r.clicks)) {
      if (all[key])
        throw new Error(
          `${f}: face ${key} is clicked in two files of one photo`,
        );
      all[key] = r.clicks[key];
    }
  }
  return {
    capture: {
      id: `${m.view}#${m.capture}@${m.photo}`,
      view: m.view,
      image,
      clicks: all,
      ...(resections.length ? { resection: resections } : {}),
    },
    index: m.capture,
    photoSha256: photoSha,
    clicksSha256: shas,
    piece: pieces,
    problems,
  };
}

// ---- the run ------------------------------------------------------------------------------------------------------------

export interface TopsScoreOptions {
  repoRoot: string;
  manifestFile: string;
  /** rehearsal only: a directory (not the real one) to write scores.json into; absent = the real path */
  scratchOut?: string;
  /** AMENDMENT2: the lead has stopped the reshoots; score the decisions whose windows are complete (final run) */
  reshootsStopped?: boolean;
}
export interface TopsScoreResult {
  resultFile: string;
  resultSha256: string;
  complete: boolean;
  scores: ReturnType<typeof scoreTops>;
}

export function runTopsScore(o: TopsScoreOptions): TopsScoreResult {
  const real = !o.scratchOut;
  const realFile = resolve(o.repoRoot, TOPS_SCORES);
  const resultFile = real ? realFile : resolve(o.scratchOut!, 'scores.json');
  if (!real && resultFile === realFile)
    throw new Error('scratch mode may not write the real scores.json');
  // once: before anything is read or computed
  if (existsSync(resultFile))
    throw new Error(
      `${resultFile} exists: the scoring is done once (no overwrite)`,
    );
  if (real && existsSync(realFile))
    throw new Error(`${realFile} exists: the scoring is done once`);
  if (
    !real &&
    relative(resolve(o.repoRoot, TOPS_DIR), resolve(o.scratchOut!)).split(
      '/',
    )[0] !== '..'
  )
    throw new Error('scratch mode may not write into the real s3b-tops folder');
  const manifestText = readFileSync(o.manifestFile, 'utf8');
  const manifest = JSON.parse(manifestText) as TopsManifest;
  if (manifest.schema !== TOPS_MANIFEST_SCHEMA)
    throw new Error(
      `manifest schema ${manifest.schema} is not ${TOPS_MANIFEST_SCHEMA}`,
    );
  if (real && manifest.rehearsal)
    throw new Error('the manifest is a REHEARSAL; the real scoring refuses it');
  if (!real && !manifest.rehearsal)
    throw new Error('a scratch run takes a rehearsal manifest only');
  const hashes = verifySums(o.repoRoot);
  if (real)
    gitCommittedAndClean(o.repoRoot, [...GUARDED_FILES, ...RUNNER_FILES]);
  const geom = geomJson as unknown as TopsGeometry;
  const dir = dirname(resolve(o.manifestFile));
  const seen = new Set<string>();
  const loaded = manifest.captures.map((c) => {
    const key = `${c.photo}`;
    if (seen.has(key)) throw new Error(`photo ${c.photo} is listed twice`);
    seen.add(key);
    return loadCapture(geom, dir, c, real);
  });
  // k captures per view and piece, indices 1..k, each once
  const cells = new Map<string, number[]>();
  for (const l of loaded)
    for (const p of l.piece) {
      const key = `${l.capture.view}/P${p}`;
      cells.set(key, [...(cells.get(key) ?? []), l.index]);
    }
  const shortCells: string[] = [];
  for (const [key, idx] of cells) {
    if (new Set(idx).size !== idx.length)
      throw new Error(
        `${key}: a capture index is used twice (${idx.join(', ')})`,
      );
    if (idx.length < K_CAPTURES)
      shortCells.push(`${key}: ${idx.length} of ${K_CAPTURES} captures`);
  }
  const readings = loaded.map((l) => readCapture(geom, l.capture));
  const measures = combineCaptures(rampWindowIds(geom), readings, K_CAPTURES);
  const preds = (
    JSON.parse(
      readFileSync(join(o.repoRoot, TOPS_DIR, 'predictions.json'), 'utf8'),
    ) as { units: UnitPrediction[] }
  ).units;
  const scores = scoreTops(
    geom,
    measures,
    preds,
    K_CAPTURES,
    o.reshootsStopped,
  );
  // reshoot: every face with a window that did not reach k passing captures, with the reasons. Never substituted.
  const reshoot: Record<string, { windows: string[]; reasons: string[] }> = {};
  const windows: Record<
    string,
    { ok: boolean; used: number; setAside: string[] }
  > = {};
  for (const [id, m] of Object.entries(measures)) {
    windows[id] = {
      ok: m.ok,
      used: m.used.length,
      setAside: m.setAside.map((s) => s.reason),
    };
    if (m.ok) continue;
    const face = id.split('/').slice(0, 2).join('/');
    const r = (reshoot[face] ??= { windows: [], reasons: [] });
    r.windows.push(id);
    for (const s of m.setAside)
      if (!r.reasons.includes(s.reason)) r.reasons.push(s.reason);
  }
  const pieceOf = new Map(
    [...geom.units, ...geom.pins].map((e) => [e.id, e.piece] as const),
  );
  const text = `${JSON.stringify(
    {
      schema: TOPS_SCORE_SCHEMA,
      rehearsal: !real,
      complete: scores.complete,
      ...(o.reshootsStopped && !scores.complete
        ? { reshootsStopped: true }
        : {}),
      frozenSha256: hashes,
      manifestSha256: sha256(manifestText),
      commit: real ? git(o.repoRoot, 'rev-parse', 'HEAD') : null,
      captures: loaded.map((l, i) => ({
        id: l.capture.id,
        view: l.capture.view,
        index: l.index,
        pieces: l.piece,
        photoSha256: l.photoSha256,
        clicksSha256: l.clicksSha256,
        problems: l.problems,
        // only for photos marked with 8 corners: the file of a full run is as before
        ...(l.capture.resection
          ? {
              scheme: RESECTION_SCHEME,
              s: l.capture.resection.map((x) => ({ piece: x.piece, px: x.s })),
            }
          : {}),
        reshootFaces: Object.fromEntries(
          Object.entries(readings[i].reshoot).filter(([k]) =>
            l.piece.includes(pieceOf.get(k.split('/')[0]) ?? -1),
          ),
        ),
      })),
      shortCells,
      reshoot,
      windows,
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
