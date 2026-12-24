import { createHash } from 'node:crypto';
import {
  createReadStream,
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
} from 'node:fs';
import { extname, isAbsolute, join, normalize, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

/** The marking-task photos (tasks.json, clicks, JPEGs of Maia's prints). Kept in the repo, never published. */
export const DEV_MARKING_DIR = fileURLToPath(
  new URL('../data/dev-marking', import.meta.url),
);

const TYPES: Record<string, string> = {
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.md': 'text/markdown',
};

/**
 * The file under `dir` that a request path names, or null. The check is on the path relative to `dir` (not a string
 * prefix: `data/dev-marking-x` starts with `data/dev-marking` but is a sibling), a missing file, or a directory.
 */
export function devFileFor(
  rawPath: string,
  dir: string = DEV_MARKING_DIR,
): string | null {
  let rel: string;
  try {
    rel = decodeURIComponent(rawPath);
  } catch {
    return null;
  }
  if (rel.includes('\0')) return null;
  const file = normalize(join(dir, rel));
  const r = relative(dir, file);
  if (!r || r.startsWith('..') || isAbsolute(r)) return null;
  if (!existsSync(file) || !statSync(file).isFile()) return null;
  return file;
}

/**
 * Serves data/dev-marking at /dev/ in the dev server only (`apply: 'serve'`), so the `?dev` page works locally.
 * Nothing is copied into dist: the folder is outside `public/` and no module imports it (a test checks the import
 * graph, tests/unit/devMarkingGuard.test.ts).
 */
export function devMarkingServe(): Plugin {
  return {
    name: 'dev-marking-serve',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = (req.url ?? '').split('?')[0];
        const m = /^\/(?:[^/]+\/)?dev\/(.+)$/.exec(url);
        if (!m) return next();
        const file = devFileFor(m[1]);
        if (!file) return next();
        res.setHeader(
          'Content-Type',
          TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
        );
        createReadStream(file).pipe(res);
      });
    },
  };
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)],
  );
}

const sha256 = (b: Buffer | string) =>
  createHash('sha256').update(b).digest('hex');

/** `oid sha256:<hex>` of a Git LFS pointer file (the photos are LFS; a build without them has pointers), else null. */
function lfsOid(b: Buffer): string | null {
  if (b.length > 1024) return null;
  const m =
    /^version https:\/\/git-lfs\.github\.com\/spec\/v1\noid sha256:([0-9a-f]{64})\n/.exec(
      b.toString('latin1'),
    );
  return m ? m[1] : null;
}

/** Bytes per fragment: a multiple of 3, so the base64 of a slice at a multiple of 3 is a substring of the base64 of the file. */
const FRAG = 48;
/** Fragments taken from each photo (inside the entropy-coded scan data, away from the shared JPEG headers). */
const FRAGS_PER_PHOTO = 4;
/** A JPEG stream in base64 (`/9j/` is the base64 of the SOI marker FF D8 FF) of at least this many characters. */
const INLINE_JPEG = /\/9j\/[A-Za-z0-9+/=]{2000,}/;

export interface DevPhotoReference {
  sha256: Set<string>;
  /** distinctive byte slices of each photo whose content is present */
  fragments: { file: string; bytes: Buffer }[];
  /** photos that exist only as LFS pointers: their hash is known (the oid), their fragments are not */
  pointersOnly: number;
}

/** Hashes (and fragments) of every file under `dir`. */
export function devReference(dir: string = DEV_MARKING_DIR): DevPhotoReference {
  const ref: DevPhotoReference = {
    sha256: new Set(),
    fragments: [],
    pointersOnly: 0,
  };
  if (!existsSync(dir)) return ref;
  for (const f of walk(dir)) {
    const b = readFileSync(f);
    const oid = lfsOid(b);
    if (oid) {
      ref.sha256.add(oid);
      ref.pointersOnly++;
      continue;
    }
    ref.sha256.add(sha256(b));
    if (b.length < FRAG * (FRAGS_PER_PHOTO + 2)) continue;
    // only the photos: the json and md files are small text and would match anything quoting them
    if (!/\.(jpe?g|dng)$/i.test(f)) continue;
    for (let i = 1; i <= FRAGS_PER_PHOTO; i++) {
      const at = Math.floor((b.length * i) / (FRAGS_PER_PHOTO + 1) / 3) * 3;
      ref.fragments.push({ file: f, bytes: b.subarray(at, at + FRAG) });
    }
  }
  return ref;
}

/**
 * What in `outDir` is a dev photo: a dist file with the same SHA-256 as any file of data/dev-marking (the name does
 * not matter; photos kept as LFS pointers are compared by their oid, which is the SHA-256 of the content), a dist
 * file that contains a distinctive slice of a photo (raw or in base64: an inlined copy), or, whatever the
 * references, a base64 JPEG stream of 2000+ characters in a text file (an inlined photo when the content is not
 * present to take fragments from). Also `dist/dev`.
 */
export function devPhotosIn(outDir: string, dir: string = DEV_MARKING_DIR) {
  const ref = devReference(dir);
  const bad: string[] = [];
  if (existsSync(join(outDir, 'dev'))) bad.push('dist/dev exists');
  const frags = ref.fragments.map((f) => ({
    file: f.file,
    raw: f.bytes,
    b64: f.bytes.toString('base64'),
  }));
  for (const f of walk(outDir)) {
    const b = readFileSync(f);
    const name = f.slice(outDir.length + 1);
    if (ref.sha256.has(sha256(b))) {
      bad.push(`${name} is a dev photo (same SHA-256)`);
      continue;
    }
    const hit = frags.find((x) => b.includes(x.raw) || b.includes(x.b64));
    if (hit) {
      bad.push(
        `${name} contains a piece of a dev photo (${hit.file.split('/').pop()})`,
      );
      continue;
    }
    if (INLINE_JPEG.test(b.toString('latin1')))
      bad.push(`${name} contains an inlined JPEG`);
  }
  return bad;
}

/**
 * Production guard: the build fails when anything in dist is a dev photo by content (see `devPhotosIn`). Runs
 * after every `vite build`.
 */
export function noDevPhotosInDist(): Plugin {
  let outDir = '';
  return {
    name: 'no-dev-photos-in-dist',
    apply: 'build',
    configResolved(c) {
      outDir = join(c.root, c.build.outDir);
    },
    closeBundle() {
      if (!existsSync(outDir)) return;
      const bad = devPhotosIn(outDir);
      if (bad.length)
        throw new Error(
          `dev photos would be published: ${bad.slice(0, 5).join('; ')}`,
        );
    },
  };
}
