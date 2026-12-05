// E0 of project/research/fit-methods-literature.md: roughness of the fixed-seed cost. Diagnostic only.
// Variant env: POINT=prior|fit, PHOTONS=4000|40000. Synthetic truth seed 59 (full plate v3, 128 observations,
// noise 0.004, patch black, free filaments 0-4). Nothing here is scored against held-out data or a locked set.
//
// At a point x (the prior start, or the 4000-photon fit result) take the damped Gauss-Newton step d (lambda 1e-2,
// per-variable clamp 2) from one gradient pass with the fit's seeds (offset 0), and three directions: all
// parameters, the extinction parameters (mut) only and the albedo parameters (alb) only. For bases t_b = 0, .15,
// .30, .45 (in units of d) and h in 1e-4, 1e-3, 1e-2, 1e-1, evaluate the cost at x + t_b d and x + (t_b + h) d with
// the SAME seeds. Reported per direction and h: mean square of the difference (log-log slope over h: about 2 smooth,
// about 1 rough), the fixed-seed difference quotient against the score-function directional derivative g.d (g = J'r
// of the gradient pass at the base), and the row-level mismatch |(r(t+h)-r(t))/h - J d| / |J d|. Also J'r from one
// run against J'r of an independent seed (offset 1), and the cost's seed-to-seed sd.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import { lmGen, solveSPD, cost } from '../src/lib/calibration/fitv2/lm';
import { nodeWorkerPool } from '../src/lib/calibration/fitv2/nodepool';
import {
  buildLayout,
  lowerBounds,
  startVector,
  upperBounds,
} from '../src/lib/calibration/fitv2/params';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
} from '../tests/helpers/simObsV3';

const POINT = process.env.POINT ?? 'prior';
const PHOTONS = Number(process.env.PHOTONS ?? 4000);
const FIT_PHOTONS = Number(process.env.FIT_PHOTONS ?? 4000);
const TRUTH_PHOTONS = Number(process.env.TRUTH_PHOTONS ?? 40000);
const WORKERS = Number(process.env.WORKERS ?? 4);
const HS = (process.env.HS ?? '1e-4,1e-3,1e-2,1e-1').split(',').map(Number);
const BASES = (process.env.BASES ?? '0,0.15,0.3,0.45').split(',').map(Number);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
const dot = (a: ArrayLike<number>, b: ArrayLike<number>) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
};
const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const lines: string[] = [];
const log = (s: string) => {
  lines.push(s);
  console.log(s);
};

it(`E0 roughness ${POINT} ${PHOTONS}`, async () => {
  mkdirSync(OUT, { recursive: true });
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 59));
  const sim = simulateObs({ truth, photons: TRUTH_PHOTONS, noise: 0.004 });
  const layout = buildLayout(prior, sim.obs, {
    blackModel: 'patch',
    free: [0, 1, 2, 3, 4],
  });
  const eng = new Engine(prior, sim.obs, layout);
  const n = layout.defs.length;
  const lo = lowerBounds(layout);
  const hi = upperBounds(layout);
  const pool = await nodeWorkerPool(WORKERS);
  const ev = async (
    x: Float64Array,
    photons: number,
    off: number,
    grad: boolean,
  ) => {
    const gen = eng.evaluate(x, photons, off, grad);
    let st = gen.next();
    while (!st.done) st = gen.next(await pool.run(st.value));
    return st.value;
  };
  try {
    let x = startVector(layout);
    if (POINT === 'fit') {
      const gen = lmGen((xx) => eng.evaluate(xx, FIT_PHOTONS, 0, true), x, {
        maxIter: 8,
        lo,
        hi,
      });
      let st = gen.next();
      while (!st.done) st = gen.next(await pool.run(st.value));
      x = st.value.x;
      log(
        `fit point: ${st.value.iterations} iterations at ${FIT_PHOTONS} photons, cost ${st.value.cost.toFixed(2)}`,
      );
    }
    const at = (d: Float64Array, t: number) => {
      const y = new Float64Array(n);
      for (let i = 0; i < n; i++)
        y[i] = Math.min(hi[i], Math.max(lo[i], x[i] + t * d[i]));
      return y;
    };
    // the step: damped Gauss-Newton from the gradient pass at x
    const e0 = await ev(x, PHOTONS, 0, true);
    const m = e0.r.length;
    const gradOf = (e: { J: Float64Array; r: Float64Array }) => {
      const g = new Float64Array(n);
      for (let i = 0; i < m; i++)
        for (let a = 0; a < n; a++) g[a] += e.J[i * n + a] * e.r[i];
      return g;
    };
    const A = new Float64Array(n * n);
    for (let i = 0; i < m; i++)
      for (let a = 0; a < n; a++) {
        const ja = e0.J[i * n + a];
        if (ja !== 0)
          for (let b = 0; b < n; b++) A[a * n + b] += ja * e0.J[i * n + b];
      }
    const damped = Float64Array.from(A);
    for (let i = 0; i < n; i++)
      damped[i * n + i] += 1e-2 * Math.max(A[i * n + i], 1e-9);
    const g0 = gradOf(e0);
    const dFull = solveSPD(
      damped,
      g0.map((v) => -v),
      n,
    ).map((v) => Math.max(-2, Math.min(2, v)));
    const dirs: Record<string, Float64Array> = {
      all: dFull,
      mut: dFull.map((v, i) => (layout.defs[i].kind === 'mut' ? v : 0)),
      alb: dFull.map((v, i) => (layout.defs[i].kind === 'alb' ? v : 0)),
    };
    log(
      `POINT=${POINT} PHOTONS=${PHOTONS}: n=${n}, m=${m}, cost at x ${cost(e0.r).toFixed(3)}, |d|=${Math.hypot(...dFull).toFixed(3)}, |d_mut|=${Math.hypot(...dirs.mut).toFixed(3)}, |d_alb|=${Math.hypot(...dirs.alb).toFixed(3)}`,
    );
    // J'r of one run against an independent seed, and the cost's seed-to-seed sd
    const e1 = await ev(x, PHOTONS, 1, true);
    const e2 = await ev(x, PHOTONS, 2, false);
    const g1 = gradOf(e1);
    const costs = [cost(e0.r), cost(e1.r), cost(e2.r)];
    const cm = mean(costs);
    const cSd = Math.sqrt(
      costs.reduce((a, b) => a + (b - cm) ** 2, 0) / (costs.length - 1),
    );
    const gaa = dot(g0, g0);
    const summary: Record<string, unknown> = {
      point: POINT,
      photons: PHOTONS,
      costBySeed: costs,
      costSeedSd: cSd,
      gradient: {
        normA: Math.sqrt(gaa),
        normB: Math.sqrt(dot(g1, g1)),
        dotAB_over_dotAA: dot(g0, g1) / gaa,
        cosAB: dot(g0, g1) / Math.sqrt(gaa * dot(g1, g1)),
      },
    };
    log(
      `cost by seed ${costs.map((c) => c.toFixed(3)).join(' / ')} (sd ${cSd.toFixed(3)}); g_a.g_b / g_a.g_a = ${(dot(g0, g1) / gaa).toFixed(3)}, cos ${(dot(g0, g1) / Math.sqrt(gaa * dot(g1, g1))).toFixed(3)}`,
    );
    const dirSummary: Record<string, unknown> = {};
    for (const [name, d] of Object.entries(dirs)) {
      if (Math.hypot(...d) === 0) continue;
      // per base: gradient pass at the base (cost, J, r), then plain passes at base + h
      const rows: {
        t: number;
        score: number;
        diffs: number[];
        rowMis: number[];
      }[] = [];
      for (const t of BASES) {
        const b = await ev(at(d, t), PHOTONS, 0, true);
        const cb = cost(b.r);
        const gb = gradOf(b);
        const Jd = new Float64Array(m);
        for (let i = 0; i < m; i++)
          for (let a = 0; a < n; a++) Jd[i] += b.J[i * n + a] * d[a];
        const diffs: number[] = [];
        const rowMis: number[] = [];
        for (const h of HS) {
          const p = await ev(at(d, t + h), PHOTONS, 0, false);
          diffs.push(cost(p.r) - cb);
          // the clamp at the bounds can shorten the step; use the true parameter change for the row quotient
          let num = 0;
          const nJd = Math.sqrt(dot(Jd, Jd));
          for (let i = 0; i < m; i++)
            num += ((p.r[i] - b.r[i]) / h - Jd[i]) ** 2;
          rowMis.push(Math.sqrt(num) / Math.max(nJd, 1e-300));
        }
        rows.push({ t, score: dot(gb, d), diffs, rowMis });
      }
      const perH = HS.map((h, k) => {
        const dl = rows.map((r) => r.diffs[k]);
        return {
          h,
          meanSquare: mean(dl.map((v) => v * v)),
          meanQuotient: mean(dl.map((v) => v / h)),
          quotientSdOverBases: Math.sqrt(
            mean(dl.map((v) => (v / h - mean(dl.map((w) => w / h))) ** 2)),
          ),
          meanScoreDeriv: mean(rows.map((r) => r.score)),
          meanRowMismatch: mean(rows.map((r) => r.rowMis[k])),
          fractionZero: dl.filter((v) => v === 0).length / dl.length,
        };
      });
      // log-log slope of the mean square over h (least squares on points with a positive mean square)
      const pts = perH
        .filter((p) => p.meanSquare > 0)
        .map((p) => [Math.log(p.h), Math.log(p.meanSquare)]);
      let slope = NaN;
      if (pts.length >= 2) {
        const mx = mean(pts.map((p) => p[0])),
          my = mean(pts.map((p) => p[1]));
        slope =
          pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) /
          pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
      }
      dirSummary[name] = { slope, perH, bases: rows };
      log(
        `direction ${name}: log-log slope of mean square vs h = ${slope.toFixed(2)}`,
      );
      for (const p of perH)
        log(
          `  h ${p.h}: mean sq ${p.meanSquare.toExponential(3)}, quotient ${p.meanQuotient.toFixed(4)} (sd over bases ${p.quotientSdOverBases.toFixed(4)}) vs score g.d ${p.meanScoreDeriv.toFixed(4)}, row mismatch ${p.meanRowMismatch.toFixed(3)}`,
        );
    }
    summary.directions = dirSummary;
    writeFileSync(
      `${OUT}/e0_${POINT}_${PHOTONS}.json`,
      JSON.stringify(summary, null, 1),
    );
    writeFileSync(`${OUT}/e0_${POINT}_${PHOTONS}.txt`, `${lines.join('\n')}\n`);
  } finally {
    pool.close();
  }
}, 21_600_000);
