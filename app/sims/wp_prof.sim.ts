// Scratch: green-channel profile. Which cyan and yellow extinctions fit the card equally well, and what they predict for C+Y.
import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { engineModel, engineObs } from '../src/lib/lightmodel/engine';
import { genericShared } from '../src/lib/genericOptics';
import { modelFromSet, BUILTIN_SET } from '../src/lib/filaments';
const D = JSON.parse(readFileSync(process.env.WP_OUT + '/prof.json', 'utf8')), g = genericShared();
const ch = Number(process.env.CH ?? 1);
const base = modelFromSet(BUILTIN_SET, { seed: 7 }).filaments.map((f: any) => [f.mut[ch], f.alb[ch]]);
const val = (F: number[][], c: number[], r: number[]) => { const v = engineModel({ ...g, filaments: F.map(([m, a]) => ({ mut: [m, m, m], alb: [a, a, a] })), dark: [], white: [] } as any), o = engineObs(v, c.map((x) => x - 1), r); return adValue(buildKernelInput(v, o.recipe, o.geom, 0, 1, 1).input).value; };
const K = val(base, [4], [1]), W = val(base, [5], [1]);
const toV = (rel: number) => K + rel * (W - K);
const inv = (mu: number, t: number) => { let lo = 0, hi = 0.99999; for (let i = 0; i < 26; i++) { const a = (lo + hi) / 2; if (val([[mu, a]], [1], [1]) < t) lo = a; else hi = a; } return lo; };
it('profile', () => {
  for (const p of ['pairA', 'pairB']) for (const ys of [1, 0.9, 0.8]) {
    const cd = D.card[p], solo = (s: number) => cd.find((x: any) => x.c.length === 1 && x.c[0] === s).rel[ch];
    const grid = [0.6, 1, 1.6, 2.5, 4, 6.5, 10], rows: any[] = [], memo: any = {};
    const f = (s: number, mu: number) => (memo[s + '|' + mu] ??= [mu, inv(mu, Math.max(1e-4, toV(solo(s) * (s === 3 ? ys : 1))))]);
    const ln = (F: number[][], x: any) => Math.log(Math.max(1e-3, 0.02 + (0.83 * (val(F, x.c, x.r) - K)) / (W - K)) / Math.max(1e-3, 0.02 + 0.83 * x.rel[ch]));
    for (const mc of grid) for (const my of grid) for (const mm of [1.6, 2.5, 4, 6.5, 10]) {
      const F = [f(1, mc), f(2, mm), f(3, my), base[3], base[4]];
      const e = cd.filter((x: any) => x.c.length > 1 && !x.c.includes(4)).map((x: any) => ln(F, x));
      const card = Math.sqrt(e.reduce((a: number, b: number) => a + b * b, 0) / e.length);
      rows.push({ mc, my, mm, card, F });
    }
    rows.sort((a, b) => a.card - b.card);
    const J = (i: number, F: any) => ln(F, D.job[i]);
    const cut = rows[0].card + 0.03, ok = rows.filter((r) => r.card <= cut);
    const rng = (i: number, R: any[]) => { const v = R.map((r) => J(i, r.F)); return `${Math.min(...v).toFixed(2)}..${Math.max(...v).toFixed(2)}`; };
    for (const [nm, add] of [['none', []], ['C35Y65', [22]], ['C25Y45W30', [18]], ['Y45W55', [8]]] as const) for (const off of [0, 0.1]) {
      const sc = (r: any) => { const e = cd.filter((x: any) => x.c.length > 1 && !x.c.includes(4)).map((x: any) => ln(r.F, x)).concat(add.map((i) => J(i, r.F) - off)); return Math.sqrt(e.reduce((a: number, q: number) => a + q * q, 0) / e.length); };
      const t = rows.map((r) => ({ r, q: sc(r) })).sort((a, q) => a.q - q.q)[0].r;
      console.log(p, 'ADD ys', ys, nm, 'offset', off, 'mu', t.mc, t.mm, t.my, 'card rms', t.card.toFixed(3), [22, 18, 8, 11, 23, 7, 14, 13, 12, 10, 16, 20, 21].map((i) => D.job[i].c.map((q: number, k: number) => 'CMYKW'[q - 1] + Math.round(100 * D.job[i].r[k])).join('') + ' ' + J(i, t.F).toFixed(2)).join(' | '));
    }
    const b = rows[0];
    console.log(p, 'yellow solid x', ys, 'best mu C M Y', b.mc, b.mm, b.my, '1-alb Y', (1 - b.F[2][1]).toFixed(4), 'card rms ln', b.card.toFixed(3), 'n near-equal', ok.length, 'mu C', Math.min(...ok.map((r) => r.mc)), Math.max(...ok.map((r) => r.mc)), 'mu Y', Math.min(...ok.map((r) => r.my)), Math.max(...ok.map((r) => r.my)));
    for (const [n, i] of [['C35Y65', 22], ['C25Y45W30', 18], ['Y45W55', 8], ['Y30W70', 11], ['M25Y75', 23], ['C25M20Y55', 7], ['C25M25W50', 10]] as const) console.log('   ', n, 'ln(pred/meas) best', J(i, b.F).toFixed(2), 'near-equal', rng(i, ok), 'all grid', rng(i, rows));
  }
}, 3_600_000);
