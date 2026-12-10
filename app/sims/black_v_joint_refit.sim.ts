// Global P3C v2 refit with the JOINT photometric likelihood (fitv2/joint.ts): raw readings of samples, K and W references
// (V1, V2 T frame, Dec 3 wedge) modelled together with per-photo field, sheen and black level; G1 form (shared deposit,
// dark role cleared), K optics free; deterministic route (adding-doubling, cell solver). Data: V1, V2, wedge only.
// PMODE: start (VARIANT=jreal|jsynth|jsynth0, START=g1|prior|lhsN, NOISE_SEED), frozen (ratio-form engine, K frozen at the
// synthetic truth, d free, ratio rows only: VARIANT=ratiofrozen, NOISE_SEED), select, profile (D), profmerge.
import { execSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { lhsStarts } from '../src/lib/calibration/fitv2/multistart';
import {
  buildLayout,
  natural,
  startVector,
} from '../src/lib/calibration/fitv2/params';
import { fitV2Sync } from '../src/lib/calibration/fitv2/run';
import type {
  FitV2Options,
  FitV2Result,
} from '../src/lib/calibration/fitv2/types';
import type { JointWindow } from '../src/lib/calibration/v3/types';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import { shippedV2 } from './plateALib';
import {
  jointSynth,
  print1Windows,
  jointWindows,
  loadV,
  routeCounts,
  synthesize,
  synthTruthModel,
  vObservations,
  wedgeObservations,
} from './globalRefitLib';

const env = process.env;
const ROOT = join(process.cwd(), '..');
const PMODE = env.PMODE ?? 'start';
const VARIANT = env.VARIANT ?? 'jreal';
const OUT = env.SIM_OUT ?? 'scratch_tmp';
const IN = env.SIM_IN ?? env.SHARDS ?? OUT;
const CONFIRM_TOL = Number(env.CONFIRM_TOL ?? 1);
const readJson = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const write = (name: string, o: unknown) => {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, name), JSON.stringify(o));
};
const base = (): ModelV2 => ({ ...shippedV2(), dark: [] });
const truth = () => synthTruthModel(base());
const TRUTH_KEYS: Record<string, number> = { deposit: 0.008 };
for (const f of [0, 1, 2, 3, 4])
  for (let c = 0; c < 3; c++) {
    TRUTH_KEYS[`mut:${f}:${c}`] = truth().filaments[f].mut[c];
    TRUTH_KEYS[`alb:${f}:${c}`] = truth().filaments[f].alb[c];
  }

const sets = () => loadV(ROOT);
function windows(): JointWindow[] {
  let w = jointWindows(ROOT, sets(), env.NOWEDGE !== '1');
  if (env.P1 === '1') w = [...w, ...print1Windows(ROOT, env.NO2768 !== '1')];
  if (env.DROP_RED_CYAN === '1')
    w = w.map((x) =>
      x.recipe.comps.includes(0) ? { ...x, dropChannels: [0] } : x,
    );
  if (VARIANT.startsWith('jsynth'))
    w = jointSynth(
      truth(),
      w,
      VARIANT === 'jsynth',
      Number(env.NOISE_SEED ?? 1),
    );
  return w;
}

const g1Params = (): Record<string, number> => {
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
};

const jopts = (
  wins: JointWindow[],
  rounds: number,
  maxIter: number,
  photons: number,
): FitV2Options => ({
  blackModel: 'patch',
  free: env.FREE_K === '0' ? [0, 1, 2, 4] : [0, 1, 2, 3, 4],
  interior: 'cavity',
  general: { deposit: 'shared' },
  multiStart: false,
  hybrid: { cell: true },
  photons,
  maxIter,
  joint: { windows: wins, bleed: false, rounds },
});

function startFor(tag: string, wins: JointWindow[]): Record<string, number> {
  if (tag === 'g1') return g1Params();
  if (tag === 'prior') return { deposit: 0.01 };
  const m = /^lhs(\d+)$/.exec(tag);
  if (m) {
    const lay = buildLayout(base(), [], {
      ...jopts(wins, 1, 1, 1),
      blackModel: 'patch',
    } as never);
    void lay;
    throw new Error('lhs via jointLayout below');
  }
  throw new Error(`unknown START ${tag}`);
}

import { jointLayout } from '../src/lib/calibration/fitv2/joint';
function lhsFor(k: number, wins: JointWindow[]): Record<string, number> {
  const lay = jointLayout(
    base(),
    {
      free: env.FREE_K === '0' ? [0, 1, 2, 4] : [0, 1, 2, 3, 4],
      interior: 'cavity',
      general: { deposit: 'shared' },
      blackModel: 'patch',
    },
    { windows: wins },
  );
  const x = lhsStarts(lay, startVector(lay), k + 1, 20261210)[k];
  return Object.fromEntries(lay.defs.map((d, j) => [d.key, natural(d, x[j])]));
}

function jfit(
  wins: JointWindow[],
  start: Record<string, number>,
  fix?: Record<string, number>,
) {
  const cnt = routeCounts(
    base(),
    wins.map((w) =>
      ({ recipe: w.recipe, geometry: w.geometry, ref: null }) as never,
    ),
  );
  if (cnt.mc || cnt.gap || cnt.tail)
    throw new Error(`non-deterministic rows ${JSON.stringify(cnt)}`);
  const coarse = fitV2Sync(base(), [], {
    ...jopts(wins, 1, Number(env.MAXIT1 ?? 30), 4000),
    startParams: start,
    ...(fix ? { fixParams: fix } : {}),
  });
  return fitV2Sync(base(), [], {
    ...jopts(wins, 2, Number(env.MAXIT2 ?? 60), 40000),
    startParams: { ...coarse.params, ...(fix ?? {}) },
    ...(fix ? { fixParams: fix } : {}),
  });
}

const summ = (f: FitV2Result, tag: string, seconds: number) => ({
  variant: VARIANT,
  tag,
  cost: f.cost,
  stopReason: f.stopReason,
  stages: f.stages,
  boundActive: f.boundActive,
  params: f.params,
  posteriorSd: f.posteriorSd,
  deposit: f.model.deposit ?? 0,
  filaments: f.model.filaments,
  ri: f.model.ri,
  tau: f.joint?.tau,
  nWindows: f.joint?.nWindows,
  residuals: f.residuals,
  seconds,
  appCommit:
    env.APP_COMMIT ??
    (() => {
      try {
        return execSync('git rev-parse HEAD').toString().trim();
      } catch {
        return 'unknown';
      }
    })(),
});
const sfx = () =>
  `${env.NOISE_SEED ? `-n${env.NOISE_SEED}` : ''}${env.SENS ?? ''}`;

it.runIf(PMODE === 'start')(
  'joint fit, one start',
  async () => {
    const wins = windows();
    const tag = env.START!;
    const pf = /^prof(.+)$/.exec(tag);
    const fixD = env.FIXD ? { deposit: Number(env.FIXD) } : undefined;
    const kFrozen = Object.fromEntries(
      base().filaments[3].mut.flatMap((m, c) => [
        [`mut:3:${c}`, m],
        [`alb:3:${c}`, base().filaments[3].alb[c]],
      ]),
    );
    const selParams = () =>
      readJson(join(ROOT, env.SELFILE!)).best.params as Record<string, number>;
    const topParams = () =>
      readJson(join(ROOT, env.SELFILE!)).params as Record<string, number>;
    const st =
      tag === 'top'
        ? topParams()
        : tag === 'topk'
          ? { ...topParams(), ...kFrozen }
          : tag === 'sel'
            ? selParams()
            : tag === 'selk'
              ? { ...selParams(), ...kFrozen }
              : tag === 'opt'
                ? (readJson(
                    join(
                      ROOT,
                      'project/test-prints/black-V/global-refit/real/parameters.json',
                    ),
                  ).params as Record<string, number>)
                : pf
                  ? (readJson(join(IN, `profile-${VARIANT}-${pf[1]}.json`))
                      .params as Record<string, number>)
                  : /^lhs(\d+)$/.exec(tag)
                    ? lhsFor(Number(/\d+/.exec(tag)![0]), wins)
                    : startFor(tag, wins);
    const t0 = Date.now();
    const f = jfit(wins, fixD ? { ...st, ...fixD } : st, fixD);
    write(
      `start-${VARIANT}-${tag}${sfx()}.json`,
      summ(f, tag, (Date.now() - t0) / 1000),
    );
    process.stderr.write(
      `JSTART ${VARIANT} ${tag} cost ${f.cost} stop ${f.stopReason} d ${f.model.deposit} Kmut ${f.model.filaments[3].mut} Kalb ${f.model.filaments[3].alb} t ${(Date.now() - t0) / 1000}\n`,
    );
  },
  21_600_000,
);

it.runIf(PMODE === 'frozen')(
  'ratio form, K frozen at the synthetic truth, d free',
  async () => {
    const s = loadV(ROOT);
    const w = wedgeObservations(ROOT);
    const real = [
      ...vObservations(s.plan, [0], (x) => s.v1[x.id]),
      ...vObservations(s.plan, [1], (x) => s.v2[x.id]),
      ...w.obs,
    ];
    const m = base();
    m.filaments = m.filaments.map((f, i) =>
      i === 3
        ? { ...f, mut: truth().filaments[3].mut, alb: truth().filaments[3].alb }
        : f,
    );
    const obs = synthesize(truth(), real, true, Number(env.NOISE_SEED ?? 1));
    const t0 = Date.now();
    const f = fitV2Sync(m, obs, {
      blackModel: 'patch',
      free: [0, 1, 2, 4],
      interior: 'cavity',
      raw: { F: true, T: true },
      general: { deposit: 'shared' },
      multiStart: false,
      hybrid: { cell: true },
      staged: {
        stages: [
          { photons: 4000, maxIter: 40, seedOffset: 0 },
          { photons: 40000, maxIter: 80, maxReject: 8, seedOffset: 1 },
        ],
        stageRejects: 2,
      },
      startParams: { deposit: 0.01 },
    });
    write(`start-ratiofrozen-prior${sfx()}.json`, {
      ...summ(f, 'prior', (Date.now() - t0) / 1000),
      residuals: undefined,
    });
    process.stderr.write(
      `RFROZEN seed ${env.NOISE_SEED} d ${f.model.deposit} sd ${f.posteriorSd.deposit} cost ${f.cost} stop ${f.stopReason}\n`,
    );
  },
  21_600_000,
);

type E = ReturnType<typeof summ>;
const loadStarts = (): E[] =>
  readdirSync(IN)
    .filter((f) => f.startsWith(`start-${VARIANT}-`) && f.endsWith('.json'))
    .map((f) => readJson(join(IN, f)) as E);

it.runIf(PMODE === 'select')('select', async () => {
  const eps = loadStarts().sort((a, b) => a.cost! - b.cost!);
  const best = eps[0];
  const within = eps.filter((e) => e.cost! - best.cost! <= CONFIRM_TOL);
  const recovery = VARIANT.startsWith('jsynth')
    ? Object.keys(TRUTH_KEYS)
        .filter((k) => k in best.params!)
        .map((k) => ({
          key: k,
          truth: TRUTH_KEYS[k],
          fit: best.params![k],
          sd: best.posteriorSd![k],
          z: (best.params![k] - TRUTH_KEYS[k]) / best.posteriorSd![k],
        }))
    : undefined;
  write(`selected-${VARIANT}${sfx()}.json`, {
    variant: VARIANT,
    selected: best.tag,
    confirmed: within.length >= 2,
    confirmedBy: within.map((e) => e.tag),
    confirmTol: CONFIRM_TOL,
    costs: eps.map((e) => [e.tag, e.cost, e.stopReason, e.deposit]),
    best,
    recovery,
  });
  process.stderr.write(
    `JSELECT ${VARIANT} ${best.tag} ${best.cost} confirmedBy ${within.map((e) => e.tag)} costs ${JSON.stringify(eps.map((e) => [e.tag, e.cost]))}\n`,
  );
});

it.runIf(PMODE === 'profile')(
  'profile point of d',
  async () => {
    const d = Number(env.D);
    const sel = readJson(
      env.SELFILE
        ? join(ROOT, env.SELFILE)
        : join(IN, `selected-${VARIANT}${sfx()}.json`),
    ).best as E;
    const wins = windows();
    const t0 = Date.now();
    const f = jfit(wins, { ...sel.params, deposit: d }, { deposit: d });
    write(`profile-${VARIANT}-${d}.json`, {
      ...summ(f, `d${d}`, (Date.now() - t0) / 1000),
      residuals: undefined,
      fixedD: d,
    });
    process.stderr.write(`JPROFILE d ${d} cost ${f.cost}\n`);
  },
  21_600_000,
);

it.runIf(PMODE === 'profmerge')('profile interval of d', async () => {
  const sel = readJson(
    env.SELFILE
      ? join(ROOT, env.SELFILE)
      : join(IN, `selected-${VARIANT}${sfx()}.json`),
  ).best as E;
  const pts = readdirSync(IN)
    .filter((f) => f.startsWith(`profile-${VARIANT}-`))
    .map((f) => readJson(join(IN, f)) as E & { fixedD: number });
  const curve = [
    ...pts.map((p) => ({ d: p.fixedD, cost: p.cost! })),
    { d: sel.deposit, cost: sel.cost! },
  ].sort((a, b) => a.d - b.d);
  // robust-likelihood cost is 0.5 * (2 x negative log-likelihood): Wilks chi2(1) 95 % threshold 3.84 on 2 x delta cost
  const thr = 3.841;
  const dc = (c: number) => 2 * (c - sel.cost!);
  const i0 = curve.findIndex((c) => c.d === sel.deposit);
  const edge = (dir: 1 | -1) => {
    let prev = curve[i0];
    for (let i = i0 + dir; i >= 0 && i < curve.length; i += dir) {
      if (dc(curve[i].cost) > thr) {
        const fr = (thr - dc(prev.cost)) / (dc(curve[i].cost) - dc(prev.cost));
        return prev.d + fr * (curve[i].d - prev.d);
      }
      prev = curve[i];
    }
    return null;
  };
  const out = {
    optimum: sel.deposit,
    sdLaplace: sel.posteriorSd!.deposit,
    threshold2dCost: thr,
    interval95: { lo: edge(-1), hi: edge(1) },
    curve: curve.map((c) => ({ ...c, delta2cost: dc(c.cost) })),
  };
  write('profile-d-interval.json', out);
  process.stderr.write(`JPROFMERGE ${JSON.stringify(out.interval95)}\n`);
});
