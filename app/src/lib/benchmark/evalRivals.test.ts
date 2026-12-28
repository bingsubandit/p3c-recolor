// Regression of the other-methods path of the evaluation tools on job 1: the frozen predictions of
// `predictRivals` and the summary of `compareRivals` must give the table of
// project/research/fair-comparison-2026-12-28.md (its numbers: data/benchmark/production/eval-2b/fair-comparison/
// results.json). Committed readings only; no photo is opened.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../color';
import { BUILTIN_SET } from '../filaments';
import {
  compareRivals,
  formulaVerdict,
  predictRivals,
  rivalFilaments,
  verdictOf,
  type CardCell,
  type RivalPrediction,
} from './evalRivals';
import { CONVENTION_PRIMARY, LIN_FLOOR, relativeTo } from './score';

const PROD = resolve(__dirname, '../../../../data/benchmark/production');
const load = (f: string) => JSON.parse(readFileSync(resolve(PROD, f), 'utf8'));
const mean = (a: number[]) => a.reduce((s, x) => s + x, 0) / a.length;
const PAIRS = {
  pairA: ['APC_0056.dng', 'APC_0060.dng'],
  pairB: ['APC_0057.dng', 'APC_0059.dng'],
};

const lab = (rel: RGB) =>
  linToLab(
    rel.map((v, c) =>
      Math.max(
        LIN_FLOOR,
        v * (CONVENTION_PRIMARY.bW[c] - CONVENTION_PRIMARY.bK[c]) +
          CONVENTION_PRIMARY.bK[c],
      ),
    ) as RGB,
  );

describe('the other methods on job 1', () => {
  it('words', () => {
    expect(verdictOf({ lo: -2, hi: -0.1 })).toBe('ahead');
    expect(verdictOf({ lo: 0.1, hi: 2 })).toBe('behind');
    expect(verdictOf({ lo: -1, hi: 0.1 })).toBe('tie');
    expect(formulaVerdict(['ahead', 'ahead'])).toBe('ahead');
    expect(formulaVerdict(['ahead', 'tie'])).toBe('tie');
    expect(formulaVerdict(['ahead', 'behind'])).toBe('behind');
  });

  it('gives the table of the fair-comparison note', () => {
    const want = load('eval-2b/fair-comparison/results.json');
    const s = load('eval-2b/score-backing-assumed/job1_score.json');
    const readings = load('eval-2b/score-backing-assumed/readings.json')
      .combined;
    const v2 = load('eval-2b/freeze-3/recipes-v2.json');
    const recipes: { c: number[]; r: number[] }[] = [
      ...v2.unseen,
      ...v2.repeats,
    ].map((q) => ({ c: q.c, r: q.r }));
    const measured: RGB[] = [];
    for (const n of ['A', 'B'] as const)
      for (const x of readings[n])
        measured[s.cellRecipe[n][Number(x.cell.slice(4)) - 1]] = x.rel;

    const piece = load('pieces.json').pieces.find(
      (p: { pieceId: string }) => p.pieceId === 'card-2026-12-13',
    );
    const targets = load('targets/dec13/targets-v4.json');
    const cardCells = (photos: string[]): CardCell[] =>
      targets.regions.map(
        (g: {
          regionId: string;
          perPhoto: { photo: string; rel: RGB }[];
        }) => {
          const q = piece.regions.find(
            (r: { regionId: string }) => r.regionId === g.regionId,
          ).recipeIntended;
          const obs = g.perPhoto.filter((o) => photos.includes(o.photo));
          return {
            c: q.comps,
            r: q.ratios,
            rel: [0, 1, 2].map((k) => mean(obs.map((o) => o.rel[k]))) as RGB,
          };
        },
      );
    const got = predictRivals({
      ...rivalFilaments(BUILTIN_SET),
      black: 4,
      white: 5,
      captureSets: Object.fromEntries(
        Object.entries(PAIRS).map(([k, v]) => [k, cardCells(v)]),
      ),
      recipes: recipes.slice(0, 28),
    });
    const errors = (p: RivalPrediction) =>
      p.lin.map((x, i) =>
        deltaE00(lab(measured[i]), lab(relativeTo(x, p.refK, p.refW)!)),
      );
    const blind = Object.fromEntries(
      Object.entries(got.withoutCalibration).map(([k, p]) => [k, errors(p)]),
    );
    const withCard = Object.fromEntries(
      Object.keys(got.withCalibration.pairA).map((k) => {
        const [a, b] = Object.values(got.withCalibration).map((x) =>
          errors(x[k]),
        );
        return [k, a.map((v, i) => (v + b[i]) / 2)];
      }),
    );
    const ours = (s.errors.lmmap as number[][][]).map((r) => mean(r.flat()));
    for (const [sub, n] of [
      ['seeded24', 24],
      ['all28', 28],
    ] as const) {
      const cut = (x: Record<string, number[]>) =>
        Object.fromEntries(
          Object.entries(x).map(([k, e]) => [k, e.slice(0, n)]),
        );
      const c = compareRivals({
        estimate: s.estimate.slice(0, n),
        calibrated: ours.slice(0, n),
        blind: cut(blind),
        withCard: cut(withCard),
        // as the note reports job 1: its published rows, stand-ins for cyan, magenta and yellow, keep their words
        standIn: false,
      });
      const same = (a: object, b: object) => {
        for (const [k, v] of Object.entries(b))
          if (typeof v === 'number')
            expect((a as Record<string, number>)[k]).toBeCloseTo(v, 6);
          else same((a as Record<string, object>)[k], v);
      };
      same(c.withoutCalibration.ours, want[sub].withoutCalibration.estimate);
      same(c.withCalibration.ours, want[sub].withCalibration.lmmap);
      // every row of the note
      for (const k of Object.keys(blind)) {
        same(c.withoutCalibration.arms[k], want[sub].withoutCalibration[k]);
        same(
          c.calibratedAgainstUncalibrated.arms[k].oursMinusTheirs,
          want.addedAfterScoring.lmmapMinusUncalibrated[sub][k],
        );
      }
      for (const k of Object.keys(withCard))
        same(c.withCalibration.arms[k], want[sub].withCalibration[k]);
      // the note's words: without calibration a tie with Prusa; calibrated, ahead of both user flows of every formula
      expect(c.withoutCalibration.arms.prusa.verdict).toBe('tie');
      expect(c.formulas).toEqual({
        bambu: 'ahead',
        prusa: 'ahead',
        pp_yn2: 'ahead',
        imagemap: 'ahead',
      });
      expect(c.withCalibration.arms['prusa-refit:a'].mark).toBe(
        'not as shipped',
      );
      expect(c.withCalibration.arms['prusa-refit:a'].verdict).toBeUndefined();
    }
  }, 600_000);
});
