// Print V, model-misfit diagnostics D1, D2 and D3 (pre-registered in project/test-prints/black-V/post-V1/README.md, "V1 model-
// misfit diagnostics"). They DIAGNOSE only: no model, parameter, bound, prior, selection, noise-rule, stop-rule or scoring change.
// V1 data only: the V2 windows are never read (the plan filter below keeps piece 0).
//
// The numerics of the model, the observations, the variants and the schedule are those of black_v_fit_predict.sim.ts, copied
// here (that script runs its tests on import and is not edited by this step); the first thing every mode checks is that the
// 1M cost at the selected optimum, seed 0, reproduces selected-<v>.json (`cost`), which would fail if a copy drifted.
//
// Inputs (SIM_IN, flat): selected-<v>.json (PMODE=select of the multi-start search) and start-<v>-<tag>.json (its endpoints).
// MEASURED=<measured-V1.json> (primary frames). DATA=<dir of V1_*_APC_*.json> (default ../data/measurements/black_v).
// Modes (PMODE), VARIANT=G1|G2:
//   resid   D1/D2 inputs: evaluate the selected optimum at PHOTONS_FINAL (default 1M, fit seed 0) with gradient; write the scaled
//           residual vector r, the Jacobian J (prior rows included), the rows' Monte Carlo variance, the window metadata and
//           the residuals of every other frame's readings (same predictions, same nuisance terms) -> resid-<v>.json.
//   grid    the D3 grid of every core profile of the variant -> grid-<v>.json: the optimum +-1, 2, 3 posterior sd (inside the
//           bounds) plus 9 points evenly over the bounds. PARAMS: G1 deposit; G2 deposit and rLoop.
//   profile PARAM=<key> POINT=<k> PASS=1|2. Pass 1: the parameter fixed at grid point k (FitV2Options.fixParams), refit (staged
//           schedule at PHOTONS_FIT, seed 0) from the optimum and from the nearest multistart endpoint -> prof1-<v>-<key>-<k>.json.
//           Pass 2 (SIM_IN also holds every prof1 file): refit from the neighbours' pass-1 solutions (final stage only), keep the
//           lowest cost of all, re-evaluate it at PHOTONS_FINAL with common seeds 0 and 1 -> prof-<v>-<key>-<k>.json.
//   reeval  POINT=opt (the optimum) or POINT=<k> with PARAM (the point's best solution from prof-...json): cost and its Monte
//           Carlo sd at PHOTONS_FINAL (set 2000000 for the pre-registered rerun) with seeds 0 and 1 -> reeval-<v>-<key|opt>-<k>-p<photons>.json.
import { execSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import type { RGB } from '../src/lib/color';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import { evalReq, fitBackend } from './backendLib';
import { costVariance } from '../src/lib/calibration/fitv2/lm';
import { obsResidual } from '../src/lib/calibration/fitv2/obsfn';
import {
  applyStartParams,
  buildLayout,
  nuisanceAt,
  orientOf,
  photoKey,
  startVector,
} from '../src/lib/calibration/fitv2/params';
import type { FitV2Result } from '../src/lib/calibration/fitv2/types';
import { SIGMA } from '../src/lib/calibration/v3/observations';
import type {
  FeatureKind,
  ObservationV2,
} from '../src/lib/calibration/v3/types';
import {
  blackVWindows,
  planBlackV,
  type BlackVPlan,
} from '../src/lib/calibration/blackV/plan';
import { windowKernel } from '../src/lib/calibration/blackV/predict';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import { shippedV2 } from './plateALib';

const env = process.env;
const PMODE = env.PMODE ?? '';
const PHOTONS_FIT = Number(env.PHOTONS_FIT ?? 64000);
const PHOTONS_FINAL = Number(env.PHOTONS_FINAL ?? 1000000);
const STAGE_OFFSETS = [0, 1299709, 2750159];
const FINAL_MAX_ITER = 60;
const FINAL_REJECTS = 8;
const inDir = () => env.SIM_IN ?? env.SHARDS ?? '.';
const outDir = () => {
  const d = env.OUT ?? env.SIM_OUT ?? 'scratch_tmp';
  mkdirSync(d, { recursive: true });
  return d;
};
const readJson = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const sh = (c: string) => execSync(c).toString().trim();

type Readings = Record<string, RGB>;

// ---- copies of black_v_fit_predict.sim.ts (variants, options, observations) ----
const GENERAL: Record<
  string,
  { deposit?: 'shared'; rLoop?: boolean } | undefined
> = {
  G1: { deposit: 'shared' },
  G2: { deposit: 'shared', rLoop: true },
};
/** The core D3 profiles of each variant (lead decision: optics-parameter profiles are deferred). */
const PROFILE_PARAMS: Record<string, string[]> = {
  G1: ['deposit'],
  G2: ['deposit', 'rLoop'],
};
const baseModel = (): ModelV2 => ({ ...shippedV2(), dark: [] });
const fitOpts = (v: string) => ({
  blackModel: 'patch' as const,
  free: [0, 2, 4],
  interior: 'cavity' as const,
  raw: { F: true, T: true },
  hybrid: false as const,
  ...(GENERAL[v] ? { general: GENERAL[v] } : {}),
});
const seeded = (obs: ObservationV2[], seed: number) =>
  obs.map((x) => ({
    ...x,
    geometry: { ...x.geometry, seedTag: 1000 + seed } as typeof x.geometry,
  }));
const stagesFor = (final: number) =>
  [
    { photons: Math.round(final / 16), maxIter: 30 },
    { photons: Math.round(final / 4), maxIter: 12 },
    { photons: final, maxIter: FINAL_MAX_ITER, maxReject: FINAL_REJECTS },
  ].map((s, i) => ({ ...s, seedOffset: STAGE_OFFSETS[i] }));
const finalStage = (photons: number) => [
  {
    photons,
    maxIter: FINAL_MAX_ITER,
    maxReject: FINAL_REJECTS,
    seedOffset: STAGE_OFFSETS[2],
  },
];

/** V1 observations (piece 0 only) from linear RAW readings of one frame or of the primary readings. */
function v1Observations(plan: BlackVPlan, rd: Readings): ObservationV2[] {
  const ws = blackVWindows(plan).filter((w) => w.piece === 0);
  const byId = new Map(ws.map((w) => [w.id, w]));
  const obs: ObservationV2[] = [];
  for (const w of ws) {
    if (w.feature !== 'skin' && w.feature !== 'tile') continue;
    const kw = byId.get(w.refs!.k)!,
      ww = byId.get(w.refs!.w)!;
    const raw = rd[w.id];
    if (!raw || !rd[kw.id] || !rd[ww.id]) continue;
    const k = windowKernel(plan, w);
    const kk = windowKernel(plan, kw),
      wk = windowKernel(plan, ww);
    const face = w.feature === 'skin';
    obs.push({
      id: w.id,
      unit: w.unit,
      piece: w.piece,
      feature: (face
        ? w.backing === 'K'
          ? 'skinK'
          : 'skinW'
        : w.backing === 'K'
          ? 'wedgeK'
          : 'wedgeW') as FeatureKind,
      photo: w.photo,
      recipe: k.recipe,
      geometry: k.geometry,
      raw,
      ref: {
        k: { raw: rd[kw.id], geometry: kk.geometry, recipe: kk.recipe },
        w: { raw: rd[ww.id], geometry: wk.geometry, recipe: wk.recipe },
      },
      orient: face ? 'wall' : 'top',
      sigma: face ? SIGMA.face : SIGMA.top,
      warnings: [],
    });
  }
  return obs;
}
const loadPrimary = (): Readings =>
  Object.fromEntries(
    Object.entries(
      readJson(env.MEASURED!).readings as Record<string, number[]>,
    ).map(([k, v]) => [k, v as RGB]),
  );
const dataDir = () => env.DATA ?? '../data/measurements/black_v';
/** Per frame: view and linear readings of every window (V1_{F,T}_APC_*.json, field `lin`). */
function loadFrames() {
  const dir = dataDir();
  return readdirSync(dir)
    .filter((f) => /^V1_[FT]_APC_\d+\.json$/.test(f))
    .sort()
    .map((f) => {
      const j = readJson(join(dir, f));
      const rd: Readings = {};
      for (const [id, v] of Object.entries(
        j.readings as Record<string, { lin: number[] }>,
      ))
        rd[id] = v.lin as RGB;
      return { key: j.key as string, view: j.view as string, readings: rd };
    });
}

interface Selected {
  variant: string;
  tag: string;
  params: Record<string, number>;
  posteriorSd: Record<string, number>;
  cost: number;
  costSd: number;
}
const loadSelected = (v: string): Selected =>
  readJson(join(inDir(), `selected-${v}.json`));
const needVariant = () => {
  const v = env.VARIANT!;
  if (!GENERAL[v]) throw new Error('VARIANT must be G1 or G2');
  return v;
};

/** One evaluation (gradient on) of the objective at natural parameter values, fit seed `seed`, seed offset 0. */
async function evalAt(
  obs: ObservationV2[],
  v: string,
  params: Record<string, number>,
  photons: number,
  seed: number,
) {
  const m0 = baseModel();
  const o = seeded(obs, seed);
  const layout = buildLayout(m0, o, fitOpts(v));
  const eng = new Engine(m0, o, layout);
  const x = startVector(layout);
  applyStartParams(layout, x, params);
  const gen = eng.evaluate(x, photons, 0, true);
  let st = gen.next();
  while (!st.done) st = gen.next(await evalReq(st.value));
  const ev = st.value;
  let c = 0;
  for (const q of ev.r) c += 0.5 * q * q;
  return {
    layout,
    eng,
    x,
    ev,
    cost: c,
    costSd: Math.sqrt(costVariance(ev.r, ev.rowVar!)),
  };
}

/** Every mode starts here: the 1M cost at the optimum must reproduce the selection's own number (same code and seeds). */
function checkReproduces(sel: Selected, c: { cost: number }) {
  if (Math.abs(c.cost - sel.cost) > 1e-6 * Math.max(1, sel.cost))
    throw new Error(
      `the copied objective drifted: cost ${c.cost} at the selected optimum, selected-${sel.variant}.json says ${sel.cost}`,
    );
}

const depthOf = (id: string) => Number(id.split(':').pop());
const sigmaOf = (f: string) => (f === 'skin' ? SIGMA.face : SIGMA.top);

it.runIf(PMODE === 'resid')(
  'D1/D2 inputs: residuals, Jacobian and the other frames',
  async () => {
    const v = needVariant();
    const sel = loadSelected(v);
    const plan = planBlackV();
    const obs = v1Observations(plan, loadPrimary());
    const t0 = Date.now();
    const e = await evalAt(obs, v, sel.params, PHOTONS_FINAL, 0);
    if (PHOTONS_FINAL === 1000000) checkReproduces(sel, e);
    const { layout, eng, x, ev } = e;
    const nu = nuisanceAt(layout, x);
    // residuals of another frame's readings: same predictions (values) and nuisance terms, other raw readings
    const frames = loadFrames().map((fr) => {
      const r: number[] = [];
      obs.forEach((o, i) => {
        const row = eng.rows[i];
        const pk = photoKey(o);
        const ref = o.ref!;
        const kw = fr.readings[refId(plan, o.id, 'k')];
        const ww = fr.readings[refId(plan, o.id, 'w')];
        const raw = fr.readings[o.id];
        if (!raw || !kw || !ww) {
          r.push(NaN, NaN, NaN);
          return;
        }
        const out = obsResidual({
          raw,
          refRaw: { k: kw, w: ww },
          sigma: o.sigma,
          Rx: ev.values[row.s],
          RK: ev.values[row.k],
          RW: ev.values[row.w],
          gamma: nu.gamma(pk),
          sx: nu.sheen(pk, o.orient),
          sK: nu.sheen(pk, orientOf(ref.k.geometry)),
          sW: nu.sheen(pk, orientOf(ref.w.geometry)),
          gain: [0, 1, 2].map((c) => nu.gain(pk, c)) as RGB,
          offset: [0, 1, 2].map((c) => nu.offset(pk, c)) as RGB,
        });
        r.push(...out.r);
      });
      return { key: fr.key, view: fr.view, r };
    });
    const ws = blackVWindows(plan).filter((w) => w.piece === 0);
    const meta = obs.map((o) => {
      const w = ws.find((x) => x.id === o.id)!;
      return {
        id: o.id,
        view: w.feature === 'skin' ? 'F' : 'T',
        unit: w.unit,
        recipe: plan.units[w.unit!].label,
        backing: w.backing,
        depth: depthOf(o.id),
        sigma: sigmaOf(w.feature),
      };
    });
    writeFileSync(
      join(outDir(), `resid-${v}.json`),
      JSON.stringify({
        variant: v,
        photons: PHOTONS_FINAL,
        keys: layout.defs.map((d) => d.key),
        nObs: obs.length,
        n: layout.defs.length,
        m: ev.r.length,
        priorRows: eng.priorRows,
        meta,
        r: Array.from(ev.r),
        J: Array.from(ev.J),
        rowVar: Array.from(ev.rowVar!),
        cost: e.cost,
        costSd: e.costSd,
        selectedCost: sel.cost,
        params: sel.params,
        posteriorSd: sel.posteriorSd,
        frames,
        primary: { F: 'V1_F_APC_0046', T: 'V1_T_APC_0043' },
        appCommit: env.APP_COMMIT ?? sh('git rev-parse HEAD'),
        seconds: (Date.now() - t0) / 1000,
      }),
    );
    console.log(
      `RESID ${v}: cost ${e.cost.toFixed(2)} +- ${e.costSd.toFixed(2)} (selected ${sel.cost.toFixed(2)}), ${ev.r.length} rows, ${frames.length} frames`,
    );
  },
  21_600_000,
);

/** Id of the K or W reference window of an observation (windows.json / plan `refs`). */
function refId(plan: BlackVPlan, id: string, which: 'k' | 'w'): string {
  const w = blackVWindows(plan).find((x) => x.id === id)!;
  return w.refs![which];
}

// ---- D3 grid ----
interface Bounds {
  lo: number;
  hi: number;
}
function paramBounds(v: string, key: string): Bounds {
  const o = obsForLayout();
  const d = buildLayout(baseModel(), seeded(o, 0), fitOpts(v)).defs.find(
    (x) => x.key === key,
  );
  if (!d) throw new Error(`no parameter ${key} in ${v}`);
  return { lo: d.ulo, hi: d.uhi };
}
let obsCache: ObservationV2[] | undefined;
const obsForLayout = () =>
  (obsCache ??= v1Observations(planBlackV(), loadPrimary()));

/** The registered grid: optimum +-1, 2, 3 posterior sd (inside the bounds) plus 9 points evenly over the bounds, increasing, deduplicated. */
function gridFor(sel: Selected, key: string, b: Bounds): number[] {
  const opt = sel.params[key];
  const sd = sel.posteriorSd[key];
  const pts = [opt];
  for (const k of [1, 2, 3])
    for (const s of [-1, 1]) pts.push(opt + s * k * sd);
  for (let i = 0; i < 9; i++) pts.push(b.lo + ((b.hi - b.lo) * i) / 8);
  const inside = pts.filter((p) => p >= b.lo - 1e-12 && p <= b.hi + 1e-12);
  inside.sort((a, c) => a - c);
  const out: number[] = [];
  for (const p of inside) {
    const q = Math.min(Math.max(p, b.lo), b.hi);
    if (!out.length || q - out[out.length - 1] > 1e-9 * (b.hi - b.lo))
      out.push(q);
  }
  return out;
}
/** The grid index of the optimum itself is included (it is the first of the list at its sorted place). */

it.runIf(PMODE === 'grid')(
  'D3 grid of the core profiles',
  async () => {
    const v = needVariant();
    const sel = loadSelected(v);
    const res: Record<string, unknown> = {};
    for (const key of PROFILE_PARAMS[v]) {
      const b = paramBounds(v, key);
      const pts = gridFor(sel, key, b);
      res[key] = {
        optimum: sel.params[key],
        sd: sel.posteriorSd[key],
        bounds: b,
        onBound:
          sel.params[key] - b.lo <= 1e-6 || b.hi - sel.params[key] <= 1e-6,
        points: pts,
      };
      console.log(`GRID ${v} ${key}: ${pts.map((p) => p.toPrecision(4))}`);
    }
    writeFileSync(
      join(outDir(), `grid-${v}.json`),
      JSON.stringify({ variant: v, grid: res }, null, 1),
    );
  },
  600_000,
);

// ---- D3 profile ----
function loadGridPoint(v: string, key: string, k: number) {
  const sel = loadSelected(v);
  const b = paramBounds(v, key);
  const pts = gridFor(sel, key, b);
  if (!(k >= 0 && k < pts.length))
    throw new Error(
      `POINT ${k} outside the grid of ${v} ${key} (${pts.length})`,
    );
  return { sel, pts, value: pts[k] };
}

async function fitFixed(
  obs: ObservationV2[],
  v: string,
  key: string,
  value: number,
  start: Record<string, number>,
  stages: ReturnType<typeof stagesFor>,
): Promise<FitV2Result> {
  const r = await fitBackend(baseModel(), seeded(obs, 0), {
    ...fitOpts(v),
    staged: { stages, stageRejects: 2 },
    multiStart: false,
    startParams: { ...start, [key]: value },
    fixParams: { [key]: value },
  });
  return { ...r, model: { ...r.model, dark: [] } };
}

it.runIf(PMODE === 'profile')(
  'D3 profile: one grid point of one parameter',
  async () => {
    const v = needVariant();
    const key = env.PARAM!;
    const k = Number(env.POINT);
    const pass = Number(env.PASS ?? 1);
    const { sel, pts, value } = loadGridPoint(v, key, k);
    const obs = obsForLayout();
    const t0 = Date.now();
    const base = await evalAt(obs, v, sel.params, PHOTONS_FINAL, 0);
    if (PHOTONS_FINAL === 1000000) checkReproduces(sel, base);
    const fits: {
      from: string;
      cost: number;
      stopReason?: string;
      params: Record<string, number>;
    }[] = [];
    const run = async (
      from: string,
      start: Record<string, number>,
      st: ReturnType<typeof stagesFor>,
    ) => {
      const f = await fitFixed(obs, v, key, value, start, st);
      fits.push({
        from,
        cost: f.cost!,
        stopReason: f.stopReason,
        params: f.params!,
      });
      console.log(
        `PROFILE ${v} ${key}=${value} from ${from}: cost ${f.cost?.toFixed(2)} stop ${f.stopReason}`,
      );
    };
    if (pass === 1) {
      await run('optimum', sel.params, stagesFor(PHOTONS_FIT));
      // the nearest multistart endpoint in the profiled parameter (ties: lower cost)
      const eps = readdirSync(inDir())
        .filter((f) => f.startsWith(`start-${v}-`) && f.endsWith('.json'))
        .map(
          (f) =>
            readJson(join(inDir(), f)) as {
              tag: string;
              cost: number;
              params: Record<string, number>;
            },
        )
        .filter((e) => e.params && Number.isFinite(e.cost));
      eps.sort(
        (a, b) =>
          Math.abs(a.params[key] - value) - Math.abs(b.params[key] - value) ||
          a.cost - b.cost,
      );
      if (eps.length)
        await run(
          `endpoint ${eps[0].tag}`,
          eps[0].params,
          stagesFor(PHOTONS_FIT),
        );
      writeFileSync(
        join(outDir(), `prof1-${v}-${key}-${k}.json`),
        JSON.stringify({
          variant: v,
          key,
          k,
          value,
          fits,
          seconds: (Date.now() - t0) / 1000,
        }),
      );
      return;
    }
    // pass 2: neighbour pass, then the lowest solution re-evaluated at PHOTONS_FINAL with seeds 0 and 1
    const pass1 = (j: number) => {
      const f = join(inDir(), `prof1-${v}-${key}-${j}.json`);
      return existsSync(f) ? (readJson(f) as { fits: typeof fits }) : undefined;
    };
    const own = pass1(k);
    if (!own) throw new Error(`pass-1 result of point ${k} missing`);
    fits.push(...own.fits.map((x) => ({ ...x, from: `pass1 ${x.from}` })));
    for (const j of [k - 1, k + 1]) {
      const nb = pass1(j);
      if (!nb) continue;
      const best = [...nb.fits].sort((a, b) => a.cost - b.cost)[0];
      await run(`neighbour ${j}`, best.params, finalStage(PHOTONS_FIT));
    }
    const best = [...fits].sort((a, b) => a.cost - b.cost)[0];
    const evals = await Promise.all(
      [0, 1].map(async (s) => {
        const c = await evalAt(obs, v, best.params, PHOTONS_FINAL, s);
        return { seed: s, cost: c.cost, costSd: c.costSd };
      }),
    );
    writeFileSync(
      join(outDir(), `prof-${v}-${key}-${k}.json`),
      JSON.stringify({
        variant: v,
        key,
        k,
        value,
        nPoints: pts.length,
        photons: PHOTONS_FINAL,
        best: { from: best.from, cost64k: best.cost, params: best.params },
        fits: fits.map((f) => ({
          from: f.from,
          cost: f.cost,
          stopReason: f.stopReason,
        })),
        evals,
        appCommit: env.APP_COMMIT ?? sh('git rev-parse HEAD'),
        seconds: (Date.now() - t0) / 1000,
      }),
    );
    console.log(
      `PROFILE ${v} ${key}=${value}: best ${best.from} 64k cost ${best.cost.toFixed(2)}; 1M ${evals.map((e) => `${e.cost.toFixed(2)}+-${e.costSd.toFixed(2)}`)}`,
    );
  },
  21_600_000,
);

it.runIf(PMODE === 'reeval')(
  'D3 re-evaluation at PHOTONS_FINAL, seeds 0 and 1 (the optimum, or a profile point)',
  async () => {
    const v = needVariant();
    const sel = loadSelected(v);
    const pt = env.POINT ?? 'opt';
    const key = env.PARAM ?? 'opt';
    let params = sel.params;
    if (pt !== 'opt') {
      const f = join(inDir(), `prof-${v}-${key}-${pt}.json`);
      params = readJson(f).best.params;
    }
    const obs = obsForLayout();
    const evals = await Promise.all(
      [0, 1].map(async (s) => {
        const c = await evalAt(obs, v, params, PHOTONS_FINAL, s);
        if (pt === 'opt' && s === 0 && PHOTONS_FINAL === 1000000)
          checkReproduces(sel, c);
        return { seed: s, cost: c.cost, costSd: c.costSd };
      }),
    );
    writeFileSync(
      join(outDir(), `reeval-${v}-${key}-${pt}-p${PHOTONS_FINAL}.json`),
      JSON.stringify({
        variant: v,
        key,
        point: pt,
        photons: PHOTONS_FINAL,
        evals,
        appCommit: env.APP_COMMIT ?? sh('git rev-parse HEAD'),
      }),
    );
    console.log(
      `REEVAL ${v} ${key} ${pt} p${PHOTONS_FINAL}: ${evals.map((e) => `${e.cost.toFixed(2)}+-${e.costSd.toFixed(2)}`)}`,
    );
  },
  21_600_000,
);
