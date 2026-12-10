// Scores the validation of project/research/anchor-gp-validation.md. Usage: node sims/anchor_gp_accept.mjs DIR [LEVEL=5]
// reads anchor_gp_valid_*.json (and anchor_gp_curve_*.json for the curve table) in DIR.
import { readdirSync, readFileSync } from 'node:fs';
const dir = process.argv[2];
const LEVEL = process.argv[3] ?? '5';
const q = (a, p) => {
  const s = [...a].sort((x, y) => x - y);
  const h = (s.length - 1) * p,
    i = Math.floor(h);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (h - i);
};
const load = (g) =>
  readdirSync(dir)
    .filter((f) => f.startsWith(`anchor_gp_${g}_`) && f.endsWith('.json'))
    .sort()
    .map((f) => JSON.parse(readFileSync(`${dir}/${f}`)));
const pool = (runs, key) => runs.flatMap((r) => r.errors[key] ?? []);
const f = (x) => x.toFixed(3);
const curve = load('curve');
if (curve.length) {
  console.log(
    `learning curve (draws ${curve.map((r) => r.draw)}), pooled p90 dE00, fast anchors, additive`,
  );
  for (const L of [1, 2, 3, 4, 5]) {
    const e = pool(curve, `fast/add/L${L}`);
    if (e.length)
      console.log(
        `  L${L}: p50 ${f(q(e, 0.5))} p90 ${f(q(e, 0.9))} p95 ${f(q(e, 0.95))} (n ${e.length})`,
      );
  }
  console.log(`  MC seed-to-seed p90 ${f(q(curve.flatMap((r) => r.mc), 0.9))}`);
}
const v = load('valid');
if (v.length) {
  const mc90 = q(
    v.flatMap((r) => r.mc),
    0.9,
  );
  console.log(
    `validation, draws ${v.map((r) => r.draw)}, level L${LEVEL}; MC seed-to-seed p90 ${f(mc90)} p50 ${f(q(v.flatMap((r) => r.mc), 0.5))}`,
  );
  const rhoFits = v.flatMap((r) =>
    Object.entries(r.rho)
      .filter(([k]) => k === `fast/rho/L${LEVEL}`)
      .flatMap(([, a]) => a.flat()),
  );
  const rej = rhoFits.filter(([rho, se]) => Math.abs(rho - 1) > 2 * se).length;
  const rhoRejects = rej > rhoFits.length / 2;
  console.log(
    `R4 rho: median ${f(q(rhoFits.map((x) => x[0]), 0.5))} range ${f(Math.min(...rhoFits.map((x) => x[0])))}..${f(Math.max(...rhoFits.map((x) => x[0])))}; |rho-1|>2se in ${rej}/${rhoFits.length} fits -> additive ${rhoRejects ? 'REJECTED' : 'not rejected'}`,
  );
  for (const kind of ['fast', 'coarse'])
    for (const form of ['add', 'rho']) {
      const key = `${kind}/${form}/L${LEVEL}`;
      const e = pool(v, key);
      if (!e.length) continue;
      const p90 = q(e, 0.9);
      const per = [0, 1, 2]
        .map((j) =>
          f(
            q(
              e.filter((_, i) => i % 3 === j),
              0.9,
            ),
          ),
        )
        .join(' / ');
      const perDraw = v.map((r) => f(q(r.errors[key], 0.9))).join(' ');
      console.log(
        `${key}: p50 ${f(q(e, 0.5))} p90 ${f(p90)} p95 ${f(q(e, 0.95))} | p90 by angle 90/60/30 ${per} | by draw ${perDraw} -> ${p90 <= mc90 ? 'PASS' : 'FAIL'} vs MC`,
      );
    }
  const primary = rhoRejects ? 'rho' : 'add';
  const e = pool(v, `fast/${primary}/L${LEVEL}`);
  console.log(
    `R1 (primary form ${primary}, fast anchors): p90 ${f(q(e, 0.9))} vs ${f(mc90)} -> ${q(e, 0.9) <= mc90 ? 'PASS' : 'FAIL'}`,
  );
}
