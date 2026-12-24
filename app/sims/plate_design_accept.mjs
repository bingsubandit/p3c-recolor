// Accept rule of the confirmatory re-score (project/research/plate-v3-unit-design.md "Decision of Dec 4").
// usage: cat result-lines.txt | node sims/plate_design_accept.mjs   (lines containing `RESULT {json}`, rescore runs only)
import { readFileSync } from 'node:fs';
const rows = new Map();
for (const l of readFileSync(0, 'utf8').split('\n')) {
  const m = l.match(/RESULT (\{.*\})/);
  if (!m) continue;
  const r = JSON.parse(m[1]);
  if (r.rescore && !r.smoke && !r.mode) rows.set(`${r.design}|${r.truth}`, r);
}
const get = (d, t) => rows.get(`${d}|${t}`);
const T = [1, 2, 3, 4, 5, 6];
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const f3 = (v) => (Number.isFinite(v) ? v.toFixed(3) : 'n/a');
console.log(
  'design truth  med    p90    floor  conv  resid  (truth 7 = misspecified, g = 0.3, reported not scored)',
);
for (const d of ['a', 'f', 'f16'])
  for (const t of [...T, 7]) {
    const r = get(d, t);
    console.log(
      `${d.padEnd(6)} ${t}      ${r ? `${f3(r.med)} ${f3(r.p90)} ${f3(r.floor)} ${r.converged ? 'yes ' : 'NO  '} ${f3(r.fitResidualMed)}` : 'MISSING'}`,
    );
  }
const verdict = (d) => {
  const miss = T.filter((t) => !get(d, t) || !get('a', t));
  if (miss.length) return { ok: false, why: `missing truths ${miss}` };
  const A = T.map((t) => get('a', t)),
    X = T.map((t) => get(d, t));
  const bad = T.filter((t) => !get(d, t).converged);
  const dmed = mean(X.map((r) => r.med)) - mean(A.map((r) => r.med));
  const fl = mean(A.map((r) => r.floor));
  const dp90 = mean(X.map((r) => r.p90)) - mean(A.map((r) => r.p90));
  const wins = T.filter((t) => get(d, t).med < get('a', t).med).length;
  return {
    dmed,
    fl,
    dp90,
    wins,
    bad,
    aBad: T.filter((t) => !get('a', t).converged),
  };
};
const p = verdict('f16');
console.log("\nf16-A' non-inferior to a (mean over truths 1-6):");
if (p.why) console.log('INCOMPLETE:', p.why);
else {
  const c1 = p.dmed <= p.fl,
    c2 = p.dp90 <= 0,
    c3 = p.bad.length === 0;
  console.log(
    `  (i)  mean median diff ${f3(p.dmed)} <= mean floor ${f3(p.fl)}: ${c1 ? 'PASS' : 'FAIL'}`,
  );
  console.log(
    `  (ii) mean p90 diff ${f3(p.dp90)} <= 0: ${c2 ? 'PASS' : 'FAIL'}`,
  );
  console.log(
    `  non-converged f16 fits (each a failure): ${p.bad.length ? p.bad : 'none'}; non-converged a fits (kept as printed): ${p.aBad.length ? p.aBad : 'none'}`,
  );
  console.log(`  ACCEPT A': ${c1 && c2 && c3 ? 'YES' : 'NO'}`);
}
const q = verdict('f');
if (!q.why)
  console.log(
    `\nfor information, f18 vs a: mean median diff ${f3(q.dmed)} (floor ${f3(q.fl)}), truths with lower median ${q.wins}/6, mean p90 diff ${f3(q.dp90)}, non-converged f18: ${q.bad.length ? q.bad : 'none'}`,
  );
