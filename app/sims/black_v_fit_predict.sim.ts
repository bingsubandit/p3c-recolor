// Print V, step 2 of the plan (5.0, 5.3): fit on the V1 windows, write predictions for the V2 windows. RUN ONLY AFTER
// the V1 windows are measured (and the V2 windows are NOT looked at): the output is committed before V2 is measured.
//
// AMENDMENT of 2026-12-08 (numerics only; made and committed before any V1 fit was run; models, free parameters, starts,
// selection rule and stop rule are exactly as registered). Why: the Dec 4 finding that fits at 4000 photons change
// predictions by a median of 2.7 to 6.5 dE00 between seeds (project/handoff-2026-12-04.md), far above the 0.3 and 0.5 margins
// the V2 test decides on; and the cell route of the hybrid default ignores rLoop on exactly the K10W90 skins (the cell solver
// never reads KernelInput.interfaces), which would bias G2. So: every variant uses the plain kernel (`hybrid: false`, no cell,
// no AD), and the precision comes from a noise rule.
//   Fit    staged plain-kernel schedule (variant C of E3) whose final stage is PHOTONS_FIT (default 64 000): stages at
//          PHOTONS_FIT/16, /4 and x1 (iteration caps 30, 12, 6; a stage ends after two rejected trials), E1 seed offsets.
//   Seeds  every variant is fitted twice, fit seeds 0 and 1 (seedTag 1000 + s on every observation's geometry), each fit
//          predicts V2 at PHOTONS_FINAL (default 1 000 000) with the same prediction seeds (PHOTON_SEEDS 7 and 13).
//   Noise rule  accepted when the median over the V2 windows of the dE00 between the two seeds' predicted sample colours is
//          <= 0.1 for the variant. Otherwise PHOTONS_FIT of the failing variants is doubled and the variant rerun; every
//          round is logged (noise-log.json). The committed predictions are the mean of the two seeds' predictions in linear
//          values; the seed spread is in the meta. The G2-over-G1 rule below uses the seed-mean V1 median (and the seed-mean
//          rLoop and posterior sd).
// AMENDMENT of 2026-12-09 (numerics only; made and committed before any V1 rerun; models, free parameters, starts, selection
// rule, noise rule and stop rule unchanged). Why: the first V1 fits (Maia's laptop, PHOTONS_FIT 64000) did not reach an optimum.
// Costs of the two starts: G1 s0 425.93 and 408.66 (kept 408.66, deposit 0); G2 s0 376.31 and 374.01 (rLoop 0.29 +- 0.041);
// G2 s1 386.91 and 275.99 (rLoop 0.092 +- 0.012, deposit 0.0021). G2 nests G1 and G2 s1 ended near G1's space (small rLoop),
// yet G1's kept cost is 133 units higher; the two G2 seeds differ by 98 cost units, far beyond Monte Carlo noise; posterior
// sds differ up to 9x between seeds. Cause (fitv2/lm.ts): steps were clipped at the bounds with no active set; a stage that
// ended after two rejected trials was reported converged; the iteration caps of 30, 12 and 6 ended G0's last stage while the
// cost still fell about 3 % per step; the shard recorded no cost. Fix: projected steps with an active set (a bounded
// parameter whose gradient points outward is frozen and the rest re-solved); converged only when an accepted step lowers the
// cost by under 1e-3 relative, or the projected Newton decrement is under 1e-3 of the cost, or every variable is held at a
// bound by an outward gradient; rejects, the iteration cap and the time budget are reported as stopReason, not converged.
// The final stage now has a cap of FINAL_MAX_ITER (a safety limit, logged when hit) and 8 rejects. Shards record the cost of
// each start, the kept cost, iterations and stop reason per stage, the active bounds and the correlation of the general
// terms; the merge flags (never changes the selection) cost(G1) <= cost(G0) + tol, cost(G2) <= cost(G1) + tol per seed (tol =
// the larger of 1 and the cost difference between the two seeds of either variant compared) and every fit stopReason
// converged. PMODE=check scores SYNTH shards (nesting, seed agreement, recovery within the reported sd).
// Modes  PMODE=fit VARIANT=<v> SEED=<0|1> OUT=<dir>: one fit and its V2 predictions -> OUT/fit-<v>-s<seed>-p<PHOTONS_FIT>.json.
//        PMODE=merge SHARDS=<dir> OUT=<dir>: reads every shard, applies the noise rule per variant at its highest PHOTONS_FIT
//        that has both seeds, logs every round, writes predictions-<v>.json for passing variants (all four needed for the
//        selection) and prints the variants to rerun at double PHOTONS_FIT. Exit code 0 only if all variants passed.
//        (run_local.sh orchestrates both; see post-V1/RUN-LOCAL.md.)
//
// Input  MEASURED=<json>: {"raw": true, "readings": {"<window id>": [r, g, b], ...}} linear RAW readings of the V1
//        windows and of the reference windows of piece V1 (pins F:pinLow|pinMid:<k>, bare halves T:bareK|bareW:<u>) as
//        windows.json defines them. The V2 windows are not needed and are never read.
//        SYNTH=1 instead: truth = the shipped model with deposit and rLoop set (SYNTH_D, SYNTH_RLOOP), synthetic
//        readings for V1 only (pipeline self-test; says nothing about the physics).
// Env    SYNTH_PHOTONS (synthetic truth photons, default 100000), PHOTONS_FIT (default 64000), PHOTONS_FINAL (default 1000000), OUT, APP_COMMIT, WRITTEN.
// Variants (plan 5.3), every one fitted on V1 only through fitV2Sync (raw photos, cavity interior, K frozen: free = C, Y, W):
//   P0r  patch on, no deposit, no R: the comparator of plan 5.4
//   G0   patch off (dark role cleared), no deposit, no R
//   G1   G0 + shared deposit d (FitV2Options.general.deposit 'shared'; model field `deposit`, key 'deposit')
//   G2   G1 + rLoop (general.rLoop; key 'rLoop'; rLayer stays 0 in V: one layer height, plan 5.2)
// Selection of the general model (pre-registered, V1 only, no cross-validation): G2 replaces G1 only if the fitted rLoop
// exceeds twice its posterior sd AND the V1 median dE00 falls by at least 0.3 (the photon noise floor of plan 5.3);
// otherwise G1. The chosen one is the "general model" of plan 5.4; P0r is always written beside it. If G1's deposit is
// within twice its posterior sd of 0, say so in the report (the fit then does not need a deposit).
// Run: see post-V1/RUN-LOCAL.md
import { execSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import { deltaE00, linToHex, type RGB } from '../src/lib/color';
import { fitV2Sync } from '../src/lib/calibration/fitv2/run';
import type { FitV2Result } from '../src/lib/calibration/fitv2/types';
import { PLATE_LAYER, SIGMA } from '../src/lib/calibration/v3/observations';
import type {
  ObservationV2,
  FeatureKind,
} from '../src/lib/calibration/v3/types';
import {
  blackVWindows,
  planBlackV,
  type BlackVPlan,
  type VWindow,
} from '../src/lib/calibration/blackV/plan';
import { windowKernel } from '../src/lib/calibration/blackV/predict';
import type { ModelV2 } from '../src/lib/lightmodel/v2/types';
import {
  PHOTON_SEEDS,
  predictUnique,
  safeLab,
  shippedV2,
  summary,
} from './plateALib';
import { predictWindows, type RefRow, type WindowRow } from './blackVLib';

const env = process.env;
const PHOTONS_FIT = Number(env.PHOTONS_FIT ?? 64000);
const PHOTONS_FINAL = Number(env.PHOTONS_FINAL ?? 1000000);
const NOISE_MAX = 0.1;
const ALL_VARIANTS = ['P0r', 'G0', 'G1', 'G2'];
const SELECT_MARGIN = 0.3;
const STAGE_OFFSETS = [0, 1299709, 2750159];
/** Iteration cap of the final stage: a safety limit (the stage ends on its convergence criterion); hitting it is logged. */
const FINAL_MAX_ITER = 60;
const FINAL_REJECTS = 8;

type Readings = Record<string, RGB>;

/** Synthetic V1 readings: the truth model's q on the model footing mapped onto a made-up camera (raw K 0.02, W 0.8). */
function synthReadings(plan: BlackVPlan, truth: ModelV2): Readings {
  const ws = blackVWindows(plan).filter((w) => w.piece === 0);
  const kern = (w: VWindow) => windowKernel(plan, w);
  const { map } = predictUnique(
    truth,
    ws.map(kern) as never,
    Number(env.SYNTH_PHOTONS ?? 100000),
  );
  const val = (w: VWindow) =>
    map.get(JSON.stringify([kern(w).recipe, kern(w).geometry]))!.value;
  const out: Readings = {};
  const rk: RGB = [0.02, 0.02, 0.02],
    rw: RGB = [0.8, 0.8, 0.8];
  for (const w of ws) {
    if (w.refs) {
      const K = val(ws.find((x) => x.id === w.refs!.k)!),
        W = val(ws.find((x) => x.id === w.refs!.w)!),
        S = val(w);
      out[w.id] = [0, 1, 2].map(
        (c) => rk[c] + ((S[c] - K[c]) / (W[c] - K[c])) * (rw[c] - rk[c]),
      ) as RGB;
    } else out[w.id] = w.backing === 'K' ? rk : rw;
  }
  return out;
}

function loadReadings(plan: BlackVPlan): Readings {
  if (env.SYNTH === '1') {
    const truth = {
      ...shippedV2(),
      ...(env.SYNTH_NODARK === '1' ? { dark: [] } : {}),
      deposit: Number(env.SYNTH_D ?? 0.006),
      rLoop: Number(env.SYNTH_RLOOP ?? 0.1),
    };
    return synthReadings(plan, truth);
  }
  const j = JSON.parse(readFileSync(env.MEASURED!, 'utf8')) as {
    raw: boolean;
    readings: Record<string, number[]>;
  };
  if (!j.raw) console.warn('measured file is not RAW: say so in the ledger');
  return Object.fromEntries(
    Object.entries(j.readings).map(([k, v]) => [k, v as RGB]),
  );
}

/** V1 observations (piece 0 only: V2 is never touched). */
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

const GENERAL: Record<
  string,
  { deposit?: 'shared'; rLoop?: boolean } | undefined
> = {
  P0r: undefined,
  G0: undefined,
  G1: { deposit: 'shared' },
  G2: { deposit: 'shared', rLoop: true },
};

/** The staged plain-kernel schedule whose final stage is `final` photons (variant C of E3, scaled). */
const stagesFor = (final: number) =>
  [
    { photons: Math.round(final / 16), maxIter: 30 },
    { photons: Math.round(final / 4), maxIter: 12 },
    { photons: final, maxIter: FINAL_MAX_ITER, maxReject: FINAL_REJECTS },
  ].map((s, i) => ({ ...s, seedOffset: STAGE_OFFSETS[i] }));

/** One variant, one fit seed: fit on V1 (C, Y, W optics free, K frozen; general terms as the variant says), plain kernel. */
function fitVariant(
  obs: ObservationV2[],
  v: string,
  seed: number,
  photonsFit: number,
): FitV2Result {
  const m0: ModelV2 = v === 'P0r' ? shippedV2() : { ...shippedV2(), dark: [] };
  console.log(`fit ${v} seed ${seed} staged to ${photonsFit} photons`);
  const o = obs.map((x) => ({
    ...x,
    geometry: { ...x.geometry, seedTag: 1000 + seed } as typeof x.geometry,
  }));
  const r = fitV2Sync(m0, o, {
    blackModel: 'patch',
    free: [0, 2, 4],
    interior: 'cavity',
    raw: { F: true, T: true },
    staged: { stages: stagesFor(photonsFit), stageRejects: 2 },
    hybrid: false,
    ...(GENERAL[v] ? { general: GENERAL[v] } : {}),
  });
  // the refit model keeps the cleared dark role of the no-patch variants
  return v === 'P0r' ? r : { ...r, model: { ...r.model, dark: [] } };
}

const med = (r: FitV2Result) =>
  summary(r.residuals.filter((x) => x.id.includes(':')).map((x) => x.dE00));

const PMODE = env.PMODE ?? 'fit';
const shardName = (v: string, seed: number, p: number) =>
  `fit-${v}-s${seed}-p${p}.json`;
const sh = (c: string) => execSync(c).toString().trim();

it.runIf(PMODE === 'fit')(
  'fit on V1 (one variant, one seed), predict V2',
  () => {
    const v = env.VARIANT!;
    const seed = Number(env.SEED);
    if (!ALL_VARIANTS.includes(v) || ![0, 1].includes(seed))
      throw new Error('VARIANT in P0r,G0,G1,G2 and SEED in 0,1 are required');
    const plan = planBlackV();
    const obs = v1Observations(plan, loadReadings(plan));
    if (!obs.length)
      throw new Error('no V1 observations: check the MEASURED ids');
    const t0 = Date.now();
    const f = fitVariant(obs, v, seed, PHOTONS_FIT);
    const tFit = (Date.now() - t0) / 1000;
    // predictions for every V2 window (V2 windows are only predicted here, never read from the photos)
    const v2 = blackVWindows(plan).filter((w) => w.piece === 1);
    const { rows, refs } =
      env.PREDICT === '0'
        ? { rows: [], refs: [] }
        : predictWindows(f.model, plan, PHOTONS_FINAL, { windows: v2 });
    const dir = env.OUT ?? 'scratch_tmp';
    mkdirSync(dir, { recursive: true });
    writeFileSync(
      join(dir, shardName(v, seed, PHOTONS_FIT)),
      JSON.stringify({
        variant: v,
        seed,
        photonsFit: PHOTONS_FIT,
        photonsFinal: PHOTONS_FINAL,
        schedule: stagesFor(PHOTONS_FIT),
        deposit: f.model.deposit ?? 0,
        rLoop: f.model.rLoop ?? 0,
        posteriorSd: f.posteriorSd,
        v1Median: med(f).median,
        v1P90: med(f).p90,
        cost: f.cost,
        costSd: f.costSd,
        startCosts: f.starts?.map((x) => x.cost),
        starts: f.starts,
        iterations: f.iterations,
        stages: f.stages,
        stopReason: f.stopReason,
        boundActive: f.boundActive,
        generalCorrelation: f.generalCorrelation,
        params: f.params,
        mcFloor: f.mcFloor,
        synthTruth:
          env.SYNTH === '1'
            ? {
                deposit: Number(env.SYNTH_D ?? 0.006),
                rLoop: Number(env.SYNTH_RLOOP ?? 0.1),
              }
            : undefined,
        converged: f.converged,
        warnings: f.warnings,
        filaments: f.model.filaments,
        appCommit: env.APP_COMMIT ?? sh('git rev-parse HEAD'),
        seconds: { fit: tFit, total: (Date.now() - t0) / 1000 },
        observations: rows,
        references: refs,
      }),
    );
    console.log(
      `SHARD ${v} s${seed} p${PHOTONS_FIT} fit ${tFit}s cost ${f.cost} starts ${JSON.stringify(f.starts?.map((x) => x.cost))} stop ${f.stopReason} iter ${JSON.stringify(f.stages?.map((x) => [x.iterations, x.stopReason]))} deposit ${f.model.deposit} rLoop ${f.model.rLoop} v1Median ${med(f).median}`,
    );
  },
  21_600_000,
);

type Shard = ReturnType<typeof JSON.parse> & {
  observations: WindowRow[];
  references: RefRow[];
};
const meanArr = (a: number[][]) =>
  a[0].map((_, c) => a.reduce((s, x) => s + x[c], 0) / a.length);

/** Median per-window dE00 between the two seeds' predicted sample colours. */
function seedSpread(a: Shard, b: Shard) {
  const d = a.observations.map((r: WindowRow, i: number) =>
    deltaE00(
      safeLab(r.sample.lin as RGB),
      safeLab(b.observations[i].sample.lin as RGB),
    ),
  );
  return { ...summary(d), max: Math.max(...d), n: d.length };
}

type AnyShard = ReturnType<typeof JSON.parse>;

/** Acceptance checks (flag only, never change the selection): nesting per seed and stop reasons. */
function acceptanceChecks(byVariant: Record<string, AnyShard[]>) {
  const lines: string[] = [];
  const checks: { name: string; ok: boolean; detail: string }[] = [];
  const costOf = (v: string, seed: number) =>
    byVariant[v]?.find((x) => x.seed === seed)?.cost as number | undefined;
  const sd2 = (v: string) => {
    const a = costOf(v, 0),
      b = costOf(v, 1);
    return a === undefined || b === undefined ? 0 : Math.abs(a - b);
  };
  for (const [lo, hi] of [
    ['G0', 'G1'],
    ['G1', 'G2'],
  ]) {
    for (const seed of [0, 1]) {
      const cl = costOf(lo, seed),
        ch = costOf(hi, seed);
      if (cl === undefined || ch === undefined) continue;
      const tol = Math.max(1, sd2(lo), sd2(hi));
      const ok = ch <= cl + tol;
      const detail = `cost(${hi}) ${ch.toFixed(2)} <= cost(${lo}) ${cl.toFixed(2)} + tol ${tol.toFixed(2)} (seed ${seed})`;
      checks.push({ name: `nesting ${lo}<=${hi} s${seed}`, ok, detail });
    }
  }
  for (const v of Object.keys(byVariant))
    for (const x of byVariant[v]) {
      const ok = x.stopReason === 'converged';
      checks.push({
        name: `stop ${v} s${x.seed}`,
        ok,
        detail: `stopReason ${x.stopReason} (stages ${JSON.stringify(x.stages?.map((q: { stopReason: string; iterations: number }) => `${q.stopReason}/${q.iterations}`))})`,
      });
    }
  for (const c of checks)
    lines.push(`ACCEPT ${c.ok ? 'PASS' : 'FLAG'} ${c.name}: ${c.detail}`);
  return { checks, lines };
}

it.runIf(PMODE === 'check')(
  'check: SYNTH shards (nesting, seed agreement, recovery)',
  () => {
    const dir = env.SHARDS!;
    const shards: AnyShard[] = readdirSync(dir)
      .filter((f) => /^fit-.*\.json$/.test(f))
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
    const byVariant: Record<string, AnyShard[]> = {};
    for (const x of shards) (byVariant[x.variant] ??= []).push(x);
    const out: string[] = [];
    out.push(...acceptanceChecks(byVariant).lines);
    for (const v of Object.keys(byVariant)) {
      const [a, b] = [0, 1].map((s) => byVariant[v].find((x) => x.seed === s));
      if (!a || !b) continue;
      const diff = Math.abs(a.cost - b.cost);
      const mc = Math.sqrt((a.costSd ?? 0) ** 2 + (b.costSd ?? 0) ** 2);
      out.push(
        `SEEDS ${v}: cost ${a.cost.toFixed(2)} vs ${b.cost.toFixed(2)} diff ${diff.toFixed(2)} (MC sd of the difference ${mc.toFixed(2)}) ${diff <= 2 * mc ? 'within 2 sd' : 'OUTSIDE 2 sd'}`,
      );
    }
    for (const x of shards) {
      const t = x.synthTruth as { deposit: number; rLoop: number } | undefined;
      const z: string[] = [];
      const truthFil = shippedV2().filaments;
      const gen: [string, number][] = [];
      if (x.variant === 'G1' || x.variant === 'G2')
        gen.push(['deposit', t?.deposit ?? 0]);
      if (x.variant === 'G2') gen.push(['rLoop', t?.rLoop ?? 0]);
      let zmax = 0;
      for (const [k, tv] of gen) {
        const val = x.params?.[k] as number,
          sd = x.posteriorSd?.[k] as number;
        const zz = (val - tv) / sd;
        zmax = Math.max(zmax, Math.abs(zz));
        z.push(
          `${k} ${val.toFixed(4)} (truth ${tv}, sd ${sd.toExponential(2)}, z ${zz.toFixed(2)})`,
        );
      }
      const nOpt: number[] = [];
      for (const [k, val] of Object.entries(x.params ?? {}) as [
        string,
        number,
      ][]) {
        const m = /^(mut|alb):(\d+):(\d)$/.exec(k);
        if (!m) continue;
        const tv = truthFil[Number(m[2])][m[1] as 'mut' | 'alb'][Number(m[3])];
        const sd = x.posteriorSd?.[k] as number;
        nOpt.push(Math.abs(val - tv) / sd);
      }
      const inside = nOpt.filter((q) => q <= 2).length;
      out.push(
        `RECOVERY ${x.variant} s${x.seed}: ${z.join('; ')}; optics |z| max ${Math.max(0, ...nOpt).toFixed(2)}, ${inside}/${nOpt.length} within 2 sd; cost ${x.cost.toFixed(2)} stop ${x.stopReason} bound ${JSON.stringify(x.boundActive)}`,
      );
    }
    for (const l of out) console.log(l);
    writeFileSync(join(env.OUT ?? dir, 'check.txt'), out.join('\n') + '\n');
  },
  600_000,
);

it.runIf(PMODE === 'merge')(
  'merge: noise rule, mean of the seeds, selection',
  () => {
    const dir = env.SHARDS!;
    const out = env.OUT ?? dir;
    mkdirSync(out, { recursive: true });
    const shards: Shard[] = readdirSync(dir)
      .filter((f) => /^fit-.*\.json$/.test(f))
      .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
    const log: Record<string, unknown>[] = [];
    const final: Record<
      string,
      {
        a: Shard;
        b: Shard;
        spread: ReturnType<typeof seedSpread>;
        pass: boolean;
      }
    > = {};
    const rerun: string[] = [];
    for (const v of ALL_VARIANTS) {
      const levels = [
        ...new Set(
          shards
            .filter((s) => s.variant === v)
            .map((s) => s.photonsFit as number),
        ),
      ].sort((x, y) => x - y);
      for (const p of levels) {
        const a = shards.find(
          (s) => s.variant === v && s.photonsFit === p && s.seed === 0,
        );
        const b = shards.find(
          (s) => s.variant === v && s.photonsFit === p && s.seed === 1,
        );
        if (!a || !b) continue;
        const sp = seedSpread(a, b);
        const pass = sp.median <= NOISE_MAX;
        log.push({
          variant: v,
          photonsFit: p,
          medianDE00BetweenSeeds: sp.median,
          p90: sp.p90,
          max: sp.max,
          windows: sp.n,
          accepted: pass,
        });
        console.log(
          `NOISE ${v} PHOTONS_FIT ${p}: median seed spread ${sp.median.toFixed(3)} dE00 (p90 ${sp.p90.toFixed(3)}, max ${sp.max.toFixed(3)}) ${pass ? 'ACCEPTED' : 'REJECTED'}`,
        );
        final[v] = { a, b, spread: sp, pass };
      }
      if (!final[v]) {
        console.log(`MISSING ${v}: no level with both seeds`);
        rerun.push(`${v} at PHOTONS_FIT=${PHOTONS_FIT}`);
      } else if (!final[v].pass)
        rerun.push(
          `${v} at PHOTONS_FIT=${2 * (final[v].a.photonsFit as number)}`,
        );
    }
    writeFileSync(join(out, 'noise-log.json'), JSON.stringify(log, null, 1));
    if (rerun.length) {
      console.log(
        'RERUN (noise rule failed or shards missing): ' + rerun.join('; '),
      );
      for (const r of rerun)
        console.log('NEXT ' + r.replace(' at PHOTONS_FIT=', ' '));
      throw new Error(
        'noise rule not met for every variant; rerun ' + rerun.join('; '),
      );
    }
    const acc = acceptanceChecks(
      Object.fromEntries(
        ALL_VARIANTS.map((v) => [v, [final[v].a, final[v].b]]),
      ),
    );
    for (const l of acc.lines) console.log(l);
    console.log(
      `ACCEPTANCE ${acc.checks.every((c) => c.ok) ? 'ALL PASS' : 'FLAGGED: ' + acc.checks.filter((c) => !c.ok).map((c) => c.name).join(', ')}`,
    );
    writeFileSync(
      join(out, 'acceptance.json'),
      JSON.stringify(acc.checks, null, 1),
    );
    // seed-mean quantities and the selection of the general model (V1 only)
    const mean = (v: string, k: 'v1Median' | 'v1P90' | 'deposit' | 'rLoop') =>
      (final[v].a[k] + final[v].b[k]) / 2;
    const sdOf = (v: string, k: string) => {
      const x = [final[v].a, final[v].b]
        .map((s) => s.posteriorSd?.[k])
        .filter((q) => q !== undefined) as number[];
      return x.length ? x.reduce((s, q) => s + q, 0) / x.length : undefined;
    };
    const g2Better =
      mean('G2', 'rLoop') > 2 * (sdOf('G2', 'rLoop') ?? Infinity) &&
      mean('G1', 'v1Median') - mean('G2', 'v1Median') >= SELECT_MARGIN;
    const general = g2Better ? 'G2' : 'G1';
    console.log(
      `SELECT general ${general} (seed-mean V1 median G1 ${mean('G1', 'v1Median').toFixed(3)}, G2 ${mean('G2', 'v1Median').toFixed(3)}; G2 rLoop ${mean('G2', 'rLoop').toFixed(4)} sd ${sdOf('G2', 'rLoop')})`,
    );
    for (const v of ALL_VARIANTS) {
      const { a, b, spread } = final[v];
      const rows = a.observations.map((ra: WindowRow, i: number) => {
        const rb = b.observations[i];
        const lin = meanArr([ra.sample.lin, rb.sample.lin]);
        const refK = meanArr([ra.refK, rb.refK]);
        const refW = meanArr([ra.refW, rb.refW]);
        const sd = [0, 1, 2].map(
          (c) => Math.sqrt(ra.sample.sd[c] ** 2 + rb.sample.sd[c] ** 2) / 2,
        );
        return {
          ...ra,
          sample: {
            lin: lin.map((x) => +x.toFixed(5)),
            sd: sd.map((x) => +x.toExponential(2)),
            lab: safeLab(lin as RGB).map((x) => +x.toFixed(2)),
            hex: linToHex(lin),
          },
          refK: refK.map((x) => +x.toFixed(5)),
          refW: refW.map((x) => +x.toFixed(5)),
          qPred: [0, 1, 2].map(
            (c) => +((lin[c] - refK[c]) / (refW[c] - refK[c])).toFixed(4),
          ),
          noiseFloorDE00: +(
            (ra.noiseFloorDE00 + rb.noiseFloorDE00) /
            2
          ).toFixed(3),
          seedSpreadDE00: +deltaE00(
            safeLab(ra.sample.lin as RGB),
            safeLab(rb.sample.lin as RGB),
          ).toFixed(3),
        };
      });
      const refs = a.references.map((ra: RefRow, i: number) => {
        const lin = meanArr([ra.lin, b.references[i].lin]);
        return {
          ...ra,
          lin: lin.map((x) => +x.toFixed(5)),
          hex: linToHex(lin),
        };
      });
      writeFileSync(
        join(out, `predictions-${v}.json`),
        JSON.stringify(
          {
            meta: {
              variant: v,
              selectedGeneral: general,
              written: env.WRITTEN ?? new Date().toISOString().slice(0, 10),
              statement:
                "Fitted on the V1 windows only (two fit seeds, mean of the two seeds' predictions in linear values); written before any V2 window is measured.",
              appCommit: a.appCommit,
              fitSchedule:
                'staged plain kernel (hybrid: false), final stage PHOTONS_FIT',
              photonsFit: a.photonsFit,
              photonsFinal: a.photonsFinal,
              stages: a.schedule,
              seeds: PHOTON_SEEDS,
              fitSeeds: [0, 1],
              layer: PLATE_LAYER,
              synthetic: env.SYNTH === '1',
              deposit: mean(v, 'deposit'),
              rLoop: mean(v, 'rLoop'),
              rLayer: 0,
              posteriorSd: { seed0: a.posteriorSd, seed1: b.posteriorSd },
              v1Median: mean(v, 'v1Median'),
              v1P90: mean(v, 'v1P90'),
              perSeed: [a, b].map((s) => ({
                seed: s.seed,
                deposit: s.deposit,
                rLoop: s.rLoop,
                v1Median: s.v1Median,
                v1P90: s.v1P90,
                converged: s.converged,
                stopReason: s.stopReason,
                cost: s.cost,
                costSd: s.costSd,
                startCosts: s.startCosts,
                stages: s.stages,
                boundActive: s.boundActive,
                generalCorrelation: s.generalCorrelation,
                warnings: s.warnings,
                seconds: s.seconds,
              })),
              seedSpreadDE00: {
                median: spread.median,
                p90: spread.p90,
                max: spread.max,
                rule: `median <= ${NOISE_MAX}`,
                accepted: true,
              },
              acceptance: acc.checks,
              noiseLog: log.filter((l) => l.variant === v),
              filaments: a.filaments,
            },
            observations: rows,
            references: refs,
          },
          null,
          1,
        ),
      );
    }
    console.log(
      JSON.stringify({
        general,
        deposit: mean('G1', 'deposit'),
        rLoopG2: mean('G2', 'rLoop'),
      }),
    );
  },
  600_000,
);
