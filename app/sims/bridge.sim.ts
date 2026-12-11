// v2 bridge diagnostic (see bridgeLib.ts). One job = one level and start. In-sample: never a score.
// Env: LEVEL = L1 | L2 | L3 | L4 | L5; START = 0..3 (0 = v1 parameters); SMOKE=1 for a short run (3 sweeps, no hi-fi rescore).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import modelJson from '../src/assets/model_cone.json' with { type: 'json' };
import {
  loadData,
  predictAll,
  score,
  setMC,
  type Interior,
  type Params,
} from './likeForLikeLib';
import { Bridge, buildWindows } from './bridgeLib';

const env = process.env;
const LEVEL = env.LEVEL ?? 'L1';
const START = Number(env.START ?? 0);
const SMOKE = env.SMOKE === '1';
const OUT = env.SIM_OUT ?? 'scratch_tmp';
const ROOT = join(process.cwd(), '..');
const j = modelJson as unknown as { mut: number[][]; rback: number };

const interior: Interior = LEVEL === 'L5' ? 'cavity' : 'mirror';
const photometric = LEVEL === 'L2' || LEVEL === 'L4' || LEVEL === 'L5';
const extras = LEVEL === 'L3' || LEVEL === 'L4' || LEVEL === 'L5';
const freeRb = interior === 'mirror';
const freeRi = LEVEL === 'L5';

let seed = 1234 + 7 * START;
const rnd = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};
const gauss = () =>
  Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
const v1: Params = {
  mut: j.mut.map((r) => [...r]) as Params['mut'],
  rback: j.rback,
  ri: 0.6,
  deposit: 0,
};
function startParams(): Params {
  if (START === 0) return v1;
  if (START === 1)
    return {
      mut: Array.from({ length: 5 }, () => [10, 10, 10]),
      rback: 0.5,
      ri: 0.6,
      deposit: 0,
    };
  return {
    mut: v1.mut.map((r) =>
      r.map((x) => x * Math.exp(0.35 * gauss())),
    ) as Params['mut'],
    rback: Math.min(0.97, Math.max(0.2, v1.rback + 0.1 * gauss())),
    ri: freeRi ? Math.min(0.9, Math.max(0.2, 0.6 + 0.1 * gauss())) : 0.6,
    deposit: 0,
  };
}
const clone = (p: Params): Params => ({
  ...p,
  mut: p.mut.map((r) => [...r]) as Params['mut'],
});
const lerpUp = (v: number, f: number) => (f < 1 ? v * f : 1 - (1 - v) / f);
const stat = (a: number[]) => {
  const s = [...a].sort((x, y) => x - y);
  const q = (t: number) => {
    const h = (s.length - 1) * t,
      i = Math.floor(h);
    return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (h - i);
  };
  return { n: s.length, median: q(0.5), p90: q(0.9) };
};

it(`bridge ${LEVEL} start ${START}`, () => {
  const d = loadData(ROOT);
  mkdirSync(OUT, { recursive: true });
  setMC(20000, 11);
  const { a0, extra } = buildWindows(ROOT, d, interior, extras);
  const br = new Bridge(d, interior, [...a0, ...extra], photometric);
  const setCount: Record<string, number> = {};
  for (const b of br.wins) setCount[b.set] = (setCount[b.set] ?? 0) + 1;
  let m = startParams();
  let f = br.fit(m);
  let best = f.cost;
  const log: string[] = [
    `windows ${JSON.stringify(setCount)} groups ${br.groups.length}`,
    `start ${best}`,
  ];
  const t0 = Date.now();
  const keys: (string | [number, number])[] = [];
  for (let a = 0; a < 5; a++) for (let c = 0; c < 3; c++) keys.push([a, c]);
  if (freeRb) keys.push('rback');
  if (freeRi) keys.push('ri');
  const SCHED = SMOKE
    ? [[0.6, 1.6]]
    : ([
        ...Array(3).fill([0.3, 0.6, 1.6, 3.0]),
        ...Array(2).fill([0.75, 1.33]),
        ...Array(2).fill([0.87, 1.15]),
        ...Array(2).fill([0.94, 1.07]),
      ] as number[][]);
  const retau = () => {
    br.updateTau(f);
    f = br.fit(m);
    best = f.cost;
  };
  const sweep = (fcts: number[]) => {
    let improved = false;
    for (const k of keys)
      for (const fct of fcts) {
        const q = clone(m);
        if (Array.isArray(k)) q.mut[k[0]][k[1]] *= fct;
        else if (k === 'rback')
          q.rback = Math.min(0.98, Math.max(0.02, lerpUp(m.rback, fct)));
        else q.ri = Math.min(0.95, Math.max(0.05, lerpUp(m.ri, fct)));
        const g = br.fit(q);
        if (g.cost < best - 1e-4) {
          best = g.cost;
          m = q;
          f = g;
          improved = true;
        }
      }
    return improved;
  };
  SCHED.forEach((fcts, i) => {
    retau();
    sweep(fcts);
    log.push(
      `sweep ${i} cost ${best.toFixed(3)} tau ${[...br.tau].map(([k, v]) => `${k}:${v.toFixed(3)}`).join(' ')} evals ${br.ev.evals} t ${Math.round((Date.now() - t0) / 1000)}s`,
    );
  });
  for (let extraR = 0; extraR < (SMOKE ? 0 : 4); extraR++) {
    retau();
    if (!sweep([0.97, 1.03])) break;
    log.push(`extra cost ${best.toFixed(3)}`);
  }
  retau();
  // scores with the A0 scorer, at fit fidelity and (mirror rows) at 200k photons with another seed
  const pr = br.predictions(m).pr;
  const fit = score(pr, d);
  const abs = br.absolute(m);
  const inFitBy: Record<string, number[]> = {};
  br.wins.forEach((b, i) => {
    if (b.w.role === 'sample') (inFitBy[b.set] ??= []).push(f.inFit[i]);
  });
  const inFit = Object.fromEntries(
    Object.entries(inFitBy).map(([k, v]) => [k, stat(v)]),
  );
  let hi = fit;
  if (!SMOKE) {
    setMC(200000, 21);
    hi = score(predictAll(m, interior, d), d);
  }
  writeFileSync(
    join(OUT, `${LEVEL}_${START}.json`),
    JSON.stringify({
      level: LEVEL,
      start: START,
      interior,
      photometric,
      extras,
      params: m,
      alb: pr.alb,
      cost: best,
      tau: Object.fromEntries(br.tau),
      setCount,
      fit,
      hi,
      absolute: abs,
      inFit,
      nuisance: f.nuisance,
      evals: br.ev.evals,
      seconds: (Date.now() - t0) / 1000,
      log,
    }),
  );
}, 21_600_000);
