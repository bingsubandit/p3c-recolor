// Stage 2 of project/research/v2-fair-test-plan.md (sections 6, 7, 12, 14): ONE leave-one-fold-out refit of one arm,
// 4 starts (cold mut 10, the v1 parameters, two seeded perturbations; the start with the lowest TRAINING objective is the
// fit). The held-out fold has no term in the fit (sample and K windows); it is scored by the Stage 1 common scorer, with
// the optics of the fit, on the held-out fold only. Per-start held-out median, p90 and rback are all recorded (reported,
// not used to choose). The settings of section 14 are fixed before any held-out result.
//
// Env: VARIANT = R0 | Ta | Tc | TcS | J; FOLD = P1r1 | P1r2 | P1r3 | WDG | V1 | V2; START = 0..3 (one start) or unset
// (all four as child processes); MAXIT (default 200 LM iterations; J: coarse 30 + fine 60); SIM_OUT (default
// ../project/research/v2-fair-test/stage2). Run (about an hour on 4 cores):
//   VARIANT=Tc FOLD=WDG npx vitest run -c sims/vitest.sims.config.ts sims/fair_stage2.sim.ts
import { spawn } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { fitV2Sync } from '../src/lib/calibration/fitv2/run';
import type { FitV2Options } from '../src/lib/calibration/fitv2/types';
import type { RGB } from '../src/lib/color';
import {
  baseModel,
  buildData,
  buildObjective,
  commonScore,
  fitOne,
  FOLDS,
  fresnel,
  N_PLA,
  Predictor,
  riOf,
  SPECS,
  startOptics,
  type FData,
  type Optics,
  type VariantId,
} from './fairLib';

const env = process.env;
const ROOT = '..';
const VARIANT = env.VARIANT ?? 'Tc';
const FOLD = env.FOLD ?? 'WDG';
const HOLD = (FOLDS as readonly string[]).indexOf(FOLD);
const OUT = env.SIM_OUT ?? `${ROOT}/project/research/v2-fair-test/stage2`;
const RI = riOf(N_PLA);

const posKey = (o: Optics) => ({
  rback: o.rback,
  deposit: o.deposit,
  kMut: o.mut[3],
  kAlb: o.alb[3],
  mut: o.mut,
  alb: o.alb,
});

/** The held-out score of the optics (the fold only) and the reference diagnostics of its photos. */
function heldOut(
  data: FData,
  o: Optics,
  saunderson: boolean,
): Record<string, unknown> {
  const sc = commonScore(data, o, RI, saunderson);
  const f = sc.folds[FOLD];
  const pr = new Predictor(RI);
  const photos = new Map<string, { refW: number; refK: number }>();
  for (const w of data.wins)
    if (w.fold === HOLD && w.role === 'sample' && !photos.has(w.photoKey))
      photos.set(w.photoKey, { refW: w.refW, refK: w.refK });
  const need = [...photos.values()].flatMap((p) => [p.refW, p.refK]);
  const ids = new Map(
    need.map((i) => [i, pr.add(data.wins[i].recipe, data.wins[i].geometry)]),
  );
  let u = pr.eval(o, RI, false);
  if (saunderson) {
    const s = fresnel(N_PLA, 0);
    u = u.map((p) => ({ v: p.v.map((x) => s + (1 - s) * x) as RGB, g: p.g }));
  }
  const refs = [...photos.entries()].map(([photo, p]) => ({
    photo,
    measuredKoverW: data.wins[p.refK].y.map(
      (x, c) => x / data.wins[p.refW].y[c],
    ),
    predictedKoverW: u[ids.get(p.refK)!].v.map(
      (x, c) => x / u[ids.get(p.refW)!].v[c],
    ),
  }));
  return {
    fold: FOLD,
    median: f.median,
    p90: f.p90,
    n: f.n,
    per: sc.per![FOLD],
    refs,
    ...posKey(o),
  };
}

function runT(start: number) {
  const data = buildData(ROOT);
  const ob = buildObjective(data, VARIANT as VariantId, RI, HOLD);
  const fit = fitOne(ob, startOptics(start), {
    maxIter: Number(env.MAXIT ?? 200),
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
    ri: RI,
    ...heldOut(data, fit.optics, SPECS[VARIANT].saunderson),
  };
}

function runJ(start: number) {
  const t0 = Date.now();
  const data = buildData(ROOT);
  const wins = data.wins.filter((w) => w.fold !== HOLD).map((w) => w.jw);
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
    ...heldOut(data, o, false),
  };
}

function write(name: string, o: unknown) {
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${OUT}/${name}`, JSON.stringify(o, null, 1));
}

it(`stage 2 ${VARIANT} ${FOLD}`, async () => {
  if (env.START !== undefined) {
    const s = Number(env.START);
    const r = VARIANT === 'J' ? runJ(s) : runT(s);
    write(`fair2_${VARIANT}_${FOLD}_s${s}.json`, r);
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
              'sims/fair_stage2.sim.ts',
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
        readFileSync(`${OUT}/fair2_${VARIANT}_${FOLD}_s${s}.json`, 'utf8'),
      ) as {
        objective: number;
        median: number;
        p90: number;
      },
  );
  const best = all.reduce((a, b) => (b.objective < a.objective ? b : a));
  write(`fair2_${VARIANT}_${FOLD}.json`, {
    variant: VARIANT,
    chosenByTrainingObjective: all.indexOf(best),
    startObjectives: all.map((a) => a.objective),
    startMedian: all.map((a) => a.median),
    startP90: all.map((a) => a.p90),
    startRback: all.map((a) => a.rback),
    best,
    starts: all,
  });
}, 21_600_000);
