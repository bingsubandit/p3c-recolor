// Two checks before released calibrations are recalculated with `lmmap`
// (project/research/lmmap-recalc-prereg-2026-12-29.md, written before the first run). Env: CASE, SEEDS (default 8).
//  refit-*: a saved fit of today's method against `lmmap` on every reading, same readings; mean dE00 to the truth over
//    recipes off the card.
//  reader-*: the card of calibration/recalculate.slow.test.ts, with noise: `lmmap` on true readings (what a
//    recalculation gives) against `lmmap` on readings 1.2 times too bright (what was saved); the test's error, the
//    median dE00 over the true readings of the colour cells.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { deltaE00, linToHex, linToLab, type RGB } from '../src/lib/color';
import type { FilamentSet } from '../src/lib/filaments';
import { planRecipes, predict, type Model } from '../src/lib/lightmodel/model';
import { fitAll } from '../src/lib/lightmodel/calibrate';
import * as Sets from '../src/lib/sets';
import { planCard } from '../src/lib/calibration/card';
import { measureCard } from '../src/lib/calibration/cardMeasure';
import { combineMeasurements } from '../src/lib/calibration/combine';
import { calibrationInputs } from '../src/lib/calibration/inputs';
import { buildObservations } from '../src/lib/calibration/observations';
import { toModelScale, type MeasuredNub } from '../src/lib/calibration/measure';
import { fitCard } from '../src/lib/calibration/runCalibration';
import { currentTable } from '../src/lib/calibration/store';
import { renderScene } from '../tests/helpers/cardScene';
import '../tests/helpers/oldTable';
import { installMemStorage } from '../tests/helpers/memStorage';
import { SET_3A } from '../tests/helpers/set3a';

vi.mock('../src/lib/lightmodel/bake', async (orig) => ({
  ...(await orig<typeof import('../src/lib/lightmodel/bake')>()),
  bakeTable: async (_: unknown, o: { base: unknown }) => o.base,
}));
installMemStorage();

/** the standard errors job 1's reader stated, per patch and photo (relative to the references) */
const STATED: RGB[] = (
  JSON.parse(
    readFileSync(
      resolve(
        __dirname,
        '../../data/benchmark/production/targets/dec13/targets-v4.json',
      ),
      'utf8',
    ),
  ) as { regions: { perPhoto: { relSe?: RGB }[] }[] }
).regions.flatMap((r) => r.perPhoto.flatMap((p) => (p.relSe ? [p.relSe] : [])));

function random(seed: number) {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () =>
    Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
  return { uniform, normal };
}

const wall = (m: Model, slots: number[], ratios: number[]) =>
  predict(
    m,
    slots.map((s) => s - 1),
    ratios,
    90,
    4000,
  ) as RGB;

interface Readings {
  fitted: MeasuredNub[];
  photos: MeasuredNub[][];
  dropped: Parameters<typeof fitCard>[0]['cardPhotos']['dropped'];
}

async function fit(
  set: FilamentSet,
  estimate: Model,
  r: Readings,
  lmmap: boolean,
  everyReading?: boolean,
) {
  vi.stubGlobal('location', { search: lmmap ? '?lmmap' : '' });
  const got = await fitCard({
    set,
    everyReading,
    inUse: () => estimate,
    base: currentTable,
    plan: planCard(),
    fitted: r.fitted,
    accepted: new Set(r.fitted.map((n) => n.index)),
    cardPhotos: { photos: r.photos, dropped: r.dropped },
    workers: 0,
    signal: new AbortController().signal,
  });
  vi.unstubAllGlobals();
  return got;
}
type Run = Awaited<ReturnType<typeof fit>>;
const covered = (r: Run) =>
  r ? [...new Set([...r.free, ...r.references])].sort((a, b) => a - b) : [];

async function refit(set: FilamentSet, seed: number) {
  const rng = random(20261229 + seed);
  const plan = planCard();
  const estimate = Sets.composeModel(set);
  const truth: Model = {
    ...estimate,
    filaments: estimate.filaments.map((f) => {
      const scale = Math.exp(0.3 * rng.normal());
      return {
        mut: f.mut.map((v) => v * scale * Math.exp(0.1 * rng.normal())) as RGB,
        alb: f.alb.map((v) =>
          Math.min(0.999, Math.max(0.01, v + 0.05 * rng.normal())),
        ) as RGB,
      };
    }),
  };
  const { bases } = calibrationInputs(estimate, set);
  const white = bases.whiteBase ?? [1, 1, 1];
  const black = bases.blackBase ?? [0, 0, 0];
  const exact = plan.nubs.map((n) =>
    wall(truth, n.recipe.slots, n.recipe.ratios),
  );
  const photos: MeasuredNub[][] = [0, 1].map(() =>
    exact.map((lin, index) => {
      const relSe = STATED[Math.floor(rng.uniform() * STATED.length)];
      const rel = lin.map(
        (v, c) =>
          ((v - black[c]) / (white[c] - black[c])) *
          (1 + relSe[c] * rng.normal()),
      ) as RGB;
      const read = toModelScale(rel, 'kw', bases);
      return {
        index,
        raw: read,
        lin: read,
        rel,
        relSe,
        norm: 'kw' as const,
        ...bases,
      };
    }),
  );
  const combined = combineMeasurements(
    photos,
    plan.nubs.flatMap((n, i) => (n.kind === 'recipe' ? [i] : [])),
  );
  const readings = { fitted: combined.nubs, photos, dropped: combined.dropped };
  const saved = await fit(set, estimate, readings, false);
  const again = await fit(set, estimate, readings, true, true);
  const onCard = new Set(
    plan.nubs.map((n) =>
      JSON.stringify([n.recipe.slots.map((s) => s - 1), n.recipe.ratios]),
    ),
  );
  const all = planRecipes(set.filaments.length).specs.filter(
    (s) => !onCard.has(JSON.stringify([s.comps, s.ratios])),
  );
  const held = all.filter((_, i) => i % Math.ceil(all.length / 60) === 0);
  const error = (model: Model) =>
    held.reduce((sum, s) => {
      const slots = s.comps.map((c) => c + 1);
      return (
        sum +
        deltaE00(
          linToLab(wall(model, slots, s.ratios)),
          linToLab(wall(truth, slots, s.ratios)),
        )
      );
    }, 0) / held.length;
  return {
    seed,
    fittedSaved: covered(saved),
    fittedAgain: covered(again),
    references: again?.references ?? [],
    a: error(again!.res.fit.model),
    b: error(saved!.res.fit.model),
  };
}

async function reader(set: FilamentSet, coloursOnly: boolean, seed: number) {
  const plan = planCard();
  const estimate = Sets.composeModel(set);
  const references = [plan.refs.black!, plan.refs.white!].map(
    (i) => plan.nubs[i].recipe.slots[0] - 1,
  );
  const truth: Model = {
    ...estimate,
    filaments: estimate.filaments.map((f, i) => ({
      alb: [...f.alb] as RGB,
      mut: f.mut.map((v) =>
        coloursOnly && references.includes(i) ? v : v * 1.3,
      ) as RGB,
    })),
  };
  const { image, corners } = renderScene(plan, {
    width: 2400,
    height: 700,
    size: 0.875,
    noise: 2,
    seed: seed + 1,
    cells: plan.nubs
      .slice(0, plan.cells)
      .map((n) => linToHex(wall(truth, n.recipe.slots, n.recipe.ratios))),
  });
  const cov = Array.from({ length: 8 }, (_, i) =>
    Array.from({ length: 8 }, (_, j) => (i === j ? 0.09 : 0)),
  );
  const honest = measureCard(
    { image, corners, cornerCov: cov, missing: { black: false, white: false } },
    plan,
    calibrationInputs(estimate, set).bases,
  ).nubs;
  const biased = honest.map((n) => ({
    ...n,
    lin: n.lin.map((v) => v * 1.2) as RGB,
    ...(n.rel ? { rel: n.rel.map((v) => v * 1.2) as RGB } : {}),
  }));
  const of = async (read: MeasuredNub[]) => {
    const c = combineMeasurements([read]);
    return (await fit(
      set,
      estimate,
      { fitted: c.nubs, photos: [read], dropped: c.dropped },
      true,
    ))!;
  };
  const fresh = await of(honest);
  const old = await of(biased);
  const obs = buildObservations(
    plan,
    honest.filter((n) => n.index < plan.cells),
  );
  const error = (model: Model) => {
    const d = fitAll(model, obs, {
      free: [],
      fixedAlbedo: true,
      photons: 4000,
    }).after.sort((a, b) => a - b);
    return d[d.length >> 1];
  };
  return {
    seed,
    fittedFresh: covered(fresh),
    fittedOld: covered(old),
    references: fresh.references,
    a: error(fresh.res.fit.model),
    b: error(old.res.fit.model),
  };
}

/** mean, standard deviation and 95 % t interval of paired differences */
function paired(d: number[]) {
  const n = d.length;
  const mean = d.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(d.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  // Student t, 0.975, n - 1 degrees of freedom
  const t = [12.71, 4.3, 3.18, 2.78, 2.57, 2.45, 2.36, 2.31, 2.26, 2.23, 2.2];
  const half = ((t[n - 2] ?? 2.1) * sd) / Math.sqrt(n);
  return { n, mean, sd, ci95: [mean - half, mean + half] };
}

it('checks recalculation under lmmap', async () => {
  const name = process.env.CASE ?? 'refit-builtin';
  const [kind, which] = name.split('-');
  const seeds = Number(process.env.SEEDS ?? 8);
  if (which === 'main3a') await Sets.saveSet(SET_3A);
  else await Sets.resetSetupForTests();
  const set = which === 'main3a' ? SET_3A : Sets.activeSet();
  const rows: { a: number; b: number }[] = [];
  const out = process.env.SIM_OUT ?? '.';
  mkdirSync(out, { recursive: true });
  for (let seed = 0; seed < seeds; seed++) {
    rows.push(
      kind === 'refit'
        ? await refit(set, seed)
        : await reader(set, which === 'colours', seed),
    );
    console.log(name, JSON.stringify(rows.at(-1)));
  }
  const summary = {
    case: name,
    seeds,
    meanA: rows.reduce((s, r) => s + r.a, 0) / seeds,
    meanB: rows.reduce((s, r) => s + r.b, 0) / seeds,
    aMinusB: paired(rows.map((r) => r.a - r.b)),
  };
  console.log('SUMMARY', JSON.stringify(summary));
  writeFileSync(
    join(out, `lmmap_recalc_${name}.json`),
    JSON.stringify({ summary, rows }),
  );
  expect(rows).toHaveLength(seeds);
  // a recalculation from true readings is better than what a too bright reader saved, by more than the seed spread
  if (kind === 'reader') expect(summary.aMinusB.ci95[1]).toBeLessThan(0);
});
