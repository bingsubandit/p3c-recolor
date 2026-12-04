import { appendFileSync } from 'node:fs';
const log = (...a: unknown[]) =>
  appendFileSync(process.env.OUT ?? 'scratch_tmp/out.log', a.join(' ') + '\n');
import {
  plate,
  truthVector,
  evalAt,
  median,
  nodeWorkerPool,
  buildLayout,
  Engine,
  heldDE,
} from './common';
import { startVector, modelAt } from '../src/lib/calibration/fitv2/params';
import { covariance } from '../src/lib/calibration/fitv2/lm';
import { it } from 'vitest';
it('diag', async () => {
  const kind = (process.env.KIND ?? 'mini') as 'mini' | 'full';
  const P = plate(kind);
  const lay = buildLayout(P.prior, P.fitObs, {
    blackModel: 'patch',
    raw: { F: true, T: true },
    free: P.free,
  });
  const eng = new Engine(P.prior, P.fitObs, lay);
  log(
    'obs',
    P.fitObs.length,
    'preds',
    eng.preds.length,
    'params',
    lay.defs.length,
    'held',
    P.held.length,
  );
  const pool = await nodeWorkerPool(4);
  const x0 = startVector(lay);
  const xt = truthVector(lay, P.truth, x0);
  const c = (r: Float64Array) => r.reduce((s, v) => s + v * v, 0) / 2;
  const nObs = P.fitObs.length;
  const dataCost = (r: Float64Array) => {
    let s = 0;
    for (let i = 0; i < 3 * nObs; i++) s += r[i] * r[i];
    return s / (3 * nObs);
  };
  for (const ph of [1000, 4000, 16000]) {
    let t = Date.now();
    const a = await evalAt(pool, eng, xt, ph, 0, ph === 4000);
    const ta = Date.now() - t;
    const b = await evalAt(pool, eng, xt, ph, 1, false);
    let d = 0;
    for (let i = 0; i < 3 * nObs; i++) d += (a.r[i] - b.r[i]) ** 2;
    log(
      `photons ${ph}: pass ${ta} ms (grad ${ph === 4000}), steps ${a.steps.toExponential(2)}; at truth: mean r^2 per data residual ${dataCost(a.r).toFixed(3)}, median dE00 ${median(a.dE00).toFixed(2)}; MC part var of r (two seeds) ${(d / 2 / (3 * nObs)).toFixed(3)}`,
    );
  }
  {
    // per feature MC noise in dE at 4000
    const a = await evalAt(pool, eng, xt, 4000, 0, false);
    const b = await evalAt(pool, eng, xt, 4000, 1, false);
    const byF: Record<string, number[]> = {};
    P.fitObs.forEach((o, i) => {
      let d = 0;
      for (let k = 0; k < 3; k++) d += (a.r[3 * i + k] - b.r[3 * i + k]) ** 2;
      (byF[o.feature] ??= []).push(Math.sqrt(d / 2 / 3));
    });
    log(
      'MC sd of residual per component (sigma units) at 4000 by feature:',
      Object.entries(byF)
        .map(([k, v]) => `${k} ${median(v).toFixed(2)}`)
        .join(', '),
    );
  }
  // identifiability: J at truth, high photons
  const t0 = Date.now();
  const J = await evalAt(pool, eng, xt, 16000, 3, true);
  log('grad pass 16000', Date.now() - t0, 'ms');
  const n = lay.defs.length;
  const cov = covariance(J.J, J.r.length, n);
  const sd: Record<string, number> = {};
  lay.defs.forEach((d, j) => (sd[d.key] = Math.sqrt(cov[j * n + j])));
  log(
    'posterior sd of log mut (lin. at truth, nominal sigma):',
    lay.defs
      .filter((d) => d.kind === 'mut')
      .map((d) => `${d.key} ${sd[d.key].toFixed(3)}`)
      .join(' '),
  );
  log(
    'posterior sd of logit alb:',
    lay.defs
      .filter((d) => d.kind === 'alb')
      .map((d) => `${d.key} ${sd[d.key].toFixed(2)}`)
      .join(' '),
  );
  // posterior draws -> held-out dE
  const L: number[] = new Array(n * n).fill(0);
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) {
      let s = cov[i * n + j];
      for (let k = 0; k < j; k++) s -= L[i * n + k] * L[j * n + k];
      L[i * n + j] = i === j ? Math.sqrt(Math.max(s, 1e-30)) : s / L[j * n + j];
    }
  let seed = 1;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const gauss = () =>
    Math.sqrt(-2 * Math.log(rnd())) * Math.cos(2 * Math.PI * rnd());
  const all: number[] = [];
  for (let k = 0; k < 12; k++) {
    const z = Array.from({ length: n }, gauss);
    const x = Float64Array.from(xt, (v, i) => {
      let s = 0;
      for (let j = 0; j <= i; j++) s += L[i * n + j] * z[j];
      return v + s;
    });
    const m = modelAt(P.prior, lay, x);
    all.push(...heldDE(m, P.held, P.sim, 20000, 99));
  }
  const tm = modelAt(P.prior, lay, xt);
  log(
    'held-out dE at truth params (MC floor at 20000 vs truthOf):',
    heldDE(tm, P.held, P.sim)
      .map((v) => v.toFixed(2))
      .join(' '),
  );
  log('held-out dE from posterior draws: median', median(all).toFixed(2));
  pool.close();
});
