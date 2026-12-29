// v2 like-for-like diagnostic: v1's data and objective (project/research/joint-fit/scripts/fit.py, engine.py) with the v2
// deterministic forward model (adding-doubling). In-sample on the fit data only; never a score.
//
// Data (v1 conventions): the 32 print-1 wall swatches (project/prototypes/samples.json), each row's median sRGB decoded to
// linear and scaled by 0.85 / (the row's white wall); the 5 pure walls of row 1 are the albedo-inversion targets
// (measuredBase); wedge photo 1 (joint-fit/results/wedge_lin.json), each row normalised in two points with its bare
// halves, v' = Kp + (v - vK) / (vW - vK) * (Wp - Kp), with Wp, Kp the model's own bare W and bare K predictions.
// Objective (v1): mean wall dE76 + 1.0 * mean wedge-tile dE76 (60 tiles), or the same with dE00 (variant B).
import { readFileSync } from 'node:fs';
import { deltaE00, linToLab, srgbToLinear, type RGB } from '../src/lib/color';
import { WHITE_LEVEL } from '../src/lib/filaments';
import type {
  Backing,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import { PAPER_R, PLATE_LAYER } from '../src/lib/calibration/v3/observations';
import {
  routeOf,
  adPredictGrad,
  cellPredictGrad,
  CELL_FAST,
} from '../src/lib/lightmodel/v2/hybrid';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import { p1Items } from './globalRefitLib';

/** Photons and seed of the Monte Carlo route (mirror-interior mixed walls have no deterministic solver); common seeds. */
export const MC = { photons: 20000, seed: 11 };
/** Set to rescore the Monte Carlo rows at higher fidelity (other seed). */
export function setMC(photons: number, seed: number) {
  MC.photons = photons;
  MC.seed = seed;
}
/** Deterministic where adding-doubling or the cell solver applies, else the v2 Monte Carlo kernel (CRN). */
/** v2-interior diagnostic: send mirror-interior rows to adding-doubling too (laminate homogenised) instead of Monte Carlo. */
export const FORCE_AD = { on: false };
export function predictDet(
  m: ModelV2,
  recipe: RecipeRef,
  geometry: ObsGeometry,
): RGB {
  // an enclosure backing is solved by adding-doubling only (ad.ts); mixed walls then use the homogenised laminate
  const bk = geometry.backing as { kind?: string };
  if (bk.kind === 'enclosure' || (FORCE_AD.on && bk.kind === 'mirror'))
    return adPredictGrad(m, recipe, geometry, { grad: false }).value;
  const route = routeOf(m, recipe, geometry, {}, { cell: true });
  if (route === 'ad')
    return adPredictGrad(m, recipe, geometry, { grad: false }).value;
  if (route === 'cell')
    return cellPredictGrad(m, recipe, geometry, {
      grad: false,
      cell: CELL_FAST,
    }).value;
  return predictObs(m, recipe, geometry, MC).value;
}

const K = 3,
  W = 4;
const TH = [0.2, 0.4, 0.6, 0.8, 1.2, 1.6];
const ROWS: [string, number][] = [
  ['Cyan', 0],
  ['Magenta', 1],
  ['Yellow', 2],
  ['White', 4],
  ['Black', 3],
];
const SBASE = 1.2;
const CORE_T = 6; // v1 core slab thickness (kern.py wallp: x > D + 6 breaks)

export interface Item {
  name: string;
  comps: number[];
  ratios: number[];
  core: number;
  depth: number;
  meas: RGB;
  kind: 'mix' | 'single';
}
export interface Data {
  items: Item[];
  base: RGB[];
  wedge: Record<
    number,
    { vW: RGB; vK: RGB; tiles: Record<number, [RGB, RGB]> }
  >;
}

export function loadData(root: string): Data {
  const S = JSON.parse(
    readFileSync(`${root}/project/prototypes/samples.json`, 'utf8'),
  ) as Record<string, { median: number[] }>;
  const lin = (k: string) =>
    S[k].median.map((c) => srgbToLinear(c / 255)) as RGB;
  const norm = (key: string, row: string): RGB => {
    const v = lin(key);
    const w = lin({ r1: 'r1_5', r2: 'r2_13', r3: 'r3_13' }[row]!);
    return v.map((a, i) => (WHITE_LEVEL * a) / w[i]) as RGB;
  };
  const { items: raw } = p1Items();
  const items: Item[] = raw.map((it) => ({
    name: it.name,
    comps: it.comps,
    ratios: it.ratios,
    core: it.core,
    depth: it.depth,
    meas: norm(it.key, it.key.slice(0, 2)),
    kind: it.key.startsWith('r1') ? 'single' : 'mix',
  }));
  const base = [1, 2, 3, 4, 5].map((i) => norm(`r1_${i}`, 'r1'));
  const WD = JSON.parse(
    readFileSync(
      `${root}/project/research/joint-fit/results/wedge_lin.json`,
      'utf8',
    ),
  ).p1 as Record<string, { overW: RGB; overK: RGB }[]>;
  const wedge: Data['wedge'] = {};
  for (const [nm, f] of ROWS) {
    const r = WD[nm];
    wedge[f] = {
      vW: r[0].overW,
      vK: r[0].overK,
      tiles: Object.fromEntries(
        TH.map((t, i) => [t, [r[i + 1].overW, r[i + 1].overK]]),
      ),
    };
  }
  return { items, base, wedge };
}

export interface Params {
  mut: RGB[]; // 5 x 3
  rback: number; // mirror interior only
  ri: number;
  deposit: number;
}
export type Interior = 'mirror' | 'cavity' | 'enclosure';

/**
 * Geometry of the enclosure interior of a print-1 nub, from the print (no fitted number): 8 mm deep (the harness's
 * cavity, gap 8 - 2 depth), 10.5 mm wide (the nub pitch 11.2 mm less the gap, `calibration-print-design.md`), square
 * footprint (the enclosure model's), 5 % infill of 0.42 mm lines (the default colour process), walls and the far wall
 * of the recipe at the wall depth (3 loops = 1.2 mm), the far wall seen edge-on like the viewed one.
 */
export const ENC = { thickness: 8, size: 10.5, density: 0.05, lineWidth: 0.42 };

export function buildModel(p: Params, interior: Interior, alb: RGB[]): ModelV2 {
  return {
    family: 'v2',
    filaments: p.mut.map((mu, f) => ({ mut: [...mu], alb: [...alb[f]], g: 0 })),
    ri: p.ri,
    interior:
      interior === 'mirror'
        ? { kind: 'mirror', rback: p.rback }
        : { kind: 'cavity' }, // the enclosure backing is explicit in the geometry; no interior parameter
    layer: PLATE_LAYER,
    depth: 1.2,
    blackModel: 'patch',
    ...(p.deposit > 0 ? { deposit: p.deposit } : {}),
  };
}

export const solo = (f: number): RecipeRef => ({ comps: [f], ratios: [1] });
export function wallGeom(
  recipe: RecipeRef,
  depth: number,
  core: number,
  interior: Interior,
): ObsGeometry {
  const backing: Backing =
    core >= 0
      ? {
          kind: 'solid',
          material: core,
          thickness: CORE_T,
          then: { kind: 'escape' },
        }
      : interior === 'mirror'
        ? { kind: 'mirror' }
        : interior === 'enclosure'
          ? {
              kind: 'enclosure',
              recipe,
              size: ENC.size,
              height: Math.max(0, ENC.thickness - 2 * depth),
              wallDepth: depth,
              bottomDepth: depth,
              bottomFace: true,
              density: ENC.density,
              lineWidth: ENC.lineWidth,
              then: { kind: 'escape' },
            }
          : {
              kind: 'cavity',
              gap: 8 - 2 * depth,
              farWall: { recipe, depth },
              then: { kind: 'escape' },
            };
  return {
    mode: 'face',
    theta: 90,
    psi: 0,
    depth,
    layer: PLATE_LAYER,
    backing,
  };
}
export const tileGeom = (baseF: number, depth: number): ObsGeometry => ({
  mode: 'top',
  theta: 0,
  psi: 0,
  depth,
  layer: PLATE_LAYER,
  backing: {
    kind: 'solid',
    material: baseF,
    thickness: SBASE,
    then: { kind: 'lambert', r: PAPER_R },
  },
});

/** Albedo of each filament inverted so its pure 1.2 mm wall matches the measured one (all channels at once; they are independent). */
export function invertAlbedo(
  p: Params,
  interior: Interior,
  base: RGB[],
): RGB[] {
  const alb: RGB[] = p.mut.map(() => [0.9, 0.9, 0.9]);
  for (let f = 0; f < 5; f++) {
    const lo = [0, 0, 0],
      hi = [0.999999, 0.999999, 0.999999];
    const g = wallGeom(solo(f), 1.2, -1, interior);
    for (let it = 0; it < 24; it++) {
      const mid = lo.map((l, c) =>
        l > 0 ? 1 - Math.sqrt((1 - l) * (1 - hi[c])) : (l + hi[c]) / 2,
      );
      alb[f] = mid as RGB;
      const m = buildModel(p, interior, alb);
      const r = predictDet(m, solo(f), g);
      for (let c = 0; c < 3; c++) {
        if (r[c] < base[f][c]) lo[c] = mid[c];
        else hi[c] = mid[c];
      }
    }
    alb[f] = lo.map((l, c) => (l + hi[c]) / 2) as RGB;
  }
  return alb;
}

export interface Pred {
  walls: RGB[];
  wedge: { pred: RGB; meas: RGB; f: number; t: number; side: 'W' | 'K' }[];
  alb: RGB[];
}

export function predictAll(
  p: Params,
  interior: Interior,
  d: Data,
  albOverride?: RGB[],
): Pred {
  const alb = albOverride ?? invertAlbedo(p, interior, d.base);
  const m = buildModel(p, interior, alb);
  const walls = d.items.map((it) =>
    predictDet(
      m,
      { comps: it.comps, ratios: it.ratios },
      wallGeom(
        { comps: it.comps, ratios: it.ratios },
        it.depth,
        it.core,
        interior,
      ),
    ),
  );
  const Wp = predictDet(m, solo(W), tileGeom(W, 0));
  const Kp = predictDet(m, solo(K), tileGeom(K, 0));
  const wedge: Pred['wedge'] = [];
  for (const [, f] of ROWS) {
    const w = d.wedge[f];
    for (const t of TH)
      (['W', 'K'] as const).forEach((side, si) => {
        const v = w.tiles[t][si];
        const meas = [0, 1, 2].map(
          (c) =>
            Kp[c] + ((v[c] - w.vK[c]) / (w.vW[c] - w.vK[c])) * (Wp[c] - Kp[c]),
        ) as RGB;
        const pred = predictDet(m, solo(f), tileGeom(side === 'W' ? W : K, t));
        wedge.push({ pred, meas, f, t, side });
      });
  }
  return { walls, wedge, alb };
}

const lab = (v: RGB) => linToLab(v.map((x) => Math.max(x, 1e-6)) as RGB);
const de76 = (a: RGB, b: RGB) => {
  const x = lab(a),
    y = lab(b);
  return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const de00 = (a: RGB, b: RGB) => deltaE00(lab(a), lab(b));

export type Metric = 'de76' | 'de00';
export function objective(pr: Pred, d: Data, metric: Metric): number {
  const e = metric === 'de76' ? de76 : de00;
  const w = pr.walls.reduce((s, p, i) => s + e(p, d.items[i].meas), 0);
  const v = pr.wedge.reduce((s, x) => s + e(x.pred, x.meas), 0);
  return w / pr.walls.length + v / pr.wedge.length;
}

const quant = (a: number[], q: number) => {
  const s = [...a].sort((x, y) => x - y);
  const h = (s.length - 1) * q,
    i = Math.floor(h);
  return s[i] + (s[Math.min(i + 1, s.length - 1)] - s[i]) * (h - i);
};
export interface Stats {
  n: number;
  median: number;
  p90: number;
  mean: number;
}
const stat = (a: number[]): Stats => ({
  n: a.length,
  median: quant(a, 0.5),
  p90: quant(a, 0.9),
  mean: a.reduce((x, y) => x + y, 0) / a.length,
});
/** Median / p90 dE00 of the 24 mixes, the 8 singles and the 60 wedge tiles. */
export function score(pr: Pred, d: Data) {
  const w = pr.walls.map((p, i) => de00(p, d.items[i].meas));
  return {
    mixes: stat(w.filter((_, i) => d.items[i].kind === 'mix')),
    singles: stat(w.filter((_, i) => d.items[i].kind === 'single')),
    wedge: stat(pr.wedge.map((x) => de00(x.pred, x.meas))),
    perItem: d.items.map((it, i) => ({ name: it.name, de00: w[i] })),
  };
}

// ---- cached evaluator (one coordinate changes few items) ----
export class Evaluator {
  protected cache = new Map<string, RGB>();
  protected albCache = new Map<string, RGB>();
  evals = 0;
  readonly d: Data;
  readonly interior: Interior;
  constructor(d: Data, interior: Interior) {
    this.d = d;
    this.interior = interior;
  }
  protected glob(p: Params): string {
    return `${this.interior === 'mirror' ? p.rback : this.interior}|${p.ri}|${p.deposit}`;
  }
  protected alb(p: Params, f: number): RGB {
    const key = `${f}|${p.mut[f]}|${this.glob(p)}`;
    let a = this.albCache.get(key);
    if (!a) {
      // invert only filament f: reuse invertAlbedo on a model whose other filaments are irrelevant (pure wall)
      const lo = [0, 0, 0],
        hi = [0.999999, 0.999999, 0.999999];
      const g = wallGeom(solo(f), 1.2, -1, this.interior);
      const al: RGB[] = p.mut.map(() => [0.9, 0.9, 0.9]);
      for (let it = 0; it < 24; it++) {
        const mid = lo.map((l, c) =>
          l > 0 ? 1 - Math.sqrt((1 - l) * (1 - hi[c])) : (l + hi[c]) / 2,
        ) as RGB;
        al[f] = mid;
        const r = predictDet(buildModel(p, this.interior, al), solo(f), g);
        for (let c = 0; c < 3; c++) {
          if (r[c] < this.d.base[f][c]) lo[c] = mid[c];
          else hi[c] = mid[c];
        }
      }
      a = lo.map((l, c) => (l + hi[c]) / 2) as RGB;
      this.albCache.set(key, a);
    }
    return a;
  }
  protected pred(p: Params, fils: number[], key: string, f: () => RGB): RGB {
    const k = `${key}|${fils.map((x) => `${x}:${p.mut[x]}`).join(',')}|${this.glob(p)}`;
    let v = this.cache.get(k);
    if (!v) {
      v = f();
      this.cache.set(k, v);
    }
    return v;
  }
  predict(p: Params): Pred {
    this.evals++;
    const d = this.d;
    const alb: RGB[] = [0, 1, 2, 3, 4].map((f) => this.alb(p, f));
    const m = buildModel(p, this.interior, alb);
    const walls = d.items.map((it, i) => {
      const fils = [
        ...new Set([...it.comps, ...(it.core >= 0 ? [it.core] : [])]),
      ];
      const r = { comps: it.comps, ratios: it.ratios };
      return this.pred(p, fils, `w${i}`, () =>
        predictDet(m, r, wallGeom(r, it.depth, it.core, this.interior)),
      );
    });
    const Wp = this.pred(p, [W], 'Wp', () =>
      predictDet(m, solo(W), tileGeom(W, 0)),
    );
    const Kp = this.pred(p, [K], 'Kp', () =>
      predictDet(m, solo(K), tileGeom(K, 0)),
    );
    const wedge: Pred['wedge'] = [];
    for (const [, f] of ROWS) {
      const w = d.wedge[f];
      for (const t of TH)
        (['W', 'K'] as const).forEach((side, si) => {
          const v = w.tiles[t][si];
          const meas = [0, 1, 2].map(
            (c) =>
              Kp[c] +
              ((v[c] - w.vK[c]) / (w.vW[c] - w.vK[c])) * (Wp[c] - Kp[c]),
          ) as RGB;
          const pred = this.pred(p, [f, K, W], `t${f}${t}${side}`, () =>
            predictDet(m, solo(f), tileGeom(side === 'W' ? W : K, t)),
          );
          wedge.push({ pred, meas, f, t, side });
        });
    }
    return { walls, wedge, alb };
  }
}
