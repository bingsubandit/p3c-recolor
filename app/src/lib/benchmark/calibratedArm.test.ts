import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { planCard } from '../calibration/card';
import { calibrationInputs } from '../calibration/inputs';
import { BUILTIN_SET, modelFromSet, recipePlanFor } from '../filaments';
import {
  CAPTURE_SETS,
  JOB1_FIT_SEEDS,
  JOB1_SEARCHES,
  LMEB_RUN_A_SHA256,
  SAMPLE_SEED,
  calibratedArmDef,
  calibratedFitOptions,
  lmebAlphaFromRunA,
  buildRecipeList,
  fitObservations,
  readingsOf,
  recipeKey,
  summarize,
  type RecipeList,
} from './calibratedArm';
import { sha256Hex } from './registrationCache';
import { loadPiece } from './frozen';
import type { TargetTable } from './targets';

const ROOT = resolve(__dirname, '../../../..');
const piece = loadPiece(ROOT);
const committed = JSON.parse(
  readFileSync(
    resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
    'utf8',
  ),
) as RecipeList;
const targets = JSON.parse(
  readFileSync(
    resolve(ROOT, 'data/benchmark/production/targets/dec13/targets-v2.json'),
    'utf8',
  ),
) as TargetTable;

describe('recipe list', () => {
  it('the committed list is what the seed gives', () => {
    expect(buildRecipeList(BUILTIN_SET, piece)).toEqual(committed);
    expect(committed.seed).toBe(SAMPLE_SEED);
  });
  it('16 distinct card recipes and 64 distinct unprinted ones, all in the set recipe plan', () => {
    const plan = new Set(
      recipePlanFor(BUILTIN_SET).specs.map((s) =>
        recipeKey(
          s.comps.map((c) => c + 1),
          s.ratios,
        ),
      ),
    );
    const card = committed.card.map((x) => recipeKey(x.c, x.r));
    const sample = committed.sample.map((x) => recipeKey(x.c, x.r));
    expect(new Set(card).size).toBe(16);
    expect(new Set(sample).size).toBe(64);
    for (const k of [...card, ...sample]) expect(plan.has(k)).toBe(true);
    expect(sample.filter((k) => card.includes(k))).toEqual([]);
  });
  it('another seed gives another sample', () => {
    expect(buildRecipeList(BUILTIN_SET, piece, 1).sample).not.toEqual(
      committed.sample,
    );
  });
});

describe('capture sets and fit input', () => {
  it('every card cell has a reading in every set, except cells 6 and 7 in APC_0056 alone (rejected there); plan and piece agree on the recipes', () => {
    const plan = planCard();
    for (const s of CAPTURE_SETS) {
      const rs = readingsOf(targets, s.photos);
      const missing = s.id === 's0056' ? [5, 6] : [];
      expect(rs.map((r) => r.index)).toEqual(
        [...Array(16).keys()].filter((i) => !missing.includes(i)),
      );
    }
    committed.card.forEach((rc, i) => {
      expect(plan.nubs[i].recipe.slots).toEqual(rc.c);
      expect(plan.nubs[i].recipe.ratios).toEqual(rc.r);
    });
  });
  it('the observations use the dialog bases', () => {
    const model = modelFromSet(BUILTIN_SET, { photons: 300, seed: 7 });
    const { bases } = calibrationInputs(model, BUILTIN_SET);
    const rs = readingsOf(targets, ['APC_0056.dng']);
    const obs = fitObservations(rs, planCard(), bases);
    expect(obs).toHaveLength(14);
    expect(obs[0].angle).toBe(90);
    expect(obs[0].slots).toEqual(committed.card[0].c.map((s) => s - 1));
  });
});

it('summarize', () => {
  expect(summarize([1, 2, 3, 4, 5])).toEqual({
    n: 5,
    mean: 3,
    median: 3,
    p90: 4.6,
    max: 5,
  });
});

describe('the three calibrated arms of job 1', () => {
  const alpha = [1.1, 6.6, 6.9];
  const start = calibrationInputs(
    modelFromSet(BUILTIN_SET, { seed: 7 }),
    BUILTIN_SET,
  );
  const base = start.fitOptions([0, 1, 2]);
  const opts = JOB1_SEARCHES.map((a) =>
    calibratedFitOptions(calibratedArmDef(a, alpha), base, JOB1_FIT_SEEDS[0]),
  );

  it('ids, seeds and the explicit search', () => {
    expect(JOB1_SEARCHES.map((a) => calibratedArmDef(a, alpha).id)).toEqual([
      'cal-coord',
      'cal-lmeb',
      'cal-lmmap',
    ]);
    expect(JOB1_FIT_SEEDS).toEqual([
      20261217, 20261318, 20261419, 20261520, 20261621,
    ]);
    expect(opts.map((o) => o.search)).toEqual(['coord', 'lmeb', 'lmmap']);
  });
  it('the three option objects are equal except for search, alpha and priorSigma', () => {
    const strip = (o: object) => {
      const {
        search: _s,
        alpha: _a,
        priorSigma: _p,
        ...rest
      } = o as Record<string, unknown>;
      return rest;
    };
    expect(strip(opts[1])).toEqual(strip(opts[0]));
    expect(strip(opts[2])).toEqual(strip(opts[0]));
    expect(opts[0]).not.toHaveProperty('alpha');
    expect(opts[0]).not.toHaveProperty('priorSigma');
    expect(opts[1].alpha).toEqual(alpha);
    expect(opts[1]).not.toHaveProperty('priorSigma');
    expect(opts[2].priorSigma).toBe(Math.LN2);
    expect(opts[2]).not.toHaveProperty('alpha');
  });
  it('lmeb needs its alpha', () => {
    expect(() => calibratedArmDef('lmeb')).toThrow();
  });
  it('run A is read only after its sha256 matches, and needs a positive alpha per channel', () => {
    const text = JSON.stringify({ estimate: { alpha: [1.1, 6.6, 6.9] } });
    const sha = sha256Hex(text);
    expect(lmebAlphaFromRunA(text, sha256Hex, sha)).toEqual([1.1, 6.6, 6.9]);
    expect(() => lmebAlphaFromRunA(`${text} `, sha256Hex, sha)).toThrow(
      /sha256/,
    );
    expect(() => lmebAlphaFromRunA(text, sha256Hex)).toThrow(/sha256/);
    const bad = JSON.stringify({ estimate: { alpha: [1, -2, 3] } });
    expect(() => lmebAlphaFromRunA(bad, sha256Hex, sha256Hex(bad))).toThrow(
      /alpha/,
    );
    expect(LMEB_RUN_A_SHA256).toMatch(/^[0-9a-f]{64}$/);
  });
});
