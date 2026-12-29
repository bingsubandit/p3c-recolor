// The general evaluation tools (plan step 3A.3) on synthetic inputs only. First the proof that they read job 1's kind of
// data as the job-1 scorer does, bit for bit, on the same hand-written freeze and rendered photos; then the whole chain
// but the fits for the 3A set. No real photo, calibration or measurement.
import '../../../tests/helpers/oldTable';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { installMemStorage } from '../../../tests/helpers/memStorage';
import { renderCardPhoto } from '../../../tests/helpers/cardPhoto';
import {
  decodePng,
  renderPlatePhotos,
} from '../../../tests/helpers/platePhoto';
import { SET_3A } from '../../../tests/helpers/set3a';
import { writeSyntheticFreeze } from '../../../tests/helpers/syntheticFreeze';
import {
  planCard,
  rebuildCardPlan,
  serializeCardPlan,
} from '../calibration/card';
import { calibrationInputs } from '../calibration/inputs';
import { currentModel } from '../calibration/store';
import { BUILTIN_SET, quickTable } from '../filaments';
import { resetTable, setTable } from '../optimizer';
import { getActiveFilamentSet, setActiveFilamentSet } from '../printers';
import { quickArm } from './arms';
import { recipeKey } from './calibratedArm';
import { freezeEval, stripRecipes, type EvalConfig } from './evalFreeze';
import { RIVALS_CALIBRATED, rivalEntries, rivalFile } from './evalRivals';
import {
  captureCard,
  evalCards,
  evalPlate3mf,
  evalRecipes,
  mixSlots,
} from './evalSet';
import { analyseEval, readFreeze, runEvalScore, scoreEval } from './evalScore';
import { buildFinalPlate } from './finalPlate';
import { benefit } from './job1Analysis';
import { scoreJob1, verifyFreeze } from './job1Score';
import { sha256Hex } from './registrationCache';

const ROOT = resolve(__dirname, '../../../..');
const storage = installMemStorage();
const previous = getActiveFilamentSet();
afterAll(() => {
  storage.clear();
  setActiveFilamentSet(previous);
  resetTable();
});

type V3 = [number, number, number];
const K: V3 = [0.03, 0.03, 0.03];
const W: V3 = [0.8, 0.8, 0.8];
const relTrue = (r: number): V3 => [
  0.12 + 0.7 * (((r * 37) % 100) / 100),
  0.12 + 0.7 * (((r * 53 + 11) % 100) / 100),
  0.12 + 0.7 * (((r * 71 + 23) % 100) / 100),
];
const linOf = (rel: number[]) =>
  rel.map((v, c) => K[c] + v * (W[c] - K[c])) as V3;
const tmp = () => mkdtempSync(join(tmpdir(), 'evalset-'));

describe('job 1 data: the general scorer gives the job-1 numbers', () => {
  it('errors and benefit are bit-identical', async () => {
    const root = tmp();
    const freezeDir = join(root, 'freeze');
    const { recipesV2Text } = writeSyntheticFreeze(freezeDir, {
      lin: (arm, si, zi, r) =>
        linOf(
          relTrue(r).map(
            (v) => v + 0.01 * zi + 0.005 * si + 0.002 * arm.length,
          ),
        ),
      refK: () => K,
      refW: () => W,
      references: ['estimate', 'bambu'],
      refLin: (arm, r) =>
        linOf(relTrue(r).map((v) => v + (arm === 'estimate' ? 0.07 : 0.1))),
    });
    const plateDir = join(root, 'plate');
    const plate = await buildFinalPlate({
      recipesV2Text,
      outDir: plateDir,
      repoRoot: ROOT,
      check3mf: () => ({ ok: true, output: 'OK   x\n' }),
      slice: () => ({
        totalSeconds: 1,
        mainSeconds: 1,
        grams: [],
        gcodeFile: null,
      }),
    });
    const read = (f: string) => readFileSync(join(freezeDir, f), 'utf8');
    const planTexts = {
      A: readFileSync(join(plateDir, 'plan_A.json'), 'utf8'),
      B: readFileSync(join(plateDir, 'plan_B.json'), 'utf8'),
    };
    const plans = {
      A: rebuildCardPlan(planTexts.A),
      B: rebuildCardPlan(planTexts.B),
    };
    const old = verifyFreeze(read);
    const v2 = old.recipesV2;
    const recipes = [...v2.unseen, ...v2.repeats, ...v2.slots].map((x, i) => ({
      c: x.c!,
      r: x.r!,
      role: i < 24 ? ('primary' as const) : ('repeat' as const),
      group: 'g',
      familiar: true,
    }));
    const cellRecipe = (n: 'A' | 'B') =>
      plans[n].nubs
        .slice(0, plans[n].cells)
        .map((c) =>
          recipes.findIndex(
            (x) =>
              recipeKey(x.c, x.r) ===
              recipeKey(c.recipe.slots, c.recipe.ratios),
          ),
        );
    const idx = { A: cellRecipe('A'), B: cellRecipe('B') };
    const photos = renderPlatePhotos(plans, {
      rel: (card, i) => relTrue(idx[card][i]),
      noiseSd: 0.004,
      photosPerCard: 2,
      seed: 20261221,
    });
    const was = scoreJob1({
      freeze: old,
      plate: plate.record,
      planTexts,
      photos,
      decode: decodePng,
    });
    // the same files, read by the general scorer
    const files = new Map<string, string>(
      [...old.manifest.calibrations, ...old.manifest.references].map((f) => [
        f.file,
        read(f.file),
      ]),
    );
    files.set('plan_A.json', planTexts.A);
    files.set('plan_B.json', planTexts.B);
    const config: EvalConfig = {
      id: 'eval2b-job1',
      set: BUILTIN_SET,
      recipes,
      methods: ['coord', 'lmeb', 'lmmap'],
      shipped: 'coord',
      captureSets: old.manifest.captureSets.map((s) => ({
        id: s.id,
        photos: [],
      })),
      seeds: [...was.seeds],
      calibrationCardPlanSha256: '',
    };
    const now = scoreEval({
      freeze: {
        manifestSha256: old.manifestSha256,
        files,
        manifest: {
          schema: '',
          rehearsal: false,
          config,
          cards: (['A', 'B'] as const).map((n) => ({
            name: n,
            file: `plan_${n}.json`,
            sha256: sha256Hex(planTexts[n]),
          })),
          calibrations: old.manifest.calibrations,
          references: old.manifest.references,
          rivals: [],
          R: old.manifest.R,
        },
      },
      photos,
      decode: decodePng,
    });
    for (const m of config.methods) {
      expect(now.errors[m].slice(0, 28)).toEqual(was.errors[m]);
      expect(now.errors[m].slice(28)).toEqual(was.slotErrors[m].map((s) => s!));
    }
    expect(now.references.estimate.slice(0, 28)).toEqual(was.estimate);
    expect(now.references.bambu.slice(0, 28)).toEqual(
      was.referenceErrors.bambu,
    );

    const a = analyseEval(config, now, old.manifest.R);
    const primary = was.seeded24;
    const b = benefit(
      {
        estimate: primary.map((i) => was.estimate[i]),
        calibrated: primary.map((i) => was.errors.coord[i]),
        dark: [0, 1],
      },
      old.manifest.R.coord,
    );
    expect(a.methods.coord.B).toBe(b.B);
    expect(a.methods.coord.Blower).toBe(b.lower);
  }, 600_000);
});

describe('the 3A set: recipes, cards, freeze and score', () => {
  it('runs end to end on synthetic predictions and photos', async () => {
    setActiveFilamentSet(SET_3A);
    const estimate = quickTable(SET_3A);
    setTable(estimate);
    const card = planCard();
    const recipes = evalRecipes(SET_3A, card, {
      nPrimary: 28,
      nRepeat: 4,
      seed: 1,
    });
    expect(mixSlots(SET_3A)).toEqual([1, 2, 3]);
    expect(recipes).toHaveLength(32);
    const onCard = new Set(
      card.nubs.map((n) => recipeKey(n.recipe.slots, n.recipe.ratios)),
    );
    for (const x of recipes) {
      expect(x.c.every((s) => s <= 3)).toBe(true);
      expect(x.c.length).toBeGreaterThan(1);
      expect(onCard.has(recipeKey(x.c, x.r))).toBe(x.role === 'repeat');
      expect(Math.min(...x.r)).toBeGreaterThanOrEqual(0.15);
    }
    const perGroup = new Map<string, number>();
    for (const x of recipes.filter((y) => y.role === 'primary'))
      perGroup.set(x.group, (perGroup.get(x.group) ?? 0) + 1);
    expect([...perGroup.values()]).toEqual([7, 7, 7, 7]);
    expect(recipes.some((x) => !x.familiar)).toBe(true);
    expect(() =>
      evalRecipes(SET_3A, card, { nPrimary: 500, nRepeat: 4, seed: 1 }),
    ).toThrow(/unseen mixes/);

    const cards = evalCards(SET_3A, recipes, 2);
    expect(cards.map((c) => c.name)).toEqual(['A', 'B']);
    for (const c of cards) expect(c.plan.footWidth).toBeLessThanOrEqual(130);
    expect(stripRecipes(cards)).toEqual({
      k: { c: [4], r: [1] },
      w: { c: [5], r: [1] },
    });
    const bytes = await evalPlate3mf(cards);

    const root = tmp();
    const outDir = join(root, 'freeze');
    // two capture sets of the calibration card, simulated: the estimate's colours, a different light gradient each
    const captures = ['s1', 's2'].map((id, s) =>
      captureCard(
        id,
        card,
        [
          {
            name: `${id}.png`,
            bytes: new Uint8Array(
              renderCardPhoto(card, { gradientX: 0.08 + 0.06 * s }).png,
            ),
          },
        ],
        calibrationInputs(currentModel(), SET_3A).bases,
        decodePng,
      ),
    );
    const config: EvalConfig = {
      id: 'test3a',
      set: SET_3A,
      recipes,
      methods: ['coord'],
      shipped: 'coord',
      captureSets: captures.map((c) => ({ id: c.id, photos: c.photos })),
      seeds: [1, 2],
      calibrationCardPlanSha256: sha256Hex(serializeCardPlan(card)),
      // as the real set: cyan (slot 3) has no published colour
      publishedHex: Object.fromEntries(
        SET_3A.filaments.map((f) => [
          f.slot!,
          { hex: f.hex, source: 'test', standIn: f.slot === 3 },
        ]),
      ),
    };
    const calibrations = config.captureSets.flatMap((s, i) =>
      config.seeds.map((seed) => ({
        method: 'coord' as const,
        set: s.id,
        seed,
        table: i === 1 && seed === 2 ? null : estimate,
      })),
    );
    const opts = {
      config,
      cards,
      calibrations,
      calibrationCard: card,
      captures,
      fallback: estimate,
      outDir,
      commit: 'test',
      plate3mfSha256: sha256Hex(bytes),
      referenceArms: () => [{ ...quickArm(SET_3A), id: 'estimate' }],
      rehearsal: true,
    };
    await expect(
      freezeEval({ ...opts, calibrations: calibrations.slice(1) }),
    ).rejects.toThrow(/expected 1/);
    await expect(
      freezeEval({ ...opts, captures: captures.slice(1) }),
    ).rejects.toThrow(/not of the configured photos/);
    await expect(
      freezeEval({ ...opts, config: { ...config, publishedHex: undefined } }),
    ).rejects.toThrow(/published hexes/);
    await expect(
      freezeEval({ ...opts, config: { ...config, publishedHex: {} } }),
    ).rejects.toThrow(/no published hex/);
    const noSolids = captures.map((c) => ({
      ...c,
      readings: c.readings.filter(
        (x) => card.nubs[x.index].recipe.slots.length > 1,
      ),
    }));
    await expect(freezeEval({ ...opts, captures: noSolids })).rejects.toThrow(
      /no measured colour/,
    );
    await freezeEval(opts);
    await expect(freezeEval(opts)).rejects.toThrow(/nothing is rewritten/);
    const read = (f: string) => readFileSync(join(outDir, f), 'utf8');
    expect(() => readFreeze(read)).toThrow(/REHEARSAL/);

    const plans = { A: cards[0].plan, B: cards[1].plan };
    const photoDir = join(root, 'photos');
    mkdirSync(photoDir);
    for (const p of renderPlatePhotos(plans, {
      // the truth is the table's own colour, so the side check has something to agree with
      rel: (name, i) => {
        const nubs = plans[name].nubs;
        const k = nubs.find((n) => n.kind === 'black')!;
        const w = nubs.find((n) => n.kind === 'white')!;
        const lin = (h: string) =>
          [1, 3, 5].map((o) => (parseInt(h.slice(o, o + 2), 16) / 255) ** 2.2);
        const [a, b, x] = [lin(k.hex), lin(w.hex), lin(nubs[i].hex)];
        return x.map((v, c) => (v - a[c]) / (b[c] - a[c])) as V3;
      },
      noiseSd: 0.004,
      photosPerCard: 2,
      seed: 3,
    }))
      writeFileSync(join(photoDir, p.name), p.bytes);
    const run = {
      freezeDir: outDir,
      photoDir,
      repoRoot: null,
      decode: decodePng,
      extensions: ['.png'],
      allowRehearsal: true,
    };
    const { analysis, score } = runEvalScore(run);
    expect(score.errors.coord).toHaveLength(32);
    expect(score.errors.coord.flat(2).every(Number.isFinite)).toBe(true);
    expect(analysis.methods.coord.error.all.n).toBe(28);
    expect(analysis.methods.coord.error.unfamiliar.n).toBeGreaterThan(0);
    expect(() => runEvalScore(run)).toThrow(/done once/);

    // the other methods: every registered arm, per capture set when calibrated, and its errors and intervals
    expect(Object.keys(score.rivals.calibrated).sort()).toEqual(
      [...RIVALS_CALIBRATED].sort(),
    );
    expect(score.rivals.calibrated['prusa:a']).toHaveLength(32);
    expect(score.rivals.calibrated['prusa:a'][0]).toHaveLength(2);
    const other = analysis.otherMethods;
    expect(Object.keys(other.withoutCalibration.arms)).toHaveLength(5);
    expect(Object.keys(other.withCalibration.arms)).toHaveLength(5);
    const arm = other.withCalibration.arms['prusa:a'];
    expect(arm.n).toBe(28);
    expect(arm.oursMinusTheirs.lo).toBeLessThanOrEqual(arm.oursMinusTheirs.hi);
    expect(Object.keys(other.formulas)).toEqual([
      'bambu',
      'prusa',
      'pp_yn2',
      'imagemap',
    ]);
    // the stand-in arms and Prusa refitted are reported without a word
    expect(other.withoutCalibration.arms.prusa.n).toBe(28);
    expect(other.withoutCalibration.arms.prusa.mark).toBe(
      'no published colour; stand-in',
    );
    expect(other.withoutCalibration.arms.prusa).not.toHaveProperty('verdict');
    expect(other.withCalibration.arms['prusa-refit:a'].mark).toBe(
      'not as shipped',
    );
    expect(other.formulas.prusa).toBe(arm.verdict);

    // a changed, a missing and an unlisted arm file each make the scoring fail
    const allow = { allowRehearsal: true };
    const entry = rivalEntries(['s1', 's2']).find((e) => e.set === 's2')!;
    const name = rivalFile(entry);
    const text = read(name);
    writeFileSync(join(outDir, name), `${text} `);
    expect(() => readFreeze(read, allow)).toThrow(/hash differs/);
    rmSync(join(outDir, name));
    expect(() => readFreeze(read, allow)).toThrow(/ENOENT/);
    writeFileSync(join(outDir, name), text);
    const manifest = JSON.parse(read('manifest.json'));
    manifest.rivals = manifest.rivals.slice(1);
    const short = JSON.stringify(manifest);
    expect(() =>
      readFreeze(
        (f) =>
          f === 'manifest.json'
            ? short
            : f === 'manifest.sha256'
              ? `${sha256Hex(short)}  manifest.json`
              : read(f),
        allow,
      ),
    ).toThrow(/registered arms/);
  }, 600_000);
});
