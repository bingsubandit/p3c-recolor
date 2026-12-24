// Focus calibration card gate: is a reduced card for a swapped filament good enough to build?
// Pre-registration: project/research/focus-card-gate-2026-12.md. Synthetic data only.
//
// GATE_MODE=run   CLASS=<class> R0=<first run> R1=<one past last>  writes run_<class>_<i>.json into SIM_OUT
// GATE_MODE=sd    SHARDS=<dir>  the blinded re-estimate: paired sd, failures and required n only (never a mean)
// GATE_MODE=final SHARDS=<dir>  applies the pre-registered rules, writes focus_card_gate.json into SIM_OUT
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { deltaE00, labToLin, linToLab, type RGB } from '../src/lib/color';
import { CARD_MIXES, hash53 } from '../src/lib/calibration/card';
import {
  canonicalDesign,
  canonicalOrder,
} from '../src/lib/calibration/cardCanon';
import {
  coverageOf,
  MU_PRIOR_SD,
  PHOTO_SD_DE00,
  sensitivityRows,
  SIGMA_MODEL_PRIOR,
} from '../src/lib/calibration/cardCoverage';
import { studentUpper } from '../src/lib/calibration/guards';
import { FIT_ROUNDS } from '../src/lib/calibration/inputs';
import { filamentId } from '../src/lib/calibration/library';
import { mix } from '../src/lib/calibration/print';
import {
  BUILTIN_SET,
  modelFromSet,
  opaqueDarkSlot,
  setRoles,
  type FilamentSet,
  type SetFilament,
} from '../src/lib/filaments';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { fitAll, type Observation } from '../src/lib/lightmodel/calibrate';
import { engineModel } from '../src/lib/lightmodel/engine';
import { invertFilamentEngine } from '../src/lib/lightmodel/engineInvert';
import { cloneModel, type Model } from '../src/lib/lightmodel/model';
import { bakeGeometry } from '../src/lib/lightmodel/v2/backing';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { recipeKey } from '../src/lib/optimizer';
import type { Recipe } from '../src/lib/types';
import { installMemStorage } from '../tests/helpers/memStorage';

installMemStorage();

// ---- pre-registered constants --------------------------------------------------------------------------
export const CLASSES = [
  'swap1',
  'translucent',
  'swap2',
  'black',
  'eight',
] as const;
type Class = (typeof CLASSES)[number];
const ARMS = ['full', 'pooled', 'fixed', 'estimate'] as const;
type Arm = (typeof ARMS)[number];
/** full-card rms dE00 of the pilot, the operating point of the margin */
const PILOT_FULL_RMS = 2.5;
/** non-inferiority margin: how much one photo's repeatability, added in quadrature, raises the full-card error */
const MARGIN = Math.hypot(PILOT_FULL_RMS, PHOTO_SD_DE00) - PILOT_FULL_RMS;
const ALPHA = 0.05;
const POWER = 0.8;
const N_FIRST = 20;
const N_MAX = 400;
/** the arms whose failed fit fails a class (`fixed` is descriptive) */
const DECIDING: Arm[] = ['full', 'pooled', 'estimate'];
const SEED_BASE = 5_000_000;
const SEED_STEP = 10_000;
const TRUTH_SEED = 20261222;
const SCORE_SEED = 20261223;
const TRUTH_PHOTONS = 60000;
const SCORE_PHOTONS = 30000;
export const seedOf = (c: Class, i: number) =>
  SEED_BASE + SEED_STEP * CLASSES.indexOf(c) + i;

// ---- filaments (invented hex / TD) ---------------------------------------------------------------------
type F = [name: string, hex: string, td: number];
const EXTRA: F[] = [
  ['Orange', '#f07010', 3.5],
  ['Green', '#30a040', 3],
  ['Blue', '#1848b0', 2],
];
const SWAP: Record<number, F[]> = {
  1: [
    ['Sky', '#1090c8', 3],
    ['DeepBlue', '#1040a0', 2],
    ['Teal', '#008878', 3],
  ],
  2: [
    ['Red', '#d02020', 3],
    ['Purple', '#703090', 2.5],
    ['Pink', '#e86090', 5],
  ],
  3: [
    ['Lemon', '#f0e030', 4],
    ['Orange', '#f07010', 3.5],
    ['Green', '#30a040', 3],
  ],
};
const TRANSLUCENT: Record<number, F> = {
  1: ['GlassCyan', '#30a8d8', 12],
  2: ['GlassRed', '#d83040', 12],
  3: ['GlassYellow', '#e8d030', 12],
};
const BLACKS: F[] = [
  ['Coal', '#161616', 0.6],
  ['Jet', '#101010', 0.4],
  ['Graphite', '#282828', 1.2],
];
const SWAP8: Record<number, F[]> = {
  1: [
    ['Sky', '#1090c8', 3],
    ['Teal', '#008878', 3],
    ['Turquoise', '#10b0b0', 4],
  ],
  2: [
    ['Red', '#d02020', 3],
    ['Purple', '#703090', 2.5],
    ['Pink', '#e86090', 5],
  ],
  3: [
    ['Lemon', '#f0e030', 4],
    ['Gold', '#d8b020', 3],
    ['Cream', '#f0e0a0', 5],
  ],
  6: [
    ['Amber', '#f0a000', 3],
    ['Brown', '#805030', 2],
    ['Coral', '#f06850', 4],
  ],
  7: [
    ['Lime', '#90d020', 4],
    ['Olive', '#808030', 2],
    ['Mint', '#60d0a0', 5],
  ],
  8: [
    ['Navy', '#182878', 1.5],
    ['Violet', '#5838a8', 2.5],
    ['Azure', '#2070e0', 3],
  ],
};

// ---- cards ---------------------------------------------------------------------------------------------
const named = ([name, hex, td]: F, slot: number): SetFilament => ({
  slot,
  name,
  hex,
  td,
});
const setOf = (id: string, fs: SetFilament[]): FilamentSet => ({
  id,
  name: id,
  filaments: fs,
});
const BASE5 = BUILTIN_SET.filaments.map((f) => ({ ...f, optics: undefined }));

/** old set, new set and the swapped slots (1-based) of run `i` of a class */
export function scenario(c: Class, i: number) {
  const three = [1, 2, 3];
  const old =
    c === 'eight'
      ? [...BASE5, ...EXTRA.map((f, k) => named(f, 6 + k))]
      : [...BASE5];
  const repl = new Map<number, F>();
  if (c === 'swap1') {
    const s = three[i % 3];
    repl.set(s, SWAP[s][Math.floor(i / 3) % 3]);
  } else if (c === 'translucent') {
    const s = three[i % 3];
    repl.set(s, TRANSLUCENT[s]);
  } else if (c === 'swap2') {
    const p = [
      [1, 2],
      [1, 3],
      [2, 3],
    ][i % 3];
    for (const s of p) repl.set(s, SWAP[s][Math.floor(i / 3) % 3]);
  } else if (c === 'black') repl.set(4, BLACKS[i % 3]);
  else {
    const s = [1, 2, 3, 6, 7, 8][i % 6];
    repl.set(s, SWAP8[s][Math.floor(i / 6) % 3]);
  }
  const next = old.map((f) =>
    repl.has(f.slot) ? named(repl.get(f.slot)!, f.slot) : f,
  );
  return {
    old: setOf('old', old),
    next: setOf('next', next),
    changed: [...repl.keys()],
  };
}

const roles = (set: FilamentSet) => ({
  K: opaqueDarkSlot(set)!,
  W: setRoles(set).white!,
});
const pure = (s: number): Recipe => ({ slots: [s], ratios: [1] });

/** the production card: the material-space design's cells, then the K and W references */
export function fullCard(set: FilamentSet): Recipe[] {
  const { K, W } = roles(set);
  const d = canonicalDesign(
    { filaments: set.filaments, dark: K, white: W },
    CARD_MIXES,
  );
  return [...d.cells.map((x) => x.recipe), pure(K), pure(W)];
}

/** one focus card (6 cells and the K and W references) for the changed slot `f` */
export function focusCard(set: FilamentSet, f: number): Recipe[] {
  const { K, W } = roles(set);
  const colours = canonicalOrder(
    set.filaments.filter((x) => x.slot !== K && x.slot !== W),
  ).map((x) => x.slot);
  let cells: Recipe[];
  if (f === K)
    cells = [
      mix(K, 0.15, W),
      mix(K, 0.45, W),
      mix(K, 0.3, W),
      ...colours.slice(0, 3).map((o) => mix(K, 0.15, o)),
    ];
  else {
    const at = colours.indexOf(f);
    const others = [1, 2].map((k) => colours[(at + k) % colours.length]);
    cells = [
      pure(f),
      mix(f, 0.4, W),
      mix(f, 0.2, W),
      mix(K, 0.3, f),
      ...others.map((o) => mix(f, 0.5, o)),
    ];
  }
  return [...cells, pure(K), pure(W)];
}

/** unseen mixes: every changed filament with every other at 25 % and 60 %, and in every triple at 40/30/30 */
export function targets(
  set: FilamentSet,
  changed: number[],
  seen: (r: Recipe) => boolean,
): Recipe[] {
  const all = set.filaments.map((f) => f.slot);
  const out = new Map<string, Recipe>();
  const add = (r: Recipe) => {
    if (!seen(r)) out.set(recipeKey(r), r);
  };
  for (const f of changed) {
    for (const o of all)
      if (o !== f) for (const r of [0.25, 0.6]) add(mix(f, r, o));
    for (const a of all)
      for (const b of all)
        if (a < b && a !== f && b !== f) {
          const slots = [f, a, b].sort((x, y) => x - y);
          add({ slots, ratios: slots.map((q) => (q === f ? 0.4 : 0.3)) });
        }
  }
  return [...out.values()];
}

// ---- random draws --------------------------------------------------------------------------------------
/** standard normals of a stream named by a string (mulberry32 seeded by hash53, Box-Muller) */
function normals(key: string) {
  let a = parseInt(hash53(key).slice(-8), 16) >>> 0;
  const u = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
}

/** the identity of a printed mixture: filament names and ratios (not slots) */
const matKey = (set: FilamentSet, r: Recipe) =>
  r.slots
    .map((s, k) => `${set.filaments[s - 1].name}:${r.ratios[k].toFixed(3)}`)
    .sort()
    .join('+');

const simulate = (m: Model, r: Recipe, photons: number, seed: number) => {
  const e = engineModel(cloneModel(m));
  const rr = { comps: r.slots.map((s) => s - 1), ratios: [...r.ratios] };
  const g = bakeGeometry(e, rr, 90);
  return [0, 1, 2].map(
    (c) =>
      runKernel(buildKernelInput(e, rr, g, c, photons, seed + c).input).value,
  ) as RGB;
};

/** `lab` moved by an isotropic Gaussian offset whose norm has rms `sd`, returned as linear RGB */
const jitter = (lab: RGB, sd: number, z: () => number) =>
  lab.map((x) => x + (sd / Math.sqrt(3)) * z()) as RGB;

// ---- one run -------------------------------------------------------------------------------------------
/**
 * The truth: every filament's ln mu_t is off the estimate by an independent N(0, MU_PRIOR_SD^2) per channel, its
 * albedo re-inverted so that the solid wall still shows the published colour.
 */
function truthOf(estimate: Model, names: string[], seed: number): Model {
  const truth = cloneModel(estimate);
  for (const [i, name] of names.entries()) {
    const z = normals(`${seed}|filament|${name}`);
    truth.filaments[i].mut = estimate.filaments[i].mut.map(
      (v) => v * Math.exp(MU_PRIOR_SD * z()),
    ) as RGB;
    truth.filaments[i].alb = invertFilamentEngine(
      truth,
      i,
      estimate.measuredBase![i],
      { seed: 5, mcTarget: 0.3 } as never,
    ).alb;
  }
  return truth;
}

export function runOne(c: Class, i: number) {
  const seed = seedOf(c, i);
  const { old, next, changed } = scenario(c, i);
  const t0 = Date.now();
  const estOld = modelFromSet(old, { seed: ESTIMATE_SEED });
  const estNew = modelFromSet(next, { seed: ESTIMATE_SEED });
  // one truth per filament name: the unchanged filaments are the same object in both sets
  const truthOld = truthOf(
    estOld,
    old.filaments.map((f) => f.name),
    seed,
  );
  const truthNew = truthOf(
    estNew,
    next.filaments.map((f) => f.name),
    seed,
  );
  truthNew.filaments = truthNew.filaments.map((x, k) =>
    changed.includes(k + 1) ? x : truthOld.filaments[k],
  );

  const truthLab = new Map<string, RGB>();
  /** what the printed mixture really looks like: simulated truth plus the model discrepancy of that mixture */
  const real = (truth: Model, set: FilamentSet, r: Recipe, withDisc = true) => {
    const id = matKey(set, r);
    let lab = truthLab.get(id);
    if (!lab) {
      lab = linToLab(simulate(truth, r, TRUTH_PHOTONS, TRUTH_SEED));
      truthLab.set(id, lab);
    }
    if (!withDisc || r.slots.length < 2) return lab;
    return jitter(lab, SIGMA_MODEL_PRIOR.sigma, normals(`${seed}|disc|${id}`));
  };
  /** readings of a card: one photo per cell. `card` keeps a second print of the same mixture independent */
  const read = (
    truth: Model,
    set: FilamentSet,
    card: Recipe[],
    seenTimes = new Map<string, number>(),
  ): Observation[] => {
    const { K, W } = roles(set);
    return card.map((r) => {
      const id = matKey(set, r);
      const n = seenTimes.get(id) ?? 0;
      seenTimes.set(id, n + 1);
      const ref =
        r.slots.length === 1 && (r.slots[0] === K || r.slots[0] === W);
      const lab = jitter(
        real(truth, set, r),
        ref ? 0 : PHOTO_SD_DE00,
        normals(`${seed}|photo|${id}|${n}`),
      );
      return {
        slots: r.slots.map((s) => s - 1),
        ratios: [...r.ratios],
        angle: 90,
        measuredLin: labToLin(lab).map((x) => Math.max(1e-4, x)) as RGB,
      };
    });
  };

  const oldCard = fullCard(old);
  const newCard = fullCard(next);
  const focus = changed.map((f) => focusCard(next, f));
  const oldObs = read(truthOld, old, oldCard);
  const fullObs = read(truthNew, next, newCard);
  const twice = new Map<string, number>();
  const focusObs = focus.flatMap((card) => read(truthNew, next, card, twice));
  const hasChanged = (slots: number[]) =>
    slots.some((s) => changed.includes(s + 1));
  const pooledObs = [
    ...oldObs.filter((o) => !hasChanged(o.slots)),
    ...focusObs.filter((o) => hasChanged(o.slots)),
  ];
  const toRecipe = (o: Observation): Recipe => ({
    slots: o.slots.map((s) => s + 1),
    ratios: [...o.ratios],
  });

  /** the production coverage gate on a list of observations: the 0-based filaments the fit may move */
  const covered = (
    set: FilamentSet,
    recipes: Recipe[],
    rows: ReturnType<typeof sensitivityRows>,
  ) => {
    const { K, W } = roles(set);
    return coverageOf(rows, {
      recipes,
      cells: recipes.length - 2,
      stage: 'accepted',
      materials: set.filaments.map((f) => ({
        slot: f.slot,
        id: filamentId(f),
        name: f.name,
      })),
      refs: { black: K, white: W },
    }).calibrated;
  };
  const fit = (start: Model, obs: Observation[], free: number[]) =>
    free.length
      ? fitAll(cloneModel(start), obs, { rounds: FIT_ROUNDS, free }).model
      : cloneModel(start);

  // the old card, calibrated as the dialog does it
  const oldRows = sensitivityRows(estOld, oldCard);
  const oldFree = covered(old, oldCard, oldRows);
  const stored = fit(estOld, oldObs, oldFree);
  // after the swap: stored optics for the unchanged filaments, the estimate for the new ones
  const start = cloneModel(estNew);
  start.filaments = start.filaments.map((x, k) =>
    changed.includes(k + 1) ? x : { ...stored.filaments[k] },
  );
  const newRows = sensitivityRows(estNew, [
    ...newCard,
    ...pooledObs.map(toRecipe),
  ]);
  /** cleanStartModel: the filaments that are fitted start from the estimate */
  const clean = (free: number[]) => ({
    ...start,
    filaments: start.filaments.map((x, k) =>
      free.includes(k) ? { ...estNew.filaments[k] } : x,
    ),
  });

  const free: Partial<Record<Arm, number[]>> = {};
  const makers: Record<Arm, () => Model> = {
    full: () => {
      free.full = covered(next, newCard, newRows);
      return fit(clean(free.full), fullObs, free.full);
    },
    pooled: () => {
      free.pooled = covered(next, pooledObs.map(toRecipe), newRows);
      return fit(clean(free.pooled), pooledObs, free.pooled);
    },
    fixed: () => {
      free.fixed = changed.map((s) => s - 1);
      return fit(clean(free.fixed), focusObs, free.fixed);
    },
    estimate: () => start,
  };
  const seen = new Set([
    ...oldCard.map((r) => matKey(old, r)),
    ...[...newCard, ...focus.flat()].map((r) => matKey(next, r)),
  ]);
  const tg = targets(next, changed, (r) => seen.has(matKey(next, r)));
  const rms = (m: Model, withDisc: boolean) =>
    Math.sqrt(
      tg.reduce(
        (a, r) =>
          a +
          deltaE00(
            linToLab(simulate(m, r, SCORE_PHOTONS, SCORE_SEED)),
            real(truthNew, next, r, withDisc),
          ) **
            2,
        0,
      ) / tg.length,
    );
  const out: Partial<Record<Arm, number>> = {};
  /** the same against the truth without the targets' model discrepancy (descriptive only) */
  const out0: Partial<Record<Arm, number>> = {};
  const failed: string[] = [];
  const seconds: Partial<Record<Arm, number>> = {};
  for (const arm of ARMS) {
    const ta = Date.now();
    try {
      const m = makers[arm]();
      const a = rms(m, true);
      const b = rms(m, false);
      if (!Number.isFinite(a) || !Number.isFinite(b))
        throw new Error('non-finite error');
      out[arm] = a;
      out0[arm] = b;
    } catch (e) {
      failed.push(`${arm}: ${String(e)}`);
    }
    seconds[arm] = (Date.now() - ta) / 1000;
  }
  return {
    class: c,
    run: i,
    seed,
    changed,
    targets: tg.length,
    cells: {
      full: newCard.length - 2,
      focus: focus.reduce((a, x) => a + x.length - 2, 0),
    },
    free: { old: oldFree, ...free },
    rms: out,
    rms0: out0,
    failed,
    seconds: { ...seconds, total: (Date.now() - t0) / 1000 },
  };
}

// ---- statistics ----------------------------------------------------------------------------------------
type Run = ReturnType<typeof runOne>;
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v: number[]) => {
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
/** one-sided upper 95 % bound of the mean */
const upper = (v: number[]) =>
  mean(v) + (studentUpper(v.length - 1, ALPHA) * sd(v)) / Math.sqrt(v.length);
/** smallest n >= N_FIRST whose paired one-sided test has 80 % power at a true difference of 0, at most N_MAX */
export function requiredN(s: number): { n: number; capped: boolean } {
  for (let n = N_FIRST; n <= N_MAX; n++) {
    const t = studentUpper(n - 1, ALPHA) + studentUpper(n - 1, 1 - POWER);
    if (n >= ((t * s) / MARGIN) ** 2) return { n, capped: false };
  }
  return { n: N_MAX, capped: true };
}
const diffs = (runs: Run[], b: Arm) =>
  runs
    .filter((r) => r.rms.pooled !== undefined && r.rms[b] !== undefined)
    .map((r) => r.rms.pooled! - r.rms[b]!);

function load(dir: string): Run[] {
  return readdirSync(dir)
    .filter((f) => /^run_.*\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(`${dir}/${f}`, 'utf8')) as Run)
    .sort((a, b) => a.seed - b.seed);
}

it('focus card gate', () => {
  const mode = process.env.GATE_MODE ?? 'run';
  const dir = process.env.SIM_OUT ?? '/tmp/focus-card-gate';
  mkdirSync(dir, { recursive: true });
  console.log(`margin ${MARGIN} dE00 (PHOTO_SD_DE00 ${PHOTO_SD_DE00})`);
  if (mode === 'run') {
    const c = process.env.CLASS as Class;
    if (!CLASSES.includes(c)) throw new Error(`CLASS ${c}`);
    const r1 = Number(process.env.R1);
    for (let i = Number(process.env.R0); i < r1; i++) {
      let r: Run;
      try {
        r = runOne(c, i);
      } catch (e) {
        r = {
          class: c,
          run: i,
          seed: seedOf(c, i),
          changed: [],
          targets: 0,
          cells: { full: 0, focus: 0 },
          free: { old: [] },
          rms: {},
          rms0: {},
          failed: DECIDING.map((arm) => `${arm}: run: ${String(e)}`),
          seconds: { total: 0 },
        };
      }
      writeFileSync(`${dir}/run_${c}_${i}.json`, JSON.stringify(r));
      // no error values in the log: the sample-size re-estimate is blinded
      console.log(
        `${c} run ${i} seed ${r.seed} failed ${r.failed.length} ${r.failed.join('; ')} seconds ${JSON.stringify(r.seconds)}`,
      );
    }
    return;
  }
  const runs = load(process.env.SHARDS!);
  const byClass = CLASSES.map((c) => ({
    c,
    all: runs.filter((r) => r.class === c),
  })).filter((x) => x.all.length);
  /** the sample size of a class, from the paired sd of its first N_FIRST runs alone */
  const sizeOf = (c: Class, all: Run[]) => {
    const s = sd(
      diffs(
        all.filter((r) => r.run < N_FIRST),
        'full',
      ),
    );
    return {
      sd: s,
      ...(c === 'eight' ? { n: N_FIRST, capped: false } : requiredN(s)),
    };
  };
  if (mode === 'sd') {
    for (const { c, all } of byClass) {
      const k = sizeOf(c, all);
      console.log(
        `${c}: n ${all.length} failed ${all.filter((r) => r.failed.length).length} paired sd (pooled - full) ${k.sd.toFixed(4)} required ${k.n} capped ${k.capped}`,
      );
    }
    return;
  }
  const result = byClass.map(({ c, all: found }) => {
    const size = sizeOf(c, found);
    const all = found.filter((r) => r.run < size.n);
    const have = new Set(all.map((r) => r.run));
    const missing = Array.from({ length: size.n }, (_, i) => i).filter(
      (i) => !have.has(i),
    );
    const full = diffs(all, 'full');
    const est = diffs(all, 'estimate');
    const failed = all.filter((r) => r.failed.length);
    const deciding = failed.filter((r) =>
      r.failed.some((f) => DECIDING.some((a) => f.startsWith(`${a}:`))),
    );
    const nonInferior = upper(full) <= MARGIN;
    const beatsEstimate = upper(est) < 0;
    const pass =
      deciding.length === 0 &&
      missing.length === 0 &&
      beatsEstimate &&
      (c === 'eight' || nonInferior);
    const arm = (a: Arm, key: 'rms' | 'rms0') => {
      const v = all.flatMap((r) =>
        r[key][a] === undefined ? [] : [r[key][a]!],
      );
      return v.length ? mean(v) : null;
    };
    return {
      class: c,
      pass,
      n: all.length,
      required: size,
      missing,
      // runs in which the coverage gate let the fit move every swapped filament
      swappedCalibrated: Object.fromEntries(
        (['full', 'pooled'] as const).map((a) => [
          a,
          all.filter((r) =>
            r.changed.every((s) => r.free[a]?.includes(s - 1)),
          ).length,
        ]),
      ),
      meanPooledMinusFull: mean(full),
      upperPooledMinusFull: upper(full),
      sdPooledMinusFull: sd(full),
      nonInferior: c === 'eight' ? 'not judged' : nonInferior,
      meanPooledMinusEstimate: mean(est),
      upperPooledMinusEstimate: upper(est),
      beatsEstimate,
      meanRms: Object.fromEntries(ARMS.map((a) => [a, arm(a, 'rms')])),
      meanRmsNoDiscrepancy: Object.fromEntries(
        ARMS.map((a) => [a, arm(a, 'rms0')]),
      ),
      failed: failed.map((r) => ({ run: r.run, why: r.failed })),
    };
  });
  console.log(JSON.stringify(result, null, 1));
  writeFileSync(
    `${dir}/focus_card_gate.json`,
    JSON.stringify({
      margin: MARGIN,
      photoSd: PHOTO_SD_DE00,
      classes: result,
      // per run, small: [class, run, full, pooled, fixed, estimate]
      runs: runs.map((r) => [
        r.class,
        r.run,
        ...ARMS.map((a) =>
          r.rms[a] === undefined ? null : Number(r.rms[a]!.toFixed(3)),
        ),
      ]),
    }),
  );
});
