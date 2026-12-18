// Stage 3B (no print, no photo, no measurement): predicted look of a flat top under three constructions, for targets
// drawn by a fixed rule from the built-in table. Design: project/research/s3b-tops-design-2026-12-17.md.
//
// Optics: the production estimate of the built-in CMYKW set (modelFromSet, engine kernel, bake target and seed of
// the shipped table), mapped into the v2 engine with every v2-only term at its null value (as scripts/flat_top_lin.ts).
// Wall reference: the shipped table's 90 degree column (what the optimizer matches a target to).
// Methods (flat top, 0.2 mm layers, deposited order = ascending slot upward, Bambu's slicing):
//   M0  current mixing: the wall recipe R as a 1.0 mm top shell over its own interior (cavity, far wall R, bed);
//   P   the app's current flat-face preview: the table's 10 degree entry (effectiveAngle, roofWeight 0, no top_lin);
//   M1  dedicated top recipe S (any feasible table recipe) as a 1.0 mm slab over a 2.0 mm white backer;
//   M1o the same S over its own interior (what painting a top face can express, no backer);
//   M2  depth-controlled stack of single filaments (1 to 3 segments, 0.2 mm steps, total <= 1.0 mm) over the backer.
// Flat tops by adding-doubling (exact for planar stacks); cross-check against the Monte Carlo kernel on CHECK recipes.
// Slopes (45 and 20 degrees) by the engine's Monte Carlo for the chosen showcase targets, descriptive only.
// Env: SIM_OUT (dir), N_PER_CLASS (12), CHECK (6), MC_PHOTONS (200000), SLOPE_PHOTONS (50000).
//   SIM_OUT=/tmp/s3b npx vitest run -c sims/vitest.sims.config.ts sims/s3b_top_methods.sim.ts
import { it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { BUILTIN_SET, modelFromSet } from '../src/lib/filaments';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import { NO_BLACK } from '../src/lib/lightmodel/v2/materials';
import { adPredict } from '../src/lib/lightmodel/v2/hybrid';
import { bakeGeometry } from '../src/lib/lightmodel/v2/backing';
import { predictObs, predictRecipe } from '../src/lib/lightmodel/v2/predict';
import type {
  Backing,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import { candidateRecipes, recipeKey } from '../src/lib/optimizer';
import table from '../src/assets/generic_table.json' with { type: 'json' };
import { mulberry32 } from '../src/lib/benchmark/calibratedArm';

const OUT = process.env.SIM_OUT ?? '/tmp/s3b';
const N_PER_CLASS = Number(process.env.N_PER_CLASS ?? 12);
const CHECK = Number(process.env.CHECK ?? 6);
const MC_PHOTONS = Number(process.env.MC_PHOTONS ?? 200000);
const SLOPE_PHOTONS = Number(process.env.SLOPE_PHOTONS ?? 50000);
const SEED = 20261217; // target draw (mulberry32)
const LAYER = 0.2;
// 5 layers (1.0 mm): the default top shell and the slicer's top_color_penetration_layers. SLAB < 1 is the translucency
// sensitivity arm: the generic optics at the thickness whose over-K/over-W contrast matches the Dec 3 wedge at 1.0 mm.
const SLAB = Number(process.env.SLAB ?? 1.0);
const BACKER = 2.0;
const K = 3,
  W = 4; // 0-based filament indices of the built-in set
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;
const de = (a: RGB, b: RGB) => deltaE00(linToLab(a), linToLab(b));

const bed: Backing = { kind: 'lambert', r: 0.9 };
/** White backer under a slab, then the cavity of a 5 % part (modelled as a cavity, far wall W). */
const backer = (): Backing => ({
  kind: 'solid',
  material: W,
  thickness: BACKER,
  then: {
    kind: 'cavity',
    gap: 6,
    farWall: { recipe: { comps: [W], ratios: [1] }, depth: 0.6 },
    then: bed,
  },
});
const topGeo = (depth: number, backing: Backing): ObsGeometry => ({
  mode: 'top',
  theta: 0,
  psi: 0,
  depth,
  layer: LAYER,
  backing,
});

it('s3b top methods', () => {
  mkdirSync(OUT, { recursive: true });
  const t0 = performance.now();
  const v1 = modelFromSet(BUILTIN_SET, {
    kernel: 'engine',
    mcTarget: BAKE_TARGET_DE00,
    seed: ESTIMATE_SEED,
  });
  const m: ModelV2 = {
    ...v1ToV2(v1),
    blackModel: 'physical',
    black: { ...NO_BLACK },
    deposit: 0,
  };
  const tModel = performance.now() - t0;

  // table rows by key (1-based slots in the table, 0-based comps in the engine)
  const rows = new Map<string, { c: number[]; r: number[]; lin: RGB[] }>();
  for (const r of (
    table as unknown as { recipes: { c: number[]; r: number[]; lin: RGB[] }[] }
  ).recipes)
    rows.set(recipeKey({ slots: r.c, ratios: r.r }), r);
  const feas = candidateRecipes().map((x) => rows.get(recipeKey(x.recipe))!);
  const ref = (r: { c: number[]; r: number[] }): RecipeRef => ({
    comps: r.c.map((c) => c - 1),
    ratios: r.r,
  });
  const name = (r: { c: number[]; r: number[] }) =>
    r.c.map((c, i) => 'CMYKW'[c - 1] + Math.round(r.r[i] * 100)).join('');

  // M1 and M1o for every feasible recipe (computed once)
  const t1 = performance.now();
  let inexact = 0;
  const slab = feas.map((S) => {
    const a = adPredict(m, ref(S), topGeo(SLAB, backer()));
    const o = adPredict(m, ref(S), bakeGeometry(m, ref(S), 'top'));
    if (!a.exact || !o.exact) inexact++;
    return { S, onW: a.value, own: o.value };
  });
  // M2 stacks: segments (filament, layers) top down, 1-3 segments, adjacent different, total <= 5 layers
  const stacks: { segs: [number, number][]; lin: RGB }[] = [];
  const rec = (segs: [number, number][], used: number) => {
    if (segs.length) {
      let b: Backing = backer();
      for (let i = segs.length - 1; i >= 1; i--)
        b = {
          kind: 'solid',
          material: segs[i][0],
          thickness: segs[i][1] * LAYER,
          then: b,
        };
      const a = adPredict(
        m,
        { comps: [segs[0][0]], ratios: [1] },
        topGeo(segs[0][1] * LAYER, b),
      );
      if (!a.exact) inexact++;
      stacks.push({
        segs: segs.map((s) => [...s] as [number, number]),
        lin: a.value,
      });
    }
    if (segs.length === 3) return;
    for (let f = 0; f < 5; f++) {
      if (segs.length && segs[segs.length - 1][0] === f) continue;
      for (let n = 1; used + n <= 5; n++) rec([...segs, [f, n]], used + n);
    }
  };
  rec([], 0);
  const tAll = performance.now() - t1;

  // targets: N_PER_CLASS per class from the feasible recipes, fixed seed, classes by composition
  const cls = (r: { c: number[] }) =>
    r.c.includes(K + 1)
      ? 'with K'
      : r.c.includes(W + 1)
        ? 'with W, no K'
        : 'chromatic only';
  const rnd = mulberry32(SEED);
  const targets: typeof feas = [];
  for (const c of ['with K', 'with W, no K', 'chromatic only']) {
    const pool = feas.filter((r) => cls(r) === c && r.c.length > 1);
    for (let i = 0; i < N_PER_CLASS && pool.length; i++)
      targets.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
  }

  const results = targets.map((R) => {
    const wall = R.lin[0];
    const preview = R.lin[3];
    const m0 = adPredict(m, ref(R), bakeGeometry(m, ref(R), 'top')).value;
    // hiding of the 1.0 mm shell: the same shell over a solid white and over a solid black backer
    const overW = adPredict(m, ref(R), topGeo(SLAB, backer())).value;
    const overK = adPredict(
      m,
      ref(R),
      topGeo(SLAB, { ...backer(), material: K } as Backing),
    ).value;
    let b1 = slab[0],
      d1 = Infinity,
      b1o = slab[0],
      d1o = Infinity;
    for (const s of slab) {
      const a = de(s.onW, wall);
      if (a < d1) [d1, b1] = [a, s];
      const o = de(s.own, wall);
      if (o < d1o) [d1o, b1o] = [o, s];
    }
    // M1 restricted to recipes that share at least one component with R and no new filament beyond R's plus W
    let b1r = slab[0],
      d1r = Infinity;
    for (const s of slab) {
      if (!s.S.c.every((c) => R.c.includes(c) || c === W + 1)) continue;
      const a = de(s.onW, wall);
      if (a < d1r) [d1r, b1r] = [a, s];
    }
    // the restricted pick over the body's own interior (no backer): what painting the top faces gives
    const overR = (S: { c: number[]; r: number[] }) =>
      adPredict(
        m,
        ref(S),
        topGeo(SLAB, {
          kind: 'cavity',
          gap: 6,
          farWall: { recipe: ref(R), depth: 0.6 },
          then: bed,
        }),
      ).value;
    const cR = overR(b1r.S);
    let b2 = stacks[0],
      d2 = Infinity;
    for (const s of stacks) {
      const a = de(s.lin, wall);
      if (a < d2) [d2, b2] = [a, s];
    }
    return {
      target: name(R),
      class: cls(R),
      wall_lin: wall.map(r4),
      M0_lin: m0.map(r4),
      dE_M0_wall: r4(de(m0, wall)),
      dE_preview_M0: r4(de(preview, m0)),
      dE_preview_wall: r4(de(preview, wall)),
      dE_shell_overW_overK: r4(de(overW, overK)),
      dE_shell_overW_own: r4(de(overW, m0)),
      M1: {
        S: name(b1.S),
        lin: b1.onW.map(r4),
        dE_wall: r4(d1),
        dE_vs_M0: r4(de(b1.onW, m0)),
      },
      M1_restricted: {
        S: name(b1r.S),
        lin: b1r.onW.map(r4),
        dE_wall: r4(d1r),
        dE_vs_M0: r4(de(b1r.onW, m0)),
        overBody_lin: cR.map(r4),
        dE_backer_vs_body: r4(de(b1r.onW, cR)),
        dE_overBody_wall: r4(de(cR, wall)),
      },
      M1o: { S: name(b1o.S), lin: b1o.own.map(r4), dE_wall: r4(d1o) },
      M2: {
        stack: b2.segs
          .map(([f, n]) => 'CMYKW'[f] + (n * LAYER).toFixed(1))
          .join('/'),
        lin: b2.lin.map(r4),
        dE_wall: r4(d2),
        dE_vs_M1: r4(de(b2.lin, b1.onW)),
      },
    };
  });

  // AD against the Monte Carlo kernel on the same flat-top geometry (numerical check, independent seeds)
  const checkTargets = ['with K', 'with W, no K', 'chromatic only'].flatMap(
    (c) => targets.filter((t) => cls(t) === c).slice(0, Math.ceil(CHECK / 3)),
  );
  const check = checkTargets.flatMap((R) => {
    const out = [];
    for (const [label, geo] of [
      ['own interior', bakeGeometry(m, ref(R), 'top')],
      ['over W backer', topGeo(SLAB, backer())],
    ] as const) {
      const ad = adPredict(m, ref(R), geo).value;
      const mc = [7, 13].map(
        (s) =>
          predictObs(m, ref(R), geo, { photons: MC_PHOTONS, seed: s }).value,
      );
      const mean = [0, 1, 2].map((c) => (mc[0][c] + mc[1][c]) / 2) as RGB;
      out.push({
        target: name(R),
        geometry: label,
        ad: ad.map(r4),
        mc: mean.map(r4),
        dE_ad_mc: r4(de(ad, mean)),
        dE_mc_seeds: r4(de(mc[0], mc[1])),
      });
    }
    return out;
  });

  // hiding of single-filament slabs (the quantity the Dec 3 top-down wedge measured): over solid W vs solid K
  const hiding = [0, 1, 2, 3, 4].map((f) => ({
    filament: 'CMYKW'[f],
    dE_overW_overK: [0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.6].map((t) => {
      const g = (b: number) =>
        adPredict(
          m,
          { comps: [f], ratios: [1] },
          topGeo(t, { kind: 'solid', material: b, thickness: 4, then: bed }),
        ).value;
      return { t, dE: r4(de(g(W), g(K))) };
    }),
  }));

  // slopes for the showcase targets (largest predicted M0 vs M1 difference per class), engine Monte Carlo
  const show = ['with K', 'with W, no K', 'chromatic only'].map(
    (c) =>
      results
        .filter((r) => r.class === c)
        .sort((a, b) => b.M1.dE_vs_M0 - a.M1.dE_vs_M0)[0],
  );
  const slopes = show.map((r) => {
    const R = targets.find((t) => name(t) === r.target)!;
    const at = (a: number) =>
      predictRecipe(m, ref(R).comps, R.r, a, SLOPE_PHOTONS, 7);
    const s45 = at(45),
      s20 = at(20);
    return {
      target: r.target,
      dE_45_wall: r4(de(s45, R.lin[0])),
      dE_20_wall: r4(de(s20, R.lin[0])),
      dE_20_M0top: r4(de(s20, r.M0_lin as RGB)),
    };
  });

  const q = (xs: number[], p: number) => {
    const s = [...xs].sort((a, b) => a - b);
    const i = (s.length - 1) * p;
    return r4(
      s[Math.floor(i)] +
        (s[Math.ceil(i)] - s[Math.floor(i)]) * (i - Math.floor(i)),
    );
  };
  const summary = Object.fromEntries(
    [
      'dE_M0_wall',
      'dE_preview_M0',
      'dE_shell_overW_overK',
      'dE_shell_overW_own',
      'M1',
      'M1_restricted',
      'M1o',
      'M2',
      'M1vsM0',
    ].map((k) => {
      const v = results.map((r) =>
        k === 'M1vsM0'
          ? r.M1.dE_vs_M0
          : typeof (r as Record<string, unknown>)[k] === 'number'
            ? ((r as Record<string, unknown>)[k] as number)
            : (r as Record<string, { dE_wall: number }>)[k].dE_wall,
      );
      return [
        k,
        {
          median: q(v, 0.5),
          p90: q(v, 0.9),
          max: q(v, 1),
          within5: v.filter((x) => x <= 5).length,
          n: v.length,
        },
      ];
    }),
  );
  const out = {
    note: 'Predictions only (no print, photo or measurement). Colour values are linear sRGB, white-normalised.',
    optics:
      'modelFromSet(BUILTIN_SET, engine, mcTarget 1.1, seed 7) -> v1ToV2, physical black, NO_BLACK, deposit 0',
    feasibleRecipes: feas.length,
    stacks: stacks.length,
    inexactAD: inexact,
    seconds: { model: r4(tModel / 1000), adAll: r4(tAll / 1000) },
    summary,
    check,
    hiding,
    slopes,
    results,
  };
  writeFileSync(
    join(OUT, 's3b_top_methods.json'),
    JSON.stringify(out, null, 1),
  );
  console.log(JSON.stringify({ ...out, results: undefined }, null, 1));
});

// Frozen predictions of the tops job (stage 3B; design project/research/s3b-tops-design-2026-12-17.md §4-§7).
// JOB=<job_targets_draft.json> THREEMF=<final 3MF> SIM_OUT=project/test-prints/s3b-tops -> predictions.json.
// Solid units: the flat tops of R (half A) and S (half B) are a 1.0 mm slab over ONE shared backing, the K base of
// the print: a cavity (5.4 mm gap = 7.4 mm top - 1.0 slab - 1.0 K) over a K far wall (1.0 mm), then the bed.
// The thin unit keeps the draft chain (3-layer lid over a 4 mm cavity, R far wall, 1 mm K, bed): descriptive only.
// Monte Carlo keys: MC_PHOTONS photons, seed 7; a seed 13 rerun is a check only. Adding-doubling keys must be exact.
// Needs a clean tree (the commit is recorded). Colour values are linear sRGB, white-normalised.
it.runIf(!!process.env.JOB)('s3b job predictions (frozen)', async () => {
  const { readFileSync } = await import('node:fs');
  const { execSync } = await import('node:child_process');
  const { createHash } = await import('node:crypto');
  const { predictedLin } = await import('../src/lib/optimizer');
  const { MC_TARGET_DE00, mcSdDE00 } =
    await import('../src/lib/lightmodel/photonBudget');
  const { repeatability, K_CAPTURES } =
    await import('../src/lib/calibration/tops/topsReadout');
  const geomJson = (
    await import('../src/lib/calibration/tops/topsGeometry.json', {
      with: { type: 'json' },
    })
  ).default as { units: { label: string; thin: boolean }[] };
  mkdirSync(OUT, { recursive: true });
  const sh = (c: string) => execSync(c, { encoding: 'utf8' }).trim();
  const dirty = sh('git status --porcelain');
  if (dirty) throw new Error('tree not clean:\n' + dirty);
  const commit = sh('git rev-parse HEAD');
  const fileHash = (f: string) =>
    createHash('sha256').update(readFileSync(f)).digest('hex');
  const canon = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(canon)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.keys(v)
              .sort()
              .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
          )
        : v;
  const jobFile = process.env.JOB!;
  const threemf = process.env.THREEMF;
  if (!threemf) throw new Error('THREEMF is required');
  const layoutFile = join(jobFile, '..', 'job_layout_draft.json');
  const tableFile = new URL('../src/assets/generic_table.json', import.meta.url)
    .pathname;
  const jobs = JSON.parse(readFileSync(jobFile, 'utf8')) as {
    label: string;
    R: [number, number][];
    S: [number, number][];
    thin?: boolean;
  }[];
  const labels = geomJson.units.map((u) => u.label);
  if (JSON.stringify(labels) !== JSON.stringify(jobs.map((j) => j.label)))
    throw new Error('labels differ from topsGeometry');
  const v1 = modelFromSet(BUILTIN_SET, {
    kernel: 'engine',
    mcTarget: BAKE_TARGET_DE00,
    seed: ESTIMATE_SEED,
  });
  const m: ModelV2 = {
    ...v1ToV2(v1),
    blackModel: 'physical',
    black: { ...NO_BLACK },
    deposit: 0,
  };
  const rr = (x: [number, number][]): RecipeRef => ({
    comps: x.map(([s]) => s - 1),
    ratios: x.map(([, r]) => r),
  });
  const app = (x: [number, number][], a: number) =>
    predictedLin(
      { slots: x.map(([s]) => s), ratios: x.map(([, r]) => r) },
      a,
    ) as RGB;
  const mcSd: { key: string; sd: number }[] = [];
  const mcCheck: { key: string; dE_seed7_vs_13: number }[] = [];
  const mc = (key: string, x: [number, number][], a: number) => {
    const g = bakeGeometry(m, rr(x), a);
    const p = predictObs(m, rr(x), g, { photons: MC_PHOTONS, seed: 7 });
    const q = predictObs(m, rr(x), g, { photons: MC_PHOTONS, seed: 13 });
    mcSd.push({ key, sd: mcSdDE00(p.value, p.variance) });
    mcCheck.push({ key, dE_seed7_vs_13: de(p.value, q.value) });
    return p.value;
  };
  const exactCheck: string[] = [];
  const ad = (key: string, x: [number, number][], geo: ObsGeometry) => {
    const a = adPredict(m, rr(x), geo);
    if (!a.exact) throw new Error(`AD not exact: ${key}`);
    exactCheck.push(key);
    return a.value;
  };
  const kRef: RecipeRef = { comps: [K], ratios: [1] };
  /** the K base of the print under every solid unit, shared by R and S */
  const kBase = (): Backing => ({
    kind: 'cavity',
    gap: 5.4,
    farWall: { recipe: kRef, depth: 1.0 },
    then: bed,
  });
  const lid = 3 * LAYER;
  const thinTop = (x: [number, number][], t: (typeof jobs)[0]) =>
    adPredict(
      m,
      rr(x),
      topGeo(lid, {
        kind: 'cavity',
        gap: 4,
        farWall: { recipe: rr(t.R), depth: 0.6 },
        then: { kind: 'solid', material: K, thickness: 1, then: bed },
      }),
    ).value;
  const L = (v: RGB) => [...v];
  const units: Record<string, unknown>[] = [];
  const descriptive: Record<string, unknown>[] = [];
  const slab06: Record<string, unknown>[] = [];
  const gains: number[] = [];
  for (const t of jobs) {
    const wall = app(t.R, 90);
    if (t.thin) {
      const Rt = thinTop(t.R, t);
      const St = thinTop(t.S, t);
      descriptive.push({
        label: t.label,
        thin: true,
        note: 'draft chain: 3-layer lid over a 4 mm cavity, R far wall, 1 mm K, bed',
        wall_app: L(wall),
        Rtop_ad: L(Rt),
        Stop_ad: L(St),
        Rtop_app: L(app(t.R, 0)),
        Stop_app: L(app(t.S, 0)),
      });
      continue;
    }
    const Rtop = ad(`${t.label}/Rtop_ad`, t.R, topGeo(SLAB, kBase()));
    const Stop = ad(`${t.label}/Stop_ad`, t.S, topGeo(SLAB, kBase()));
    const R45 = mc(`${t.label}/R45_mc`, t.R, 45);
    const R20 = mc(`${t.label}/R20_mc`, t.R, 20);
    const S20 = mc(`${t.label}/S20_mc`, t.S, 20);
    const Rapp = app(t.R, 0);
    gains.push(de(Rtop, wall) - de(Stop, wall));
    units.push({
      label: t.label,
      wall_app: L(wall),
      R45_mc: L(R45),
      Rtop_ad: L(Rtop),
      Rtop_app: L(Rapp),
      Stop_ad: L(Stop),
    });
    descriptive.push({
      label: t.label,
      R45_app: L(app(t.R, 45)),
      R20_app: L(app(t.R, 20)),
      R20_mc: L(R20),
      S20_app: L(app(t.S, 20)),
      S20_mc: L(S20),
      Stop_app: L(app(t.S, 0)),
    });
    slab06.push({
      label: t.label,
      unscored: true,
      Rtop_ad: L(ad(`${t.label}/Rtop_ad_06`, t.R, topGeo(0.6, kBase()))),
      Stop_ad: L(ad(`${t.label}/Stop_ad_06`, t.S, topGeo(0.6, kBase()))),
    });
  }
  const med = (xs: number[]) => {
    const s = [...xs].sort((a, b) => a - b);
    const h = s.length >> 1;
    return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
  };
  const rep = repeatability(K_CAPTURES, gains.length);
  const medianGain = med(gains);
  const stop = {
    rule: 'frozen pooled predicted gain below the pooled MDE cancels the job (design :152)',
    gain_per_unit: Object.fromEntries(
      units.map((u, i) => [u.label as string, gains[i]]),
    ),
    median_gain: medianGain,
    k: K_CAPTURES,
    n: gains.length,
    pooled_MDE: rep.pooledMDE,
    cancelled: medianGain < rep.pooledMDE,
  };
  const sds = mcSd.map((x) => x.sd);
  const out = {
    format: 's3b-tops-predictions-1',
    frozen: '2026-12-18',
    note: 'Frozen before any photo of the tops print exists. Colour values are linear sRGB, white-normalised.',
    provenance: {
      commit,
      tree_clean: true,
      sim: 'app/sims/s3b_top_methods.sim.ts (it "s3b job predictions (frozen)")',
    },
    hashes: {
      model_v2_canonical_json: createHash('sha256')
        .update(JSON.stringify(canon(m)))
        .digest('hex'),
      generic_table_json: fileHash(tableFile),
      job_targets_draft_json: fileHash(jobFile),
      job_layout_draft_json: fileHash(layoutFile),
      threemf: fileHash(threemf),
      sim_file: fileHash(new URL(import.meta.url).pathname),
    },
    optics:
      'modelFromSet(BUILTIN_SET, engine, mcTarget 1.1, seed 7) -> v1ToV2, physical black, NO_BLACK, deposit 0',
    k_base_chain:
      'solid units, flat tops of R and S: 1.0 mm slab over cavity gap 5.4 mm, K far wall 1.0 mm, bed (lambert 0.9)',
    monte_carlo: {
      photons: MC_PHOTONS,
      seed: 7,
      check_seed: 13,
      check_only: true,
      ad_keys_exact: exactCheck,
      target_de00: MC_TARGET_DE00,
      sd_min: Math.min(...sds),
      sd_max: Math.max(...sds),
      sd_within_target: sds.every((x) => x <= MC_TARGET_DE00),
      per_key_sd: mcSd,
      seed_check: mcCheck,
    },
    stop_rule: stop,
    units,
    descriptive,
    sensitivity_slab06: slab06,
  };
  writeFileSync(join(OUT, 'predictions.json'), JSON.stringify(out, null, 1));
  console.log(
    JSON.stringify(
      {
        stop,
        sd: [Math.min(...sds), Math.max(...sds)],
        maxSeedDiff: Math.max(...mcCheck.map((x) => x.dE_seed7_vs_13)),
      },
      null,
      1,
    ),
  );
});
