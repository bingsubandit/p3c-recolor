// Scratch: predictions for the where-prusa-wins diagnosis (deterministic adding-doubling, 90 degrees).
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { engineModel, engineObs, engineRgb } from '../src/lib/lightmodel/engine';
import { modelFromSet, muPrior, BUILTIN_SET } from '../src/lib/filaments';
import { ESTIMATE_SEED, genericShared } from '../src/lib/genericOptics';
import { hexToLin } from '../src/lib/color';
const ROOT = resolve(__dirname, '../..'), P = ROOT + '/data/benchmark/production/', OUT = process.env.WP_OUT!;
const lin = (m: any, c: number[], r: number[]) => { const v = engineModel(m), o = engineObs(v, c, r); return [0, 1, 2].map((ch) => adValue(buildKernelInput(v, o.recipe, o.geom, ch, 1, 1).input).value); };
const N = +(process.env.WP_N ?? 20000);
const mc = (m: any, c: number[], r: number[]) => { if (c.length === 1) return lin(m, c, r); const v = engineModel(m); return [...engineRgb(v, engineObs(v, c, r), N, 7).value]; };
const J = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const pack = (m: any, rs: any[]) => ({ refK: lin(m, [3], [1]), refW: lin(m, [4], [1]), lin: rs.map((x) => mc(m, x.c.map((s: number) => s - 1), x.r)), fil: m.filaments });
it('own sets', () => {
  const list = J(process.env.WP_LIST!) as { c: number[]; r: number[] }[];
  const out: any = { recipes: list, arms: { estimate: pack(modelFromSet(BUILTIN_SET, { seed: ESTIMATE_SEED }), list) } };
  if (!process.env.WP_ESTONLY) for (const f of readdirSync(P + 'eval-2b/calibrations-3').filter((x) => /^model-cal-lmmap/.test(x))) {
    const d = JSON.parse(gunzipSync(readFileSync(P + 'eval-2b/calibrations-3/' + f)).toString());
    const a = d.model ?? d; const m = { ...a, filaments: a.mut.map((q: any, i: number) => ({ mut: q, alb: a.albedo[i] })) };
    out.arms[f.replace('.json.gz', '')] = pack(m, list);
  }
  writeFileSync(OUT + '/own.json', JSON.stringify(out));
}, 3_600_000);
it('prusa fitting set, estimate', () => {
  const rows = readFileSync(ROOT + '/data/benchmark/prusa/fitting-set.jsonl', 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const td = J(ROOT + '/data/benchmark/prusa/filament-td.json').td, tdOf: any = {};
  for (const r of rows) if (r.combinations.length === 1) { let n = r.note.replace(/^\d+\s*-\s*/, '').trim(); if (/^(Prusament|PLA)/.test(n)) n = n.replace('Prusament PLA ', '').replace('PLA ', ''); if (n in td) tdOf[r.hex.toLowerCase()] = td[n]; }
  const g = genericShared(), cache: any = {};
  const fil = (h: string) => (cache[h] ??= (() => { const mu = muPrior(h, tdOf[h]), t = hexToLin(h); return { mut: [mu, mu, mu], alb: t.map((x, c) => { let lo = 0, hi = 0.99999; for (let i = 0; i < 30; i++) { const a = (lo + hi) / 2, v = lin({ ...g, filaments: [{ mut: [mu, mu, mu], alb: [a, a, a] }], dark: [], white: [] }, [0], [1])[c]; if (v < Math.min(0.97, Math.max(0.02, x))) lo = a; else hi = a; } return (lo + hi) / 2; }) }; })());
  const out = rows.map((r: any) => { const hs = r.combinations.map((c: any) => c.hex.toLowerCase()), rt = r.combinations.map((c: any) => c.ratio); let q = 1; while (q < 40 && !rt.every((x: number) => Math.abs(x * q - Math.round(x * q)) < 1e-3)) q++; const m = { ...g, layer: 0.15 * q, filaments: hs.map(fil), dark: [], white: [] }; return { hex: r.hex, hs, rt, q, lab: r.lab, lin: mc(m, hs.map((_: any, i: number) => i), rt) }; });
  writeFileSync(OUT + '/pf.json', JSON.stringify(out));
}, 3_600_000);
