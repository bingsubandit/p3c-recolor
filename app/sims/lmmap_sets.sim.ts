// `lmmap` beside today's fit for sets and cards job 1 did not test (decisions.md, Dec 28). Synthetic: each seed draws
// a truth (every filament's mu_t scaled and its albedo shifted) and two photos' readings straight from the model,
// each with a standard error drawn from the ones the reader stated on job 1's cards. Both fits get the same readings.
// Error: mean dE00 to the truth over recipes of the table that are not on the card. Env: CASE, SEEDS (default 8).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it, vi } from 'vitest';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { BUILTIN_SET, type FilamentSet } from '../src/lib/filaments';
import { planRecipes, predict, type Model } from '../src/lib/lightmodel/model';
import * as Sets from '../src/lib/sets';
import { planCard } from '../src/lib/calibration/card';
import { combineMeasurements } from '../src/lib/calibration/combine';
import { calibrationInputs } from '../src/lib/calibration/inputs';
import { toModelScale, type MeasuredNub } from '../src/lib/calibration/measure';
import { fitCard } from '../src/lib/calibration/runCalibration';
import { currentTable } from '../src/lib/calibration/store';
import { installMemStorage } from '../tests/helpers/memStorage';
import { SET_3A } from '../tests/helpers/set3a';

vi.mock('../src/lib/lightmodel/bake', async (orig) => ({
  ...(await orig<typeof import('../src/lib/lightmodel/bake')>()),
  bakeTable: async (_: unknown, o: { base: unknown }) => o.base,
}));
installMemStorage();

const [, , , BLACK, WHITE] = BUILTIN_SET.filaments;
const CLEAR: FilamentSet = {
  id: 'clear',
  name: 'clear',
  filaments: [
    {
      brand: 'SUNLU',
      name: 'Clear Blue',
      hex: '#2a6fd0',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    {
      brand: 'SUNLU',
      name: 'Clear Red',
      hex: '#d03a3a',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    {
      brand: 'SUNLU',
      name: 'Clear Orange',
      hex: '#f08a20',
      td: 6,
      transparency: { kind: 'tinted' as const },
    },
    { ...BLACK, calibrationOnly: true },
    { ...WHITE, calibrationOnly: true },
  ].map((f, i) => ({ ...f, slot: i + 1 })),
};
/** every `keep`th colour cell of the card is there; 1: all */
const CASES: Record<string, { set?: FilamentSet; keep: number }> = {
  clear: { set: CLEAR, keep: 1 },
  main3a: { set: SET_3A, keep: 1 },
  partial: { keep: 3 },
  builtin: { keep: 1 },
};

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

async function seeded(
  set: FilamentSet,
  keep: number,
  seed: number,
): Promise<Record<string, unknown>> {
  const rng = random(20261228 + seed);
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
    exact.flatMap((lin, index) => {
      if (index < plan.cells && index % keep) return [];
      const relSe = STATED[Math.floor(rng.uniform() * STATED.length)];
      const rel = lin.map(
        (v, c) =>
          ((v - black[c]) / (white[c] - black[c])) *
          (1 + relSe[c] * rng.normal()),
      ) as RGB;
      const read = toModelScale(rel, 'kw', bases);
      return [
        {
          index,
          raw: read,
          lin: read,
          rel,
          relSe,
          norm: 'kw' as const,
          ...bases,
        },
      ];
    }),
  );
  const combined = combineMeasurements(
    photos,
    plan.nubs.flatMap((n, i) => (n.kind === 'recipe' ? [i] : [])),
  );
  const fit = async (lmmap: boolean) => {
    vi.stubGlobal('location', { search: lmmap ? '?lmmap' : '' });
    const got = await fitCard({
      set,
      inUse: () => estimate,
      base: currentTable,
      plan,
      fitted: combined.nubs,
      accepted: new Set(combined.nubs.map((n) => n.index)),
      cardPhotos: { photos, dropped: combined.dropped },
      workers: 0,
      signal: new AbortController().signal,
    });
    vi.unstubAllGlobals();
    return got;
  };
  const today = await fit(false);
  const lmmap = await fit(true);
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
  const covered = (r: typeof today) =>
    r ? [...new Set([...r.free, ...r.references])].sort((a, b) => a - b) : [];
  const e = error(estimate);
  return {
    seed,
    today: covered(today),
    lmmap: covered(lmmap),
    references: lmmap?.references ?? [],
    estimate: e,
    errorToday: today ? error(today.res.fit.model) : e,
    errorLmmap: lmmap ? error(lmmap.res.fit.model) : e,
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

it('compares lmmap with today’s fit', async () => {
  const name = process.env.CASE ?? 'partial';
  const { set, keep } = CASES[name];
  const seeds = Number(process.env.SEEDS ?? 8);
  if (set) await Sets.saveSet(set);
  else await Sets.resetSetupForTests();
  const rows: Record<string, unknown>[] = [];
  const out = process.env.SIM_OUT ?? '.';
  mkdirSync(out, { recursive: true });
  for (let seed = 0; seed < seeds; seed++) {
    rows.push(await seeded(set ?? Sets.activeSet(), keep, seed));
    console.log(name, JSON.stringify(rows.at(-1)));
  }
  const num = (k: string) => rows.map((r) => r[k] as number);
  const minus = (a: string, b: string) =>
    paired(num(a).map((v, i) => v - num(b)[i]));
  const summary = {
    case: name,
    seeds,
    lostFilaments: rows.filter(
      (r) =>
        !(r.today as number[]).every((f) => (r.lmmap as number[]).includes(f)),
    ).length,
    lmmapMinusToday: minus('errorLmmap', 'errorToday'),
    lmmapMinusEstimate: minus('errorLmmap', 'estimate'),
    todayMinusEstimate: minus('errorToday', 'estimate'),
  };
  console.log('SUMMARY', JSON.stringify(summary));
  writeFileSync(
    join(out, `lmmap_sets_${name}.json`),
    JSON.stringify({ summary, rows }),
  );
  expect(rows).toHaveLength(seeds);
});
