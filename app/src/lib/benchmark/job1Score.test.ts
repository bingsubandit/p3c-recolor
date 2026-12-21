// The job-1 scorer on synthetic inputs only: a hand-written freeze (tests/helpers/syntheticFreeze.ts), the plate built by
// finalPlate.ts, and synthetic photos (tests/helpers/platePhoto.ts) whose cells carry a known relative value plus known
// noise. The planted best arm has the smallest offset from that value. No real photo, calibration or colour value.
import { beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  decodePng,
  renderPlatePhotos,
} from '../../../tests/helpers/platePhoto';
import { writeSyntheticFreeze } from '../../../tests/helpers/syntheticFreeze';
import { rebuildCardPlan, type CardPlan } from '../calibration/card';
import { buildFinalPlate } from './finalPlate';
import { analyse, ARMS } from './job1Analysis';
import {
  analyseInputs,
  cardOfName,
  runJob1Score,
  scoreJob1,
  verifyFreeze,
  type PlateRecord,
} from './job1Score';
import { sha256Hex } from './registrationCache';

const ROOT = resolve(__dirname, '../../../..');
const K: [number, number, number] = [0.03, 0.03, 0.03];
const W: [number, number, number] = [0.8, 0.8, 0.8];
/** the planted truth: the reference-relative value of recipe r, and each arm's offset from it (lmmap is the best) */
const relTrue = (r: number): [number, number, number] => [
  0.12 + 0.7 * (((r * 37) % 100) / 100),
  0.12 + 0.7 * (((r * 53 + 11) % 100) / 100),
  0.12 + 0.7 * (((r * 71 + 23) % 100) / 100),
];
const OFFSET = {
  'cal-coord': 0.05,
  'cal-lmeb': 0.03,
  'cal-lmmap': 0.0,
} as Record<string, number>;
const linOf = (rel: number[]) =>
  rel.map((v, c) => K[c] + v * (W[c] - K[c])) as [number, number, number];

let freezeDir: string;
let plateDir: string;
let plate: PlateRecord;
let planTexts: Record<'A' | 'B', string>;
let plans: Record<'A' | 'B', CardPlan>;
let cellRecipe: Record<'A' | 'B', number[]>;
let photos: ReturnType<typeof renderPlatePhotos>;

beforeAll(async () => {
  const root = mkdtempSync(join(tmpdir(), 'job1score-'));
  freezeDir = join(root, 'freeze');
  const { recipesV2Text } = writeSyntheticFreeze(freezeDir, {
    // a small seed jitter so the seeds differ; coord is the worst arm, lmmap the planted best
    lin: (arm, si, zi, r) =>
      linOf(
        relTrue(r).map(
          (v, c) =>
            v + (OFFSET[arm] ?? 0.04) + 0.004 * (zi - 2) + 0.002 * si * (c - 1),
        ),
      ),
    refK: () => K,
    refW: () => W,
    references: ['estimate', 'bambu'],
    refLin: (arm, r) =>
      linOf(relTrue(r).map((v) => v + (arm === 'estimate' ? 0.07 : 0.1))),
  });
  const out = await buildFinalPlate({
    recipesV2Text,
    outDir: join(root, 'plate'),
    repoRoot: ROOT,
    check3mf: () => ({ ok: true, output: 'OK   x\n' }),
    slice: () => ({
      totalSeconds: 13608,
      mainSeconds: 10086,
      grams: [],
      gcodeFile: null,
    }),
  });
  plateDir = join(root, 'plate');
  plate = out.record;
  planTexts = {
    A: readFileSync(join(plateDir, 'plan_A.json'), 'utf8'),
    B: readFileSync(join(plateDir, 'plan_B.json'), 'utf8'),
  };
  plans = { A: rebuildCardPlan(planTexts.A), B: rebuildCardPlan(planTexts.B) };
  const v = verifyFreeze((f) => readFileSync(join(freezeDir, f), 'utf8'));
  const idx = (n: 'A' | 'B') =>
    plans[n].nubs.slice(0, 16).map((c) => {
      const key = `${c.recipe.slots.join('+')}@${c.recipe.ratios.map((x) => x.toFixed(4)).join('/')}`;
      const all = [
        ...v.recipesV2.unseen,
        ...v.recipesV2.repeats,
        ...v.recipesV2.slots,
      ];
      return all.findIndex(
        (x) =>
          `${x.c!.join('+')}@${x.r!.map((y) => y.toFixed(4)).join('/')}` ===
          key,
      );
    });
  cellRecipe = { A: idx('A'), B: idx('B') };
  photos = renderPlatePhotos(plans, {
    rel: (card, i) => relTrue(cellRecipe[card][i]),
    noiseSd: 0.004,
    photosPerCard: 2,
    seed: 20261221,
  });
}, 600_000);

const input = (over: Partial<Parameters<typeof scoreJob1>[0]> = {}) => ({
  freeze: verifyFreeze((f) => readFileSync(join(freezeDir, f), 'utf8')),
  plate,
  planTexts,
  photos,
  decode: decodePng,
  ...over,
});

describe('verifyFreeze', () => {
  const read =
    (dir: string) =>
    (f: string) =>
      readFileSync(join(dir, f), 'utf8');
  it('reads a consistent freeze', () => {
    const v = verifyFreeze(read(freezeDir));
    expect(v.manifest.calibrations).toHaveLength(60);
    expect(v.predictions.size).toBe(62);
  });
  it('refuses a changed prediction file, a changed manifest and a rehearsal manifest', () => {
    const tamper =
      (file: string, f: (t: string) => string) =>
      (name: string) => {
        const t = readFileSync(join(freezeDir, name), 'utf8');
        return name === file ? f(t) : t;
      };
    const first = verifyFreeze(read(freezeDir)).manifest.calibrations[7].file;
    expect(() =>
      verifyFreeze(tamper(first, (t) => t.replace('0.', '0.1'))),
    ).toThrow(/hash differs/);
    expect(() => verifyFreeze(tamper('manifest.json', (t) => `${t} `))).toThrow(
      /manifest.sha256/,
    );
    const reh = mkdtempSync(join(tmpdir(), 'job1score-reh-'));
    writeSyntheticFreeze(reh, {
      lin: (_a, _s, _z, r) => linOf(relTrue(r)),
      refK: () => K,
      refW: () => W,
      rehearsal: true,
    });
    expect(() => verifyFreeze(read(reh))).toThrow(/REHEARSAL/);
    expect(
      verifyFreeze(read(reh), { allowRehearsal: true }).manifest.rehearsal,
    ).toBe(true);
  });
});

describe('scoreJob1', () => {
  let score: ReturnType<typeof scoreJob1>;
  beforeAll(() => {
    score = scoreJob1(input());
  }, 600_000);

  it('produces errors[arm][recipe 0..27][set][seed] for the three arms, finite, and the slot recipes apart', () => {
    for (const a of ARMS) {
      expect(score.errors[a]).toHaveLength(28);
      expect(score.errors[a][5]).toHaveLength(4);
      expect(score.errors[a][5][0]).toHaveLength(5);
      expect(score.errors[a].flat(2).every(Number.isFinite)).toBe(true);
      expect(score.slotErrors[a]).toHaveLength(4);
    }
    expect(score.estimate).toHaveLength(28);
    expect(score.seeded24).toHaveLength(24);
    expect(score.sets).toEqual([
      'session1',
      'session2',
      'session3',
      'session4',
    ]);
    expect(new Set([...score.cellRecipe.A, ...score.cellRecipe.B]).size).toBe(
      32,
    );
  });

  it('ranks the arms by their planted offsets: lmmap < lmeb < coord, estimate worse than all three', () => {
    const E = (a: (typeof ARMS)[number]) =>
      score.errors[a].reduce(
        (s, r) => s + r.flat().reduce((x, y) => x + y, 0) / 20,
        0,
      ) / 28;
    expect(E('lmmap')).toBeLessThan(E('lmeb'));
    expect(E('lmeb')).toBeLessThan(E('coord'));
    const est = score.estimate.reduce((a, b) => a + b, 0) / 28;
    expect(est).toBeGreaterThan(E('coord'));
    expect(score.referenceErrors.bambu).toHaveLength(28);
  });

  it('feeds job1_analysis analyse and the planted arm is chosen', () => {
    const { primary, dark28Sensitivity } = analyseInputs(score);
    const out = analyse(primary as never);
    expect(out.selection.chosen).toBe('lmmap');
    expect(analyse(dark28Sensitivity as never).selection.chosen).toBe('lmmap');
    expect(primary.dark).toEqual(score.dark);
  });

  it('carries no colour value: only errors, hashes and indices', () => {
    const text = JSON.stringify(score);
    expect(text).not.toMatch(/"(rel|lin|hex)"/);
  });
});

describe('what the scorer refuses', () => {
  it('a plate built from another recipes-v2, or one whose stop rule did not pass', () => {
    expect(() =>
      scoreJob1(input({ plate: { ...plate, recipesV2Sha256: 'x' } })),
    ).toThrow(/another recipes-v2/);
    expect(() =>
      scoreJob1(
        input({
          plate: { ...plate, stopRule: { passed: false, reason: 'over' } },
        }),
      ),
    ).toThrow(/stop rule/);
    expect(() =>
      scoreJob1(
        input({
          plate: { ...plate, stopRule: { passed: null, reason: 'not sliced' } },
        }),
      ),
    ).toThrow(/stop rule/);
  });
  it('a plan that is not the one in the plate record', () => {
    expect(() =>
      scoreJob1(input({ planTexts: { ...planTexts, A: `${planTexts.A} ` } })),
    ).toThrow(/differs from the plate record/);
  });
  it('a card with no photo, and a photo that cannot be attributed to a card', () => {
    expect(() =>
      scoreJob1(input({ photos: photos.filter((p) => p.card === 'A') })),
    ).toThrow(/card B: no photo/);
    expect(() => cardOfName('IMG_1.dng')).toThrow(/cannot be attributed/);
    expect(cardOfName('b_3.dng')).toBe('B');
  });
});

describe('runJob1Score: once, committed, verified', () => {
  const photoDir = () => {
    const d = mkdtempSync(join(tmpdir(), 'job1score-photos-'));
    for (const p of photos) writeFileSync(join(d, p.name), p.bytes);
    return d;
  };
  it('refuses a real run outside a repository checkout, and a rehearsal run is written once', () => {
    const base = {
      freezeDir,
      plateDir,
      photoDir: photoDir(),
      decode: decodePng,
      extensions: ['.png'],
    };
    expect(() => runJob1Score({ ...base, repoRoot: null })).toThrow(
      /needs repoRoot/,
    );
    expect(() => runJob1Score({ ...base, repoRoot: ROOT })).toThrow(
      /outside the repository|REHEARSAL|not committed/,
    );
    // the synthetic freeze is not a rehearsal manifest here: the scoring runs and writes into <freeze>/../score
    const r = runJob1Score({ ...base, repoRoot: null, allowRehearsal: true });
    const res = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    expect(res.schema).toBe('job1-score-v1');
    expect(res.freezeManifestSha256).toBe(
      sha256Hex(readFileSync(join(freezeDir, 'manifest.json'), 'utf8')),
    );
    expect(sha256Hex(readFileSync(r.resultFile, 'utf8'))).toBe(r.resultSha256);
    // a second run, even with other photos or another folder name for the photos, refuses
    expect(() =>
      runJob1Score({
        ...base,
        photoDir: photoDir(),
        repoRoot: null,
        allowRehearsal: true,
      }),
    ).toThrow(/done once/);
    mkdirSync(join(freezeDir, '..', 'unused'), { recursive: true });
  }, 600_000);
});
