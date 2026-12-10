// Global P3C v2 refit: G1 form (shared deposit d, no dark patch), black's optics FREE, on print V V1 (skins and tiles) +
// V2 (tiles, T frame) + the Dec 3 top-down wedge, by the deterministic route only (adding-doubling for 1D stacks, the
// 2D cell solver for the K10W90 skins: CELL_COARSE in stage 1, CELL_FAST after). No Monte Carlo row, no photons.
// Written 2026-12-10 before any fit value was computed; V2 was scored once on 2026-12-10 and is fitting data from here.
//
// DATA (honest evaluation): V1, V2 (T frame), wedge only. Never: calibration check print, model test print, Prusa
// holdout, TK prints, plate A'. Nothing is scored on a locked set; "residuals" below are fit residuals.
//
// Modes (PMODE), every file under SIM_OUT:
//   start   VARIANT=real|frozen|synth|synth0  START=<g1|prior|lhs0|lhs1|lhs2...>  one staged fit -> start-<variant>-<tag>.json.
//           real = K free; frozen = K frozen at the shipped values (G1 as before, the same data); synth = real windows,
//           readings synthesised from a known truth with Lab noise (seed 1), synth0 the same noise-free.
//   select  VARIANT=...  SIM_IN|SHARDS = dir with the start files: lowest cost = optimum, confirmed when >= 2 starts end
//           within CONFIRM_TOL cost units; writes selected-<variant>.json (parameters, sd, row table, recovery table).
//   profile VARIANT=real D=<deposit>  SIM_IN = dir with selected-real.json (+ start files): refit with d fixed.
//   profmerge  SIM_IN = dir with selected-real.json and profile-*.json: profile interval of d (chi2 threshold).
//   edge    VARIANT=real  the 1D replacement of the tile windows against the window kernel (Monte Carlo, EDGE_PHOTONS).
import { execSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { deltaE00, type RGB } from '../src/lib/color';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import { evalRequest } from '../src/lib/calibration/fitv2/evalcore';
import {
  hybridEval,
  newHybridState,
} from '../src/lib/calibration/fitv2/hybriddriver';
import { obsResidual } from '../src/lib/calibration/fitv2/obsfn';
import { lhsStarts } from '../src/lib/calibration/fitv2/multistart';
import {
  applyStartParams,
  buildLayout,
  natural,
  nuisanceAt,
  orientOf,
  photoKey,
  startVector,
} from '../src/lib/calibration/fitv2/params';
import { fitV2Sync } from '../src/lib/calibration/fitv2/run';
import type {
  FitV2Options,
  FitV2Result,
} from '../src/lib/calibration/fitv2/types';
import type { ObservationV2 } from '../src/lib/calibration/v3/types';
import { blackVWindows } from '../src/lib/calibration/blackV/plan';
import { windowKernel } from '../src/lib/calibration/blackV/predict';
import { CELL_FAST } from '../src/lib/lightmodel/v2/hybrid';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import { shippedV2 } from './plateALib';
import {
  loadV,
  refObservations,
  predictDet,
  top1d,
  routeCounts,
  synthesize,
  vObservations,
  wedgeObservations,
} from './globalRefitLib';

const env = process.env;
const ROOT = join(process.cwd(), '..');
const PMODE = env.PMODE ?? 'start';
const VARIANT = env.VARIANT ?? 'real';
const OUT = env.SIM_OUT ?? env.OUT ?? 'scratch_tmp';
const IN = env.SIM_IN ?? env.SHARDS ?? OUT;
const CONFIRM_TOL = Number(env.CONFIRM_TOL ?? 0.5);
const MAXIT1 = Number(env.MAXIT1 ?? 40);
const MAXIT2 = Number(env.MAXIT2 ?? 80);
const readJson = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const write = (name: string, o: unknown) => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), JSON.stringify(o));
};

// ---- model, data, truth ----
const base = (): ModelV2 => ({ ...shippedV2(), dark: [] });
const FREE_REAL = [0, 1, 2, 3, 4];
const FREE_FROZEN = [0, 1, 2, 4];
const free = (v: string) => (v === 'frozen' ? FREE_FROZEN : FREE_REAL);
const fitOpts = (v: string): FitV2Options => ({
  blackModel: 'patch',
  free: free(v),
  interior: 'cavity',
  raw: { F: true, T: true },
  general: { deposit: 'shared' },
  multiStart: false,
  hybrid: { cell: true },
});

/** The G1 optimum of the V1 fit (committed meta of predictions-G1.json): C, Y, W optics and deposit; K, M frozen. */
function g1Params(): Record<string, number> {
  const meta = readJson(
    join(ROOT, 'project/test-prints/black-V/post-V1/predictions-G1.json'),
  ).meta as {
    filaments: { mut: number[]; alb: number[] }[];
    deposit: number;
  };
  const p: Record<string, number> = { deposit: meta.deposit };
  for (const f of [0, 2, 4])
    for (let c = 0; c < 3; c++) {
      p[`mut:${f}:${c}`] = meta.filaments[f].mut[c];
      p[`alb:${f}:${c}`] = meta.filaments[f].alb[c];
    }
  return p;
}

/** Truth of the synthetic check: shipped optics (the prior centres) with C, M, Y, W mut x1.25, K mut x1.6 and alb x0.6, d 0.008. */
function synthTruth(): ModelV2 {
  const m = base();
  const fil = m.filaments.map((f, i) => ({
    ...f,
    mut: f.mut.map((x) => x * (i === 3 ? 1.6 : 1.25)) as RGB,
    alb: (i === 3 ? f.alb.map((x) => x * 0.6) : [...f.alb]) as RGB,
  }));
  return { ...m, filaments: fil, deposit: 0.008 };
}

interface Data {
  obs: ObservationV2[];
  wedgeSigma: number;
}
function realData(): Data {
  const s = loadV(ROOT);
  const w = wedgeObservations(ROOT);
  const obs = [
    ...vObservations(s.plan, [0], (x) => s.v1[x.id]),
    ...vObservations(s.plan, [1], (x) => s.v2[x.id]),
    ...w.obs,
    ...refObservations(
      s.plan,
      (piece, photo) => !(piece === 1 && photo === 'F'),
      (x) => (x.piece === 0 ? s.v1[x.id] : s.v2[x.id]),
    ),
  ];
  return { obs, wedgeSigma: w.sigma };
}
function dataOf(v: string): Data {
  const d = realData();
  if (v === 'synth' || v === 'synth0')
    return {
      ...d,
      obs: synthesize(
        synthTruth(),
        d.obs,
        v === 'synth',
        Number(env.NOISE_SEED ?? 1),
        env.NOISE_ONLY as 'ratio' | 'single' | undefined,
      ),
    };
  return d;
}

// ---- fitting ----
const stages = (full: boolean) =>
  (full
    ? [
        { photons: 4000, maxIter: MAXIT1, seedOffset: 0 },
        { photons: 40000, maxIter: MAXIT2, maxReject: 8, seedOffset: 1 },
      ]
    : [{ photons: 40000, maxIter: MAXIT2, maxReject: 8, seedOffset: 1 }]
  ).map((s) => ({ ...s }));

function runFit(
  obs: ObservationV2[],
  v: string,
  startParams: Record<string, number>,
  full: boolean,
  fixParams?: Record<string, number>,
): FitV2Result {
  const counts = routeCounts(base(), obs);
  if (counts.mc || counts.gap || counts.tail)
    throw new Error(`non-deterministic rows: ${JSON.stringify(counts)}`);
  return fitV2Sync(base(), obs, {
    ...fitOpts(v),
    staged: { stages: stages(full), stageRejects: 2 },
    startParams,
    ...(fixParams ? { fixParams } : {}),
  });
}

/** Parameters of a start by tag (natural values by key). */
function startFor(v: string, tag: string, obs: ObservationV2[]) {
  if (tag === 'g1') return g1Params();
  if (tag === 'prior') return { deposit: 0.01 };
  const m = /^lhs(\d+)$/.exec(tag);
  if (m) {
    const layout = buildLayout(base(), obs, fitOpts(v) as never);
    const k = Number(m[1]);
    const x = lhsStarts(layout, startVector(layout), k + 1, 20261210)[k];
    return Object.fromEntries(
      layout.defs.map((d, j) => [d.key, natural(d, x[j])]),
    );
  }
  throw new Error(`unknown START ${tag}`);
}

interface Row {
  id: string;
  unit: string;
  view: string;
  backing: string;
  depthMm: number;
  labMeas: number[];
  labPred: number[];
  dE00: number;
  r: number[];
}
const unitLabel = (
  id: string,
): { unit: string; backing: string; depth: number } => {
  const s = loadV(ROOT);
  if (id.startsWith('B:bare:'))
    return { unit: 'wedge bare', backing: id.slice(-1), depth: 0 };
  const w = blackVWindows(s.plan).find((x) => x.id === id.replace(/^R/, ''));
  if (w)
    return {
      unit: w.unit === undefined ? 'reference' : s.plan.units[w.unit].label,
      backing: w.backing,
      depth: w.depthMm ?? 0,
    };
  const m = /^B:(\w+):([\d.]+):([KW])$/.exec(id)!;
  return { unit: `wedge ${m[1]}`, backing: m[3], depth: Number(m[2]) };
};
const labels = new Map<string, ReturnType<typeof unitLabel>>();
const labelOf = (id: string) => {
  if (!labels.has(id)) labels.set(id, unitLabel(id));
  return labels.get(id)!;
};

/** Cost, residual rows and Lab values at natural parameters (one deterministic pass, CELL_FAST). */
function tableAt(
  obs: ObservationV2[],
  v: string,
  params: Record<string, number>,
) {
  const m0 = base();
  const layout = buildLayout(m0, obs, fitOpts(v) as never);
  const eng = new Engine(m0, obs, layout);
  const x = startVector(layout);
  applyStartParams(layout, x, params);
  const hy = newHybridState({ cell: true, cellOptions: CELL_FAST });
  const gen = eng.evaluate(x, 40000, 0, true);
  let st = gen.next();
  while (!st.done) {
    const g = hybridEval(hy, st.value);
    let s = g.next();
    while (!s.done) s = g.next(evalRequest(s.value));
    st = gen.next(s.value);
  }
  const ev = st.value;
  const nu = nuisanceAt(layout, x);
  const rows: Row[] = obs.map((o, i) => {
    const pk = photoKey(o);
    const row = eng.rows[i];
    const out = obsResidual({
      raw: o.raw,
      refRaw: o.ref ? { k: o.ref.k.raw, w: o.ref.w.raw } : undefined,
      sigma: o.sigma,
      Rx: ev.values[row.s],
      RK: row.k >= 0 ? ev.values[row.k] : undefined,
      RW: row.w >= 0 ? ev.values[row.w] : undefined,
      gamma: nu.gamma(pk),
      sx: nu.sheen(pk, o.orient),
      sK: o.ref ? nu.sheen(pk, orientOf(o.ref.k.geometry)) : 0,
      sW: o.ref ? nu.sheen(pk, orientOf(o.ref.w.geometry)) : 0,
      gain: [0, 1, 2].map((c) => nu.gain(pk, c)) as RGB,
      offset: [0, 1, 2].map((c) => nu.offset(pk, c)) as RGB,
    });
    const l = labelOf(o.id);
    return {
      id: o.id,
      unit: l.unit,
      view: o.id.startsWith('B:')
        ? 'wedge'
        : o.id.startsWith('R')
          ? 'ref' + o.id[1]
          : o.id[0],
      backing: l.backing,
      depthMm: l.depth,
      labMeas: out.labMeas.map((q) => +q.toFixed(2)),
      labPred: out.labPred.map((q) => +q.toFixed(2)),
      dE00: +deltaE00(out.labPred, out.labMeas).toFixed(3),
      r: [...out.r].map((q) => +q.toFixed(3)),
    };
  });
  let cost = 0;
  for (const q of ev.r) cost += 0.5 * q * q;
  let chi2Data = 0;
  for (let i = 0; i < 3 * obs.length; i++) chi2Data += ev.r[i] ** 2;
  return { cost, chi2Data, nData: 3 * obs.length, rows, layout };
}

const med = (a: number[]) => {
  const s = [...a].sort((p, q) => p - q);
  return s.length ? s[s.length >> 1] : NaN;
};

const gitSha = () => {
  try {
    return execSync('git rev-parse HEAD').toString().trim();
  } catch {
    return 'unknown';
  }
};

function endpoint(
  f: FitV2Result,
  tag: string,
  v: string,
  obs: ObservationV2[],
  wedgeSigma: number,
  seconds: number,
) {
  const params = f.params!;
  const t = tableAt(obs, v, params);
  return {
    variant: v,
    tag,
    cost: f.cost,
    costAtTable: t.cost,
    chi2Data: t.chi2Data,
    nData: t.nData,
    stopReason: f.stopReason,
    converged: f.converged,
    stages: f.stages,
    boundActive: f.boundActive,
    params,
    posteriorSd: f.posteriorSd,
    deposit: f.model.deposit ?? 0,
    ri: f.model.ri,
    kOptics: { mut: f.model.filaments[3].mut, alb: f.model.filaments[3].alb },
    filaments: f.model.filaments,
    wedgeSigma,
    nObs: obs.length,
    seconds,
    appCommit: env.APP_COMMIT ?? gitSha(),
    rows: t.rows,
  };
}

it.runIf(PMODE === 'start')(
  'one start of one variant',
  async () => {
    const tag = env.START!;
    const { obs, wedgeSigma } = dataOf(VARIANT);
    const t0 = Date.now();
    const f = runFit(obs, VARIANT, startFor(VARIANT, tag, obs), true);
    write(
      `start-${VARIANT}-${tag}${env.NOISE_SEED ? `-n${env.NOISE_SEED}` : ''}${env.NOISE_ONLY ? `-${env.NOISE_ONLY}` : ''}.json`,
      endpoint(f, tag, VARIANT, obs, wedgeSigma, (Date.now() - t0) / 1000),
    );
    process.stderr.write(
      `START ${VARIANT} ${tag} cost ${f.cost} stop ${f.stopReason} d ${f.model.deposit} K mut ${f.model.filaments[3].mut} alb ${f.model.filaments[3].alb} t ${(Date.now() - t0) / 1000}s\n`,
    );
  },
  21_600_000,
);

type Endpt = ReturnType<typeof endpoint>;
const loadStarts = (v: string): Endpt[] =>
  readdirSync(IN)
    .filter((f) => f.startsWith(`start-${v}-`) && f.endsWith('.json'))
    .map((f) => readJson(join(IN, f)) as Endpt);

it.runIf(PMODE === 'select')('select and confirm the optimum', async () => {
  const eps = loadStarts(VARIANT).sort((a, b) => a.cost! - b.cost!);
  if (!eps.length) throw new Error('no start files');
  const best = eps[0];
  const within = eps.filter((e) => e.cost! - best.cost! <= CONFIRM_TOL);
  const keys = [
    'deposit',
    'mut:3:0',
    'mut:3:1',
    'mut:3:2',
    'alb:3:0',
    'alb:3:1',
    'alb:3:2',
  ];
  const spread = Object.fromEntries(
    keys.map((k) => [
      k,
      Math.max(...within.map((e) => e.params[k] ?? NaN)) -
        Math.min(...within.map((e) => e.params[k] ?? NaN)),
    ]),
  );
  let recovery: unknown;
  if (VARIANT.startsWith('synth')) {
    const tr = synthTruth();
    const tv: Record<string, number> = { deposit: 0.008 };
    for (const f of [0, 1, 2, 3, 4])
      for (let c = 0; c < 3; c++) {
        tv[`mut:${f}:${c}`] = tr.filaments[f].mut[c];
        tv[`alb:${f}:${c}`] = tr.filaments[f].alb[c];
      }
    recovery = Object.keys(best.params)
      .filter((k) => k in tv)
      .map((k) => ({
        key: k,
        truth: tv[k],
        recovered: best.params[k],
        sd: best.posteriorSd[k],
        zScore: (best.params[k] - tv[k]) / best.posteriorSd[k],
        perStart: eps.map((e) => ({
          tag: e.tag,
          value: e.params[k],
          cost: e.cost,
        })),
      }));
  }
  write(`selected-${VARIANT}.json`, {
    variant: VARIANT,
    selected: best.tag,
    confirmed: within.length >= 2,
    confirmedBy: within.map((e) => e.tag),
    confirmTol: CONFIRM_TOL,
    costs: eps.map((e) => ({
      tag: e.tag,
      cost: e.cost,
      stop: e.stopReason,
      d: e.deposit,
    })),
    spreadAmongConfirming: spread,
    best,
    recovery,
  });
  process.stderr.write(
    `SELECT ${VARIANT} best ${best.tag} cost ${best.cost} confirmedBy ${within.map((e) => e.tag)} costs ${JSON.stringify(eps.map((e) => [e.tag, +e.cost!.toFixed(3)]))}\n`,
  );
});

it.runIf(PMODE === 'profile')(
  'profile point of d',
  async () => {
    const d = Number(env.D);
    const sel = readJson(join(IN, `selected-${VARIANT}.json`)).best as Endpt;
    const { obs, wedgeSigma } = dataOf(VARIANT);
    const t0 = Date.now();
    const starts = [
      sel.params,
      ...loadStarts(VARIANT).map((e) => e.params),
    ].slice(0, 3);
    let best: FitV2Result | undefined;
    for (const p of starts) {
      const f = runFit(obs, VARIANT, { ...p, deposit: d }, false, {
        deposit: d,
      });
      if (!best || (f.cost ?? Infinity) < (best.cost ?? Infinity)) best = f;
    }
    const e = endpoint(
      best!,
      `d${d}`,
      VARIANT,
      obs,
      wedgeSigma,
      (Date.now() - t0) / 1000,
    );
    write(`profile-${VARIANT}-${d}.json`, { ...e, rows: undefined, fixedD: d });
    process.stderr.write(
      `PROFILE d ${d} cost ${best!.cost} stop ${best!.stopReason}\n`,
    );
  },
  21_600_000,
);

/** Student t quantile (Abramowitz and Stegun 26.7.5) for the F(1, nu) threshold, nu >= 20. */
const tq975 = (nu: number) => {
  const z = 1.959964;
  return (
    z +
    (z ** 3 + z) / (4 * nu) +
    (5 * z ** 5 + 16 * z ** 3 + 3 * z) / (96 * nu ** 2)
  );
};

it.runIf(PMODE === 'profmerge')('profile interval of d', async () => {
  const sel = readJson(join(IN, `selected-${VARIANT}.json`)).best as Endpt;
  const pts = readdirSync(IN)
    .filter((f) => f.startsWith(`profile-${VARIANT}-`))
    .map((f) => readJson(join(IN, f)) as Endpt & { fixedD: number })
    .sort((a, b) => a.fixedD - b.fixedD);
  const pFree = Object.keys(sel.params).length;
  const pBound = (sel.boundActive ?? []).length;
  const nData = sel.nData;
  const pEff = pFree - pBound;
  const nu = nData - pEff;
  const phi = sel.chi2Data / nu;
  const F = tq975(nu) ** 2;
  const curve = [
    ...pts.map((p) => ({ d: p.fixedD, cost: p.cost!, k: p.kOptics })),
    { d: sel.deposit, cost: sel.cost!, k: sel.kOptics },
  ].sort((a, b) => a.d - b.d);
  const dChi = (c: number) => 2 * (c - sel.cost!);
  const interval = (thr: number) => {
    const at = (dir: 1 | -1) => {
      const i0 = curve.findIndex((c) => c.d === sel.deposit);
      let prev = curve[i0];
      for (let i = i0 + dir; i >= 0 && i < curve.length; i += dir) {
        const cur = curve[i];
        if (dChi(cur.cost) > thr) {
          const fr =
            (thr - dChi(prev.cost)) / (dChi(cur.cost) - dChi(prev.cost));
          return prev.d + fr * (cur.d - prev.d);
        }
        prev = cur;
      }
      return null; // not reached inside the grid: open end
    };
    return { lo: at(-1), hi: at(1) };
  };
  const out = {
    optimum: { d: sel.deposit, cost: sel.cost },
    sdLaplace: sel.posteriorSd.deposit,
    nData,
    pFree,
    pBound,
    pEff,
    nu,
    phiHat: phi,
    F95: F,
    threshold2cost: { nominalPhi1: F, withPhiHat: F * phi },
    interval95: { nominalPhi1: interval(F), withPhiHat: interval(F * phi) },
    curve: curve.map((c) => ({ ...c, delta2cost: dChi(c.cost) })),
  };
  write('profile-d-interval.json', out);
  process.stderr.write(
    `PROFMERGE ${JSON.stringify(out.interval95)} phi ${phi} F ${F}\n`,
  );
});

it.runIf(PMODE === 'truth')('cost at the synthetic truth', async () => {
  const tr = synthTruth();
  const params: Record<string, number> = { deposit: tr.deposit as number };
  for (const f of [0, 1, 2, 3, 4])
    for (let c = 0; c < 3; c++) {
      params[`mut:${f}:${c}`] = tr.filaments[f].mut[c];
      params[`alb:${f}:${c}`] = tr.filaments[f].alb[c];
    }
  const { obs } = dataOf(VARIANT);
  const t = tableAt(obs, VARIANT, params);
  process.stderr.write(
    `TRUTH ${VARIANT} cost ${t.cost} chi2Data ${t.chi2Data} by view ${JSON.stringify(
      Object.fromEntries(
        ['F', 'T', 'wedge', 'refF', 'refT'].map((v) => [
          v,
          t.rows
            .filter((r) => r.view === v)
            .reduce((a, r) => a + r.r.reduce((x, y) => x + y * y, 0), 0),
        ]),
      ),
    )}\n`,
  );
});

it.runIf(PMODE === 'edge')(
  'edge check: 1D replacement of tile windows against the window kernel',
  async () => {
    const s = loadV(ROOT);
    const photons = Number(env.EDGE_PHOTONS ?? 400000);
    const selFile = join(IN, 'selected-real.json');
    const m = base();
    if (existsSync(selFile)) {
      const best = readJson(selFile).best as Endpt;
      m.filaments = best.filaments;
      m.deposit = best.deposit;
      m.ri = best.ri;
    }
    const ws = blackVWindows(s.plan).filter(
      (w) => w.feature === 'tile' || w.feature === 'bare',
    );
    const rows = ws.map((w) => {
      const k = windowKernel(s.plan, w);
      const slot = w.backing === 'K' ? s.plan.refK : s.plan.refW;
      const oneD = predictDet(m, k.recipe, top1d(slot, w.depthMm ?? 0));
      const mc = predictObs(m, k.recipe, k.geometry, { photons, seed: 7 });
      const l1 = oneD,
        l2 = mc.value;
      return {
        id: w.id,
        oneD: l1,
        mc: l2,
        mcSd: mc.variance.map((x) => Math.sqrt(x)),
        relDiff: [0, 1, 2].map((c) => (l1[c] - l2[c]) / l2[c]),
      };
    });
    write('edge-check.json', rows);
    process.stderr.write(
      `EDGE max rel diff ${Math.max(...rows.flatMap((r) => r.relDiff.map(Math.abs)))} median ${med(rows.flatMap((r) => r.relDiff.map(Math.abs)))}\n`,
    );
  },
  21_600_000,
);
