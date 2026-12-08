// Scores sims/joint_fit.sim.ts output. Usage: node joint_fit_accept.mjs DIR [FAMILY]
// Prints, per pipeline: scenes, held-out dE00 (median of scene medians, p90 of all), recovery bias and sd by parameter class,
// and the coverage of the Laplace intervals (share within 1 and 1.96 sd, q68 and q95 of |error| / sd). With both
// pipelines on the same seeds, the paired difference of the scene medians of held-out dE00.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d) =>
  readdirSync(d).flatMap((f) =>
    statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)],
  );
const fam = process.argv[3];
const recs = walk(process.argv[2])
  .filter((f) => /joint_fit_.*\.json$/.test(f))
  .flatMap((f) => JSON.parse(readFileSync(f, 'utf8')))
  .filter((r) => !fam || r.family === fam);
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const sd = (v) =>
  v.length > 1
    ? Math.sqrt(
        (mean(v.map((x) => (x - mean(v)) ** 2)) * v.length) / (v.length - 1),
      )
    : NaN;
const q = (v, p) => {
  const s = [...v].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};
const f = (x, d = 2) => (Number.isFinite(x) ? x.toFixed(d) : 'n/a');
for (const pipe of ['joint', 'sequential']) {
  const rs = recs.filter((r) => r.pipeline === pipe);
  if (!rs.length) continue;
  console.log(
    `== ${pipe}: ${rs.length} scenes, ${rs.filter((r) => r.converged).length} converged, mean wall ${f(mean(rs.map((r) => r.wallS)), 0)} s`,
  );
  const med = rs.map((r) => r.heldMedian);
  console.log(
    `  held-out dE00 vs truth: median of scene medians ${f(q(med, 0.5))}, mean ${f(mean(med))}, p90 of all ${f(q(rs.flatMap((r) => r.heldDE), 0.9))}`,
  );
  const ps = rs.flatMap((r) => r.params);
  for (const cls of ['mut', 'alb', 'ri']) {
    const e = ps.filter((p) => p.cls === cls).map((p) => p.err);
    if (e.length)
      console.log(
        `  ${cls}: n ${e.length} bias ${f(mean(e), 3)} sd ${f(sd(e), 3)} median|err| ${f(q(e.map(Math.abs), 0.5), 3)}`,
      );
  }
  console.log(
    '  q68 of |err|/sd by class: ' +
      ['mut', 'alb', 'ri']
        .map(
          (c) =>
            `${c} ${f(q(ps.filter((p) => p.cls === c).map((p) => Math.abs(p.z)).filter(Number.isFinite), 0.68))}`,
        )
        .join(', '),
  );
  const z = ps.map((p) => Math.abs(p.z)).filter(Number.isFinite);
  console.log(
    `  Laplace coverage (all parameters, n ${z.length}): within 1 sd ${f(z.filter((v) => v <= 1).length / z.length)}, within 1.96 sd ${f(z.filter((v) => v <= 1.96).length / z.length)}, q68 ${f(q(z, 0.68))}, q95 ${f(q(z, 0.95))}`,
  );
  if (pipe === 'joint') {
    for (const alt of [
      'diagonalMc',
      'clusterPred',
      'clusterView',
      'clusterPredMc',
      'clusterViewMc',
    ]) {
      const pa = rs.flatMap((r) => r.paramsAlt?.[alt] ?? []);
      if (!pa.length) continue;
      const q68 = (cls) =>
        f(
          q(
            pa.filter((p) => p.cls === cls).map((p) => Math.abs(p.z)),
            0.68,
          ),
        );
      const za = pa.map((p) => Math.abs(p.z)).filter(Number.isFinite);
      console.log(
        `  [sd variant ${alt}] within 1 sd ${f(za.filter((v) => v <= 1).length / za.length)}, q68 mut ${q68('mut')} alb ${q68('alb')} ri ${q68('ri')}`,
      );
    }
    const taus = {};
    for (const r of rs)
      for (const [k, v] of Object.entries(r.tau ?? {}))
        (taus[k] ??= []).push(v);
    console.log(
      '  model-error scale tau (median): ' +
        Object.entries(taus)
          .map(([k, v]) => `${k} ${f(q(v, 0.5), 3)}`)
          .join(', '),
    );
  }
}
const J = recs.filter((r) => r.pipeline === 'joint'),
  S = recs.filter((r) => r.pipeline === 'sequential');
const pairs = J.flatMap((j) =>
  S.filter((s) => s.seed === j.seed && s.family === j.family).map((s) => [
    j,
    s,
  ]),
);
if (pairs.length) {
  const d = pairs.map(([j, s]) => j.heldMedian - s.heldMedian);
  console.log(
    `== paired by seed (${pairs.length}): joint minus sequential held-out dE00 median ${f(q(d, 0.5))}, mean ${f(mean(d))}, joint better in ${d.filter((v) => v < 0).length} of ${d.length}`,
  );
}
