// Criteria D1-D4 of project/research/lmeb-predeclaration-2026-12.md, computed exactly as declared.
// node sims/lmeb_analyze.mjs DIR_B DIR_C DEVSEC [DIR_ANCH]
//   DIR_B / DIR_C: directories holding the unzipped artifacts of runs B and C (found recursively; an artifact directory
//   name holds its variant, `SEARCH_lmeb` / `SEARCH_coord`, `ANCHORED_1`). DEVSEC: dev-box seconds of ONE coord fit of
//   fold 0 at seed 20011 (the same fit as in run B), which scales the runner times (D4).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const walk = (d) =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
const [dirB, dirC, devSec, dirA] = process.argv.slice(2);
const med = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];
const mean = (v) => v.reduce((a, b) => a + b, 0) / v.length;
const q = (v, x) =>
  [...v].sort((a, b) => a - b)[
    Math.min(v.length - 1, Math.ceil(x * v.length) - 1)
  ];

// ---- D1: run B
const lockedRows = JSON.parse(
  readFileSync(new URL('./enginefit/locked.json', import.meta.url), 'utf8'),
)['prusa-fitting'].rows;
const byArm = { lmeb: {}, coord: {} };
const secsB = { lmeb: [], coord: [] };
for (const f of walk(dirB).filter((p) => /locked_new_.*\.json$/.test(p))) {
  const arm = /SEARCH_lmeb/.test(f) ? 'lmeb' : 'coord';
  const d = JSON.parse(readFileSync(f, 'utf8'));
  for (const fo of d.folds) {
    secsB[arm].push({ k: fo.k, seed: fo.seed, s: fo.fitSeconds });
    fo.ids.forEach((id, j) => {
      (byArm[arm][id] ??= []).push(fo.des[j]);
    });
  }
}
const ids = Object.keys(byArm.lmeb)
  .map(Number)
  .sort((a, b) => a - b);
const e = (arm) => ids.map((i) => mean(byArm[arm][i]));
const eL = e('lmeb');
const eC = e('coord');
const d = eL.map((v, i) => v - eC[i]);
const hexes = [...new Set(lockedRows.flatMap((r) => r.hex))];
const rowF = ids.map((i) =>
  [...new Set(lockedRows[i].hex)].map((h) => hexes.indexOf(h)),
);
let st = 2026121701 >>> 0; // mulberry32
const u = () => {
  st = (st + 0x6d2b79f5) >>> 0;
  let t = st;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const B = 10000;
const boot = [];
for (let b = 0; b < B; b++) {
  const w = hexes.map(() => -Math.log(1 - u()));
  let sw = 0;
  let sd = 0;
  rowF.forEach((fs, i) => {
    const wi = fs.reduce((p, f) => p * w[f], 1);
    sw += wi;
    sd += wi * d[i];
  });
  boot.push(sd / sw);
}
const p95 = q(boot, 0.95);
console.log(
  `D1 rows ${ids.length} filaments ${hexes.length}: mean d ${mean(d).toFixed(3)}; bootstrap p95 ${p95.toFixed(3)} -> ${p95 < 0 ? 'PASS' : 'FAIL'}`,
);
const popt = (a) =>
  `median ${med(a).toFixed(2)} mean ${mean(a).toFixed(2)} p90 ${q(a, 0.9).toFixed(2)}`;
console.log(`   per-row seed-mean dE00: lmeb ${popt(eL)}; coord ${popt(eC)}`);

// ---- C
const c = { lmeb: [], coord: [], anch: [] };
for (const f of walk(dirC).filter((p) => /e5_.*\.json$/.test(p))) {
  const arm = /ANCHORED_1/.test(f)
    ? 'anch'
    : /SEARCH_lmeb/.test(f)
      ? 'lmeb'
      : 'coord';
  c[arm].push(JSON.parse(readFileSync(f, 'utf8')));
}
const reals = (arm) =>
  Object.fromEntries(c[arm].flatMap((j) => j.perReal.map((r) => [r.real, r])));
const rl = reals('lmeb');
const rc = reals('coord');
const rs = Object.keys(rl)
  .map(Number)
  .sort((a, b) => a - b);
const m = rs.map((r) => mean(rl[r].vt.map((v, i) => v - rc[r].vt[i])));
const n = m.length;
const mm = mean(m);
const sd = Math.sqrt(m.reduce((a, v) => a + (v - mm) ** 2, 0) / (n - 1));
const T95 = { 5: 2.015048 }[n - 1];
const ub = mm + (T95 * sd) / Math.sqrt(n);
console.log(
  `D2 realisations ${rs.join(',')}: m_r ${m.map((v) => v.toFixed(2)).join(' ')}; mean ${mm.toFixed(3)} upper bound (t ${T95}, ${n - 1} df) ${ub.toFixed(3)} -> ${ub < 0 ? 'PASS' : 'FAIL'}`,
);
const pairL = rs.flatMap((r) => rl[r].pair);
const pairC = rs.flatMap((r) => rc[r].pair);
const vtL = rs.flatMap((r) => rl[r].vt);
const vtC = rs.flatMap((r) => rc[r].vt);
const floor = c.lmeb.flatMap((j) => j.floor);
const raw = med(pairL);
const fl = med(floor);
console.log(
  `D3 lmeb fit-to-fit median raw ${raw.toFixed(2)} (limit 2.36) -> ${raw <= 2.36 ? 'PASS' : 'FAIL'}; evaluation floor median ${fl.toFixed(2)}, corrected sqrt(raw^2 - floor^2) ${Math.sqrt(Math.max(0, raw * raw - fl * fl)).toFixed(2)}`,
);
console.log(`   fit-to-fit: lmeb ${popt(pairL)}; coord ${popt(pairC)}`);
console.log(`   fit-to-truth: lmeb ${popt(vtL)}; coord ${popt(vtC)}`);

// ---- D4
const tC = secsB.coord.find((x) => x.k === 0 && x.seed === 20011)?.s;
const factor = Number(devSec) / tC;
const tl = [...secsB.lmeb.map((x) => x.s), ...c.lmeb.flatMap((j) => j.times)];
const medRunner = med(tl);
console.log(
  `D4 runner coord fold0/20011 ${tC?.toFixed(0)} s, dev ${devSec} s, factor ${factor.toFixed(3)}; lmeb fit median runner ${medRunner.toFixed(0)} s (B ${med(secsB.lmeb.map((x) => x.s)).toFixed(0)}, C ${med(c.lmeb.flatMap((j) => j.times)).toFixed(0)}) -> dev ${(medRunner * factor).toFixed(0)} s (limit 90) -> ${medRunner * factor <= 90 ? 'PASS' : 'FAIL'}`,
);

// ---- descriptive anchored
if (c.anch.length) {
  const ra = reals('anch');
  const pa = rs.flatMap((r) => (ra[r] ? ra[r].pair : []));
  const ess = c.anch.flatMap((j) => j.essLog);
  console.log(
    `ANCHORED (descriptive): fit-to-fit ${popt(pa)} vs lmeb ${popt(pairL)}; fit-to-truth ${popt(rs.flatMap((r) => (ra[r] ? ra[r].vt : [])))}; ESS last-round median over fits ${med(ess.map((x) => x.median)).toFixed(3)}, last-round min ${Math.min(...ess.map((x) => x.min)).toFixed(3)}, min over all rounds ${Math.min(...ess.map((x) => x.minAll)).toFixed(3)}; fits ${ess.length}, time median ${med(c.anch.flatMap((j) => j.times)).toFixed(0)} s`,
  );
}
