// U.17 step 1, the swap check (project/research/per-filament-calibration.md, sections 1 and 3): do filaments taken from
// separate calibrations combine as well as two calibrations of one card agree with each other?
// The two independent capture pairs of the Dec 13 card (pairA, pairB) are fitted again from the committed per-photo
// readings, exactly as benchmark/calibrated.bench.ts does (that run did not keep the optics). Development data: the
// result is a spread, never an accuracy score. No photo, no LFS file.
//
// Declared before the first run:
// - swapped models: for every non-empty proper subset S of the fitted filaments, pairA's model with the filaments of
//   S taken from pairB (the shared terms are the same: both fits start from the clean estimate);
// - recipes: the 64 unprinted ones of recipes-v1, over which the reference figure was computed;
// - primary number: median dE00 of a swapped model to pairA's and to pairB's, pooled over every S and over the
//   recipes that hold a fitted filament from both sides of S;
// - criterion (fixed by the lead): "Calibrated separately" can go if that median is at most 4.0, the median between
//   pairA and pairB (data/benchmark/production/calibrated/run-2026-12-16b).
// Secondary, reported only: per S, all 64 recipes; and each swapped model against its complement.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import {
  CAPTURE_SETS,
  dE00Lin,
  fitObservations,
  readingsOf,
  summarize,
  type ListedRecipe,
  type RecipeList,
} from '../src/lib/benchmark/calibratedArm';
import {
  calibratedStart,
  resetOptimizerState,
} from '../src/lib/benchmark/arms';
import { FROZEN_FILES_V2, loadFrozen } from '../src/lib/benchmark/frozen';
import { type TargetTable } from '../src/lib/benchmark/targets';
import { planCard } from '../src/lib/calibration/card';
import {
  cleanEstimate,
  readingSes,
  runCoverage,
} from '../src/lib/calibration/cardCoverageRun';
import { fitAndBake } from '../src/lib/calibration/fit';
import { BUILTIN_SET } from '../src/lib/filaments';
import { bakeTable } from '../src/lib/lightmodel/bake';
import { planRecipes, type Model } from '../src/lib/lightmodel/model';
import {
  defaultTable,
  predictedLin,
  setTable,
  type Table,
} from '../src/lib/optimizer';

const ROOT = resolve(__dirname, '../..');
const PHOTONS = Number(process.env.PHOTONS ?? 2800);
const SMOKE = process.env.SMOKE_FIT_PHOTONS
  ? Number(process.env.SMOKE_FIT_PHOTONS)
  : null;
const OUT = resolve(process.env.SIM_OUT ?? resolve(ROOT, 'app/scratch/swap'));

it('swap check of the two Dec 13 fits', async () => {
  mkdirSync(OUT, { recursive: true });
  const frozen = loadFrozen(ROOT, FROZEN_FILES_V2);
  const targets = JSON.parse(frozen.targetsJson) as TargetTable;
  const list = JSON.parse(
    readFileSync(
      resolve(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
      'utf8',
    ),
  ) as RecipeList;
  expect(list.sample).toHaveLength(64);
  const all = [...list.card, ...list.sample];
  const plan = planCard();
  const predict = (table: Table) => {
    setTable(table);
    const out = all.map((x: ListedRecipe) =>
      predictedLin({ slots: x.c, ratios: x.r }, 90),
    );
    resetOptimizerState();
    return out;
  };

  const fits = [];
  for (const id of ['pairA', 'pairB']) {
    const cs = CAPTURE_SETS.find((s) => s.id === id)!;
    resetOptimizerState();
    const start = calibratedStart(BUILTIN_SET);
    const readings = readingsOf(targets, cs.photos);
    const cov = (
      await runCoverage(
        await cleanEstimate(BUILTIN_SET),
        plan,
        new Set(readings.map((r) => r.index)),
        ['limited', 'accepted'],
        undefined,
        {
          relSe: readingSes(
            readings.map((r) => ({
              index: r.index,
              relSe: r.relSe,
              whiteBase: start.bases.whiteBase,
              blackBase: start.bases.blackBase,
            })),
          ),
        },
      )
    ).accepted!;
    const res = await fitAndBake(
      start.model,
      fitObservations(readings, plan, start.bases),
      defaultTable,
      {
        fit: start.fitOptions(cov.calibrated, SMOKE),
        photons: PHOTONS,
        engine90: SMOKE ? { photons: SMOKE } : {},
        workers: 0,
      },
    );
    const pred = predict(res.table);
    fits.push({ id, free: cov.calibrated, model: res.fit.model, pred });
    console.log(`fitted ${id}: free ${JSON.stringify(cov.calibrated)}`);
  }
  const [a, b] = fits;
  expect(a.free).toEqual(b.free);
  const free = a.free;
  for (const k of ['rback', 'ri', 'layer', 'depth'] as const)
    expect(a.model[k]).toBe(b.model[k]);

  const limit = Math.max(...defaultTable.recipes.map((r) => r.c.length));
  const specs = planRecipes(a.model.filaments.length).specs.filter(
    (s) => s.comps.length <= limit,
  );
  const swapped = async (fromB: number[]) => {
    const model: Model = {
      ...a.model,
      filaments: a.model.filaments.map((f, i) =>
        fromB.includes(i) ? b.model.filaments[i] : f,
      ),
      ...(a.model.measuredBase
        ? {
            measuredBase: a.model.measuredBase.map((v, i) =>
              fromB.includes(i) ? b.model.measuredBase![i] : v,
            ),
          }
        : {}),
    };
    resetOptimizerState();
    const table = await bakeTable(model, {
      base: defaultTable,
      specs,
      photons: PHOTONS,
      engine90: SMOKE ? { photons: SMOKE } : {},
      workers: 0,
    });
    return predict({ ...table, filaments: defaultTable.filaments });
  };

  const subsets = Array.from({ length: (1 << free.length) - 2 }, (_, m) =>
    free.filter((_f, i) => ((m + 1) >> i) & 1),
  );
  const preds = new Map<string, Awaited<ReturnType<typeof swapped>>>();
  for (const s of subsets) preds.set(s.join(''), await swapped(s));

  const n = list.card.length;
  const unprinted = list.sample.map((_, i) => n + i);
  const dist = (x: typeof a.pred, y: typeof a.pred, idx: number[]) =>
    idx.map((i) => dE00Lin(x[i], y[i]));
  const pooled: number[] = [];
  const perSwap = subsets.map((s) => {
    const p = preds.get(s.join(''))!;
    const rest = free.filter((f) => !s.includes(f));
    const both = unprinted.filter((i) => {
      const slots = all[i].c.map((c) => c - 1);
      return (
        slots.some((f) => s.includes(f)) && slots.some((f) => rest.includes(f))
      );
    });
    const d = [...dist(p, a.pred, both), ...dist(p, b.pred, both)];
    pooled.push(...d);
    return {
      fromPairB: s,
      combinedRecipes: summarize(d),
      allUnprintedToPairA: summarize(dist(p, a.pred, unprinted)),
      allUnprintedToPairB: summarize(dist(p, b.pred, unprinted)),
      againstComplement: summarize(
        dist(p, preds.get(rest.join(''))!, unprinted),
      ),
    };
  });
  const result = {
    schema: 'calstore-swap-v1',
    photons: PHOTONS,
    smoke: SMOKE,
    free,
    targetsSha256: frozen.targetsSha256,
    primary: summarize(pooled),
    pairAvsPairB: summarize(dist(a.pred, b.pred, unprinted)),
    perSwap,
  };
  writeFileSync(`${OUT}/swap.json`, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result, null, 2));
}, 21_600_000);
