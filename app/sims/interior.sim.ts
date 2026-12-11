// v2 interior diagnostic (project/research/v2-interior/): the physically derived enclosure interior (lightmodel/v2/enclosure.ts, no
// free parameter) against the mirror and the cavity, at the like-for-like level (A0 objective, likeForLikeLib.ts) and at the
// bridge's L4 level (bridgeLib.ts). In-sample on the fit data; never a score. No locked set.
// Env: LEVEL = E0 (A0 objective, enclosure, ri fixed 0.6) | E0r (same, ri free) | C0r (cavity, ri free) | M0ad (A0, mirror,
// rback free, rows through adding-doubling instead of Monte Carlo: the control for the AD homogenised laminate of mixed
// walls) | E4 (L4 objective, enclosure, ri free) | M4r (L4, mirror, rback and ri free);
// RI_STARTS = comma list of ri starts, each its own fit (default 0.6; 0.6,0.75 for the ri-free levels).
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { it } from 'vitest';
import modelJson from '../src/assets/model_cone.json' with { type: 'json' };
import {
  Evaluator,
  FORCE_AD,
  loadData,
  objective,
  predictAll,
  score,
  setMC,
  type Interior,
  type Params,
} from './likeForLikeLib';
import { Bridge, buildWindows } from './bridgeLib';

const env = process.env;
const LEVEL = env.LEVEL ?? 'E0';
const RIS = (env.RI_STARTS ?? '0.6').split(',').map(Number);
const SMOKE = env.SMOKE === '1';
const OUT = env.SIM_OUT ?? 'scratch_tmp';
const ROOT = join(process.cwd(), '..');
const j = modelJson as unknown as { mut: number[][]; rback: number };

const interior: Interior =
  LEVEL === 'E0' || LEVEL === 'E0r' || LEVEL === 'E4'
    ? 'enclosure'
    : LEVEL === 'C0r'
      ? 'cavity'
      : 'mirror';
const bridgeLevel = LEVEL === 'E4' || LEVEL === 'M4r';
const freeRb = interior === 'mirror';
const freeRi = LEVEL !== 'E0' && LEVEL !== 'M0ad';
FORCE_AD.on = LEVEL === 'M0ad';

const startParams = (ri: number): Params => ({
  mut: j.mut.map((r) => [...r]) as Params['mut'],
  rback: j.rback,
  ri,
  deposit: 0,
});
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
const SCHED = SMOKE
  ? [[0.6, 1.6]]
  : ([
      ...Array(3).fill([0.3, 0.6, 1.6, 3.0]),
      ...Array(2).fill([0.75, 1.33]),
      ...Array(2).fill([0.87, 1.15]),
      ...Array(2).fill([0.94, 1.07]),
    ] as number[][]);
const keysOf = () => {
  const keys: (string | [number, number])[] = [];
  for (let a = 0; a < 5; a++) for (let c = 0; c < 3; c++) keys.push([a, c]);
  if (freeRb) keys.push('rback');
  if (freeRi) keys.push('ri');
  return keys;
};
const move = (m: Params, k: string | [number, number], fct: number): Params => {
  const q = clone(m);
  if (Array.isArray(k)) q.mut[k[0]][k[1]] *= fct;
  else if (k === 'rback')
    q.rback = Math.min(0.98, Math.max(0.02, lerpUp(m.rback, fct)));
  else q.ri = Math.min(0.95, Math.max(0.05, lerpUp(m.ri, fct)));
  return q;
};

function runA0(ri0: number) {
  const d = loadData(ROOT);
  setMC(20000, 11);
  const ev = new Evaluator(d, interior);
  const f = (p: Params) => objective(ev.predict(p), d, 'de76');
  let m = startParams(ri0);
  let best = f(m);
  const log: string[] = [`start ${best}`];
  const t0 = Date.now();
  const keys = keysOf();
  const sweep = (fcts: number[]) => {
    let improved = false;
    for (const k of keys)
      for (const fct of fcts) {
        const q = move(m, k, fct);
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
      `sweep ${i} obj ${best.toFixed(4)} ri ${m.ri.toFixed(3)} rback ${m.rback.toFixed(3)} evals ${ev.evals} t ${Math.round((Date.now() - t0) / 1000)}s`,
    );
  });
  for (let extra = 0; extra < (SMOKE ? 0 : 4) && sweep([0.97, 1.03]); extra++)
    log.push(`extra obj ${best.toFixed(4)}`);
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
  return {
    params: m,
    alb: pr.alb,
    objective: best,
    fit,
    hi,
    evals: ev.evals,
    seconds: (Date.now() - t0) / 1000,
    log,
  };
}

function runBridge(ri0: number) {
  const d = loadData(ROOT);
  setMC(20000, 11);
  const { a0, extra } = buildWindows(ROOT, d, interior, true);
  const br = new Bridge(d, interior, [...a0, ...extra], true);
  const setCount: Record<string, number> = {};
  for (const b of br.wins) setCount[b.set] = (setCount[b.set] ?? 0) + 1;
  let m = startParams(ri0);
  let f = br.fit(m);
  let best = f.cost;
  const log: string[] = [
    `windows ${JSON.stringify(setCount)} groups ${br.groups.length}`,
    `start ${best}`,
  ];
  const t0 = Date.now();
  const keys = keysOf();
  const retau = () => {
    br.updateTau(f);
    f = br.fit(m);
    best = f.cost;
  };
  const sweep = (fcts: number[]) => {
    let improved = false;
    for (const k of keys)
      for (const fct of fcts) {
        const q = move(m, k, fct);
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
      `sweep ${i} cost ${best.toFixed(3)} ri ${m.ri.toFixed(3)} rback ${m.rback.toFixed(3)} tau ${[...br.tau].map(([k, v]) => `${k}:${v.toFixed(3)}`).join(' ')} evals ${br.ev.evals} t ${Math.round((Date.now() - t0) / 1000)}s`,
    );
  });
  for (let extraR = 0; extraR < (SMOKE ? 0 : 4); extraR++) {
    retau();
    if (!sweep([0.97, 1.03])) break;
    log.push(`extra cost ${best.toFixed(3)}`);
  }
  retau();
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
  setMC(200000, 21);
  const hi = score(predictAll(m, interior, d), d);
  return {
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
  };
}

it(`interior ${LEVEL}`, () => {
  mkdirSync(OUT, { recursive: true });
  for (const ri0 of RIS) {
    const r = bridgeLevel ? runBridge(ri0) : runA0(ri0);
    writeFileSync(
      join(OUT, `${LEVEL}_ri${ri0}.json`),
      JSON.stringify({
        level: LEVEL,
        interior,
        ri0,
        free: { rback: freeRb, ri: freeRi },
        enc: interior === 'enclosure' ? 'ENC of likeForLikeLib.ts' : undefined,
        ...r,
      }),
    );
  }
}, 21_600_000);
