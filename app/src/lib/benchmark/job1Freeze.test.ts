// these tests are about the old built-in spools: their set and its shipped table
import '../../../tests/helpers/oldTable';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { defaultModel } from '../../../tests/fixtures/historical/ownerFit';
import { modelToJson } from '../calibration/store';
import { syntheticCloth1 } from '../../../tests/helpers/cloth1';
import { BUILTIN_SET, quickTable } from '../filaments';
import {
  defaultTable,
  predictedLin,
  recipeFeasible,
  setTable,
  type Table,
} from '../optimizer';
import { predictionConfigRecord } from '../predictionConfig';
import { quickArm, resetOptimizerState } from './arms';
import { JOB1_FIT_SEEDS, JOB1_SEARCHES, recipeKey } from './calibratedArm';
import { comparatorArms, type ComparatorRunner } from './comparators';
import { job1CaptureSets } from './job1CaptureSets';
import {
  FREEZE_MANIFEST_SCHEMA,
  referenceArmDefs,
  runFreeze,
  type FreezeOptions,
} from './job1Freeze';
import { sha256Hex } from './registrationCache';
import { canonicalJson } from './targets';

const ROOT = resolve(__dirname, '../../../..');
const recipesText = readFileSync(
  resolve(ROOT, 'data/benchmark/production/eval-2b/recipes-v1.json'),
  'utf8',
);
const calibratedListText = readFileSync(
  resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
  'utf8',
);
const list = JSON.parse(recipesText);
const calList = JSON.parse(calibratedListText);
const fixed = [...list.unseen, ...list.repeats];
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const targetsText = readFileSync(
  resolve(ROOT, 'data/benchmark/production/targets/dec13/targets-v2.json'),
  'utf8',
);

/** A runner with a fixed colour per recipe (no python): only the wiring is tested. */
const fakeRunner: ComparatorRunner = (_h, recipes) => {
  const labs = recipes.map((_, i) =>
    [40 + (i % 30), 5, -5] as [number, number, number],
  );
  return {
    methods: { bambu: labs, prusa: labs, prusa_refit: labs },
    refit: {
      fittingSet: 'synthetic',
      fittingSetSha256: '0',
      mixes: 0,
      constants: {},
    },
  };
};

/** A synthetic start table per calibration: the hex-mix table with a different brightness (no photons spent). */
const base = quickTable(BUILTIN_SET);
const tableFor = (i: number): Table => ({
  ...base,
  version: `synthetic calibrated ${i}`,
  recipes: base.recipes.map((x) => ({
    ...x,
    lin: x.lin.map((l) => l.map((v) => v * (1 + 0.003 * i))),
  })),
});

// candidate slot recipes from the plan: three components, nothing below 0.2, not on the card, not measured before
const excluded = new Set(
  [...fixed, ...calList.card, ...calList.sample].map((x) =>
    recipeKey(x.c, x.r),
  ),
);
const cands = base.recipes
  .filter(
    (x) =>
      x.c.length === 3 &&
      Math.min(...x.r) >= 0.2 &&
      !excluded.has(recipeKey(x.c, x.r)),
  )
  .slice(0, 12);

/**
 * Writes what eval2b_calibrations.sim.ts writes (run-, predictions-, table-gz) for all 45 calibrations, from small
 * synthetic tables. Picks: coord and lmeb pick cands[t], lmmap picks cands[t + 4] in 3 of 5 seeds and cands[t] in
 * the rest; target 1 is picked as an already-printed recipe by everybody (skipped), then cands[8].
 */
function writeCalibrations(
  dir: string,
  cloth1Text: string,
  opts: {
    failLmmapSeed?: number;
    failCoord?: number;
    withModel?: boolean;
  } = {},
) {
  mkdirSync(dir, { recursive: true });
  const sets = job1CaptureSets(cloth1Text, targetsText);
  let n = 0;
  for (const search of JOB1_SEARCHES)
    for (const cs of sets)
      for (const seed of JOB1_FIT_SEEDS) {
        const zi = JOB1_FIT_SEEDS.indexOf(seed);
        const stem = `cal-${search}-${cs.id}-${seed}`;
        const table = tableFor(n++);
        resetOptimizerState();
        setTable(defaultTable);
        const lin = (x: { c: number[]; r: number[] }) =>
          predictedLin({ slots: x.c, ratios: x.r }, 90);
        const generic = fixed.map((x) => ({ c: x.c, r: x.r, lin: lin(x) }));
        const fail =
          (search === 'lmmap' &&
            cs.id === 'cloth1' &&
            zi === opts.failLmmapSeed) ||
          (search === 'coord' &&
            cs.id === 'cloth1' &&
            zi < (opts.failCoord ?? 0));
        const pickOf = (t: number) =>
          t === 1
            ? zi % 2 === 0
              ? fixed[0]
              : cands[8]
            : search === 'lmmap' && zi < 3
              ? cands[t + 4]
              : cands[t];
        const picks = list.reservedTargets.map((target: string, t: number) => {
          const x = pickOf(t);
          return { target, c: x.c, r: x.r, key: recipeKey(x.c, x.r) };
        });
        const rec: Record<string, unknown> = {
          schema: 'eval2b-calibration-v1',
          arm: `cal-${search}`,
          set: cs.id,
          seed,
          smoke: null,
          captureSetsSha256: sha256Hex(cloth1Text),
          targetsSha256: sha256Hex(targetsText),
          recipeListSha256: sha256Hex(recipesText),
          configV1: predictionConfigRecord(),
          commit: 'abc1234',
          capturePhotos: cs.photos,
        };
        let predictions: string;
        if (fail) {
          predictions = canonicalJson({
            schema: 'eval2b-predictions-v1',
            arm: `cal-${search}`,
            set: cs.id,
            seed,
            angleDeg: 90,
            failed: true,
            calibrated: generic,
            generic,
            picks: null,
          });
          rec.status = 'failed';
          rec.error = 'synthetic failure';
        } else {
          setTable(table);
          const calibrated = fixed.map((x) => ({
            c: x.c,
            r: x.r,
            lin: lin(x),
          }));
          resetOptimizerState();
          predictions = canonicalJson({
            schema: 'eval2b-predictions-v1',
            arm: `cal-${search}`,
            set: cs.id,
            seed,
            angleDeg: 90,
            calibrated,
            generic,
            picks,
          });
          const gz = gzipSync(JSON.stringify(table));
          writeFileSync(join(dir, `table-${stem}.json.gz`), gz);
          rec.status = 'ok';
          rec.tableFile = `table-${stem}.json.gz`;
          rec.tableGzSha256 = sha256Hex(gz);
          if (opts.withModel) {
            const mgz = gzipSync(JSON.stringify(modelToJson(defaultModel)));
            writeFileSync(join(dir, `model-${stem}.json.gz`), mgz);
            rec.modelFile = `model-${stem}.json.gz`;
            rec.modelGzSha256 = sha256Hex(mgz);
          }
          rec.picks = picks.map((p: { key: string }) => p.key);
        }
        resetOptimizerState();
        writeFileSync(join(dir, `predictions-${stem}.json`), predictions);
        rec.predictionsFile = `predictions-${stem}.json`;
        rec.predictionsSha256 = sha256Hex(predictions);
        writeFileSync(join(dir, `run-${stem}.json`), canonicalJson(rec));
      }
}

const quickRefs = (recipes: { c: number[]; r: number[] }[]) => {
  void recipes;
  const q = quickArm(BUILTIN_SET);
  return [
    { ...q, id: 'estimate' },
    { ...q, id: 'estimate-nofloor' },
    { ...q, id: 'estimate-tdreg' },
    ...comparatorArms(BUILTIN_SET, fakeRunner),
  ];
};

const opts = (
  calDir: string,
  outDir: string,
  cloth1Text: string,
): FreezeOptions => ({
  calDir,
  cloth1Text,
  targetsText,
  outDir,
  recipesText,
  calibratedListText,
  commit: COMMIT,
  treeClean: true,
  set: BUILTIN_SET,
  referenceArms: (r) => quickRefs(r),
});

describe('S10 freeze, end to end on synthetic inputs', () => {
  let cloth1Text: string;
  let calDir: string;
  const outDir = mkdtempSync(join(tmpdir(), 'freeze-out-'));
  let manifest: Record<string, any>;

  beforeAll(async () => {
    cloth1Text = syntheticCloth1();
    calDir = mkdtempSync(join(tmpdir(), 'freeze-cal-'));
    writeCalibrations(calDir, cloth1Text, { failLmmapSeed: 4 });
    await runFreeze(opts(calDir, outDir, cloth1Text));
    manifest = JSON.parse(readFileSync(join(outDir, 'manifest.json'), 'utf8'));
  }, 900_000);

  it('writes recipes-v2: the 28 frozen recipes and the 4 slots from the pooled mode, hashed', () => {
    const v2Text = readFileSync(join(outDir, 'recipes-v2.json'), 'utf8');
    const v2 = JSON.parse(v2Text);
    expect(sha256Hex(v2Text)).toBe(manifest.recipesV2.sha256);
    expect(v2.unseen).toEqual(list.unseen);
    expect(v2.repeats).toEqual(list.repeats);
    expect(v2.recipesV1Sha256).toBe(sha256Hex(recipesText));
    const key = (x: { c: number[]; r: number[] }) => recipeKey(x.c, x.r);
    // target 1: the already-printed recipe is skipped with its reason, then cands[8]
    expect(v2.slots.map((s: { key: string }) => s.key)).toEqual([
      key(cands[0]),
      key(cands[8]),
      key(cands[2]),
      key(cands[3]),
    ]);
    expect(v2.slots[1].skipped[0].reason).toBe(
      'unseen or repeat recipe of the card',
    );
    for (const s of v2.slots)
      expect(recipeFeasible({ slots: s.c, ratios: s.r })).toBe(true);
  });

  it('records the commit, the config hash, the photo sha256 and that the 3MF must be rebuilt', () => {
    expect(manifest.schema).toBe(FREEZE_MANIFEST_SCHEMA);
    expect(manifest.rehearsal).toBe(false);
    expect(manifest.commit).toBe(COMMIT);
    expect(manifest.config.sha256).toBe(predictionConfigRecord().sha256);
    expect(manifest.cloth1Sha256).toBe(sha256Hex(cloth1Text));
    expect(manifest.captureSets.map((s: { id: string }) => s.id)).toEqual([
      'pairA',
      'pairB',
      'cloth1',
    ]);
    for (const s of manifest.captureSets)
      for (const p of s.photos) expect(p.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(manifest.rebuild3mf).toMatch(/needed/);
    expect(manifest.failedCalibrations).toEqual({
      'cal-coord': 0,
      'cal-lmeb': 0,
      'cal-lmmap': 1,
    });
  });

  it('one predictions file per calibration (45) and per reference arm, each with its hash in the manifest', () => {
    expect(manifest.calibrations).toHaveLength(45);
    expect(manifest.references.map((r: { arm: string }) => r.arm)).toEqual([
      'estimate',
      'estimate-nofloor',
      'estimate-tdreg',
      'bambu',
      'prusa',
      'prusa-refit',
    ]);
    for (const e of [...manifest.calibrations, ...manifest.references]) {
      const text = readFileSync(join(outDir, e.file), 'utf8');
      expect(sha256Hex(text)).toBe(e.sha256);
      const p = JSON.parse(text);
      expect(p.lin).toHaveLength(32);
      expect(p.keys).toHaveLength(32);
      // the frozen scoring maps a prediction with its own K and W strip predictions (solid slot 4 and slot 5)
      expect(p.refK).toHaveLength(3);
      expect(p.refW).toHaveLength(3);
      expect(p.refW.every((v: number, i: number) => v > p.refK[i])).toBe(true);
    }
    expect(readdirSync(outDir)).toHaveLength(45 + 6 + 3);
    expect(readFileSync(join(outDir, 'manifest.sha256'), 'utf8')).toContain(
      sha256Hex(readFileSync(join(outDir, 'manifest.json'), 'utf8')),
    );
  });

  it('the slot predictions are the saved table read back (checked on one calibration)', () => {
    const e = manifest.calibrations.find(
      (c: { arm: string; set: string; seed: number }) =>
        c.arm === 'cal-lmeb' &&
        c.set === 'pairB' &&
        c.seed === JOB1_FIT_SEEDS[1],
    );
    const p = JSON.parse(readFileSync(join(outDir, e.file), 'utf8'));
    const gz = readFileSync(
      join(calDir, `table-cal-lmeb-pairB-${JOB1_FIT_SEEDS[1]}.json.gz`),
    );
    const table = JSON.parse(gunzipSync(gz).toString('utf8')) as Table;
    resetOptimizerState();
    setTable(table);
    const v2 = JSON.parse(
      readFileSync(join(outDir, 'recipes-v2.json'), 'utf8'),
    );
    v2.slots.forEach((s: { c: number[]; r: number[] }, i: number) =>
      expect(p.lin[28 + i]).toEqual(
        predictedLin({ slots: s.c, ratios: s.r }, 90),
      ),
    );
    resetOptimizerState();
    expect(p.tableGzSha256).toBe(sha256Hex(gz));
  });

  it('a failed fit is kept with the default-table predictions and says so', () => {
    const e = manifest.calibrations.find(
      (c: { status: string }) => c.status === 'failed',
    );
    const p = JSON.parse(readFileSync(join(outDir, e.file), 'utf8'));
    expect(p.substituted).toMatch(/default table/);
    expect(p.tableGzSha256).toBeNull();
  });

  it('S_a per arm from predictions alone, R = S_coord, spread gate reported only', () => {
    for (const a of ['coord', 'lmeb', 'lmmap'])
      expect(Number.isFinite(manifest.S[a])).toBe(true);
    expect(manifest.R.coord).toBe(manifest.S.coord);
    expect(manifest.S_coord).toBe(manifest.S.coord);
    for (const a of ['coord', 'lmeb', 'lmmap'])
      expect(manifest.spreadGateReportedOnly[a].S).toBe(manifest.S[a]);
    expect('gate' in manifest).toBe(false);
    expect('tieBreakOrder' in manifest).toBe(false);
    expect(manifest.optimismSeed).toBe(2026121704);
    expect(Object.keys(manifest.dS).sort()).toEqual([
      'lmeb-coord',
      'lmmap-coord',
      'lmmap-lmeb',
    ]);
    expect(manifest.darkRecipesPrimary24).toEqual([0, 1, 2, 3]);
    expect(manifest.darkRecipesOf28Sensitivity.length).toBeGreaterThanOrEqual(
      4,
    );
  });

  it('refuses to overwrite: a second run into the same folder throws and changes nothing', async () => {
    const before = readdirSync(outDir).map((f) =>
      sha256Hex(readFileSync(join(outDir, f))),
    );
    await expect(runFreeze(opts(calDir, outDir, cloth1Text))).rejects.toThrow(
      /refusing to overwrite/,
    );
    expect(
      readdirSync(outDir).map((f) => sha256Hex(readFileSync(join(outDir, f)))),
    ).toEqual(before);
  });

  it('refuses a single frozen file already present, and writes nothing', async () => {
    const out2 = mkdtempSync(join(tmpdir(), 'freeze-out2-'));
    writeFileSync(join(out2, 'recipes-v2.json'), 'x');
    await expect(runFreeze(opts(calDir, out2, cloth1Text))).rejects.toThrow(
      /refusing to overwrite 1 /,
    );
    expect(readdirSync(out2)).toEqual(['recipes-v2.json']);
  });

  it('a second freeze keeps the printed slot recipes byte for byte (Amendment 5)', async () => {
    const v2 = JSON.parse(
      readFileSync(join(outDir, 'recipes-v2.json'), 'utf8'),
    );
    // a printed plate whose first two slots are not what these calibrations would fill
    const printed = canonicalJson({
      ...v2,
      slots: [v2.slots[1], v2.slots[0], v2.slots[2], v2.slots[3]],
    });
    const out = mkdtempSync(join(tmpdir(), 'freeze-printed-'));
    await runFreeze({
      ...opts(calDir, out, cloth1Text),
      printedRecipesText: printed,
    });
    expect(readFileSync(join(out, 'recipes-v2.json'), 'utf8')).toBe(printed);
    const m = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'));
    expect(m.recipesV2.sha256).toBe(sha256Hex(printed));
    expect(m.printedRecipes).toBe(true);
    expect(m.targetsSha256).toBe(sha256Hex(targetsText));
    expect(Object.keys(m.modalPickPerArmOfTheseCalibrations)).toHaveLength(3);
    const p = JSON.parse(
      readFileSync(join(out, m.calibrations[0].file), 'utf8'),
    );
    expect(p.keys[28]).toBe(v2.slots[1].key);
  });

  it('a second freeze refuses calibrations made from another targets file', async () => {
    await expect(
      runFreeze({
        ...opts(calDir, mkdtempSync(join(tmpdir(), 'f-')), cloth1Text),
        targetsText: readFileSync(
          resolve(
            ROOT,
            'data/benchmark/production/targets/dec13/targets-v3.json',
          ),
          'utf8',
        ),
      }),
    ).rejects.toThrow(/another targets file/);
  });

  it('refuses incomplete, tampered or too-failed calibrations', async () => {
    const out3 = mkdtempSync(join(tmpdir(), 'freeze-out3-'));
    const cal2 = mkdtempSync(join(tmpdir(), 'freeze-cal2-'));
    cpSync(calDir, cal2, { recursive: true });
    const one = join(cal2, `run-cal-coord-cloth1-${JOB1_FIT_SEEDS[0]}.json`);
    const text = readFileSync(one, 'utf8');
    writeFileSync(one, text.replace('"smoke":null', '"smoke":5'));
    await expect(runFreeze(opts(cal2, out3, cloth1Text))).rejects.toThrow(
      /smoke run/,
    );
    // the rehearsal switch accepts the same smoke run and marks the manifest; the real freeze never sets it
    const out3b = mkdtempSync(join(tmpdir(), 'freeze-out3b-'));
    await runFreeze({ ...opts(cal2, out3b, cloth1Text), allowSmoke: true });
    expect(
      JSON.parse(readFileSync(join(out3b, 'manifest.json'), 'utf8')).rehearsal,
    ).toBe(true);
    writeFileSync(one, text);
    // a table whose hash differs from its record
    const gzFile = join(
      cal2,
      `table-cal-coord-cloth1-${JOB1_FIT_SEEDS[0]}.json.gz`,
    );
    writeFileSync(gzFile, gzipSync('{"tampered":true}'));
    await expect(runFreeze(opts(cal2, out3, cloth1Text))).rejects.toThrow(
      /hash differs/,
    );
    expect(
      readdirSync(out3).filter((f) => f.startsWith('freeze-')).length,
    ).toBeLessThan(45);
    // a missing run record
    const cal3 = mkdtempSync(join(tmpdir(), 'freeze-cal3-'));
    cpSync(calDir, cal3, { recursive: true });
    rmSync(join(cal3, `run-cal-lmeb-pairB-${JOB1_FIT_SEEDS[4]}.json`));
    await expect(
      runFreeze(opts(cal3, mkdtempSync(join(tmpdir(), 'f-')), cloth1Text)),
    ).rejects.toThrow(/missing/);
    // another configuration
    const cal4 = mkdtempSync(join(tmpdir(), 'freeze-cal4-'));
    cpSync(calDir, cal4, { recursive: true });
    const f4 = join(cal4, `run-cal-lmmap-cloth1-${JOB1_FIT_SEEDS[0]}.json`);
    const r4 = JSON.parse(readFileSync(f4, 'utf8'));
    r4.configV1.sha256 = '0'.repeat(64);
    writeFileSync(f4, canonicalJson(r4));
    await expect(
      runFreeze(opts(cal4, mkdtempSync(join(tmpdir(), 'f-')), cloth1Text)),
    ).rejects.toThrow(/another prediction configuration/);
  }, 120_000);

  it('stops when an arm has more than one failed calibration in an arm', async () => {
    const cal5 = mkdtempSync(join(tmpdir(), 'freeze-cal5-'));
    writeCalibrations(cal5, cloth1Text, { failCoord: 2 });
    await expect(
      runFreeze(opts(cal5, mkdtempSync(join(tmpdir(), 'f-')), cloth1Text)),
    ).rejects.toThrow(/stop condition/);
  }, 300_000);
});

describe('the real reference arms are wired to the freeze recipes', () => {
  it('estimate, nofloor, tdreg and the three comparators predict recipes of the plan (tiny photons)', async () => {
    const two = [
      { c: [1, 2, 3], r: [0.4, 0.3, 0.3] },
      { c: [1, 4], r: [0.5, 0.5] },
    ];
    const defs = referenceArmDefs(BUILTIN_SET, two, 200, fakeRunner);
    expect(defs.map((d) => d.id)).toEqual([
      'estimate',
      'estimate-nofloor',
      'estimate-tdreg',
      'bambu',
      'prusa',
      'prusa-refit',
    ]);
    for (const d of defs) {
      const t = await d.build();
      resetOptimizerState();
      setTable(t);
      for (const x of two)
        expect(
          predictedLin({ slots: x.c, ratios: x.r }, 90).every(Number.isFinite),
        ).toBe(true);
      resetOptimizerState();
    }
  }, 300_000);
});

describe('the fallback when cloth1 does not count', () => {
  it('freezes the two pairs alone: 30 calibrations', async () => {
    const c = JSON.parse(syntheticCloth1());
    c.cells.pop();
    const cloth1Text = JSON.stringify(c);
    const cal = mkdtempSync(join(tmpdir(), 'freeze-cal2-'));
    writeCalibrations(cal, cloth1Text);
    const out = mkdtempSync(join(tmpdir(), 'freeze-out2-'));
    await runFreeze(opts(cal, out, cloth1Text));
    const manifest = JSON.parse(
      readFileSync(join(out, 'manifest.json'), 'utf8'),
    );
    expect(manifest.captureSets.map((s: { id: string }) => s.id)).toEqual([
      'pairA',
      'pairB',
    ]);
    expect(manifest.calibrations).toHaveLength(30);
    expect(manifest.S_jackknife.coord.upper).toBeNull();
    expect(Number.isFinite(manifest.S_coord)).toBe(true);
  }, 900_000);
});

describe('the slot recipes are refined at the freeze (Dec 21, MC noise on the calibrated route)', () => {
  const REFINED: [number, number, number] = [0.123, 0.234, 0.345];
  it('each calibration model re-bakes the 4 slot recipes; the 28 and the K and W strips stay as saved', async () => {
    const cloth1Text = syntheticCloth1();
    const cal = mkdtempSync(join(tmpdir(), 'freeze-calr-'));
    writeCalibrations(cal, cloth1Text, { withModel: true });
    const calls: { model: unknown; n: number }[] = [];
    const out = mkdtempSync(join(tmpdir(), 'freeze-outr-'));
    await runFreeze({
      ...opts(cal, out, cloth1Text),
      requireSlotRefine: true,
      refineSlots: async (model, recipes) => {
        calls.push({ model, n: recipes.length });
        return recipes.map(() => REFINED);
      },
    });
    // one refine per ok calibration (45), each with the 4 slot recipes
    expect(calls).toHaveLength(45);
    expect(calls.every((c) => c.n === 4)).toBe(true);
    const manifest = JSON.parse(
      readFileSync(join(out, 'manifest.json'), 'utf8'),
    );
    expect(manifest.slotRefine.calibrationsRefined).toBe(45);
    const plain = mkdtempSync(join(tmpdir(), 'freeze-outp-'));
    const calPlain = mkdtempSync(join(tmpdir(), 'freeze-calp-'));
    writeCalibrations(calPlain, cloth1Text);
    await runFreeze(opts(calPlain, plain, cloth1Text));
    const f = `freeze-cal-coord-cloth1-${JOB1_FIT_SEEDS[0]}.json`;
    const a = JSON.parse(readFileSync(join(out, f), 'utf8'));
    const b = JSON.parse(readFileSync(join(plain, f), 'utf8'));
    expect(a.lin.slice(0, 28)).toEqual(b.lin.slice(0, 28));
    expect(a.refK).toEqual(b.refK);
    expect(a.refW).toEqual(b.refW);
    for (const v of a.lin.slice(28))
      v.forEach((x: number, c: number) => expect(x).toBeCloseTo(REFINED[c], 4));
  }, 900_000);

  it('requireSlotRefine refuses a calibration without its saved model', async () => {
    const cloth1Text = syntheticCloth1();
    const cal = mkdtempSync(join(tmpdir(), 'freeze-calm-'));
    writeCalibrations(cal, cloth1Text);
    await expect(
      runFreeze({
        ...opts(cal, mkdtempSync(join(tmpdir(), 'f-')), cloth1Text),
        requireSlotRefine: true,
      }),
    ).rejects.toThrow(/no saved model/);
  }, 300_000);
});
