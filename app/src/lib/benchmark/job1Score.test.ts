// The job-1 scorer on synthetic inputs only: a hand-written freeze (tests/helpers/syntheticFreeze.ts), the plate built by
// finalPlate.ts, and synthetic photos (tests/helpers/platePhoto.ts) whose cells carry a known relative value plus known
// noise. The planted best arm has the smallest offset from that value. No real photo, calibration or colour value.
// The other job1Score*.test.ts files hold the slower groups; all share tests/helpers/job1ScoreSetup.ts.
import { beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  decodePng,
  renderPlatePhotos,
} from '../../../tests/helpers/platePhoto';
import {
  K,
  W,
  ROOT,
  input,
  linOf,
  photos,
  plate,
  planTexts,
  relTrue,
  freezeDir,
  useJob1Fixture,
} from '../../../tests/helpers/job1ScoreSetup';
import { writeSyntheticFreeze } from '../../../tests/helpers/syntheticFreeze';
import { rebuildCardPlan } from '../calibration/card';
import { buildFinalPlate } from './finalPlate';
import { analyse, ARMS } from './job1Analysis';
import {
  analyseInputs,
  cardOfName,
  scoreJob1,
  verifyFreeze,
  type PlateRecord,
} from './job1Score';
import { READER_PINS, verifyReaderPins } from './job1ReaderPins';
import { TARGETS_V3_SHA256, TARGETS_V4_SHA256 } from './job1CaptureSets';
import { measureCard as measureCardV1 } from './cardMeasureV1';
import { measureCard as measureCardV2 } from './cardMeasureV2';

useJob1Fixture();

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
