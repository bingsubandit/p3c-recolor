// v2 like-for-like diagnostic (see likeForLikeLib.ts). One job = one variant, objective metric and start.
// Env: VARIANT = V1 (score only) | A0 (mirror, rback free) | A1 (cavity) | A2 (cavity, ri free) | A3 (cavity, ri and deposit
// free) | A3d (cavity, deposit free, ri fixed 0.6); METRIC = de76 (v1's objective, A) | de00 (B); START = 0..3.
// In-sample on print-1 walls and wedge photo 1 only: a diagnostic, never a score.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import modelJson from '../tests/fixtures/historical/model_cone.json' with { type: 'json' };
import {
  Evaluator,
  loadData,
  objective,
  predictAll,
  score,
  setMC,
  type Interior,
  type Metric,
  type Params,
} from './likeForLikeLib';

const env = process.env;
const VARIANT = env.VARIANT ?? 'A0';
const METRIC = (env.METRIC ?? 'de76') as Metric;
const START = Number(env.START ?? 0);
const OUT = env.SIM_OUT ?? 'scratch_tmp';
const ROOT = join(process.cwd(), '..');
const j = modelJson as unknown as {
  mut: number[][];
  rback: number;
  ri: number;
  albedo: number[][];
};

const interior: Interior =
  VARIANT === 'A0' || VARIANT === 'V1' ? 'mirror' : 'cavity';
const freeRb = interior === 'mirror';
const freeRi = VARIANT === 'A2' || VARIANT === 'A3';
const freeDep = VARIANT === 'A3' || VARIANT === 'A3d';

// seeded gaussian
let seed = 1234 + 7 * START;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const gauss = () =>
  Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());

function startParams(): Params {
  const v1: Params = {
    mut: j.mut.map((r) => [...r]) as Params['mut'],
    rback: j.rback,
    ri: 0.6,
    deposit: freeDep ? 0.0041 : 0,
  };
  if (START === 0) return v1;
  if (START === 1)
    return {
      mut: Array.from({ length: 5 }, () => [10, 10, 10]),
      rback: 0.5,
      ri: 0.6,
      deposit: freeDep ? 0.0041 : 0,
    };
  return {
    mut: v1.mut.map((r) =>
      r.map((x) => x * Math.exp(0.35 * gauss())),
    ) as Params['mut'],
    rback: Math.min(0.97, Math.max(0.2, v1.rback + 0.1 * gauss())),
    ri: freeRi ? Math.min(0.9, Math.max(0.2, 0.6 + 0.1 * gauss())) : 0.6,
    deposit: freeDep ? Math.abs(0.004 + 0.003 * gauss()) : 0,
  };
}

const clone = (p: Params): Params => ({
  ...p,
  mut: p.mut.map((r) => [...r]) as Params['mut'],
});
const lerpUp = (v: number, f: number) => (f < 1 ? v * f : 1 - (1 - v) / f);

it(`like-for-like ${VARIANT} ${METRIC} start ${START}`, () => {
  const d = loadData(ROOT);
  mkdirSync(OUT, { recursive: true });
  const tag = `${VARIANT}_${METRIC}_${START}`;
  if (VARIANT === 'V1') {
    // v1 as shipped (alb as in the file) and with albedo re-inverted under v2 adding-doubling
    const p: Params = {
      mut: j.mut as Params['mut'],
      rback: j.rback,
      ri: 0.6,
      deposit: 0,
    };
    const rows: Record<string, unknown> = {};
    for (const [name, ph, sd] of [
      ['mc20k', 20000, 11],
      ['mc200k', 200000, 21],
    ] as const) {
      setMC(ph, sd);
      const ship = predictAll(p, 'mirror', d, j.albedo as Params['mut']);
      const reinv = predictAll(p, 'mirror', d);
      rows[name] = {
        shippedAlb: {
          ...score(ship, d),
          obj76: objective(ship, d, 'de76'),
          obj00: objective(ship, d, 'de00'),
        },
        reinvertedAlb: {
          ...score(reinv, d),
          obj76: objective(reinv, d, 'de76'),
          obj00: objective(reinv, d, 'de00'),
          alb: reinv.alb,
        },
      };
    }
    writeFileSync(join(OUT, `${tag}.json`), JSON.stringify(rows));
    return;
  }
  setMC(20000, 11);
  const ev = new Evaluator(d, interior);
  const f = (p: Params) => objective(ev.predict(p), d, METRIC);
  let m = startParams();
  let best = f(m);
  const log: string[] = [`start ${best}`];
  const t0 = Date.now();
  const keys: (string | [number, number])[] = [];
  for (let a = 0; a < 5; a++) for (let c = 0; c < 3; c++) keys.push([a, c]);
  if (freeRb) keys.push('rback');
  if (freeRi) keys.push('ri');
  if (freeDep) keys.push('deposit');
  const SCHED = [
    ...Array(3).fill([0.3, 0.6, 1.6, 3.0]),
    ...Array(2).fill([0.75, 1.33]),
    ...Array(2).fill([0.87, 1.15]),
    ...Array(2).fill([0.94, 1.07]),
  ] as number[][];
  const sweep = (fcts: number[]) => {
    let improved = false;
    for (const k of keys)
      for (const fct of fcts) {
        const q = clone(m);
        if (Array.isArray(k)) q.mut[k[0]][k[1]] *= fct;
        else if (k === 'rback')
          q.rback = Math.min(0.98, Math.max(0.02, lerpUp(m.rback, fct)));
        else if (k === 'ri')
          q.ri = Math.min(0.95, Math.max(0.05, lerpUp(m.ri, fct)));
        else {
          q.deposit =
            fct < 1
              ? m.deposit * fct
              : Math.min(0.05, m.deposit + 0.004 * (fct - 1));
          if (q.deposit === m.deposit) continue;
        }
        const v = f(q);
        if (v < best - 1e-4) {
          best = v;
          m = q;
          improved = true;
        }
      }
    return improved;
  };
  SCHED.forEach((fcts, i) => {
    sweep(fcts);
    log.push(
      `sweep ${i} obj ${best.toFixed(4)} evals ${ev.evals} t ${Math.round((Date.now() - t0) / 1000)}s`,
    );
  });
  for (let extra = 0; extra < 4 && sweep([0.97, 1.03]); extra++)
    log.push(`extra obj ${best.toFixed(4)}`);
  // scores at the fit fidelity and (Monte Carlo rows) at 200k photons with another seed
  const pr = ev.predict(m);
  const fit = {
    ...score(pr, d),
    obj76: objective(pr, d, 'de76'),
    obj00: objective(pr, d, 'de00'),
  };
  setMC(200000, 21);
  const prHi = predictAll(m, interior, d);
  const hi = {
    ...score(prHi, d),
    obj76: objective(prHi, d, 'de76'),
    obj00: objective(prHi, d, 'de00'),
  };
  writeFileSync(
    join(OUT, `${tag}.json`),
    JSON.stringify({
      variant: VARIANT,
      metric: METRIC,
      start: START,
      interior,
      free: { rback: freeRb, ri: freeRi, deposit: freeDep },
      params: m,
      alb: pr.alb,
      objective: best,
      fit,
      hi,
      evals: ev.evals,
      seconds: (Date.now() - t0) / 1000,
      log,
    }),
  );
}, 21_600_000);
