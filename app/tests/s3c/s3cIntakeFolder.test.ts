import { describe, expect, it } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  existsSync,
  cpSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  INCOMPLETE_NAME,
  ASSIGNMENT_PATH,
  runIntakeFolder,
} from '../../sims/lib/s3cIntakeFolder';
import type { Manifest } from '../../src/lib/calibration/s3c/s3cIntake';
import type { ImageLike } from '../../src/lib/calibration/measure';

const ROOT = resolve(__dirname, '../../..');
const blank: ImageLike = {
  width: 8,
  height: 8,
  data: new Uint8ClampedArray(8 * 8 * 4),
  linear: true,
  dataF32: new Float32Array(8 * 8 * 4),
};
const decode = () => ({ image: blank, warnings: [] });

/** a scratch "repository root" holding only the layout file, so a real run can write its real path without touching ours */
function fakeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 's3c-root-'));
  mkdirSync(join(root, 'project/test-prints/s3c-job1'), { recursive: true });
  cpSync(join(ROOT, ASSIGNMENT_PATH), join(root, ASSIGNMENT_PATH));
  return root;
}
function folder(rehearsal: boolean): string {
  const dir = mkdtempSync(join(tmpdir(), 's3c-photos-'));
  const m: Manifest = {
    schema: 's3c-intake-manifest-v1',
    rehearsal,
    photos: [],
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(m));
  return dir;
}

describe('s3c intake folder guards', () => {
  it('refuses a rehearsal manifest without a scratch OUT, on the real path, and under project/ or data/', () => {
    const root = fakeRoot();
    const dir = folder(true);
    expect(() => runIntakeFolder({ dir, root, decode })).toThrow(/scratch OUT/);
    expect(() =>
      runIntakeFolder({
        dir,
        root,
        decode,
        out: join(root, 'project/test-prints/s3c-job1/measurements.json'),
      }),
    ).toThrow(/rehearsal/);
    expect(() =>
      runIntakeFolder({
        dir,
        root,
        decode,
        out: join(root, 'project/x/y.json'),
      }),
    ).toThrow(/under project/);
    expect(
      existsSync(join(root, 'project/test-prints/s3c-job1/measurements.json')),
    ).toBe(false);
  });

  it('a rehearsal writes to scratch, marked rehearsal', () => {
    const root = fakeRoot();
    const out = join(mkdtempSync(join(tmpdir(), 's3c-out-')), 'm.json');
    const r = runIntakeFolder({ dir: folder(true), root, decode, out });
    expect(r.wroteReal).toBe(false);
    expect(JSON.parse(readFileSync(out, 'utf8')).rehearsal).toBe(true);
  });

  it('an incomplete real run writes the INCOMPLETE file, never the real path', () => {
    const root = fakeRoot();
    const r = runIntakeFolder({ dir: folder(false), root, decode });
    expect(r.wroteReal).toBe(false);
    expect(r.outPath.endsWith(INCOMPLETE_NAME)).toBe(true);
    expect(
      existsSync(join(root, 'project/test-prints/s3c-job1/measurements.json')),
    ).toBe(false);
    expect(r.measurements.complete).toBe(false);
  });

  it('a reserved unlock must be a commit hash', () => {
    expect(() =>
      runIntakeFolder({
        dir: folder(true),
        root: fakeRoot(),
        decode,
        out: join(tmpdir(), 'x.json'),
        reservedUnlock: 'not a hash',
      }),
    ).toThrow(/commit hash/);
  });
});
