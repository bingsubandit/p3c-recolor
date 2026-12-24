// Gating study of the adding-doubling prototype (v2/ad.ts) for the multi-fidelity fit; pre-registered in
// project/research/fit-methods-literature.md (E2 pre-registration) and the step-1 brief. One job per geometry class
// (env CLASS = an id of tests/helpers/geometryClasses.ts, e.g. F:wall:0). Synthetic only. Output
// $SIM_OUT/ad_gate_<class>.json. Smoke test: PHOTONS=20000 DRAWS=2 FD_PHOTONS=20000 (the class id is required).
//   (a) |AD - MC| / MC sd at PHOTONS photons (default 200 000), 4 independent MC seeds, on truth draw 8 of the class setup;
//   (b) gap = MC - AD (AD_lo for the rows that are not 1D) and its finite-difference gradient over DRAWS prior draws
//       (seeds 81..88, kept clear of the E2 truths 71..78), in d/dlog(mut) and d/dlogit(alb), +- 5 % / 0.1 logit steps,
//       anchored MC with common random numbers;
//   (c) anchored ESS / N at +-5 % and +-10 % of mut, of ri and of both, over the same draws;
//   (d) AD speed (cold layer cache) against the kernel at 4000 photons.
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { it } from 'vitest';
import { adValue } from '../src/lib/lightmodel/v2/ad';
import { runKernel } from '../src/lib/lightmodel/v2/kernel';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import { cloneModelV2 } from '../src/lib/lightmodel/v2/model';
import { clearADCache } from '../src/lib/lightmodel/v2/ad';
import type {
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import { setupClasses } from '../tests/helpers/geometryClasses';
import { anchorWhite, drawTruth, priorModel } from '../tests/helpers/simObsV3';

const CLASS = process.env.CLASS ?? '';
const PHOTONS = Number(process.env.PHOTONS ?? 200000);
const DRAWS = Number(process.env.DRAWS ?? 8);
const FD_PHOTONS = Number(process.env.FD_PHOTONS ?? 200000);
const OUT = process.env.SIM_OUT ?? resolve(process.cwd(), 'sims-out');
const MUT_STEP = 0.05;
const ALB_STEP = 0.1;
const norm = (v: number[]) => Math.sqrt(v.reduce((a, x) => a + x * x, 0));
const mean = (v: number[]) =>
  v.reduce((a, x) => a + x, 0) / Math.max(1, v.length);

function filamentsUsed(recipe: RecipeRef, g: ObsGeometry): number[] {
  const s = new Set<number>(recipe.comps);
  const walk = (b: unknown): void => {
    if (!b || typeof b !== 'object') return;
    const o = b as Record<string, unknown>;
    if ('zSplit' in o) {
      walk(o.below);
      walk(o.above);
      return;
    }
    if (o.kind === 'solid') s.add(o.material as number);
    walk(o.then);
  };
  walk(g.backing);
  const w = g.window;
  if (w && 'xEdge' in w) {
    walk(w.left);
    walk(w.right);
  }
  return [...s].sort((a, b) => a - b);
}

const perturb = (
  m: ModelV2,
  f: number,
  ch: number,
  kind: 'mut' | 'alb',
  sgn: number,
): ModelV2 => {
  const c = cloneModelV2(m);
  if (kind === 'mut') c.filaments[f].mut[ch] *= 1 + sgn * MUT_STEP;
  else {
    const a = c.filaments[f].alb[ch];
    const u = Math.log(a / (1 - a)) + sgn * ALB_STEP;
    c.filaments[f].alb[ch] = 1 / (1 + Math.exp(-u));
  }
  return c;
};

it(`ad gate ${CLASS}`, { timeout: 21_600_000 }, () => {
  mkdirSync(OUT, { recursive: true });
  const { truth, picks } = setupClasses();
  const row = picks.find((p) => p.id === CLASS);
  if (!row) throw new Error(`unknown class ${CLASS}`);
  const { recipe, geometry } = row;
  const used = filamentsUsed(recipe, geometry);
  const out: Record<string, unknown> = {
    class: CLASS,
    photons: PHOTONS,
    filaments: used,
  };
  const adCh = (m: ModelV2, ch: number) =>
    adValue(buildKernelInput(m, recipe, geometry, ch, 1, 0).input);
  const mcCh = (m: ModelV2, ch: number, photons: number, seed: number) =>
    runKernel(buildKernelInput(m, recipe, geometry, ch, photons, seed).input);

  // (a) one truth, 4 seeds
  const ad0 = [0, 1, 2].map((c) => adCh(truth, c));
  out.exact = ad0.every((r) => r.exact);
  out.notes = [...new Set(ad0.flatMap((r) => r.notes))];
  const a: { seed: number; mc: number[]; sd: number[]; z: number[] }[] = [];
  for (const seed of [101, 102, 103, 104]) {
    const mc = [0, 1, 2].map((c) => mcCh(truth, c, PHOTONS, seed));
    a.push({
      seed,
      mc: mc.map((r) => r.value),
      sd: mc.map((r) => Math.sqrt(r.variance ?? 0)),
      z: mc.map(
        (r, c) => (ad0[c].value - r.value) / Math.sqrt(r.variance ?? 1e-30),
      ),
    });
  }
  out.a = { ad: ad0.map((r) => r.value), seeds: a };
  const pooledZ = [0, 1, 2].map((c) => {
    const m = mean(a.map((s) => s.mc[c]));
    const sd = Math.sqrt(mean(a.map((s) => s.sd[c] ** 2)) / a.length);
    return (ad0[c].value - m) / sd;
  });
  (out.a as Record<string, unknown>).pooledZ = pooledZ;

  // (b), (c), (d) over prior draws
  const prior = priorModel();
  const b: unknown[] = [];
  const essRows: Record<string, number[]> = {};
  const tAd: number[] = [];
  const tMc4: number[] = [];
  for (let d = 0; d < DRAWS; d++) {
    const m = anchorWhite(drawTruth(prior, 81 + d), 4, 6000);
    m.deposit = 0.02;
    // base gap per channel
    const base = [0, 1, 2].map((c) => {
      const ar = adCh(m, c);
      const mc = mcCh(m, c, PHOTONS, 7 + d);
      return { ad: ar.value, mc: mc.value, sd: Math.sqrt(mc.variance ?? 0) };
    });
    // anchored CRN finite differences of MC and AD
    const chans: unknown[] = [];
    for (let c = 0; c < 3; c++) {
      const gm: number[] = [];
      const ga: number[] = [];
      const keys: string[] = [];
      for (const f of used)
        for (const kind of ['mut', 'alb'] as const) {
          const at = (sgn: number) => {
            const mm = perturb(m, f, c, kind, sgn);
            const inp = buildKernelInput(
              mm,
              recipe,
              geometry,
              c,
              FD_PHOTONS,
              11 + d,
              undefined,
              m,
            ).input;
            return { mc: runKernel(inp).value, ad: adValue(inp).value };
          };
          const hi = at(1);
          const lo = at(-1);
          const h =
            kind === 'mut'
              ? Math.log(1 + MUT_STEP) - Math.log(1 - MUT_STEP)
              : 2 * ALB_STEP;
          // d/dlog(mut) and d/dlogit(alb) (the steps are +-5 % and +-0.1 logit)
          gm.push((hi.mc - lo.mc) / h);
          ga.push((hi.ad - lo.ad) / h);
          keys.push(`${kind}:${f}`);
        }
      const gap = gm.map((v, i) => v - ga[i]);
      chans.push({
        keys,
        gradMc: gm,
        gradAd: ga,
        gradGap: gap,
        normGap: norm(gap),
        normAd: norm(ga),
        normMc: norm(gm),
      });
    }
    // (c) ESS
    for (const dlt of [-0.1, -0.05, 0.05, 0.1])
      for (const what of ['mut', 'ri', 'both']) {
        const mm = cloneModelV2(m);
        if (what !== 'ri')
          for (const f of mm.filaments)
            f.mut = f.mut.map((v) => v * (1 + dlt)) as typeof f.mut;
        if (what !== 'mut') mm.ri = mm.ri * (1 + dlt);
        let ess = 1;
        for (let c = 0; c < 3; c++) {
          const inp = buildKernelInput(
            mm,
            recipe,
            geometry,
            c,
            40000,
            21 + d,
            undefined,
            m,
          ).input;
          ess = Math.min(ess, runKernel(inp).ess ?? 1);
        }
        const key = `${what}${dlt > 0 ? '+' : ''}${Math.round(dlt * 100)}%`;
        (essRows[key] ??= []).push(ess);
      }
    // (d) speed, cold cache
    for (let c = 0; c < 3; c++) {
      const inp = buildKernelInput(m, recipe, geometry, c, 4000, 5).input;
      clearADCache();
      let t0 = performance.now();
      adValue(inp);
      tAd.push(performance.now() - t0);
      t0 = performance.now();
      runKernel(inp);
      tMc4.push(performance.now() - t0);
    }
    b.push({ draw: 81 + d, base, chans });
  }
  out.b = b;
  out.ess = Object.fromEntries(
    Object.entries(essRows).map(([k, v]) => [
      k,
      { min: Math.min(...v), mean: mean(v), all: v },
    ]),
  );
  const q = (v: number[], p: number) =>
    [...v].sort((x, y) => x - y)[
      Math.min(v.length - 1, Math.floor(p * v.length))
    ];
  out.speed = {
    adMsMedian: q(tAd, 0.5),
    adMsP90: q(tAd, 0.9),
    mc4000MsMedian: q(tMc4, 0.5),
  };
  writeFileSync(
    `${OUT}/ad_gate_${CLASS.replace(/:/g, '_')}.json`,
    JSON.stringify(out, null, 1),
  );
  console.log(
    `${CLASS} exact=${out.exact} pooledZ=${pooledZ.map((z) => z.toFixed(2))} adMs=${q(tAd, 0.5).toFixed(1)} mc4000Ms=${q(tMc4, 0.5).toFixed(1)}`,
  );
});
