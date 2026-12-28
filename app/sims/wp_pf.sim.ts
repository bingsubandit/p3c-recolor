import { readFileSync } from 'node:fs';
import { it } from 'vitest';
import { engineModel, engineObs, engineRgb } from '../src/lib/lightmodel/engine';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { genericShared } from '../src/lib/genericOptics';
import { labToLin } from '../src/lib/color';
const g = genericShared();
const rows = readFileSync('../data/benchmark/prusa/fitting-set.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
const L = (x: any) => labToLin([x.lab.L, x.lab.a, x.lab.b] as never) as unknown as number[];
const solo: any = {}; for (const r of rows) if (r.combinations.length === 1) solo[r.hex.toLowerCase()] = L(r);
const C = '#009bc3', Y = '#f6b921', W = '#e4e4e5';
const v1 = (F: number[][], c: number[], r: number[], q: number) => { const v = engineModel({ ...g, layer: 0.15 * q, filaments: F.map(([m, a]) => ({ mut: [m, m, m], alb: [a, a, a] })), dark: [], white: [] } as any), o = engineObs(v, c, r); return c.length === 1 ? adValue(buildKernelInput(v, o.recipe, o.geom, 0, 1, 1).input).value : engineRgb(v, o, 3000, 7).value[0]; };
const inv = (mu: number, t: number) => { let lo = 0, hi = 0.99999; for (let i = 0; i < 26; i++) { const a = (lo + hi) / 2; if (v1([[mu, a]], [0], [1], 1) < t) lo = a; else hi = a; } return lo; };
it('pf', () => {
  for (const ch of [1]) {
    const mix = rows.filter((r) => r.combinations.length > 1 && r.combinations.every((c: any) => [C, Y, W].includes(c.hex.toLowerCase())));
    const gr = [0.6, 1.2, 2.5, 5, 10, 20], out: any[] = [];
    for (const mc of gr) for (const my of gr) for (const mw of [10, 20]) {
      const F = [[mc, inv(mc, solo[C][ch])], [my, inv(my, solo[Y][ch])], [mw, inv(mw, solo[W][ch])]];
      const e = mix.map((r) => { const id = r.combinations.map((c: any) => [C, Y, W].indexOf(c.hex.toLowerCase())), q = r.combinations.map((c: any) => c.ratio); let p = 1; while (p < 40 && !q.every((x: number) => Math.abs(x * p - Math.round(x * p)) < 1e-3)) p++; return Math.log(v1(F, id, q, p) / Math.max(1e-3, L(r)[ch])); });
      out.push({ mc, my, mw, e });
    }
    const n = mix.map((r) => r.combinations.map((c: any) => 'CYW'[[C, Y, W].indexOf(c.hex.toLowerCase())] + Math.round(100 * c.ratio)).join(''));
    const isCY = n.map((x) => x.includes('C') && x.includes('Y')), rms = (o: any, s: boolean[]) => Math.sqrt(o.e.reduce((a: number, b: number, i: number) => a + (s[i] ? b * b : 0), 0) / s.filter(Boolean).length);
    console.log('PF channel', ch, n.join(' '));
    const show = (t: string, o: any) => console.log('PF', t, o.mc, o.my, o.mw, o.e.map((x: number) => x.toFixed(2)).join(' '));
    show('best on C+W and Y+W only', [...out].sort((a, b) => rms(a, isCY.map((x) => !x)) - rms(b, isCY.map((x) => !x)))[0]);
    show('best on all', [...out].sort((a, b) => rms(a, isCY.map(() => true)) - rms(b, isCY.map(() => true)))[0]);
    const bi = isCY.map((x) => !x); for (const [j, nm] of n.entries()) if (isCY[j]) { const o = [...out].sort((a, b) => rms(a, bi.map((x, i) => x || i === j)) - rms(b, bi.map((x, i) => x || i === j)))[0]; show('W mixes plus ' + nm, o); }
    const o3 = out.filter((o) => rms(o, bi) < Math.min(...out.map((q) => rms(q, bi))) + 0.03); console.log('PF near-equal on W mixes', o3.length, n.map((_, i) => `${Math.min(...o3.map((o) => o.e[i])).toFixed(2)}..${Math.max(...o3.map((o) => o.e[i])).toFixed(2)}`).join(' '));
    console.log('PF min..max over grid', n.map((_, i) => `${Math.min(...out.map((o) => o.e[i])).toFixed(2)}..${Math.max(...out.map((o) => o.e[i])).toFixed(2)}`).join(' '));
  }
}, 3_600_000);
