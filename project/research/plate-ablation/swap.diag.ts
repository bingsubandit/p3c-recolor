// Identifiability decomposition of the full plate: linearised posterior predictive sd at the truth.
// Phase 1 (cached per GEO): cross-J pair at 16000 photons. Phase 2: variants of nuisance sharing, metric, held-out set,
// parameter set. env GEO = new | pins15 | tall | old ; OUT log path.
import {
  appendFileSync,
  existsSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { it } from 'vitest';
import { linToLab } from '../src/lib/color';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import {
  anchorWhite,
  drawTruth,
  priorModel,
  simulateObs,
  cmykwPlan,
} from '../tests/helpers/simObsV3';
import { Engine } from '../src/lib/calibration/fitv2/engine';
import {
  buildLayout,
  startVector,
  unconstrained,
  dNatural,
  priorTerm,
} from '../src/lib/calibration/fitv2/params';
import { crossNormal, invertSPD } from '../src/lib/calibration/fitv2/lm';
import { nodeWorkerPool } from '../src/lib/calibration/fitv2/nodepool';

const GEO = process.env.GEO ?? 'new';
const log = (...a: unknown[]) =>
  appendFileSync(
    process.env.OUT ?? 'scratch_tmp/ident2.log',
    a.join(' ') + '\n',
  );

// deterministic random
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

it('swap', async () => {
  const prior = priorModel();
  const truth = anchorWhite(drawTruth(prior, 5));
  const NU = {
    gain: { F: [1.05, 1, 0.95], T: [1, 1.02, 0.98] },
    offset: { F: [0.004, 0.003, 0.002] },
  } as any;
  let plan: any;
  if (GEO === 'pins15')
    plan = cmykwPlan(0.42, { pinw: 1.5, pinLayout: 'pairs' });
  else if (GEO === 'tall') {
    plan = cmykwPlan();
    plan.geometry = { ...plan.geometry, zK1: 8, zW1: 8, zRF: 12, zTop: 16 };
  } else plan = GEO === 'old' ? undefined : cmykwPlan();
  const sim = simulateObs({
    truth,
    photons: 8000,
    noise: 0.004,
    nuisance: NU,
    ...(plan ? { plan } : {}),
  });
  const base = sim.obs;
  const rawOf = (o: any, R: number[]) =>
    R.map(
      (v, c) =>
        (NU.gain[o.photo]?.[c] ?? 1) * v + (NU.offset[o.photo]?.[c] ?? 0),
    ) as any;
  const P = (recipe: any, g: any) =>
    predictObs(truth, recipe, g, { photons: 10000, seed: 7 }).value as number[];
  const unitShaped = (g: any, recipe: any) => ({
    ...g,
    backing: { ...g.backing, farWall: { ...g.backing.farWall, recipe } },
  });
  const withRefs = (o: any, tag: string, mk: (g: any, recipe: any) => any) => {
    const k = mk(o.geometry, o.ref.k.recipe),
      w = mk(o.geometry, o.ref.w.recipe);
    return {
      ...o,
      id: o.id + '#' + tag,
      ref: {
        k: { ...o.ref.k, geometry: k, raw: rawOf(o, P(o.ref.k.recipe, k)) },
        w: { ...o.ref.w, geometry: w, raw: rawOf(o, P(o.ref.w.recipe, w)) },
      },
    };
  };
  const groupsAlt: Record<string, any[]> = {};
  const add = (tag: string, feats: string[], f: (o: any) => any) => {
    groupsAlt[tag] = base
      .filter((o) => feats.includes(o.feature) && o.ref)
      .map(f);
  };
  add('roofF-unitref', ['roofF'], (o) => withRefs(o, 'u', unitShaped));
  add('roofT-unitref', ['roofT'], (o) => withRefs(o, 'u', unitShaped));
  add('top-unitref', ['top'], (o) => withRefs(o, 'u', unitShaped));
  add('wall-unitref', ['wall'], (o) => withRefs(o, 'u', unitShaped));
  // old plate's T references: K = 1 mm K over paper (top), W = 15 mm W core column top
  const oldTop = (g: any, recipe: any) =>
    recipe.comps[0] === 3
      ? {
          mode: 'top',
          theta: 0,
          psi: g.mode === 'top' ? g.psi : -2.5,
          depth: 1,
          layer: 0.2,
          backing: { kind: 'lambert', r: 0.9 },
        }
      : {
          mode: 'top',
          theta: 0,
          psi: g.mode === 'top' ? g.psi : -1.5,
          depth: 15,
          layer: 0.2,
          backing: { kind: 'escape' },
        };
  add('top-oldref', ['top'], (o) => withRefs(o, 'o', oldTop));
  add('roofT-oldref', ['roofT'], (o) => withRefs(o, 'o', oldTop));
  add('top-gap13', ['top'], (o) => {
    const g = { ...o.geometry, backing: { ...o.geometry.backing, gap: 13 } };
    return {
      ...o,
      id: o.id + '#g',
      geometry: g,
      raw: rawOf(o, P(o.recipe, g)),
    };
  });
  const fitObs = [...base, ...Object.values(groupsAlt).flat()];
  const idx = new Map(fitObs.map((o, i) => [o.id, i]));
  log(
    `== swap base ${base.length} alt ${Object.entries(groupsAlt).map(([k, v]) => k + ' ' + v.length).join(', ')}`,
  );
  const lay = buildLayout(prior, fitObs, {
    blackModel: 'patch',
    raw: { F: true, T: true },
    free: [0, 1, 2, 3, 4],
  });
  const n = lay.defs.length;
  const eng = new Engine(prior, fitObs, lay);
  const xt = Float64Array.from(startVector(lay));
  lay.defs.forEach((d, j) => {
    const [, a, b] = d.key.split(':');
    let v: number | undefined;
    if (d.kind === 'mut') v = truth.filaments[d.filament!].mut[d.channel];
    else if (d.kind === 'alb') v = truth.filaments[d.filament!].alb[d.channel];
    else if (d.kind === 'ri') v = truth.ri;
    else if (d.kind === 'gain') v = NU.gain[a[0]]?.[Number(b)] ?? 1;
    else if (d.kind === 'offset') v = NU.offset[a[0]]?.[Number(b)] ?? 0;
    else if (d.kind === 'paper') v = 0.9;
    if (v !== undefined) xt[j] = unconstrained(d, v);
  });
  const m = eng.m;
  const PH = Number(process.env.PH ?? 16000);
  const cache = `scratch_tmp/swap_J_${GEO}_${PH}.json`;
  let Ja: Float64Array, Jb: Float64Array;
  if (existsSync(cache)) {
    const c = JSON.parse(readFileSync(cache, 'utf8'));
    Ja = Float64Array.from(c.a);
    Jb = Float64Array.from(c.b);
  } else {
    const pool = await nodeWorkerPool(4);
    const run = async (ph: number, off: number) => {
      const g = eng.evaluate(xt, ph, off, true);
      let s = g.next();
      while (!s.done) s = g.next(await pool.run(s.value));
      return s.value;
    };
    const ea = await run(PH, 11),
      eb = await run(PH, 12);
    pool.close();
    Ja = ea.J;
    Jb = eb.J;
    writeFileSync(
      cache,
      JSON.stringify({ a: Array.from(Ja), b: Array.from(Jb) }),
    );
  }
  const nObs = fitObs.length;
  // data information (observation rows + anchor), cross product; prior information separately (diagonal)
  const Dof = (sel: Set<number>) => {
    const wData = new Float64Array(m).fill(1);
    for (let i = 0; i < nObs; i++)
      if (!sel.has(i)) wData[3 * i] = wData[3 * i + 1] = wData[3 * i + 2] = 0;
    for (let i = 3 * nObs; i < 3 * nObs + n; i++) wData[i] = 0;
    return crossNormal(Ja, Jb, m, n, [m, m], wData);
  };
  let D = Dof(new Set(base.map((_, i) => i)));
  const priorInfo = lay.defs.map((d, j) => priorTerm(d, xt[j]).dr ** 2);
  const keys = lay.defs.map((d) => d.key);
  const photos = [
    ...new Set(lay.defs.filter((d) => d.photo).map((d) => d.photo!)),
  ];
  log(
    `== GEO ${GEO}: obs ${nObs} params ${n} photos ${photos.join(',')}; kinds`,
    JSON.stringify(
      Object.fromEntries(
        [...new Set(lay.defs.map((d) => d.kind))].map((k) => [
          k,
          lay.defs.filter((d) => d.kind === k).length,
        ]),
      ),
    ),
  );

  // held-out sets
  const withRecipe = (g: any, recipe: any) =>
    'kind' in g.backing && g.backing.kind === 'cavity'
      ? {
          ...g,
          backing: { ...g.backing, farWall: { ...g.backing.farWall, recipe } },
        }
      : g;
  const anyWall = sim.obs.find((o) => o.feature === 'wall')!;
  const wallOf = (rec: number) => {
    const recipe = { comps: [rec], ratios: [1] };
    return { recipe, geometry: withRecipe(anyWall.geometry, recipe) };
  };
  const roofOf = sim.obs.find((o) => o.feature === 'roofF')!;
  const topOf = sim.obs.find((o) => o.feature === 'top')!;
  const HK = wallOf(3),
    HW = wallOf(4);
  const extra: [number[], number[]][] = [
    [
      [0, 4],
      [0.5, 0.5],
    ],
    [
      [2, 3],
      [0.9, 0.1],
    ],
    [
      [0, 2, 4],
      [0.3, 0.3, 0.4],
    ],
    [
      [3, 4],
      [0.25, 0.75],
    ],
    [
      [0, 3, 4],
      [0.2, 0.05, 0.75],
    ],
    [
      [2, 4],
      [0.6, 0.4],
    ],
    [
      [1, 4],
      [0.5, 0.5],
    ],
    [
      [0, 1],
      [0.5, 0.5],
    ],
    [
      [1, 2, 3],
      [0.45, 0.45, 0.1],
    ],
  ];
  const benchSet = extra.map(([comps, ratios]) => ({
    kind: 'wall',
    recipe: { comps, ratios },
    geometry: withRecipe(HK.geometry, { comps, ratios }),
  }));
  // design-study-like random set: two- and three-component mixes on a 1/20 grid; walls, black-in-colour walls, roofs, tops
  const r = rng(4242);
  const grid: [number[], number[]][] = [];
  for (let a = 0; a < 5; a++)
    for (let b = a + 1; b < 5; b++)
      for (let p = 1; p < 20; p++)
        grid.push([
          [a, b],
          [p / 20, 1 - p / 20],
        ]);
  for (let a = 0; a < 5; a++)
    for (let b = a + 1; b < 5; b++)
      for (let c = b + 1; c < 5; c++)
        for (let p = 1; p < 19; p++)
          for (let q = 1; q < 20 - p; q++)
            grid.push([
              [a, b, c],
              [p / 20, q / 20, (20 - p - q) / 20],
            ]);
  const isKc = (x: [number[], number[]]) =>
    x[0].includes(3) && x[0].some((c) => c !== 3 && c !== 4);
  const nonK = grid.filter((x) => !isKc(x)),
    kc = grid.filter((x) => isKc(x) && x[1][x[0].indexOf(3)] <= 0.2);
  const pick = (pool: typeof grid, k: number) =>
    Array.from({ length: k }, () => pool[Math.floor(r() * pool.length)]);
  const designSet: any[] = [];
  for (const [comps, ratios] of pick(nonK, 30))
    designSet.push({
      kind: 'wall',
      recipe: { comps, ratios },
      geometry: withRecipe(HK.geometry, { comps, ratios }),
    });
  for (const [comps, ratios] of pick(kc, 12))
    designSet.push({
      kind: 'wallK',
      recipe: { comps, ratios },
      geometry: withRecipe(HK.geometry, { comps, ratios }),
    });
  for (const [comps, ratios] of pick([...nonK, ...kc], 12))
    designSet.push({
      kind: 'roof',
      recipe: { comps, ratios },
      geometry: withRecipe(roofOf.geometry, { comps, ratios }),
    });
  for (const [comps, ratios] of pick([...nonK, ...kc], 12))
    designSet.push({
      kind: 'top',
      recipe: { comps, ratios },
      geometry: withRecipe(topOf.geometry, { comps, ratios }),
    });

  // d (linear RGB) / d params (n) for a prediction, 3 x n
  const dRGB = (recipe: any, geometry: any) => {
    const p = predictObs(truth, recipe, geometry, {
      photons: 40000,
      seed: 99,
      grad: true,
    });
    const G = [0, 1, 2].map((c) =>
      lay.defs.map((d, j) => {
        const t: any = p.grad![c];
        let dv = 0;
        if (d.kind === 'mut' || d.kind === 'alb')
          dv = d.channel === c ? (t[d.gradKey] ?? 0) : 0;
        else if (
          d.kind === 'g' ||
          d.kind === 'ri' ||
          d.kind === 'rback' ||
          d.kind === 'black'
        )
          dv = t[d.gradKey] ?? 0;
        return dv * dNatural(d, xt[j]);
      }),
    );
    return { v: p.value, G };
  };
  const labJ = (v: number[]) => {
    const l0 = linToLab(v as any);
    return [0, 1, 2].map((c) => {
      const w = [...v] as any;
      w[c] += 1e-5;
      const l = linToLab(w);
      return [0, 1, 2].map((k) => (l[k] - l0[k]) / 1e-5);
    });
  };
  const hk = dRGB(HK.recipe, HK.geometry),
    hw = dRGB(HW.recipe, HW.geometry);
  // Lab Jacobians (3 x n) per held-out target: absolute, and relative to the 90 degree K/W walls (design study metric)
  const labG = (set: any[]) =>
    set.map((o) => {
      const x = dRGB(o.recipe, o.geometry);
      const dL = labJ(x.v);
      const abs = [0, 1, 2].map((k) =>
        lay.defs.map((_, j) => {
          let s = 0;
          for (let c = 0; c < 3; c++) s += dL[c][k] * x.G[c][j];
          return s;
        }),
      );
      const rel = [0, 1, 2].map((k) =>
        lay.defs.map((_, j) => {
          let s = 0;
          for (let c = 0; c < 3; c++) {
            const t = (x.v[c] - hk.v[c]) / (hw.v[c] - hk.v[c]);
            s += dL[c][k] * (x.G[c][j] - (1 - t) * hk.G[c][j] - t * hw.G[c][j]);
          }
          return s;
        }),
      );
      return { kind: o.kind, abs, rel };
    });
  const Gb = labG(benchSet),
    Gd = labG(designSet);

  // posterior covariance for a parameter subset / column merge: T maps reduced params -> full columns
  const post = (cols: number[][]) => {
    const k = cols.length;
    const H = new Float64Array(k * k);
    for (let a = 0; a < k; a++)
      for (let b = 0; b < k; b++) {
        let s = 0;
        for (const i of cols[a]) for (const j of cols[b]) s += D[i * n + j];
        H[a * k + b] = s;
      }
    for (let a = 0; a < k; a++) H[a * k + a] += priorInfo[cols[a][0]];
    return invertSPD(H, k);
  };
  const stats = (
    cols: number[][],
    G: ReturnType<typeof labG>,
    which: 'abs' | 'rel',
  ) => {
    const S = post(cols),
      k = cols.length;
    const tr = G.map((g) => {
      let t = 0;
      for (let q = 0; q < 3; q++) {
        const row = cols.map(
          (cs) => cs.reduce((s, j) => s + g[which][q][j], 0) / cs.length,
        );
        for (let a = 0; a < k; a++)
          for (let b = 0; b < k; b++) t += row[a] * S[a * k + b] * row[b];
      }
      return t;
    });
    const sd = tr.map(Math.sqrt).sort((a, b) => a - b);
    return {
      med: sd[sd.length >> 1],
      rms: Math.sqrt(tr.reduce((a, b) => a + b, 0) / tr.length),
    };
  };
  // NB: a merged (shared) nuisance column's held-out sensitivity is the same for each per-photo column (zero for model
  // targets), so averaging the held-out rows over the merged columns is exact.
  const all = keys.map((_, j) => [j]);
  const shareKey = (key: string) =>
    key.replace(/^(gamma|gain|offset|sheen):([FT])\d+/, '$1:$2');
  const groups = new Map<string, number[]>();
  keys.forEach((kk, j) => {
    const s = shareKey(kk);
    groups.set(s, [...(groups.get(s) ?? []), j]);
  });
  const shared = [...groups.values()];
  const drop = (kinds: string[], base: number[][]) =>
    base.filter((cs) => !kinds.includes(lay.defs[cs[0]].kind));
  const sets: [string, string[]][] = [
    ['new plate as built', []],
    ['roofF refs unit-shaped (old F roof refs)', ['roofF-unitref']],
    ['roofT refs unit-shaped', ['roofT-unitref']],
    ['roofT refs old style (K-on-paper / W column)', ['roofT-oldref']],
    ['top refs unit-shaped', ['top-unitref']],
    ['top refs old style (K-on-paper / W column)', ['top-oldref']],
    ['top cavity gap 13 (old height)', ['top-gap13']],
    ['wall refs unit-shaped', ['wall-unitref']],
    [
      'old-style refs: roofF unit, roofT+top old',
      ['roofF-unitref', 'roofT-oldref', 'top-oldref'],
    ],
    [
      'unit-shaped refs everywhere (roofF, roofT, top, wall)',
      ['roofF-unitref', 'roofT-unitref', 'top-unitref', 'wall-unitref'],
    ],
    [
      'unit-shaped roofF, roofT, top (pins kept for wall/skin)',
      ['roofF-unitref', 'roofT-unitref', 'top-unitref'],
    ],
  ];
  for (const [name, tags] of sets) {
    const sel = new Set(base.map((_, i) => i));
    for (const t of tags)
      for (const o of groupsAlt[t]) {
        const orig = o.id.split('#')[0];
        sel.delete(idx.get(orig)!);
        // a geometry change of the sample replaces the base row; a reference swap too
        sel.add(idx.get(o.id)!);
      }
    D = Dof(sel);
    const a1 = stats(all, Gb, 'abs'),
      r1 = stats(all, Gb, 'rel'),
      a2 = stats(all, Gd, 'abs'),
      r2 = stats(all, Gd, 'rel');
    log(
      `${name}: bench abs med ${a1.med.toFixed(2)} rms ${a1.rms.toFixed(2)} | rel med ${r1.med.toFixed(2)} rms ${r1.rms.toFixed(2)} || design abs rms ${a2.rms.toFixed(2)} | rel rms ${r2.rms.toFixed(2)}`,
    );
  }
  // prior only
  const noData = () => {
    const S = new Float64Array(n * n);
    for (let j = 0; j < n; j++) S[j * n + j] = 1 / priorInfo[j];
    return S;
  };
  void noData;
});
