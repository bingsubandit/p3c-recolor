// The job-1 scorer on synthetic inputs only: a hand-written freeze (tests/helpers/syntheticFreeze.ts), the plate built by
// finalPlate.ts, and synthetic photos (tests/helpers/platePhoto.ts) whose cells carry a known relative value plus known
// noise. The planted best arm has the smallest offset from that value. No real photo, calibration or colour value.
import { beforeAll, describe, expect, it } from 'vitest';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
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
  checkJob1Photos,
  statusText,
  parseCardSheet,
  runJob1Score,
  scoreJob1,
  verifyFreeze,
  type PlateRecord,
} from './job1Score';
import { READER_PINS, verifyReaderPins } from './job1ReaderPins';
import { sha256Hex } from './registrationCache';
import { measureCard as measureCardV1 } from './cardMeasureV1';
import { TARGETS_V3_SHA256, TARGETS_V4_SHA256 } from './job1CaptureSets';
import { measureCard as measureCardV2 } from './cardMeasureV2';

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
    photosPerCard: 3,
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
    const r = runJob1Score({
      ...base,
      repoRoot: null,
      allowRehearsal: true,
      sensitivityFreezeDir: freezeDir,
      sensitivityV2FreezeDir: freezeDir,
    });
    const res = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    expect(res.schema).toBe('job1-score-v1');
    expect(res.freezeManifestSha256).toBe(
      sha256Hex(readFileSync(join(freezeDir, 'manifest.json'), 'utf8')),
    );
    expect(sha256Hex(readFileSync(r.resultFile, 'utf8'))).toBe(r.resultSha256);
    // Amendment 5: the white-only check of every photo, and the sensitivity with card-rel-v1 beside the result
    expect(res.whiteCheck).toHaveLength(photos.length);
    for (const c of res.whiteCheck) {
      expect(c.n).toBe(8);
      // an evenly lit synthetic card: both lines predict a left-out strip within 2 %
      expect(c.newLine.rms).toBeLessThan(0.02);
      expect(c.oldLine.rms).toBeLessThan(0.02);
    }
    const old = JSON.parse(
      readFileSync(
        join(r.resultFile, '..', 'job1_score_oldreader.json'),
        'utf8',
      ),
    );
    expect(old.estimate).toHaveLength(28);
    // Amendment 7: the report on the black reference, and the sensitivity with card-rel-v2
    expect(res.blackCheck.strips).toHaveLength(photos.length);
    for (const c of res.blackCheck.strips) expect(c.n).toBe(6);
    for (const r of Object.values(res.blackCheck.repeats))
      expect(Object.keys(r as object).sort()).toEqual(['ends', 'others']);
    const v2 = JSON.parse(
      readFileSync(
        join(r.resultFile, '..', 'job1_score_v2reader.json'),
        'utf8',
      ),
    );
    expect(v2.estimate).toHaveLength(28);
    expect(v2.blackCheck).toBeNull();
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

describe('the status check before scoring (Amendment 6)', () => {
  const folder = (files: [string, Uint8Array][]) => {
    const root = mkdtempSync(join(tmpdir(), 'job1score-status-'));
    cpSync(freezeDir, join(root, 'freeze'), { recursive: true });
    const d = join(root, 'photos');
    mkdirSync(d);
    for (const [n, b] of files) writeFileSync(join(d, n), b);
    return {
      freezeDir: join(root, 'freeze'),
      plateDir,
      photoDir: d,
      decode: decodePng,
      extensions: ['.png'],
      repoRoot: null,
      allowRehearsal: true,
    };
  };
  const all = (): [string, Uint8Array][] =>
    photos.map((p) => [p.name, p.bytes]);
  /** an image in which no card is found */
  const blank = () => {
    const png = new PNG({ width: 200, height: 200 });
    png.data.fill(200);
    return new Uint8Array(PNG.sync.write(png));
  };
  const scored = (dir: string) =>
    existsSync(join(dir, '..', 'score', 'job1_score.json'));

  it('says ready for 3 accepted photos per card, leaves grey photos out and writes nothing', () => {
    const o = folder([...all(), ['grey_A.png', blank()]]);
    const s = checkJob1Photos(o);
    expect(s.ready).toBe(true);
    expect(s.cards.A.photos.map((p) => p.name)).toEqual([
      'A_1.png',
      'A_2.png',
      'A_3.png',
    ]);
    expect(statusText(s).split('\n').pop()).toBe('ready');
    // Amendment 8: the five black strips of every photo, as % of its white, and no number about a patch
    for (const card of [s.cards.A, s.cards.B])
      for (const p of card.photos) {
        expect(p.blackStrips).toHaveLength(5);
        for (const v of p.blackStrips!) expect(v).toBeLessThan(40);
      }
    expect(statusText(s)).toMatch(/black strips, % of white: \d/);
    expect(scored(o.photoDir)).toBe(false);
  }, 600_000);

  it('more than 3 accepted photos of a card are all used (Amendment 9)', () => {
    const again = photos.find((p) => p.name === 'A_1.png')!.bytes;
    const png = PNG.sync.read(Buffer.from(again));
    png.data[0] ^= 1; // another file, the same picture
    const o = folder([
      ...all(),
      ['A_4.png', new Uint8Array(PNG.sync.write(png))],
    ]);
    const s = checkJob1Photos(o);
    expect(s.cards.A.accepted).toBe(4);
    expect(s.ready).toBe(true);
    expect(statusText(s)).not.toMatch(/move accepted/);
  }, 600_000);

  it('one refused photo: take again, and the scorer refuses to score the other two; the retake makes it ready', () => {
    const files = all().filter(([n]) => n !== 'A_2.png');
    const o = folder([...files, ['A_2.png', blank()]]);
    const s = checkJob1Photos(o);
    expect(s.ready).toBe(false);
    expect(s.cards.A.accepted).toBe(2);
    expect(statusText(s)).toMatch(/A_2\.png: refused \(.+\)/);
    expect(statusText(s).split('\n').pop()).toBe('take again');
    expect(() => runJob1Score(o)).toThrow(/not scored[\s\S]*take again/);
    expect(scored(o.photoDir)).toBe(false);
    writeFileSync(
      join(o.photoDir, 'A_4.png'),
      photos.find((p) => p.name === 'A_2.png')!.bytes,
    );
    expect(checkJob1Photos(o).ready).toBe(true);
  }, 600_000);

  it('stops on a duplicate, an unregistered grey name and any other unknown file', () => {
    const a1 = photos[0].bytes;
    expect(() => checkJob1Photos(folder([...all(), ['A_4.png', a1]]))).toThrow(
      /A_4\.png is the same photo as A_1\.png/,
    );
    for (const name of ['A_grey.png', 'A-1.png', 'notes.txt', 'IMG_1.png'])
      expect(() => runJob1Score(folder([...all(), [name, blank()]]))).toThrow(
        `unknown file ${name}`,
      );
  });

  it('names the cells that no photo reads, without a number from a reading', () => {
    const s = checkJob1Photos(
      folder(all().filter(([n]) => n.startsWith('A_'))),
    );
    expect(s.ready).toBe(false);
    expect(s.cards.B.unread).toHaveLength(16);
    expect(statusText(s)).toMatch(/no photo reads cell1, /);
  }, 600_000);
});

describe('the registered reader is pinned (Amendment 5)', () => {
  it('the files of the reading are the pinned ones', () => {
    expect(() => verifyReaderPins(ROOT)).not.toThrow();
    expect(Object.keys(READER_PINS)).toContain(
      'app/src/lib/calibration/cardMeasure.ts',
    );
  });
  it('a changed file fails loudly, by name', () => {
    const guards = 'app/src/lib/calibration/guards.ts';
    expect(() =>
      verifyReaderPins(ROOT, READER_PINS, (f) => {
        const t = readFileSync(resolve(ROOT, f), 'utf8');
        return f === guards ? `${t} ` : t;
      }),
    ).toThrow(/registered job-1 reader changed.*guards\.ts/);
  });
});

describe("the card sheet (the phone's own photo names)", () => {
  it('maps file names to A or B in the S7 sheet format and refuses malformed lines', () => {
    const m = parseCardSheet(
      'file,card\nIMG_0012.dng,A\n# a comment\n\nIMG_0013.DNG, b\n',
    );
    expect([...m]).toEqual([
      ['IMG_0012.dng', 'A'],
      ['IMG_0013.DNG', 'B'],
    ]);
    expect(() => parseCardSheet('IMG_1.dng,C')).toThrow(/line 1/);
    expect(() => parseCardSheet('IMG_1.dng,A\nIMG_1.dng,B')).toThrow(
      /listed twice/,
    );
  });
  it('runJob1Score reads phone names through sheet.csv, and names a listed file that is missing', () => {
    const root = mkdtempSync(join(tmpdir(), 'job1score-sheet-'));
    cpSync(freezeDir, join(root, 'freeze'), { recursive: true });
    const d = join(root, 'photos');
    mkdirSync(d);
    const rows = ['file,card'];
    photos.forEach((p, i) => {
      const phone = `IMG_${String(i + 1).padStart(4, '0')}.png`;
      writeFileSync(join(d, phone), p.bytes);
      rows.push(`${phone},${p.card}`);
    });
    writeFileSync(join(d, 'sheet.csv'), rows.join('\n'));
    const base = {
      freezeDir: join(root, 'freeze'),
      plateDir,
      photoDir: d,
      decode: decodePng,
      extensions: ['.png'],
      repoRoot: null,
      allowRehearsal: true,
    };
    writeFileSync(join(d, 'sheet.csv'), `${rows.join('\n')}\nIMG_9999.png,A`);
    expect(() => runJob1Score(base)).toThrow(/not in the folder: IMG_9999/);
    writeFileSync(join(d, 'sheet.csv'), rows.join('\n'));
    const r = runJob1Score(base);
    const res = JSON.parse(readFileSync(r.resultFile, 'utf8'));
    expect(res.cards.A.photos.map((x: { name: string }) => x.name)).toEqual(
      photos
        .map((p, i) => ({ p, n: `IMG_${String(i + 1).padStart(4, '0')}.png` }))
        .filter((x) => x.p.card === 'A')
        .map((x) => x.n),
    );
  }, 600_000);
});

describe('a blank optimizer slot (the list ran out for one target)', () => {
  it('prints a base-slot blank, scores 31 cells, and reports the slot errors by target with the blank marked', async () => {
    const root = mkdtempSync(join(tmpdir(), 'job1score-blank-'));
    const fdir = join(root, 'freeze');
    const { recipesV2Text } = writeSyntheticFreeze(fdir, {
      lin: (_a, _s, _z, r) => linOf(relTrue(r).map((v) => v + 0.03)),
      refK: () => K,
      refW: () => W,
      references: ['estimate'],
      blankSlot: 1,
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
    const texts = {
      A: readFileSync(join(root, 'plate', 'plan_A.json'), 'utf8'),
      B: readFileSync(join(root, 'plate', 'plan_B.json'), 'utf8'),
    };
    const pl = { A: rebuildCardPlan(texts.A), B: rebuildCardPlan(texts.B) };
    expect(pl.A.cells + pl.B.cells).toBe(31);
    const v = verifyFreeze((f) => readFileSync(join(fdir, f), 'utf8'));
    const all = [
      ...v.recipesV2.unseen,
      ...v.recipesV2.repeats,
      ...v.recipesV2.slots.filter((s) => s.c),
    ];
    const idx = (n: 'A' | 'B') =>
      pl[n].nubs
        .slice(0, pl[n].cells)
        .map((c) =>
          all.findIndex(
            (x) =>
              `${x.c!.join('+')}@${x.r!.map((y) => y.toFixed(4)).join('/')}` ===
              `${c.recipe.slots.join('+')}@${c.recipe.ratios.map((y) => y.toFixed(4)).join('/')}`,
          ),
        );
    const ci = { A: idx('A'), B: idx('B') };
    const ph = renderPlatePhotos(pl, {
      rel: (card, i) => relTrue(ci[card][i]),
      noiseSd: 0.004,
      photosPerCard: 2,
      seed: 20261221,
    });
    const s = scoreJob1({
      freeze: v,
      plate: out.record,
      planTexts: texts,
      photos: ph,
      decode: decodePng,
    });
    expect(
      [...s.cellRecipe.A, ...s.cellRecipe.B].sort((a, b) => a - b),
    ).toEqual(Array.from({ length: 31 }, (_, i) => i));
    expect(s.slotTargets.map((t) => t.blank)).toEqual([
      false,
      true,
      false,
      false,
    ]);
    expect(s.slotTargets[1].label).toMatch(/blank, not measured/);
    for (const a of ARMS) {
      expect(s.slotErrors[a]).toHaveLength(4);
      expect(s.slotErrors[a][1]).toBeNull();
      expect(s.slotErrors[a].filter(Boolean)).toHaveLength(3);
      expect(
        s.slotErrors[a]
          .flat(3)
          .filter((x) => x !== null)
          .every(Number.isFinite),
      ).toBe(true);
      expect(s.errors[a]).toHaveLength(28);
    }
    expect(s.estimateSlots[1]).toBeNull();
    expect(s.estimateSlots.filter((x) => x !== null)).toHaveLength(3);
    // the blank is in no dark slot recipe and no E: only the 28 are in errors
    expect(s.darkSlotRecipes.every((i) => i >= 28 && i < 31)).toBe(true);
  }, 600_000);
});

describe('the card other face (Amendment 4)', () => {
  /** the photo with the pixels of every row in reverse order: what the back of an 8-column card looks like */
  const mirror = (bytes: Uint8Array) => {
    const png = PNG.sync.read(Buffer.from(bytes));
    const out = new PNG({ width: png.width, height: png.height });
    for (let y = 0; y < png.height; y++)
      for (let x = 0; x < png.width; x++)
        png.data.copy(
          out.data,
          (y * png.width + x) * 4,
          (y * png.width + png.width - 1 - x) * 4,
          (y * png.width + png.width - x) * 4,
        );
    return new Uint8Array(PNG.sync.write(out));
  };
  /** the freeze with an estimate that expects the same colour everywhere: the side check cannot tell */
  const flatEstimate = () => {
    const freeze = input().freeze;
    const file = freeze.manifest.references.find((r) => r.arm === 'estimate')!
      .file;
    const p = freeze.predictions.get(file)!;
    freeze.predictions.set(file, { ...p, lin: p.lin.map(() => p.lin[0]) });
    return freeze;
  };

  it('refuses a photo of the back', () => {
    const back = {
      ...photos[0],
      name: 'A_back.dng',
      bytes: mirror(photos[0].bytes),
    };
    const s = scoreJob1(input({ photos: [...photos, back] }));
    const read = s.cards.A.photos.find((p) => p.name === 'A_back.dng')!;
    expect(read.status).toBe('refused');
    expect(read.reasons[0]).toMatch(/back of the card/);
  }, 600_000);

  it('cannot tell: the photo is invalid, so a card with no other is taken again', () => {
    expect(() => scoreJob1(input({ freeze: flatEstimate() }))).toThrow(
      /reshoot|no accepted|no photo/i,
    );
  }, 600_000);
});

describe('the committed freezes and the final plate (Amendments 5 and 7)', () => {
  const folder =
    (p: string) =>
    (f: string) =>
      readFileSync(resolve(ROOT, p, f), 'utf8');
  const EVAL = 'data/benchmark/production/eval-2b';
  const PLATE = 'project/test-prints/eval-2b-job1/final';

  it('freeze-3 and freeze-2 are made from targets-v4 and -v3 with the printed slots, and all three score synthetic photos', () => {
    const freeze = verifyFreeze(folder(`${EVAL}/freeze-3`));
    const second = verifyFreeze(folder(`${EVAL}/freeze-2`));
    const first = verifyFreeze(folder(`${EVAL}/freeze`));
    expect(freeze.manifest.targetsSha256).toBe(TARGETS_V4_SHA256);
    expect(second.manifest.targetsSha256).toBe(TARGETS_V3_SHA256);
    expect(folder(`${EVAL}/freeze-3`)('recipes-v2.json')).toBe(
      folder(`${EVAL}/freeze`)('recipes-v2.json'),
    );
    expect(folder(`${EVAL}/freeze-2`)('recipes-v2.json')).toBe(
      folder(`${EVAL}/freeze`)('recipes-v2.json'),
    );
    const record = JSON.parse(folder(PLATE)('plate.json')) as PlateRecord;
    const texts = {
      A: folder(PLATE)('plan_A.json'),
      B: folder(PLATE)('plan_B.json'),
    };
    const real = {
      A: rebuildCardPlan(texts.A),
      B: rebuildCardPlan(texts.B),
    };
    // synthetic photos whose cells read as the frozen estimate predicts them (front face)
    const estimate = freeze.predictions.get('freeze-estimate.json')!;
    const recipes = [
      ...freeze.recipesV2.unseen,
      ...freeze.recipesV2.repeats,
      ...freeze.recipesV2.slots,
    ];
    const synthetic = renderPlatePhotos(real, {
      rel: (card, i) => {
        const cell = real[card].nubs[i];
        const r = recipes.findIndex(
          (x) =>
            x.c?.join() === cell.recipe.slots.join() &&
            x.r!.every((v, k) => Math.abs(v - cell.recipe.ratios[k]) < 1e-3),
        );
        return estimate.lin[r].map(
          (v, c) =>
            (v - estimate.refK[c]) / (estimate.refW[c] - estimate.refK[c]),
        ) as [number, number, number];
      },
      noiseSd: 0.004,
      photosPerCard: 1,
      seed: 5,
    });
    for (const [f, reader] of [
      [freeze, undefined],
      [second, { measure: measureCardV2, measureVersion: 'card-rel-v2' }],
      [first, { measure: measureCardV1, measureVersion: 'card-rel-v1' }],
    ] as const) {
      const s = scoreJob1({
        freeze: f,
        plate: record,
        planTexts: texts,
        photos: synthetic,
        decode: decodePng,
        reader,
      });
      expect(s.estimate).toHaveLength(28);
      expect(Object.keys(s.R).sort()).toEqual([...ARMS].sort());
    }
  }, 600_000);
});
