import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  FROZEN_FILES,
  GUARDED_FILES,
  RUNNER_FILES,
  TOPS_DIR,
  TOPS_MANIFEST_SCHEMA,
  TOPS_SCORES,
  decodeLinF32,
  encodeLinF32,
  facesFromClicks,
  gitCommittedAndClean,
  loadCapture,
  runTopsScore,
  sha256,
  verifySums,
} from '../../src/lib/calibration/tops/topsScore';
import {
  TOPS_GEOMETRY as geom,
  TOPS_PLATE_NAME,
  resectionSteps,
  topsSteps,
  topsViewCamera,
} from '../../src/lib/devTops';
import { RESECTION_SCHEME } from '../../src/lib/calibration/tops/topsResection';
import { projectCam } from '../../src/lib/calibration/tops/topsSynth';

let root: string;
const put = (rel: string, text: string) => {
  mkdirSync(dirname(join(root, rel)), { recursive: true });
  writeFileSync(join(root, rel), text);
};
const sums = (files: string[]) =>
  files
    .map((f) => `${sha256(f + ' content')}  ${relative(TOPS_DIR, f)}`)
    .join('\n') + '\n';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'topsscore-'));
  for (const f of [...GUARDED_FILES, ...RUNNER_FILES]) put(f, `${f} content`);
  put(`${TOPS_DIR}/SHA256SUMS`, sums(FROZEN_FILES));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));
const manifest = (extra = {}) => {
  put(
    'in/manifest.json',
    JSON.stringify({ schema: TOPS_MANIFEST_SCHEMA, captures: [], ...extra }),
  );
  return join(root, 'in/manifest.json');
};
const git = (...a: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], {
    cwd: root,
  });

describe('tops runner guards', () => {
  it('verifies every hash in SHA256SUMS, and refuses a changed file or a missing entry', () => {
    expect(Object.keys(verifySums(root))).toHaveLength(FROZEN_FILES.length);
    put(FROZEN_FILES[0], 'edited');
    expect(() => verifySums(root)).toThrow(/hashes to/);
    put(FROZEN_FILES[0], `${FROZEN_FILES[0]} content`);
    put(`${TOPS_DIR}/SHA256SUMS`, sums(FROZEN_FILES.slice(1)));
    expect(() => verifySums(root)).toThrow(/does not list/);
  });
  it('requires the frozen files and the runner to be committed and unmodified', () => {
    const files = [...GUARDED_FILES, ...RUNNER_FILES];
    git('init', '-q');
    expect(() => gitCommittedAndClean(root, files)).toThrow(/not committed/);
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
    expect(() => gitCommittedAndClean(root, files)).not.toThrow();
    put(RUNNER_FILES[0], 'changed');
    expect(() => gitCommittedAndClean(root, files)).toThrow(/modified since/);
  });
  it('refuses a rehearsal manifest in a real run, and a real manifest in a scratch run', () => {
    expect(() =>
      runTopsScore({
        repoRoot: root,
        manifestFile: manifest({ rehearsal: true }),
      }),
    ).toThrow(/REHEARSAL/);
    expect(() =>
      runTopsScore({
        repoRoot: root,
        manifestFile: manifest(),
        scratchOut: join(tmpdir(), 'topsscore-out-x'),
      }),
    ).toThrow(/rehearsal manifest only/);
  });
  it('refuses a second run: the result exists', () => {
    put(TOPS_SCORES, '{}');
    expect(() =>
      runTopsScore({ repoRoot: root, manifestFile: manifest() }),
    ).toThrow(/done once/);
  });
  it('an incomplete run holds no decision; after the reshoots are stopped it names what is not scored', () => {
    const files = FROZEN_FILES.filter((f) => !f.endsWith('predictions.json'));
    const preds = JSON.stringify({ units: [] });
    put(`${TOPS_DIR}/predictions.json`, preds);
    put(
      `${TOPS_DIR}/SHA256SUMS`,
      `${sums(files)}${sha256(preds)}  predictions.json\n`,
    );
    const run = (name: string, reshootsStopped: boolean) => {
      const scratchOut = mkdtempSync(join(tmpdir(), name));
      const r = runTopsScore({
        repoRoot: root,
        manifestFile: manifest({ rehearsal: true }),
        scratchOut,
        reshootsStopped,
      });
      const j = JSON.parse(readFileSync(r.resultFile, 'utf8'));
      rmSync(scratchOut, { recursive: true, force: true });
      return j;
    };
    const open = run('topsscore-open-', false);
    expect(Object.keys(open.scores)).toEqual(['complete', 'missing']);
    expect(open.scores.missing).toHaveLength(24);
    expect(open).not.toHaveProperty('reshootsStopped');
    const stopped = run('topsscore-stopped-', true);
    expect(stopped.reshootsStopped).toBe(true);
    expect(Object.keys(stopped.scores.notScored)).toEqual(['d1', 'd2', 'd3']);
    expect(stopped.scores).not.toHaveProperty('d1');
    expect(stopped.scores).not.toHaveProperty('d2');
    expect(stopped.scores).not.toHaveProperty('d3');
  });
  it('a scratch run may not write the real folder', () => {
    expect(() =>
      runTopsScore({
        repoRoot: root,
        manifestFile: manifest({ rehearsal: true }),
        scratchOut: join(root, TOPS_DIR),
      }),
    ).toThrow(/scratch mode may not write/);
  });
  it('a real run refuses a photo that is not a DNG, and a click file of the rehearsal', () => {
    put('in/a.png', 'x');
    put('in/c.json', '{}');
    // the guards before it pass: commit the frozen files
    git('init', '-q');
    git('add', '-A');
    git('commit', '-q', '-m', 'x');
    expect(() =>
      runTopsScore({
        repoRoot: root,
        manifestFile: manifest({
          captures: [
            { photo: 'a.png', clicks: 'c.json', view: 'overhead', capture: 1 },
          ],
        }),
      }),
    ).toThrow(/DNG photos only/);
  });
});

describe('tops runner input', () => {
  it('reads a click file by the step order: the first round is the first click, the second the repeat', () => {
    const steps = topsSteps(geom, 2, 'frontal');
    const points = steps.map((s, i) => ({
      world: s.world as [number, number, number],
      raw: [i, 2 * i] as [number, number],
    }));
    const r = facesFromClicks(geom, 'P2_frontal', points);
    expect(r.problems).toEqual([]);
    const f = r.clicks['P2U1/wall'];
    const i0 = steps.findIndex((s) => s.element === 'P2U1' && s.pass === 1);
    expect(f.first[0]).toEqual({ x: i0, y: 2 * i0 });
    expect(f.repeat[3]).toEqual({ x: i0 + 7 * 4 + 3, y: 2 * (i0 + 7 * 4 + 3) });
  });
  it('a file with a missing click, or clicks out of order, reads no face (reshoot, nothing guessed)', () => {
    const steps = topsSteps(geom, 2, 'frontal');
    const pts = steps.map((s) => ({
      world: s.world as [number, number, number],
      raw: [0, 0] as [number, number],
    }));
    expect(
      Object.keys(facesFromClicks(geom, 'P2_frontal', pts.slice(1)).clicks),
    ).toHaveLength(0);
    const swapped = [...pts];
    [swapped[0], swapped[5]] = [swapped[5], swapped[0]];
    const r = facesFromClicks(geom, 'P2_frontal', swapped);
    expect(Object.keys(r.clicks)).toHaveLength(0);
    expect(r.problems[0]).toMatch(/not the corner the step order expects/);
  });
  it('the rehearsal photo format round-trips', () => {
    const w = 3,
      h = 2;
    const f32 = new Float32Array(w * h * 4);
    for (let i = 0; i < f32.length; i++)
      f32[i] = i % 4 === 3 ? 1 : (i % 7) / 10;
    const img = decodeLinF32(
      encodeLinF32({
        width: w,
        height: h,
        data: new Uint8ClampedArray(w * h * 4),
        linear: true,
        dataF32: f32,
      }),
    );
    expect([img.width, img.height]).toEqual([w, h]);
    expect(Array.from(img.dataF32!).map((v) => +v.toFixed(5))).toEqual(
      Array.from(f32).map((v) => +v.toFixed(5)),
    );
    expect(() => decodeLinF32(new Uint8Array(32))).toThrow(/rehearsal photo/);
  });
});

/** The clicks file of an 8-corner marking with exact clicks on the camera of the slot. */
function eightFile(sha: string, w: number, h: number, extra: object = {}) {
  const cam = topsViewCamera(geom, 2, 'frontal', w, h);
  return {
    format: 'p3c-v3-clicks',
    appVersion: 'rehearsal',
    plate: TOPS_PLATE_NAME,
    scheme: RESECTION_SCHEME,
    slot: 'P2_frontal',
    overlayConfirmed: true,
    image: { name: 'a.linf32', sha256: sha, width: w, height: h },
    points: resectionSteps(geom, 2, 'frontal').map((s) => {
      const p = projectCam(cam, s.world);
      return { world: s.world, raw: [p.x, p.y] };
    }),
    ...extra,
  };
}

describe('tops runner input, 8 corners (AMENDMENT4)', () => {
  const W = 1000,
    H = 750;
  const img = {
    width: W,
    height: H,
    data: new Uint8ClampedArray(W * H * 4),
    linear: true as const,
    dataF32: new Float32Array(W * H * 4).fill(0.2),
  };
  const write = (files: Record<string, (sha: string) => object>) => {
    const bytes = encodeLinF32(img);
    mkdirSync(join(root, 'in'), { recursive: true });
    writeFileSync(join(root, 'in/a.linf32'), bytes);
    for (const [name, f] of Object.entries(files))
      put(`in/${name}`, JSON.stringify(f(sha256(bytes))));
  };
  const load = (clicks: string | string[]) =>
    loadCapture(
      geom,
      join(root, 'in'),
      { photo: 'a.linf32', clicks, view: 'frontal', capture: 1 },
      false,
    );
  it('fits the camera from a confirmed file', () => {
    write({ 'e.json': (s) => eightFile(s, W, H) });
    const l = load('e.json');
    expect(l.problems).toEqual([]);
    expect(l.capture.clicks).toEqual({});
    expect(l.capture.resection).toHaveLength(1);
    expect(l.capture.resection![0].s).toBeLessThan(1e-3);
  });
  it('reads no face of an unconfirmed file, a wrong order or a file that fails the geometry check', () => {
    const bent = (sha: string) => {
      const f = eightFile(sha, W, H);
      f.points[2].raw = [f.points[2].raw[0] + 80, f.points[2].raw[1]];
      return f;
    };
    const short = (sha: string) => {
      const f = eightFile(sha, W, H);
      return { ...f, points: f.points.slice(1) };
    };
    write({
      'u.json': (s) => eightFile(s, W, H, { overlayConfirmed: false }),
      'b.json': bent,
      's.json': short,
    });
    for (const [file, why] of [
      ['u.json', /not confirmed/],
      ['b.json', /geometry check fails/],
      ['s.json', /7 clicks, 8 expected/],
    ] as const) {
      const l = load(file);
      expect(l.problems[0]).toMatch(why);
      expect(l.capture.resection).toBeUndefined();
      expect(l.capture.clicks).toEqual({});
    }
  });
  it('refuses both kinds of clicks for one photo', () => {
    const full = (sha: string) => ({
      ...eightFile(sha, W, H),
      scheme: 'v1',
      points: topsSteps(geom, 2, 'frontal').map((s) => ({
        world: s.world,
        raw: [1, 1],
      })),
    });
    write({ 'e.json': (s) => eightFile(s, W, H), 'f.json': full });
    expect(() => load(['e.json', 'f.json'])).toThrow(/never both/);
    expect(() => load(['f.json', 'e.json'])).toThrow(/never both/);
  });
});
