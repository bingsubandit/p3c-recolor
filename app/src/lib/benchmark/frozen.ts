// The frozen Dec 13 card targets and mask (stage 1 plan, section 3 and step 4): paths, regeneration from the four
// accepted photos, and the HASHES.md pin. Node only (reads files); the app never imports this.
// A frozen file is never edited: a changed detector, decoder, measure or rule makes a NEW version (targets-v2).
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { planCard } from '../calibration/card';
import { intakePhoto, type IntakeOptions, type PhotoReading } from './intake';
import { memoryCache, sha256Hex } from './registrationCache';
import { loadRegistry, type Piece } from './registry';
import { buildTargets, type BuiltTargets } from './targets';
import { buildTargetsV2, type BuiltTargetsV2 } from './targetsV2';

export const FROZEN_PIECE_ID = 'card-2026-12-13';
/** The four accepted photos (APC_0058, the oblique one, is refused at intake and stays out of the targets). */
export const FROZEN_PHOTOS = [
  'APC_0056.dng',
  'APC_0057.dng',
  'APC_0059.dng',
  'APC_0060.dng',
] as const;
export const FROZEN_DIR = 'data/benchmark/production/targets';
export const FROZEN_FILES = {
  targets: `${FROZEN_DIR}/dec13/targets-v1.json`,
  mask: `${FROZEN_DIR}/dec13/mask-v1.json`,
} as const;
/** targets-v2 (between-photo variance term; same target values) and mask-v2; v1 stays loadable and pinned. */
export const FROZEN_FILES_V2 = {
  targets: `${FROZEN_DIR}/dec13/targets-v2.json`,
  mask: `${FROZEN_DIR}/dec13/mask-v2.json`,
} as const;
/** targets-v3: the reader card-rel-v2 (job 1 Amendment 5), the combine rule of v2; the second freeze's inputs. */
export const FROZEN_FILES_V3 = {
  targets: `${FROZEN_DIR}/dec13/targets-v3.json`,
  mask: `${FROZEN_DIR}/dec13/mask-v3.json`,
} as const;
/**
 * targets-v4: the reader card-rel-v3 (job 1 Amendment 7), the combine rule of v2; the job-1 calibration inputs. The
 * reader has changed since (card-rel-v4): these files are rebuilt from the photos at `FROZEN_V4_COMMIT`.
 */
export const FROZEN_V4_COMMIT = 'e39eb840';
export const FROZEN_FILES_V4 = {
  targets: `${FROZEN_DIR}/dec13/targets-v4.json`,
  mask: `${FROZEN_DIR}/dec13/mask-v4.json`,
} as const;
export const HASHES_FILE = `${FROZEN_DIR}/HASHES.md`;

export function loadPiece(root: string): Piece {
  const reg = loadRegistry(
    readFileSync(
      resolve(root, 'data/benchmark/production/pieces.json'),
      'utf8',
    ),
  );
  return reg.pieces.find((p) => p.pieceId === FROZEN_PIECE_ID)!;
}

/** Decode and measure the four accepted photos with the current detector, then build targets and mask. */
export function regenerate(
  root: string,
  reader: Pick<IntakeOptions, 'measure' | 'measureVersion'> = {},
): {
  piece: Piece;
  readings: PhotoReading[];
  built: BuiltTargets;
  builtV2: BuiltTargetsV2;
} {
  const piece = loadPiece(root);
  const plan = planCard();
  const cache = memoryCache();
  const readings = FROZEN_PHOTOS.map((name) =>
    intakePhoto(
      piece,
      piece.photos.find((p) => p.name === name)!,
      new Uint8Array(readFileSync(resolve(root, 'data/photos', name))),
      { plan, cache, ...reader },
    ),
  );
  return {
    piece,
    readings,
    built: buildTargets(piece, readings),
    builtV2: buildTargetsV2(piece, readings),
  };
}

/** `sha256  path` lines of HASHES.md (two spaces, as sha256sum prints them) to a path to hash map. */
export function parseHashes(md: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const line of md.split('\n')) {
    const x = /^([0-9a-f]{64}) {2}(\S+)$/.exec(line.trim());
    if (x) m.set(x[2], x[1]);
  }
  return m;
}

export interface Frozen {
  targetsJson: string;
  maskJson: string;
  targetsSha256: string;
  maskSha256: string;
}

/** The committed files, hashed from their bytes; throws when a hash differs from HASHES.md. */
export function loadFrozen(
  root: string,
  files: { targets: string; mask: string } = FROZEN_FILES,
): Frozen {
  const hashes = parseHashes(readFileSync(resolve(root, HASHES_FILE), 'utf8'));
  const one = (path: string) => {
    const text = readFileSync(resolve(root, path), 'utf8');
    const sha = sha256Hex(text);
    if (hashes.get(path) !== sha)
      throw new Error(
        `${path}: sha256 ${sha} differs from ${HASHES_FILE} (${hashes.get(path) ?? 'no entry'}). ` +
          'A frozen file is never edited: make a new version (targets-v3).',
      );
    return { text, sha };
  };
  const t = one(files.targets);
  const k = one(files.mask);
  return {
    targetsJson: t.text,
    maskJson: k.text,
    targetsSha256: t.sha,
    maskSha256: k.sha,
  };
}

/** Largest absolute difference between the numbers of two parsed JSON values; Infinity at a structural difference. */
export function maxNumberDiff(a: unknown, b: unknown): number {
  if (typeof a === 'number' && typeof b === 'number')
    return a === b || (Number.isNaN(a) && Number.isNaN(b))
      ? 0
      : Math.abs(a - b);
  if (Array.isArray(a) && Array.isArray(b))
    return a.length !== b.length
      ? Infinity
      : a.reduce((w, x, i) => Math.max(w, maxNumberDiff(x, b[i])), 0);
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).sort();
    const kb = Object.keys(b).sort();
    if (ka.join('\u0000') !== kb.join('\u0000')) return Infinity;
    return ka.reduce(
      (w, k) =>
        Math.max(
          w,
          maxNumberDiff(
            (a as Record<string, unknown>)[k],
            (b as Record<string, unknown>)[k],
          ),
        ),
      0,
    );
  }
  return a === b ? 0 : Infinity;
}
