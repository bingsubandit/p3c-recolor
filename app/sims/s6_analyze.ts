// S6 analysis: applies the pass rules of project/research/s6-prereg-2026-12-16.md, section 6, exactly as written, to the
// shards of s6_validate.sim.ts (fits) and s6_cov.sim.ts (coverage-only seed sets).
// Usage: npx tsx sims/s6_analyze.ts SHARDS_DIR OUT_JSON. Reads only the shard files.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  S6_CONFIG,
  binomInterval,
  chi2Interval,
  cpUpper,
  mean,
  quantile,
} from './s6Stats';

type Pair = {
  label: string;
  action: string;
  candidate: boolean;
  D: number;
  Dj: number;
  g: number;
  V: number;
  s: number;
};
interface FitRun {
  k: number;
  thetaTrue: number[][];
  thetaEst: number[][];
  s5: { free: [number, number][]; materials: { mut: Pair[] }[] };
  armKeys: Record<string, string>;
  thetaFit: Record<string, { theta: number[][]; seconds: number }>;
  de: Record<string, number[]>;
  spread: number[][];
}
interface FitShard {
  fixture: string;
  arm: string;
  targets: { class: string }[];
  runs: FitRun[];
}
interface CovRun {
  k: number;
  free: [number, number][];
  calibrated: number[];
  materials: { name: string; mut: Pair[] }[];
}

const dir = process.argv[2];
const outFile = process.argv[3];
const files = readdirSync(dir).filter((f) => f.endsWith('.json'));
const load = (prefix: string) =>
  files
    .filter((f) => f.startsWith(prefix))
    .sort()
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));
const fitShards = load('s6_') as FitShard[];
const covShards = load('s6cov_') as { fixture: string; runs: CovRun[] }[];
const sha = (f: string) =>
  createHash('sha256')
    .update(readFileSync(join(dir, f)))
    .digest('hex');

const ARMS = ['legacy', 's5', 'fitall', 'keep', 'lmmap', 's5nb'];
const CLASSES = ['dark', 'white', 'chromatic'];
const M = S6_CONFIG.margin;

// ---- rule 1 and rule 4: dE00 on the unprinted targets ----------------------------------------------------------------
const cells: Record<string, FitShard[]> = {};
for (const s of fitShards) (cells[`${s.fixture}/${s.arm}`] ??= []).push(s);

const pooled = (shards: FitShard[], arm: string, cls: string): number[] =>
  shards.flatMap((s) =>
    s.runs.flatMap((r) =>
      r.de[arm].filter((_, i) => s.targets[i].class === cls),
    ),
  );
const perRunMean = (shards: FitShard[], arm: string, cls: string): number[] =>
  shards.flatMap((s) =>
    s.runs.map((r) =>
      mean(r.de[arm].filter((_, i) => s.targets[i].class === cls)),
    ),
  );

const rule1: unknown[] = [];
const rule4: unknown[] = [];
const armTable: unknown[] = [];
let rule1Pass = true;
let rule4Pass = true;
for (const [cell, shards] of Object.entries(cells)) {
  for (const cls of CLASSES) {
    if (!pooled(shards, 's5', cls).length) continue;
    const stat = (arm: string) => {
      const v = pooled(shards, arm, cls);
      return { median: quantile(v, 0.5), p90: quantile(v, 0.9), n: v.length };
    };
    const st = Object.fromEntries(ARMS.map((a) => [a, stat(a)]));
    armTable.push({ cell, class: cls, ...st });
    const ok = (key: 'median' | 'p90') =>
      st.s5[key] <= Math.min(st.fitall[key], st.keep[key]) + M;
    const pass1 = ok('median') && ok('p90');
    // oracle: per run, the better of fit-all and keep-all on the class mean
    const fa = perRunMean(shards, 'fitall', cls);
    const kp = perRunMean(shards, 'keep', cls);
    const oracle = fa.map((v, i) => Math.min(v, kp[i]));
    const regret = (arm: string) =>
      mean(perRunMean(shards, arm, cls).map((v, i) => v - oracle[i]));
    rule1.push({
      cell,
      class: cls,
      pass: pass1,
      medianS5: st.s5.median,
      medianBest: Math.min(st.fitall.median, st.keep.median),
      p90S5: st.s5.p90,
      p90Best: Math.min(st.fitall.p90, st.keep.p90),
      regret: Object.fromEntries(
        ['s5', 'legacy', 'fitall', 'keep', 'lmmap'].map((a) => [a, regret(a)]),
      ),
    });
    if (!pass1) rule1Pass = false;
    if (cls === 'dark') {
      const ok4 = (key: 'median' | 'p90') => st.s5[key] <= st.s5nb[key] + M;
      const pass4 = ok4('median') && ok4('p90');
      rule4.push({
        cell,
        pass: pass4,
        medianS5: st.s5.median,
        medianNoBlack: st.s5nb.median,
        p90S5: st.s5.p90,
        p90NoBlack: st.s5nb.p90,
        runsWithDifferentFreeSet: shards.reduce(
          (n, s) =>
            n + s.runs.filter((r) => r.armKeys.s5 !== r.armKeys.s5nb).length,
          0,
        ),
        runs: shards.reduce((n, sh) => n + sh.runs.length, 0),
      });
      if (!pass4) rule4Pass = false;
    }
  }
}

// ---- rule 2: realised against predicted -----------------------------------------------------------------------------
const rule2: unknown[] = [];
let rule2Pass = true;
for (const [cell, shards] of Object.entries(cells)) {
  type Item = {
    f: number;
    c: number;
    errFit: number;
    errKeep: number;
    V: number;
    g: number;
  };
  const items: Item[] = [];
  for (const s of shards)
    for (const r of s.runs) {
      const th = r.thetaFit[r.armKeys.s5]?.theta;
      if (!th) continue;
      for (const [f, c] of r.s5.free) {
        const p = r.s5.materials[f].mut[c];
        items.push({
          f,
          c,
          errFit: th[f][c] - r.thetaTrue[f][c],
          errKeep: r.thetaEst[f][c] - r.thetaTrue[f][c],
          V: p.V,
          g: p.g,
        });
      }
    }
  if (!items.length) {
    rule2.push({ cell, pass: false, note: 'no freed pair' });
    rule2Pass = false;
    continue;
  }
  // (i) sign: the fit is closer than the estimate, observed against the predicted rate (2/pi) atan(sigma_p / sqrt V)
  const obs = items.filter((i) => i.errFit ** 2 < i.errKeep ** 2).length;
  const rho = items.map(
    (i) => (2 / Math.PI) * Math.atan(Math.LN2 / Math.sqrt(i.V)),
  );
  const mu = rho.reduce((a, b) => a + b, 0);
  const sd = Math.sqrt(rho.reduce((a, b) => a + b * (1 - b), 0));
  const signPass = Math.abs(obs - mu) <= 1.96 * sd;
  // (ii) and (iii): per pair with at least 10 items
  const byPair = new Map<string, Item[]>();
  for (const i of items)
    byPair.set(`${i.f}/${i.c}`, [...(byPair.get(`${i.f}/${i.c}`) ?? []), i]);
  const tested = [...byPair.values()].filter((v) => v.length >= 10);
  const nT = tested.length;
  const need = nT ? binomInterval(nT, 0.95)[0] : 0;
  const chiIn = tested.filter((v) => {
    const S = v.reduce((a, i) => a + i.errFit ** 2 / i.V, 0);
    const [lo, hi] = chi2Interval(v.length);
    return S >= lo && S <= hi;
  }).length;
  const ratioVE = tested.map(
    (v) =>
      v.reduce((a, i) => a + i.V, 0) / v.reduce((a, i) => a + i.errFit ** 2, 0),
  );
  const wald = (z: number, p: number) =>
    tested.filter((v) => {
      const n = v.length;
      const x = v.filter(
        (i) => Math.abs(i.errFit) <= z * Math.sqrt(i.V),
      ).length;
      const [lo, hi] = binomInterval(n, p);
      return x >= lo && x <= hi;
    }).length;
  const q68 = wald(1, 0.6826894921);
  const q95 = wald(1.959963985, 0.95);
  const chiPass = nT > 0 && chiIn >= need;
  const q68Pass = nT > 0 && q68 >= need;
  const q95Pass = nT > 0 && q95 >= need;
  const pass = signPass && chiPass && q68Pass && q95Pass;
  if (!pass) rule2Pass = false;
  rule2.push({
    cell,
    pass,
    items: items.length,
    sign: { observed: obs, predicted: mu, sd, pass: signPass },
    testedPairs: nT,
    requiredInside: need,
    chi2: {
      inside: chiIn,
      pass: chiPass,
      medianPredictedOverEmpirical: quantile(ratioVE, 0.5),
    },
    q68: { inside: q68, pass: q68Pass },
    q95: { inside: q95, pass: q95Pass },
  });
}

// ---- rule 3: flips, calibrate nothing, spread ------------------------------------------------------------------------
const rule3: unknown[] = [];
let rule3Pass = true;
for (const fx of ['cmykw', 'eight', 'dev8']) {
  const runs = covShards
    .filter((s) => s.fixture === fx)
    .flatMap((s) => s.runs)
    .sort((a, b) => a.k - b.k);
  if (!runs.length) {
    rule3Pass = false;
    rule3.push({ fixture: fx, pass: false, note: 'no coverage shards' });
    continue;
  }
  let trials = 0;
  let flips = 0;
  let actionFlips = 0;
  let borderline = 0;
  const perDecision = new Map<
    string,
    { flips: number; fit: number; keep: number }
  >();
  for (let j = 0; j + 1 < runs.length; j += 2) {
    const a = runs[j];
    const b = runs[j + 1];
    a.materials.forEach((m, mi) =>
      m.mut.forEach((p, c) => {
        if (!p.candidate) return;
        const q = b.materials[mi].mut[c];
        trials++;
        const flip =
          (p.label === 'fit' && q.label === 'keep') ||
          (p.label === 'keep' && q.label === 'fit');
        if (flip) flips++;
        if (p.action !== q.action) actionFlips++;
        if (p.label === 'borderline' || q.label === 'borderline') borderline++;
        const key = `${m.name}/${c}`;
        const e = perDecision.get(key) ?? { flips: 0, fit: 0, keep: 0 };
        if (flip) e.flips++;
        perDecision.set(key, e);
      }),
    );
  }
  const nothing = runs.filter((r) => r.free.length === 0).length;
  const upper = cpUpper(flips, trials);
  const pass =
    upper <= S6_CONFIG.eps &&
    (fx !== 'cmykw' || nothing === 0) &&
    runs.length >= 100;
  if (!pass) rule3Pass = false;
  // the spread of predictions from fit to fit comes from the fit shards of this fixture
  const spread = fitShards
    .filter((s) => s.fixture === fx)
    .flatMap((s) => s.runs.flatMap((r) => r.spread.flat()));
  rule3.push({
    fixture: fx,
    pass,
    seedSets: runs.length,
    pairsOfSets: Math.floor(runs.length / 2),
    trials,
    labelFlips: flips,
    upper95: upper,
    actionFlips,
    actionFlipUpper95: cpUpper(actionFlips, trials),
    pairsWithBorderlineLabel: borderline,
    maxFlipsOneDecision: Math.max(
      0,
      ...[...perDecision.values()].map((v) => v.flips),
    ),
    seedSetsCalibratingNothing: nothing,
    fitToFitSpreadDE00: {
      n: spread.length,
      median: quantile(spread, 0.5),
      p90: quantile(spread, 0.9),
      max: Math.max(-Infinity, ...spread),
    },
  });
}

// ---- counts of s5 v2 decisions (reported) -----------------------------------------------------------------------------
const counts: Record<string, unknown> = {};
for (const fx of ['cmykw', 'eight', 'dev8']) {
  const runs = covShards.filter((s) => s.fixture === fx).flatMap((s) => s.runs);
  const tally: Record<string, number> = {
    fit: 0,
    keep: 0,
    borderline: 0,
    fitAction: 0,
    keepAction: 0,
    candidates: 0,
  };
  for (const r of runs)
    for (const m of r.materials)
      for (const p of m.mut) {
        if (!p.candidate) continue;
        tally.candidates++;
        tally[p.label]++;
        tally[`${p.action}Action`]++;
      }
  counts[fx] = { seedSets: runs.length, ...tally };
}

const result = {
  schema: 's6-result-v1',
  rules: {
    rule1: rule1Pass,
    rule2: rule2Pass,
    rule3: rule3Pass,
    rule4: rule4Pass,
  },
  margin: M,
  counts,
  rule1,
  rule2,
  rule3,
  rule4,
  armTable,
  inputs: files.map((f) => ({ file: f, sha256: sha(f) })),
};
writeFileSync(outFile, JSON.stringify(result, null, 1));
process.stdout.write(`${JSON.stringify(result.rules)}\n`);
