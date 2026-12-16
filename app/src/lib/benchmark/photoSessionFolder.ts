// Intake of a local folder of photo-session photos (stage 2 step S7). Node only (reads and writes files). The photos
// stay where they are: nothing is copied, only derived rel readings and sha256 values are written. Decode is local
// (decision D3), through the frozen intake (intake.ts: decoder, detector, card measurement).
// Command: see project/calibration/photo-session-2026-12/protocol.md, "Running the intake".
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { planCard } from '../calibration/card';
import {
  DETECTOR_VERSION,
  MEASURE_VERSION,
  DECODER_VERSION,
  intakePhoto,
  type Decoder,
  type PhotoReading,
} from './intake';
import { memoryCache, sha256Hex } from './registrationCache';
import { loadRegistry, type Piece } from './registry';
import { buildTargetTable, canonicalJson } from './targets';
import {
  CONDITIONS,
  OCCLUDED,
  captureCells,
  checkCoverage,
  conditionChanges,
  decideCondition,
  outcomeOf,
  parseName,
  parseSheet,
  renderDecision,
  type CaptureCells,
  type Condition,
  type FileLabel,
} from './photoSession';

export const SESSION_PIECE_ID = 'card-2026-12-13';
export const REL_SCHEMA = 'photo-session-rel-v1';
export const SHEET_FILE = 'sheet.csv';
/** Optional `sha256sum` output of the originals, made before stripping (the registry keeps their prefix only). */
export const ORIGINAL_HASHES_FILE = 'original-hashes.txt';

/** `sha256sum` lines to file name -> `first8...last4`, the form of the registry's originalSha256Prefix. */
export function originalPrefixes(text: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    const x = /^([0-9a-f]{64})\s+\*?(.+)$/i.exec(line.trim());
    if (x)
      m.set(
        x[2].replace(/^.*[\\/]/, ''),
        `${x[1].slice(0, 8)}…${x[1].slice(-4)}`.toLowerCase(),
      );
  }
  return m;
}

/** True when the TIFF/DNG IFD0 has a GPSInfo pointer (tag 0x8825); null when the bytes are not a TIFF. */
export function hasGps(bytes: Uint8Array): boolean | null {
  if (bytes.length < 8) return null;
  const le = bytes[0] === 0x49 && bytes[1] === 0x49;
  const be = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!le && !be) return null;
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (dv.getUint16(2, le) !== 42) return null;
  const ifd = dv.getUint32(4, le);
  if (ifd + 2 > bytes.length) return null;
  const n = dv.getUint16(ifd, le);
  for (let i = 0; i < n; i++) {
    const at = ifd + 2 + 12 * i;
    if (at + 12 > bytes.length) return null;
    if (dv.getUint16(at, le) === 0x8825) return true;
  }
  return false;
}

export interface RunOptions {
  /** folder with the photos (and optionally sheet.csv) */
  dir: string;
  /** output folder (created); put it outside the photos' folder */
  out: string;
  decode?: Decoder;
  /** file extensions taken as photos (lower case); the frozen intake decodes DNG */
  extensions?: readonly string[];
  /** registry text (data/benchmark/production/pieces.json) */
  registryText: string;
}

export interface RunResult {
  outcome: ReturnType<typeof outcomeOf>;
  problems: string[];
  relFile: string;
  decisionFile: string;
}

const sha = (b: Uint8Array) => sha256Hex(b);

export function labelFiles(dir: string, exts: readonly string[]): FileLabel[] {
  const files = readdirSync(dir)
    .filter((f) => exts.includes(f.slice(f.lastIndexOf('.')).toLowerCase()))
    .sort();
  let sheet: string | null = null;
  try {
    sheet = readFileSync(join(dir, SHEET_FILE), 'utf8');
  } catch {
    sheet = null;
  }
  if (sheet) {
    const labels = parseSheet(sheet);
    const missing = labels.filter((l) => !files.includes(l.file));
    if (missing.length)
      throw new Error(
        `${SHEET_FILE} lists files that are not in the folder: ${missing.map((m) => m.file).join(', ')}`,
      );
    return labels;
  }
  const labels: FileLabel[] = [];
  const unnamed: string[] = [];
  for (const f of files) {
    const l = parseName(f);
    if (l) labels.push(l);
    else unnamed.push(f);
  }
  if (unnamed.length)
    throw new Error(
      `files not named s<session>_<normal|back|top>_<n>.dng and no ${SHEET_FILE}: ${unnamed.join(', ')}`,
    );
  return labels;
}

export function runPhotoSession(opts: RunOptions): RunResult {
  const exts = opts.extensions ?? ['.dng'];
  const piece: Piece = loadRegistry(opts.registryText).pieces.find(
    (p) => p.pieceId === SESSION_PIECE_ID,
  )!;
  const plan = planCard();
  const cache = memoryCache();
  const labels = labelFiles(opts.dir, exts);
  const cov = checkCoverage(labels);
  const problems = [...cov.problems];
  const hashes = new Map<string, string>();
  let originals = new Map<string, string>();
  try {
    originals = originalPrefixes(
      readFileSync(join(opts.dir, ORIGINAL_HASHES_FILE), 'utf8'),
    );
  } catch {
    originals = new Map();
  }
  const readings = new Map<string, PhotoReading>();
  for (const l of labels) {
    const bytes = new Uint8Array(readFileSync(join(opts.dir, l.file)));
    const h = sha(bytes);
    hashes.set(l.file, h);
    if (hasGps(bytes))
      problems.push(`${l.file}: carries a GPS block; strip the photo first`);
    readings.set(
      l.file,
      intakePhoto(piece, { name: l.file, storedSha256: h }, bytes, {
        plan,
        cache,
        decode: opts.decode,
      }),
    );
  }
  // an occluded photo whose card was found at the other end of the frame is the card read upside down (a dark band
  // above the card looks like the foot): refused, not read. The limit is half the card's width, midway between the
  // same card (a shift of the hand) and the flipped card (one card width away).
  const flipped = new Set<string>();
  for (const l of labels) {
    if (l.condition === 'normal') continue;
    const ref = labels
      .filter((x) => x.session === l.session && x.condition === 'normal')
      .map((x) => readings.get(x.file)!.registration.corners)
      .find((c) => c);
    const mine = readings.get(l.file)!.registration.corners;
    if (!ref || !mine) continue;
    const half = 0.5 * Math.hypot(ref[1].x - ref[0].x, ref[1].y - ref[0].y);
    if (Math.hypot(mine[0].x - ref[0].x, mine[0].y - ref[0].y) > half) {
      flipped.add(l.file);
      problems.push(
        `${l.file}: the card was found upside down or elsewhere than in the normal capture (dark occluder above the card?)`,
      );
    }
  }
  // one combined capture per (session, condition): the frozen centre over its photos
  const captures: CaptureCells[] = [];
  const captureOut: unknown[] = [];
  const keys = [
    ...new Set(labels.map((l) => `${l.session}/${l.condition}`)),
  ].sort();
  for (const key of keys) {
    const [s, c] = key.split('/');
    const mine = labels.filter(
      (l) => l.session === Number(s) && l.condition === c,
    );
    const rs = mine
      .filter((l) => !flipped.has(l.file))
      .map((l) => readings.get(l.file)!);
    const table = buildTargetTable(piece, rs);
    const cap = captureCells(Number(s), c as Condition, table);
    captures.push(cap);
    const refused = rs.filter((r) => r.status === 'refused');
    for (const r of refused)
      problems.push(
        `${r.photo}: refused by the intake (${r.reasons.join('; ')})`,
      );
    const readable = [...cap.cells.keys()].length;
    if (readable < 16)
      problems.push(`session ${s} ${c}: ${readable} of 16 cells readable`);
    captureOut.push({
      session: Number(s),
      condition: c,
      photos: mine.map((l) => ({
        name: l.file,
        sha256: hashes.get(l.file),
        originalSha256Prefix: originals.get(l.file) ?? null,
        status: flipped.has(l.file)
          ? 'refused (card upside down)'
          : readings.get(l.file)!.status,
        reasons: readings.get(l.file)!.reasons,
      })),
      cells: [...cap.cells].map(([regionId, v]) => ({
        regionId,
        rel: v.rel,
        relSe: v.se,
      })),
    });
  }
  const regions = piece.regions ?? [];
  const results = OCCLUDED.map((c) => conditionChanges(captures, c, regions));
  const decisions = results.map(decideCondition);
  const outcome = outcomeOf(decisions);
  mkdirSync(opts.out, { recursive: true });
  const relFile = join(opts.out, 'rel.json');
  const decisionFile = join(opts.out, 'decision.md');
  writeFileSync(
    relFile,
    `${canonicalJson({
      schema: REL_SCHEMA,
      pieceId: SESSION_PIECE_ID,
      decoderVersion: DECODER_VERSION,
      detectorVersion: DETECTOR_VERSION,
      measureVersion: MEASURE_VERSION,
      conditions: CONDITIONS,
      captures: captureOut,
      // the k normal captures are the capture sets of 2B (one per session)
      captureSets: cov.usableSessions.map((s) => ({
        id: `session${s}`,
        photos: labels
          .filter((l) => l.session === s && l.condition === 'normal')
          .map((l) => ({ name: l.file, sha256: hashes.get(l.file) })),
      })),
    })}\n`,
  );
  writeFileSync(
    join(opts.out, 'decision.json'),
    `${canonicalJson({ outcome, problems, results, decisions })}\n`,
  );
  writeFileSync(
    decisionFile,
    renderDecision(decisions, outcome, {
      sessions: cov.usableSessions,
      problems,
    }),
  );
  return { outcome, problems, relFile, decisionFile };
}
