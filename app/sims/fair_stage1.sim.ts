// Stage 1 of project/research/v2-fair-test-plan.md (sections 3, 6, 12): ONE full-data fit (IN-SAMPLE, a diagnostic, not a
// selection result) of one setup, 4 starts (cold mut 10, the v1 parameters, two seeded perturbations; the start with the
// lowest TRAINING objective is the fit). Data: the 6 folds of the stage 0 manifest (P3-corrected JPEG medians, RAW V1 and
// V2), no locked set, plate A' set N unread.
//
// Env: VARIANT = R0 | Ta | Ta_literal | Tc | TcS | Tc_b | Tc_c | TcS_b | TcS_c | J ; START = 0..3 (one start) or unset (all four, run as
// four child processes on the four cores, then merged); MAXIT (default 120 LM iterations; J: coarse 30 + fine 60);
// SIM_OUT (default ../project/research/v2-fair-test/stage1). Run (about an hour on 4 cores):
//   npx vitest run -c sims/vitest.sims.config.ts sims/fair_stage1.sim.ts
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { fitV2Sync } from '../src/lib/calibration/fitv2/run';
import type { FitV2Options } from '../src/lib/calibration/fitv2/types';
import type { RGB } from '../src/lib/color';
import { solo } from './likeForLikeLib';
import { top1d } from './globalRefitLib';
import {
  baseModel,
  buildData,
  buildObjective,
  commonScore,
  fitOne,
  FOLDS,
  fresnel,
  K0,
  N_PLA,
  Predictor,
  riOf,
  SPECS,
  startOptics,
  toTheta,
  type FData,
  type Optics,
  type VariantId,
} from './fairLib';

const env = process.env;
const ROOT = '..';
const VARIANT = env.VARIANT ?? 'Tc';
const OUT = env.SIM_OUT ?? `${ROOT}/project/research/v2-fair-test/stage1`;
const RI = riOf(N_PLA);

const posKey = (o: Optics) => ({
  rback: o.rback,
  deposit: o.deposit,
  kMut: o.mut[3],
  kAlb: o.alb[3],
  mut: o.mut,
  alb: o.alb,
});

function summarise(
  data: FData,
  o: Optics,
  saunderson: boolean,
): Record<string, unknown> {
  const sc = commonScore(data, o, RI, saunderson);
  const pr = new Predictor(RI);
  const wWall = pr.add(
    solo(4),
    data.wins.find((w) => w.id === 'P1:r1_5')!.geometry,
  );
  const wTop = pr.add(solo(4), top1d(5, 0));
  const kTop = pr.add(solo(3), top1d(4, 0));
  let u = pr.eval(o, RI, false);
  if (saunderson) {
    const s = fresnel(N_PLA, 0);
    u = u.map((p) => ({ v: p.v.map((x) => s + (1 - s) * x) as RGB, g: p.g }));
  }
  return {
    score: sc,
    sensitivity: {
      K0_0_01: commonScore(data, o, RI, saunderson, 0.01),
      K0_0_05: commonScore(data, o, RI, saunderson, 0.05),
      pairFooting: commonScore(data, o, RI, saunderson, K0, 'pair'),
    },
    whiteWallR: u[wWall].v,
    whiteTopR: u[wTop].v,
    blackBareR: u[kTop].v,
    ...posKey(o),
  };
}

function runT(start: number) {
  const data = buildData(ROOT);
  const ob = buildObjective(data, VARIANT as VariantId, RI);
  const fit = fitOne(ob, startOptics(start), {
    maxIter: Number(env.MAXIT ?? 120),
  });
  return {
    variant: VARIANT,
    start,
    objective: fit.objective,
    iterations: fit.iterations,
    passes: fit.passes,
    stopReason: fit.stopReason,
    converged: fit.converged,
    seconds: fit.seconds,
    terms: ob.terms.length,
    routes: ob.pred.routeCounts(),
    fields: Object.fromEntries(ob.fields),
    ri: RI,
    ...summarise(data, fit.optics, SPECS[VARIANT].saunderson),
  };
}

function runJ(start: number) {
  const t0 = Date.now();
  const data = buildData(ROOT);
  const wins = data.wins.map((w) => w.jw);
  const s = startOptics(start);
  const sp: Record<string, number> = { rback: s.rback, deposit: s.deposit };
  for (let f = 0; f < 5; f++)
    for (let c = 0; c < 3; c++) {
      sp[`mut:${f}:${c}`] = s.mut[f][c];
      sp[`alb:${f}:${c}`] = s.alb[f][c];
    }
  const opts = (rounds: number, maxIter: number): FitV2Options => ({
    blackModel: 'patch',
    free: [0, 1, 2, 3, 4],
    interior: 'mirror',
    general: { deposit: 'shared' },
    multiStart: false,
    hybrid: { cell: true, forceAd: true },
    photons: 40000,
    maxIter,
    joint: { windows: wins, bleed: false, rounds },
    fixParams: { ri: RI },
  });
  const base = baseModel(RI);
  const coarse = fitV2Sync(base, [], {
    ...opts(1, Number(env.JIT1 ?? 30)),
    startParams: sp,
  });
  const fine = fitV2Sync(base, [], {
    ...opts(2, Number(env.JIT2 ?? 60)),
    startParams: { ...coarse.params, ri: RI },
  });
  const m = fine.model;
  const o: Optics = {
    mut: m.filaments.map((f) => [...f.mut] as RGB),
    alb: m.filaments.map((f) => [...f.alb] as RGB),
    rback: m.interior.kind === 'mirror' ? m.interior.rback : NaN,
    deposit: typeof m.deposit === 'number' ? m.deposit : 0,
  };
  return {
    variant: 'J',
    start,
    objective: fine.cost,
    iterations: fine.iterations,
    stopReason: fine.stopReason,
    converged: fine.converged,
    stages: fine.stages,
    boundActive: fine.boundActive,
    seconds: (Date.now() - t0) / 1000,
    nWindows: fine.joint?.nWindows,
    tau: fine.joint?.tau,
    nuisance: fine.nuisance,
    posteriorSd: fine.posteriorSd,
    ri: m.ri,
    ...summarise(data, o, false),
  };
}

function write(name: string, o: unknown) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}`, JSON.stringify(o, null, 1));
}

it(`stage 1 ${VARIANT}`, async () => {
  if (env.START !== undefined) {
    const s = Number(env.START);
    const r = VARIANT === 'J' ? runJ(s) : runT(s);
    write(`fair1_${VARIANT}_s${s}.json`, r);
    return;
  }
  await Promise.all(
    [0, 1, 2, 3].map(
      (s) =>
        new Promise<void>((res, rej) => {
          const p = spawn(
            'npx',
            [
              'vitest',
              'run',
              '-c',
              'sims/vitest.sims.config.ts',
              'sims/fair_stage1.sim.ts',
            ],
            { env: { ...env, START: String(s) }, stdio: 'inherit' },
          );
          p.on('exit', (c) =>
            c === 0 ? res() : rej(new Error(`start ${s}: exit ${c}`)),
          );
        }),
    ),
  );
  const all = [0, 1, 2, 3].map(
    (s) =>
      JSON.parse(
        readFileSync(`${OUT}/fair1_${VARIANT}_s${s}.json`, 'utf8'),
      ) as {
        objective: number;
        score: { M: number; P: number };
      },
  );
  const best = all.reduce((a, b) => (b.objective < a.objective ? b : a));
  write(`fair1_${VARIANT}.json`, {
    variant: VARIANT,
    chosenByTrainingObjective: all.indexOf(best),
    startObjectives: all.map((a) => a.objective),
    startM: all.map((a) => a.score.M),
    startP: all.map((a) => a.score.P),
    best,
    starts: all,
  });
}, 21_600_000);
void toTheta;
void FOLDS;
