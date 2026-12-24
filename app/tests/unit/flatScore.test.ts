import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { flatClickWorlds } from '../../src/lib/calibration/tops/flatReadout';
import {
  FLAT_DIR,
  FLAT_FROZEN_FILES,
  FLAT_GUARDED_FILES,
  FLAT_MANIFEST_SCHEMA,
  FLAT_RUNNER_FILES,
  FLAT_SCORES,
  armModel,
  clicksFromFile,
  loadFlatPhoto,
  runFlatScore,
  verifyAmendment,
  verifyFlatSums,
  type FlatPredictionFile,
} from '../../src/lib/calibration/tops/flatScore';
import { sha256 } from '../../src/lib/calibration/tops/topsScore';

const ROOT = resolve(__dirname, '../../..');
let root: string;
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const sums = (files: string[]) =>
  files
    .map((f) => `${sha256(`${f} content`)}  ${relative(FLAT_DIR, f)}`)
    .join('\n') + '\n';
const amendment = (files: string[]) =>
  `# AMENDMENT1\n${files.map((f) => sha256(`${f} content`)).join('\n')}\n`;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'flatscore-'));
  for (const f of [...FLAT_GUARDED_FILES, ...FLAT_RUNNER_FILES])
    put(f, `${f} content`);
  put(`${FLAT_DIR}/SHA256SUMS`, sums(FLAT_FROZEN_FILES));
  put(`${FLAT_DIR}/READOUT-FREEZE.md`, amendment(FLAT_FROZEN_FILES));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const manifest = (extra = {}) => {
  put(
    'in/manifest.json',
    JSON.stringify({ schema: FLAT_MANIFEST_SCHEMA, captures: [], ...extra }),
  );
  return join(root, 'in/manifest.json');
};
const run =
  (extra = {}, scratchOut?: string) =>
  () =>
    runFlatScore({
      repoRoot: root,
      manifestFile: manifest(extra),
      scratchOut,
    });
const git = (...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd: root,
  });

describe('flat runner guards', () => {
  it('the committed SHA256SUMS holds, and lists the frozen files', () => {
    const dir = join(ROOT, FLAT_DIR);
    const listed = readFileSync(join(dir, 'SHA256SUMS'), 'utf8')
      .trim()
      .split('\n')
      .map((l) => {
        const [want, name] = l.split('  ');
        const bytes = readFileSync(resolve(dir, name));
        // without `git lfs pull` (CI) a LFS file is its pointer, which names the hash
        const pointer = /^oid sha256:([0-9a-f]{64})$/m.exec(
          bytes.subarray(0, 200).toString('utf8'),
        );
        expect([name, pointer ? pointer[1] : sha256(bytes)]).toEqual([
          name,
          want,
        ]);
        return relative(ROOT, resolve(dir, name));
      });
    expect(listed).toEqual(expect.arrayContaining(FLAT_FROZEN_FILES));
  });
  it('refuses a changed file or a missing entry', () => {
    put(FLAT_FROZEN_FILES[0], 'edited');
    expect(() => verifyFlatSums(root)).toThrow(/hashes to/);
    put(FLAT_FROZEN_FILES[0], `${FLAT_FROZEN_FILES[0]} content`);
    put(`${FLAT_DIR}/SHA256SUMS`, sums(FLAT_FROZEN_FILES.slice(1)));
    expect(() => verifyFlatSums(root)).toThrow(/does not list/);
  });
  it('a real run refuses a rehearsal manifest, uncommitted files and a second run', () => {
    expect(run({ rehearsal: true })).toThrow(/REHEARSAL/);
    git('init', '-q');
    expect(run()).toThrow(/not committed/);
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
    put(FLAT_RUNNER_FILES[0], 'changed');
    expect(run()).toThrow(/modified since/);
    put(FLAT_SCORES, '{}');
    expect(run()).toThrow(/done once/);
  });
  it('a real run refuses hashes the amendment does not name', () => {
    const commit = () => {
      git('add', '-A');
      git('commit', '-q', '-m', 'x');
    };
    git('init', '-q');
    put(`${FLAT_DIR}/READOUT-FREEZE.md`, 'no amendment');
    commit();
    expect(run()).toThrow(/no AMENDMENT1/);
    put(`${FLAT_DIR}/READOUT-FREEZE.md`, amendment(FLAT_FROZEN_FILES.slice(1)));
    commit();
    expect(run()).toThrow(/not the file AMENDMENT1 froze/);
  });
  it('the committed amendment names the committed hashes', () => {
    const dir = join(ROOT, FLAT_DIR);
    const hashes = Object.fromEntries(
      readFileSync(join(dir, 'SHA256SUMS'), 'utf8')
        .trim()
        .split('\n')
        .map((l) => {
          const [hash, name] = l.split('  ');
          return [relative(ROOT, resolve(dir, name)), hash];
        }),
    );
    expect(() => verifyAmendment(ROOT, hashes)).not.toThrow();
  });
  it('a scratch run takes a rehearsal only and never writes the real folder', () => {
    const out = join(tmpdir(), 'flatscore-out-x');
    expect(run({}, out)).toThrow(/rehearsal manifest only/);
    expect(run({ rehearsal: true }, join(root, FLAT_DIR))).toThrow(
      /scratch mode may not write/,
    );
  });
  it('a real run reads DNG photos only, a scratch run rehearsal photos only', () => {
    const c = { photo: 'a.jpg', clicks: 'a.clicks.json' };
    expect(() => loadFlatPhoto(root, c, true)).toThrow(/DNG photos only/);
    expect(() => loadFlatPhoto(root, c, false)).toThrow(/linf32/);
  });
  it('a click file is read only with the 8 corners in order and the outlines confirmed', () => {
    const points = flatClickWorlds().map((world, i) => ({
      world,
      raw: [i, i] as [number, number],
    }));
    const file = {
      format: '',
      appVersion: '',
      plate: '',
      slot: '',
      image: { sha256: '', width: 0, height: 0 },
      points,
      overlayConfirmed: true,
    };
    expect(clicksFromFile(file).clicks!.repeat[0]).toEqual({ x: 4, y: 4 });
    expect(
      clicksFromFile({ ...file, overlayConfirmed: false }).problem,
    ).toMatch(/not confirmed/);
    expect(
      clicksFromFile({ ...file, points: points.slice(1) }).problem,
    ).toMatch(/7 clicks/);
    expect(
      clicksFromFile({
        ...file,
        points: [points[1], points[0], ...points.slice(2)],
      }).problem,
    ).toMatch(/click 1/);
  });
  it('rebuilds each arm model from the frozen predictions, checked by its hash', () => {
    const p = JSON.parse(
      readFileSync(join(ROOT, FLAT_DIR, 'predictions.json'), 'utf8'),
    ) as FlatPredictionFile;
    for (const a of [p.arms.estimate, p.arms.card])
      expect(() => armModel(a)).not.toThrow();
    expect(() => armModel({ ...p.arms.card, model_sha256: 'x' })).toThrow(
      /not its model/,
    );
  });
});
