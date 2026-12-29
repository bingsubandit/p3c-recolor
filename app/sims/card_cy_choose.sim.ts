// Which three-colour cell of the CMYKW card gives way to cyan + yellow 50/50 (project/research/card-cy-cell-prereg-2026-12.md).
// Expected Lab variance of unseen mixes under the lmmap posterior (Gaussian, prior sd ln 2 on ln mu_t, albedo tied to the
// solids), by finite differences on the adding-doubling solver. Uses the estimate and the reading noise only, no reading.
import { writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { CARD_MIXES } from '../src/lib/calibration/card';
import { linToLab, type RGB } from '../src/lib/color';
import { BUILTIN_SET, modelFromSet } from '../src/lib/filaments';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { engineModel, engineObs } from '../src/lib/lightmodel/engine';
import { cloneModel, type Model } from '../src/lib/lightmodel/model';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { CY, noiseSd, STRENGTHS, targets, type Rec } from './card_cy_lib';

const wall = (m: Model, r: Rec, c: number) => {
  const v = engineModel(m);
  const o = engineObs(
    v,
    r.slots.map((s) => s - 1),
    r.ratios,
  );
  return adValue(buildKernelInput(v, o.recipe, o.geom, c, 1, 1).input).value;
};
const solve = (m: Model, s: number, c: number, t: number) => {
  let lo = 0,
    hi = 0.99999;
  for (let i = 0; i < 26; i++) {
    const a = (lo + hi) / 2;
    m.filaments[s].alb[c] = a;
    if (wall(m, { slots: [s + 1], ratios: [1] }, c) < t) lo = a;
    else hi = a;
  }
};
const inverse = (A: number[][]) => {
  const n = A.length,
    M = A.map((r, i) => [...r, ...r.map((_, j) => (i === j ? 1 : 0))]);
  for (let i = 0; i < n; i++) {
    const p = M[i][i];
    M[i] = M[i].map((v) => v / p);
    for (let j = 0; j < n; j++)
      if (j !== i) {
        const f = M[j][i];
        M[j] = M[j].map((v, k) => v - f * M[i][k]);
      }
  }
  return M.map((r) => r.slice(n));
};
it('choose the cell', () => {
  const card: Rec[] = CARD_MIXES.map((m) => ({
    slots: m.map((x) => x[0]),
    ratios: m.map((x) => x[1] / 100),
  }));
  const mixes = card.filter((r) => r.slots.length > 1);
  const cand = mixes
    .map((r, i) => [r, i] as const)
    .filter(([r]) => r.slots.join() === '1,2,3');
  const T = targets();
  const out: Record<string, number[]> = {};
  const est = modelFromSet(BUILTIN_SET, { seed: ESTIMATE_SEED });
  for (const [cs, ys] of STRENGTHS) {
    const base = cloneModel(est);
    const goal = [0, 1, 2].map((s) =>
      [0, 1, 2].map((c) => wall(est, { slots: [s + 1], ratios: [1] }, c)),
    );
    const at = (th: number[]) => {
      const m = cloneModel(base);
      for (let s = 0; s < 3; s++)
        for (let c = 0; c < 3; c++) {
          m.filaments[s].mut[c] =
            est.filaments[s].mut[c] *
            Math.exp([cs, 0, ys][s] * Math.LN2 + th[3 * s + c]);
          solve(m, s, c, goal[s][c]);
        }
      return m;
    };
    const lab = (m: Model, r: Rec) =>
      linToLab([0, 1, 2].map((c) => Math.max(1e-5, wall(m, r, c))) as RGB);
    const h = 0.1,
      zero = Array(9).fill(0);
    const side = zero.map((_, k) =>
      [1, -1].map((d) => at(zero.map((_z, j) => (j === k ? d * h : 0)))),
    );
    const J = (r: Rec) => {
      const p = side.map(([a, b]) => {
        const x = lab(a, r),
          y = lab(b, r);
        return x.map((v, i) => (v - y[i]) / (2 * h));
      });
      return [0, 1, 2].map((i) => p.map((v) => v[i]));
    };
    const all = [...mixes, CY];
    const Jc = all.map(J),
      Jt = T.map((t) => ({ g: t.group, j: J(t.r) }));
    const variance = (use: number[]) => {
      const A = zero.map((_, a) =>
        zero.map((_z, b) => (a === b ? 1 / Math.LN2 ** 2 : 0)),
      );
      for (const i of use) {
        const w = 1 / (noiseSd(all[i]) ** 2 + 1 / 3);
        for (const row of Jc[i])
          for (let a = 0; a < 9; a++)
            for (let b = 0; b < 9; b++) A[a][b] += w * row[a] * row[b];
      }
      const P = inverse(A);
      const g: Record<string, number[]> = {};
      for (const { g: n, j } of Jt)
        (g[n] ??= []).push(
          j.reduce(
            (s, row) =>
              s +
              row.reduce(
                (q, v, a) =>
                  q + v * row.reduce((z, y, b) => z + P[a][b] * y, 0),
                0,
              ),
            0,
          ),
        );
      const m = Object.values(g).map((v) =>
        Math.sqrt(v.reduce((a, b) => a + b, 0) / v.length),
      );
      return {
        mean: m.reduce((a, b) => a + b, 0) / m.length,
        g: Object.fromEntries(
          Object.keys(g).map((k, i) => [k, +m[i].toFixed(2)]),
        ),
      };
    };
    const idx = mixes.map((_, i) => i),
      cy = mixes.length;
    const show = (n: string, use: number[]) => {
      const v = variance(use);
      (out[n] ??= []).push(v.mean);
      console.log(
        'strength',
        cs,
        ys,
        n.padEnd(24),
        v.mean.toFixed(3),
        JSON.stringify(v.g),
      );
    };
    show('now', idx);
    show('add', [...idx, cy]);
    for (const [r, i] of cand)
      show(`swap ${r.ratios.join('/')}`, [...idx.filter((j) => j !== i), cy]);
  }
  for (const [n, v] of Object.entries(out))
    console.log(
      'MEAN',
      n.padEnd(24),
      (v.reduce((a, b) => a + b, 0) / v.length).toFixed(3),
    );
  if (process.env.SIM_OUT)
    writeFileSync(`${process.env.SIM_OUT}/choose.json`, JSON.stringify(out));
});
