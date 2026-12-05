// Scores E1 as pre-registered in project/research/fit-methods-literature.md. Usage: node fit_staged_accept.mjs DIR
// (DIR holds e1_<VARIANT>_<TRUTH>.json of every job, in subdirectories or not).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d) =>
  readdirSync(d).flatMap((f) =>
    statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
  );
// ALIAS="D:C,Dp:Cp" scores E1b's D and Dp by the same rules as C and C'
const alias = Object.fromEntries(
  (process.env.ALIAS ?? '')
    .split(',')
    .filter(Boolean)
    .map((p) => p.split(':')),
);
const data = {};
for (const f of walk(process.argv[2]))
  if (/e1_[A-Za-z]+_\d+\.json$/.test(f)) {
    const j = JSON.parse(readFileSync(f, 'utf8'));
    (data[alias[j.variant] ?? j.variant] ??= {})[j.truth] = j.runs;
  }
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v) => {
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};
const truths = Object.keys(data.A ?? {}).sort();
const med = (V) => truths.map((t) => mean(data[V][t].map((r) => r.heldMedian)));
const steps = (V) =>
  truths.reduce(
    (a, t) => a + data[V][t].reduce((b, r) => b + r.fitPhotonSteps, 0),
    0,
  );
const wall = (V) =>
  truths.reduce((a, t) => a + data[V][t].reduce((b, r) => b + r.wallS, 0), 0);
function mulberry32(a) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function paired(X, Y) {
  const d = med(X).map((v, i) => v - med(Y)[i]);
  const rnd = mulberry32(1);
  const boots = Array.from({ length: 10000 }, () =>
    mean(Array.from(d, () => d[Math.floor(rnd() * d.length)])),
  ).sort((a, b) => a - b);
  return { d, mean: mean(d), upper95: boots[Math.floor(0.95 * boots.length)] };
}
const out = [];
const say = (s) => {
  out.push(s);
  console.log(s);
};
say(`truths: ${truths.join(' ')}`);
for (const V of Object.keys(data).sort())
  say(
    `${V}: held-out median per truth ${med(V).map((v) => v.toFixed(3)).join(' ')}; mean ${mean(med(V)).toFixed(3)}; seed spread (sd of median between fit seeds, mean over truths) ${mean(truths.map((t) => sd(data[V][t].map((r) => r.heldMedian)))).toFixed(3)}; photon steps ${steps(V)}; wall ${wall(V).toFixed(0)} s`,
  );
const verdict = (C) => {
  const ca = paired(C, 'A'),
    cb = paired(C, 'B');
  const ratio = steps(C) / steps('B');
  const p1 = ca.mean <= -0.5 && ca.upper95 < 0;
  const p2 = cb.mean <= 0.15;
  const p3 = ratio <= 0.35;
  say(
    `${C} - A: mean ${ca.mean.toFixed(3)}, per truth ${ca.d.map((v) => v.toFixed(2)).join(' ')}, one-sided 95% upper ${ca.upper95.toFixed(3)} -> criterion 1 (<= -0.5 and upper < 0): ${p1 ? 'PASS' : 'FAIL'}`,
  );
  say(
    `${C} - B: mean ${cb.mean.toFixed(3)} -> criterion 2 (<= +0.15): ${p2 ? 'PASS' : 'FAIL'}`,
  );
  say(
    `${C} photon steps / B: ${ratio.toFixed(3)} -> criterion 3 (<= 0.35): ${p3 ? 'PASS' : 'FAIL'}`,
  );
  return p1 && p2 && p3;
};
if (data.C) say(`C verdict: ${verdict('C') ? 'ACCEPT' : 'REJECT'}`);
if (data.Cp) {
  const ok = verdict('Cp');
  const cc = paired('Cp', 'C');
  say(
    `Cp - C: mean ${cc.mean.toFixed(3)} (adopt over C needs <= -0.15 and Cp passing)`,
  );
  say(`Cp verdict: ${ok && cc.mean <= -0.15 ? 'ADOPT OVER C' : 'NOT ADOPTED'}`);
}
