// v2-vs-v1 takeover scoring, step 2: reads the COMMITTED predictions, then the measured values, scores once.
//   SCORE_HOLDOUT=1 npx tsx scripts/v2_takeover_score.ts
// Sets: check print (paper x0.9 normalisation = primary, paper+K secondary), model test print (IMG_2751), Prusa holdout
// (v2: data/benchmark/ours_cal_v2/predictions.json; v1: v1-predictions.json, "Ours, uncalibrated" of the bench).
// Rule (v2-takeover-registration.md): per set v2 median <= v1 median + 0.3 and v2 p90 <= v1 p90 + 1.0, and the pooled
// median (all swatches of all scored sets) lower for v2. Anchored variants are secondary and never enter the rule.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import {
  deltaE00,
  labToLin,
  linToLab,
  type Lab,
  type RGB,
} from '../src/lib/color.ts';
import { loadHoldoutLabs } from './benchV2Lib.ts';

const P = '../project/research/v2-takeover-predictions/';
const B = '../data/benchmark/ours_cal_v2/';
const rd = (f: string) => JSON.parse(readFileSync(f, 'utf8'));
const sums = readFileSync(P + 'SHA256SUMS', 'utf8')
  .trim()
  .split('\n')
  .map((l) => l.split(/\s+/));
for (const [h, f] of sums) {
  const base = f.startsWith('data/') ? '../' : P;
  const got = createHash('sha256')
    .update(readFileSync(base + f))
    .digest('hex');
  if (got !== h) throw new Error(`${f} differs from SHA256SUMS`);
}
const pct = (a: number[], p: number) => {
  const s = [...a].sort((x, y) => x - y);
  const k = (s.length - 1) * (p / 100);
  const lo = Math.floor(k);
  return s[lo] + (s[Math.ceil(k)] - s[lo]) * (k - lo);
};
const stats = (e: number[]) => ({
  n: e.length,
  median: pct(e, 50),
  p90: pct(e, 90),
  mean: e.reduce((a, b) => a + b, 0) / e.length,
});
const de = (a: number[], b: number[]) => deltaE00(a as Lab, b as Lab);

const meas = rd('../data/measurements/measurements.json') as {
  print: string;
  photo: string;
  swatch: string;
  variant?: string;
  measured: { lab: number[] };
}[];
const anchor = (lab: number[], refPred: number[], level: number): number[] => {
  const l = labToLin(lab as Lab) as RGB;
  const r = labToLin(refPred as Lab) as RGB;
  return linToLab(l.map((v, c) => (v * level) / r[c]) as RGB) as number[];
};

interface Pred {
  id: string;
  v1: { lab: number[] };
  v2: { lab: number[] };
}
interface PFile {
  rows: Pred[];
  refW: { v1: number[]; v2: number[] };
}
type Scored = {
  id: string;
  v1: number;
  v2: number;
  v1a?: number;
  v2a?: number;
};
const sets: Record<string, Scored[]> = {};
const labOf = (id: string, f: (r: (typeof meas)[0]) => boolean) => {
  const r = meas.find((x) => f(x) && x.swatch === id);
  if (!r) throw new Error('no measured value for ' + id);
  return r.measured.lab;
};
const chk = rd(P + 'predictions-check-print.json') as PFile;
for (const [name, variant] of [
  ['check-print', 'paper (x0.9), original box geometry'],
  ['check-print-paperK', 'paper+K, original box geometry'],
] as const)
  sets[name] = chk.rows.map((p) => {
    const m = labOf(
      p.id,
      (r) =>
        r.print === 'P3C calibration check' &&
        r.photo.startsWith('c70d9b10') &&
        r.variant === variant,
    );
    return { id: p.id, v1: de(p.v1.lab, m), v2: de(p.v2.lab, m) };
  });
const mt = rd(P + 'predictions-model-test-print.json') as PFile;
sets['model-test-print'] = mt.rows.map((p) => {
  const m = labOf(
    p.id,
    (r) =>
      r.print === 'P3C model test print' && r.photo === 'IMG_2751 (overhead)',
  );
  return {
    id: p.id,
    v1: de(p.v1.lab, m),
    v2: de(p.v2.lab, m),
    v1a: de(anchor(p.v1.lab, mt.refW.v1, 0.85), m),
    v2a: de(anchor(p.v2.lab, mt.refW.v2, 0.85), m),
  };
});
// Prusa holdout
const labs = loadHoldoutLabs();
const p2 = rd(B + 'predictions.json') as {
  rows: { id: string; lab: number[] }[];
};
const p1 = rd(B + 'v1-predictions.json') as {
  rows: { id: string; lab: number[] }[];
};
sets['prusa-holdout'] = labs.map((l, i) => ({
  id: p2.rows[i].id,
  v1: de(p1.rows[i].lab, l),
  v2: de(p2.rows[i].lab, l),
}));

const out: Record<string, unknown> = {};
const report = (name: string, v: 'v1' | 'v2' | 'v1a' | 'v2a') =>
  stats(sets[name].map((r) => r[v] as number));
for (const name of Object.keys(sets)) {
  out[name] = {
    v1: report(name, 'v1'),
    v2: report(name, 'v2'),
    ...(sets[name][0].v1a !== undefined
      ? { v1_Wanchored: report(name, 'v1a'), v2_Wanchored: report(name, 'v2a') }
      : {}),
    rows: sets[name],
  };
}
const verdictSets = ['check-print', 'model-test-print', 'prusa-holdout'];
const rule = verdictSets.map((n) => {
  const a = report(n, 'v1');
  const b = report(n, 'v2');
  return {
    set: n,
    medianOk: b.median <= a.median + 0.3,
    p90Ok: b.p90 <= a.p90 + 1.0,
  };
});
const pool = (v: 'v1' | 'v2') =>
  stats(verdictSets.flatMap((n) => sets[n].map((r) => r[v] as number)));
const pooled = { v1: pool('v1'), v2: pool('v2') };
const accept =
  rule.every((r) => r.medianOk && r.p90Ok) &&
  pooled.v2.median < pooled.v1.median;
const result = { rule, pooled, accept, sets: out };
writeFileSync(P + 'scores.json', JSON.stringify(result, null, 1));
const f = (s: { n: number; median: number; p90: number }) =>
  `n ${s.n} median ${s.median.toFixed(2)} p90 ${s.p90.toFixed(2)}`;
for (const n of Object.keys(sets))
  console.log(
    n.padEnd(20),
    'v1',
    f(report(n, 'v1')),
    '| v2',
    f(report(n, 'v2')),
  );
console.log(JSON.stringify(rule));
console.log('pooled v1', f(pooled.v1), '| v2', f(pooled.v2), 'ACCEPT', accept);
