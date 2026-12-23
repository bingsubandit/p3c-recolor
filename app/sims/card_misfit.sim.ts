// Why do well-converged fits leave 5 to 6 dE00 per mixture cell on the Dec 13 card? project/research/card-misfit-2026-12.md.
//
// DIAGNOSIS ONLY on opened development data: nothing is selected, no accuracy is claimed, no product code changes.
// SET=<capture set>  TASK=fit   the misfit at the app's end points, at the owner's optics and at the crossed models,
//                               then converged fits that relax one assumption at a time; misfit-<SET>.json into SIM_OUT
//                    TASK=controls  every solid channel released alone; controls-<SET>.json
//                    TASK=release SEARCH=coord|lm PART=i/n  the app's own search with one solid channel released, and
//                               every mixture cell left out in turn; release-<SEARCH>-<SET>-<i>.json
//                    TASK=loo PART=i/n  converged fits with one solid channel released, every mixture cell left out
//                               in turn; loo-<SET>-<i>.json
// Every misfit is computed on the same cells, photons and seeds, against the same reading (the dialog's bases) unless
// the arm's name says otherwise.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import {
  calibratedStart,
  resetOptimizerState,
} from '../src/lib/benchmark/arms';
import {
  CAPTURE_SETS,
  fitObservations,
  readingsOf,
} from '../src/lib/benchmark/calibratedArm';
import { FROZEN_FILES_V2, loadFrozen } from '../src/lib/benchmark/frozen';
import type { TargetTable } from '../src/lib/benchmark/targets';
import { planCard } from '../src/lib/calibration/card';
import { cleanStartModel } from '../src/lib/calibration/inputs';
import { toModelScale } from '../src/lib/calibration/measure';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { BUILTIN_SET } from '../src/lib/filaments';
import {
  fitAll,
  solveMonotone,
  type Observation,
} from '../src/lib/lightmodel/calibrate';
import {
  engineChannel,
  engineModel,
  engineObs,
} from '../src/lib/lightmodel/engine';
import { levenbergMarquardt } from '../src/lib/lightmodel/leastSquares';
import {
  cloneModel,
  modelFromJson,
  type Model,
  type ModelJson,
} from '../src/lib/lightmodel/model';

const ROOT = resolve(__dirname, '../..');
const OUT = resolve(process.env.SIM_OUT ?? '/tmp/card-misfit');
/** the confirmation draws of fit_guard.sim.ts, never seen by a fit */
const CONFIRM_PHOTONS = 60000;
const CONFIRM_SEED = 770011;
/** the release mode scores hundreds of fits, on the same confirmation seeds */
const RELEASE_PHOTONS = 20000;
const FIT_PHOTONS = Number(process.env.PHOTONS ?? 8000);
const FIT_SEED = 4242;
const MAX_ITER = Number(process.env.ITERS ?? 15);
const SEEDS = Number(process.env.SEEDS ?? 3);
/** forward-difference step in ln mu_t and in u = -ln(1 - albedo) (FD_STEP of calibrate.ts) */
const FD = 0.1;
const U_MAX = 11.5;
const LN_BOX = Math.log(32);
const Y = 2;
const BLUE = 2;

const isMix = (o: Observation) => o.slots.length > 1;
const key = (f: number, c: number) => `${f}:${c}`;

/** one channel of one wall */
const wall = (
  m: Model,
  o: Pick<Observation, 'slots' | 'ratios'>,
  c: number,
  n: number,
  seed: number,
) => {
  const em = engineModel(m);
  return engineChannel(em, engineObs(em, o.slots, o.ratios), c, n, seed).value;
};

/** the albedo of f in channel c whose solid wall reads `target` */
function anchor(m: Model, f: number, c: number, target: number, n: number) {
  const em = engineModel(m);
  const o = engineObs(em, [f], [1]);
  const u = solveMonotone(
    (x) => {
      em.filaments[f].alb[c] = 1 - Math.exp(-x);
      return engineChannel(em, o, c, n, FIT_SEED + 1000).value - target;
    },
    -Math.log(1 - Math.min(0.99999, Math.max(0.001, m.filaments[f].alb[c]))),
    0,
    U_MAX,
    () => 1e-4,
    30,
  );
  return 1 - Math.exp(-u);
}

type Targets = RGB[];
/** `m` with every albedo re-inverted so that its solid walls read `t`; channels in `skip` keep their albedo */
function anchored(m: Model, t: Targets, skip = new Set<string>()): Model {
  const out = cloneModel(m);
  t.forEach((q, f) =>
    q.forEach((v, c) => {
      if (!skip.has(key(f, c)))
        out.filaments[f].alb[c] = anchor(out, f, c, v, CONFIRM_PHOTONS);
    }),
  );
  return out;
}

/** per cell: dE00, signed Lab error (model minus reading) and the model's linear RGB, on the confirmation draws */
function score(m: Model, obs: Observation[], photons = CONFIRM_PHOTONS) {
  const cells = obs.map((o, i) => {
    const lin = [0, 1, 2].map((c) =>
      wall(m, o, c, photons, CONFIRM_SEED + 7 * i + c),
    ) as RGB;
    const p = linToLab(lin);
    const q = linToLab(o.measuredLin);
    return { de: deltaE00(p, q), d: p.map((v, k) => v - q[k]), lin };
  });
  const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
  return {
    mix: mean(cells.filter((_, i) => isMix(obs[i])).map((x) => x.de)),
    solid: mean(
      cells
        .filter((_, i) => !isMix(obs[i]) && obs[i].slots[0] < 3)
        .map((x) => x.de),
    ),
    cells,
  };
}

interface Relax {
  /** (filament, channel) albedos that are free instead of inverted from the solid reading */
  freeAlb?: string[];
  /** solid cells are observations with a residual, not only constraints */
  softSolids?: boolean;
  /** shared terms that are free */
  shared?: ('rback' | 'ri')[];
  maxIter?: number;
}

/** converged least squares (sum of dE00^2 of the cells) over ln mu_t and whatever `relax` frees, common random numbers */
function converge(
  start: Model,
  obs: Observation[],
  t: Targets,
  relax: Relax = {},
) {
  const m = cloneModel(start);
  const nF = m.filaments.length;
  const free = new Set(relax.freeAlb ?? []);
  const shared = relax.shared ?? [];
  const mu = Array.from({ length: 3 * nF }, (_, k) => [
    Math.floor(k / 3),
    k % 3,
  ]);
  const al = mu.filter(([f, c]) => free.has(key(f, c)));
  const logit = (v: number) => Math.log(v / (1 - v));
  const x0 = [
    ...mu.map(([f, c]) => Math.log(m.filaments[f].mut[c])),
    ...al.map(([f, c]) =>
      Math.min(U_MAX, -Math.log(1 - m.filaments[f].alb[c])),
    ),
    ...shared.map((s) => logit(m[s])),
  ];
  const used = obs.filter((o) => isMix(o) || relax.softSolids);
  const labs = used.map((o) => linToLab(o.measuredLin));
  const pred = used.map(() => [0, 0, 0]);
  const cur = x0.map(() => NaN);
  const evalCells = (touch: Set<string>) => {
    used.forEach((o, i) => {
      for (let c = 0; c < 3; c++)
        if (o.slots.some((s) => touch.has(key(s, c))))
          pred[i][c] = wall(m, o, c, FIT_PHOTONS, FIT_SEED + 7 * i + c);
    });
  };
  const moveTo = (x: number[]) => {
    const touch = new Set<string>();
    const sharedMoved = x.some(
      (v, k) => k >= mu.length + al.length && v !== cur[k],
    );
    shared.forEach((s, k) => {
      m[s] = 1 / (1 + Math.exp(-x[mu.length + al.length + k]));
    });
    al.forEach(([f, c], k) => {
      if (x[mu.length + k] === cur[mu.length + k]) return;
      m.filaments[f].alb[c] = 1 - Math.exp(-x[mu.length + k]);
      touch.add(key(f, c));
    });
    mu.forEach(([f, c], k) => {
      if (x[k] === cur[k] && !sharedMoved) return;
      m.filaments[f].mut[c] = Math.exp(x[k]);
      if (!free.has(key(f, c)))
        m.filaments[f].alb[c] = anchor(m, f, c, t[f][c], FIT_PHOTONS);
      touch.add(key(f, c));
    });
    x.forEach((v, k) => (cur[k] = v));
    evalCells(touch);
  };
  const residual = (x: number[]) => {
    moveTo(x);
    return pred.flatMap((p, i) => {
      const a = linToLab(p as RGB);
      const d = a.map((v, k) => v - labs[i][k]);
      const len = Math.hypot(...d);
      const w = len > 1e-9 ? deltaE00(a, labs[i]) / len : 1;
      return d.map((v) => w * v);
    });
  };
  const bound = (k: number, s: 1 | -1) =>
    k < mu.length
      ? x0[k] + s * LN_BOX
      : k < mu.length + al.length
        ? s > 0
          ? U_MAX
          : 0
        : s * 5;
  const res = levenbergMarquardt(x0, {
    lo: x0.map((_, k) => bound(k, -1)),
    hi: x0.map((_, k) => bound(k, 1)),
    maxIter: relax.maxIter ?? MAX_ITER,
    fdStep: FD,
    residual,
  });
  moveTo(res.x);
  return { model: m, iterations: res.iterations, stop: res.stop };
}

const describe = (m: Model) => ({
  mut: m.filaments.map((f) => f.mut),
  alb: m.filaments.map((f) => f.alb),
  rback: m.rback,
  ri: m.ri,
});

async function setup() {
  const cs = CAPTURE_SETS.find((s) => s.id === process.env.SET);
  if (!cs) throw new Error(`unknown capture set ${process.env.SET}`);
  const targets = JSON.parse(
    loadFrozen(ROOT, FROZEN_FILES_V2).targetsJson,
  ) as TargetTable;
  resetOptimizerState();
  const start = calibratedStart(BUILTIN_SET);
  const plan = planCard();
  const readings = readingsOf(targets, cs.photos);
  const obsWith = (bases: typeof start.bases): Observation[] => [
    ...fitObservations(readings, plan, bases),
    ...[plan.refs.black!, plan.refs.white!].map((i, k) => ({
      slots: plan.nubs[i].recipe.slots.map((s) => s - 1),
      ratios: [1],
      angle: 90,
      measuredLin: toModelScale(k ? [1, 1, 1] : [0, 0, 0], 'kw', bases) as RGB,
    })),
  ];
  // the dialog frees all five filaments on every one of these sets (fit-guard-2026-12.md, part 1)
  const free = [0, 1, 2, 3, 4];
  const generic = await cleanStartModel(start.model, BUILTIN_SET, free);
  const owner = modelFromJson(
    (
      JSON.parse(
        readFileSync(
          resolve(ROOT, 'project/calibrations/owner-p3c-2026-12-10.json'),
          'utf8',
        ),
      ) as { model: ModelJson }
    ).model,
  );
  const obs = obsWith(start.bases);
  const ownerObs = obsWith({
    whiteBase: owner.measuredBase?.[4],
    blackBase: owner.measuredBase?.[3],
  });
  const solids = (o: Observation[]): Targets =>
    [0, 1, 2, 3, 4].map(
      (f) => o.find((x) => !isMix(x) && x.slots[0] === f)!.measuredLin,
    );
  const ownBase = owner.measuredBase as Targets;
  const card = solids(obs);
  /** the card's solid readings with yellow's blue channel from the owner's earlier prints */
  const cardYb = card.map((q) => [...q] as RGB);
  cardYb[Y][BLUE] = ownBase[Y][BLUE];
  const withShared = (m: Model, s: Model): Model => ({
    ...cloneModel(m),
    rback: s.rback,
    ri: s.ri,
    layer: s.layer,
    depth: s.depth,
  });
  return {
    cs,
    start,
    free,
    generic,
    owner,
    obs,
    ownerObs,
    card,
    cardYb,
    ownBase,
    withShared,
    readings,
  };
}

async function fit(controls: boolean) {
  const s = await setup();
  const { obs, card, cardYb, ownBase, generic, owner, withShared } = s;
  const G = generic;
  const O = owner;
  const out: Record<string, unknown> = {
    set: s.cs.id,
    recipes: obs.map((o) => ({ slots: o.slots, ratios: o.ratios })),
    rawYellowBlue: s.readings.find((r) => r.index === 1)?.rel[BLUE],
    shared: { generic: describe(G), owner: describe(O) },
  };
  const arms: Record<string, unknown> = {};
  out.arms = arms;
  const put = (name: string, m: Model, extra = {}, o = obs) => {
    const r = score(m, o);
    arms[name] = { ...r, ...extra, optics: describe(m) };
    writeFileSync(
      `${OUT}/${controls ? 'controls' : 'misfit'}-${s.cs.id}.json`,
      JSON.stringify(out),
    );
    console.log(s.cs.id, name, 'done', Math.round(performance.now() / 1000));
  };
  const OG = withShared(O, G);
  const GO = withShared(G, O);
  // A. evaluation only
  if (!controls) {
    put('eval estimate', anchored(G, card));
    put('eval owner, as calibrated, owner bases', O, {}, s.ownerObs);
    put('eval owner, as calibrated', O);
    put('eval owner mu, owner shared, card solids', anchored(O, card));
    put('eval owner mu, owner shared, card solids but Yb', anchored(O, cardYb));
    put('eval owner mu, generic shared, owner solids', anchored(OG, ownBase));
    put('eval owner mu, generic shared, card solids', anchored(OG, card));
    put(
      'eval owner mu, generic shared, card solids but Yb',
      anchored(OG, cardYb),
    );
    put('eval estimate mu, owner shared, card solids', anchored(GO, card));
    // B. the app's own fit, and with the one solid channel replaced
    const obsYb = obs.map((o) =>
      !isMix(o) && o.slots[0] === Y ? { ...o, measuredLin: cardYb[Y] } : o,
    );
    for (let k = 0; k < SEEDS; k++) {
      const opts = { ...s.start.fitOptions(s.free), seed: 11 + 101 * k };
      for (const search of ['coord', 'lm'] as const) {
        put(`app ${search} s${k}`, fitAll(G, obs, { ...opts, search }).model);
        put(
          `app ${search}, Yb from owner s${k}`,
          fitAll(G, obsYb, { ...opts, search }).model,
        );
      }
      put(
        `app lm from owner mu s${k}`,
        fitAll(OG, obs, { ...opts, search: 'lm' }).model,
      );
    }
  }
  // C. converged fits, one assumption relaxed at a time, from both starts
  const run = (name: string, m: Model, t: Targets, relax: Relax = {}) => {
    const r = converge(m, obs, t, relax);
    put(name, r.model, { iterations: r.iterations, stop: r.stop });
    return r.model;
  };
  const Yb = key(Y, BLUE);
  const hard = run('fit hard, from estimate', G, card);
  // an albedo of 0 has no slope to leave by, so the released yellow blue starts inside
  const seeAlb = cloneModel(hard);
  seeAlb.filaments[Y].alb[BLUE] = 0.5;
  if (!controls) {
    run('fit hard, from owner mu', OG, card);
    run('fit hard, owner shared, from estimate', GO, card);
    run('fit hard, owner shared, from owner mu', O, card);
    run('fit hard, rback and ri free', hard, card, { shared: ['rback', 'ri'] });
    run(
      'fit Yb free, from estimate',
      { ...G, filaments: anchored(G, cardYb).filaments },
      card,
      { freeAlb: [Yb] },
    );
    run('fit Yb free, from owner mu', anchored(OG, cardYb), card, {
      freeAlb: [Yb],
    });
    run('fit Yb free, owner shared', anchored(O, cardYb), card, {
      freeAlb: [Yb],
    });
    run('fit Yb free, rback and ri free', anchored(OG, cardYb), card, {
      freeAlb: [Yb],
      shared: ['rback', 'ri'],
    });
    const cmy = [0, 1, 2].flatMap((f) => [0, 1, 2].map((c) => key(f, c)));
    run('fit solids as observations', seeAlb, card, {
      freeAlb: cmy,
      softSolids: true,
    });
    return;
  }
  // controls: every other solid channel released alone, from the hard optimum
  for (let f = 0; f < 4; f++)
    for (let c = 0; c < 3; c++) {
      const from = key(f, c) === Yb ? seeAlb : hard;
      run(`release ${'CMYK'[f]}${'rgb'[c]}`, from, card, {
        freeAlb: [key(f, c)],
      });
    }
}

/**
 * Converged fits of the app's own model and objective cells (mixtures and solids, each weighed equally, sum of squared
 * dE00), started at the estimate, with one more parameter each: one solid albedo that is no longer inverted from its
 * reading but free, its cell still counting in the misfit. Fold -1 fits every cell, fold i leaves mixture i out.
 */
async function loo() {
  const s = await setup();
  const { obs, card, generic } = s;
  const [part, parts] = (process.env.PART ?? '0/1').split('/').map(Number);
  const mixes = obs.flatMap((o, i) => (isMix(o) ? [i] : []));
  const folds = [-1, ...mixes].filter((_, k) => k % parts === part);
  const all = [0, 1, 2].flatMap((f) => [0, 1, 2].map((c) => key(f, c)));
  const Yb = key(Y, BLUE);
  const shared: Relax['shared'] = ['rback', 'ri'];
  // the main comparison first, so that a job that runs out of time still has it for every fold
  const arms: [string, Relax][] = [
    ['hard', {}],
    [`free ${Yb}`, { freeAlb: [Yb] }],
    ...all
      .filter((k) => k !== Yb)
      .map((k): [string, Relax] => [`free ${k}`, { freeAlb: [k] }]),
    ['hard, shared free', { shared }],
    [`free ${Yb}, shared free`, { freeAlb: [Yb], shared }],
  ];
  const rows: unknown[] = [];
  for (const [name, relax] of arms)
    for (const fold of folds) {
      const r = converge(
        generic,
        obs.filter((_, i) => i !== fold),
        card,
        { ...relax, softSolids: true },
      );
      rows.push({
        arm: name,
        fold,
        cells: score(r.model, obs).cells,
        optics: describe(r.model),
        stop: r.stop,
      });
      writeFileSync(
        `${OUT}/loo-${s.cs.id}-${part}.json`,
        JSON.stringify({
          set: s.cs.id,
          recipes: obs.map((o) => ({ slots: o.slots, ratios: o.ratios })),
          rows,
        }),
      );
      console.log(
        s.cs.id,
        name,
        'fold',
        fold,
        Math.round(performance.now() / 1000),
      );
    }
}

/**
 * The app's own search (SEARCH) with one solid channel released: the channel's reading is replaced by each of four other
 * targets, and the target with the lowest misfit is kept. That misfit counts the mixtures it was fitted to and the C, M
 * and Y solids against their ORIGINAL readings, each cell once, so the release has to pay for the solid it no longer
 * meets. Fold -1 fits every cell; fold i leaves mixture i out and records the error there.
 */
async function release() {
  const s = await setup();
  const { obs, card, generic } = s;
  const search = process.env.SEARCH as 'coord' | 'lm';
  const [part, parts] = (process.env.PART ?? '0/1').split('/').map(Number);
  const opts = { ...s.start.fitOptions(s.free), search, seed: 11 };
  const mixes = obs.flatMap((o, i) => (isMix(o) ? [i] : []));
  const folds = [-1, ...mixes].filter((_, k) => k % parts === part);
  const colour = (o: Observation) => isMix(o) || o.slots[0] < 3;
  const one = (fold: number, f: number, c: number, target: number) => {
    const train = obs
      .filter((_, i) => i !== fold)
      .map((o) =>
        !isMix(o) && o.slots[0] === f
          ? {
              ...o,
              measuredLin: o.measuredLin.map((v, k) =>
                k === c ? target : v,
              ) as RGB,
            }
          : o,
      );
    const r = score(fitAll(generic, train, opts).model, obs, RELEASE_PHOTONS);
    const de = r.cells.map((x) => x.de);
    return {
      target,
      de,
      loss: de.reduce(
        (a, v, i) => a + (i !== fold && colour(obs[i]) ? v : 0),
        0,
      ),
    };
  };
  const hard = new Map(
    folds.map((k) => [k, one(k, Y, BLUE, card[Y][BLUE])] as const),
  );
  const rows: unknown[] = [];
  const all = [0, 1, 2].flatMap((f) => [0, 1, 2].map((c) => [f, c]));
  // yellow's blue first: a job that runs out of time still has the main comparison for every fold
  for (const [f, c] of [
    [Y, BLUE],
    ...all.filter(([f, c]) => f !== Y || c !== BLUE),
  ]) {
    // a reading at the floor has no scale of its own: reflectances from 1 to 8 %; else half to twice the reading
    const grid =
      card[f][c] <= 1e-5
        ? [0.01, 0.02, 0.04, 0.08]
        : [0.5, Math.SQRT1_2, Math.SQRT2, 2].map((q) =>
            Math.min(0.98, q * card[f][c]),
          );
    for (const fold of folds) {
      const h = hard.get(fold)!;
      const tried = grid.map((t) => one(fold, f, c, t));
      const best = tried.reduce((a, b) => (b.loss < a.loss ? b : a), h);
      rows.push({
        channel: `${'CMY'[f]}${'rgb'[c]}`,
        fold,
        hard: h,
        best,
        tried: tried.map((x) => [x.target, x.loss]),
      });
      writeFileSync(
        `${OUT}/release-${search}-${s.cs.id}-${part}.json`,
        JSON.stringify({
          set: s.cs.id,
          search,
          recipes: obs.map((o) => ({ slots: o.slots, ratios: o.ratios })),
          rows,
        }),
      );
    }
    console.log(
      s.cs.id,
      search,
      'channel',
      f,
      c,
      Math.round(performance.now() / 1000),
    );
  }
}

it('card misfit', async () => {
  mkdirSync(OUT, { recursive: true });
  if (process.env.TASK === 'loo') await loo();
  else if (process.env.TASK === 'release') await release();
  else await fit(process.env.TASK === 'controls');
});
