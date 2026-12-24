// Stage 3C job 1: intake of a local folder (Node only). `manifest.json` (s3c-intake-manifest-v1) names each photo file and
// holds its clicks; the photos stay where they are (only sha256 values and derived readings are written). The decode is the
// frozen DNG route of the card intake. Writes `measurements.json`, the file `tools/release_status.py` reads.
//
// Two guards (tests in `tests/s3c/s3cIntakeFolder.test.ts`):
//   - a REHEARSAL manifest (synthetic) is refused when it would write the real path, and may not write anywhere under the
//     repository's `project/` or `data/` at all (it needs an explicit scratch OUT);
//   - a real run that is not complete (a window to reshoot, a missing frame) writes `measurements.INCOMPLETE.json` beside
//     the real path, never the real path itself: a reshoot instead of a substitution.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { decodeDngPhoto, type Decoder } from '../../src/lib/benchmark/intake';
import { sha256Hex } from '../../src/lib/benchmark/registrationCache';
import {
  REAL_MEASUREMENTS_PATH,
  assertWritable,
  layoutFromAssignment,
  runIntake,
  type Manifest,
  type Measurements,
} from '../../src/lib/calibration/s3c/s3cIntake';

export const ASSIGNMENT_PATH = 'project/test-prints/s3c-job1/assignment.json';
export const INCOMPLETE_NAME = 'measurements.INCOMPLETE.json';

export interface FolderOptions {
  /** folder with manifest.json and the photo files */
  dir: string;
  /** repository root (the real path and the layout are resolved against it) */
  root: string;
  /** output file; required for a rehearsal, default the real path for a real run */
  out?: string;
  decode?: Decoder;
  /** commit that holds the frozen predictions of the reserved coupons (unlocks their extraction) */
  reservedUnlock?: string;
}

export interface FolderResult {
  measurements: Measurements;
  /** where the file went */
  outPath: string;
  /** the real path was written */
  wroteReal: boolean;
}

const inside = (root: string, p: string) => {
  const r = relative(root, p);
  return r !== '' && !r.startsWith('..') && !r.startsWith('/');
};

export function runIntakeFolder(o: FolderOptions): FolderResult {
  const root = resolve(o.root);
  const real = resolve(root, REAL_MEASUREMENTS_PATH);
  const manifest = JSON.parse(
    readFileSync(join(o.dir, 'manifest.json'), 'utf8'),
  ) as Manifest;
  let out: string;
  if (manifest.rehearsal) {
    if (!o.out)
      throw new Error(
        'refused: a rehearsal manifest needs an explicit scratch OUT',
      );
    out = resolve(o.out);
    if (out === real) assertWritable({ rehearsal: true, complete: true }, true);
    if (inside(join(root, 'project'), out) || inside(join(root, 'data'), out))
      throw new Error(
        'refused: a rehearsal manifest never writes under project/ or data/',
      );
  } else out = o.out ? resolve(o.out) : real;
  if (o.reservedUnlock) {
    if (!/^[0-9a-f]{7,40}$/.test(o.reservedUnlock))
      throw new Error('reservedUnlock must be a commit hash');
    if (!manifest.rehearsal)
      execFileSync('git', ['cat-file', '-e', `${o.reservedUnlock}^{commit}`], {
        cwd: root,
      });
  }
  const decode = o.decode ?? decodeDngPhoto;
  const shas: Record<string, string> = {};
  const images = new Map<string, ReturnType<Decoder>['image']>();
  for (const p of manifest.photos) {
    const bytes = readFileSync(join(o.dir, p.file));
    shas[p.id] = sha256Hex(bytes);
    images.set(p.id, decode(bytes).image);
  }
  const layout = layoutFromAssignment(
    JSON.parse(readFileSync(resolve(root, ASSIGNMENT_PATH), 'utf8')),
  );
  const m = runIntake(manifest, (p) => images.get(p.id)!, layout, {
    photoSha256: shas,
    reservedUnlock: o.reservedUnlock,
  });
  let target = out;
  if (!m.rehearsal && out === real && !m.complete)
    target = join(dirname(real), INCOMPLETE_NAME);
  assertWritable(m, target === real);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, JSON.stringify(m, null, 1) + '\n');
  return { measurements: m, outPath: target, wroteReal: target === real };
}
