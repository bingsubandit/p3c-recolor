// Scores E3 as pre-registered in project/research/fit-methods-literature.md. Usage: node fit_e3_accept.mjs DIR
// (DIR holds e3_<VARIANT>_<TRUTH>.json of every job). Accept H' (variant file label Hp) if (i) paired mean H' - C <= -0.15 and the one-sided 95 %
// bootstrap upper end (10 000 resamples of the truths, mulberry32 seed 1) is below 0, or (ii) paired mean H' - C <= +0.15
// and H''s median wall time per fit is <= 50 % of C's (H' at the budget of C's median, variant Hp; or H' at half of it,
// variant Hh: each is scored for (ii) with its own paired mean and wall time). One verdict.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d) =>
  readdirSync(d).flatMap((f) =>
    statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
  );
const data = {};
for (const f of walk(process.argv[2]))
  if (/e3_[A-Za-z]+_\d+\.json$/.test(f)) {
    const j = JSON.parse(readFileSync(f, 'utf8'));
    (data[j.variant] ??= {})[j.truth] = j.runs;
  }
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const median = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
const truths = Object.keys(data.C ?? {}).sort();
const med = (V) => truths.map((t) => mean(data[V][t].map((r) => r.heldMedian)));
const walls = (V) => truths.flatMap((t) => data[V][t].map((r) => r.wallS));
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
console.log(`truths: ${truths.join(' ')}`);
for (const V of Object.keys(data).sort())
  console.log(
    `${V}: held-out median per truth ${med(V).map((v) => v.toFixed(3)).join(' ')}; mean ${mean(med(V)).toFixed(3)}; median wall per fit ${median(walls(V)).toFixed(0)} s`,
  );
const hc = paired('Hp', 'C');
const ha = paired('Hp', 'A');
const wr = median(walls('Hp')) / median(walls('C'));
const p1 = hc.mean <= -0.15 && hc.upper95 < 0;
const p2 = hc.mean <= 0.15 && wr <= 0.5;
console.log(
  `H' - C: mean ${hc.mean.toFixed(3)}, per truth ${hc.d.map((v) => v.toFixed(2)).join(' ')}, one-sided 95% upper ${hc.upper95.toFixed(3)} -> (i) ${p1 ? 'PASS' : 'FAIL'}`,
);
console.log(
  `H' wall / C wall (medians per fit): ${wr.toFixed(3)}; H' - C mean <= +0.15: ${hc.mean <= 0.15} -> (ii) ${p2 ? 'PASS' : 'FAIL'}`,
);
let p3 = false;
if (data.Hh) {
  const hh = paired('Hh', 'C');
  const wh = median(walls('Hh')) / median(walls('C'));
  p3 = hh.mean <= 0.15 && wh <= 0.5;
  console.log(
    `Hh (H' at half of C's median wall time) - C: mean ${hh.mean.toFixed(3)}, wall / C wall ${wh.toFixed(3)} -> (ii) on Hh ${p3 ? 'PASS' : 'FAIL'}`,
  );
}
console.log(`H' - A: mean ${ha.mean.toFixed(3)} (reported, not a criterion)`);
console.log(`VERDICT H': ${p1 || p2 || p3 ? 'ACCEPT' : 'REJECT'}`);
