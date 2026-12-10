// Global P3C v2 refit (G1 form, black's optics free) on print V V1+V2 plus the Dec 3 wedge: observation sets and the
// deterministic evaluation (adding-doubling for 1D stacks, the 2D cell solver for the mixed skins). No Monte Carlo row.
//
// Tiles and bare halves: the kernel windows (K|W split base, sampled 1.7 to 4.0 mm from the edge) are replaced by the
// 1D stack over the window's own half base (the far-from-edge limit). `edgeCheck` in the sim measures what this costs
// against the window kernel.
import { readFileSync } from 'node:fs';
import {
  deltaE00,
  labToLin,
  linToLab,
  type Lab,
  type RGB,
} from '../src/lib/color';
import {
  blackVWindows,
  planBlackV,
  VGEOM,
  type BlackVPlan,
  type VWindow,
} from '../src/lib/calibration/blackV/plan';
import { windowKernel } from '../src/lib/calibration/blackV/predict';
import { WHITE_LEVEL } from '../src/lib/filaments';
import {
  PAPER_R,
  PLATE_LAYER,
  SIGMA,
} from '../src/lib/calibration/v3/observations';
import type {
  FeatureKind,
  ObservationV2,
} from '../src/lib/calibration/v3/types';
import type {
  Backing,
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import {
  routeOf,
  cellPredictGrad,
  adPredictGrad,
  CELL_FAST,
} from '../src/lib/lightmodel/v2/hybrid';

export type Readings = Record<string, RGB>;

const solo = (slot: number): RecipeRef => ({ comps: [slot - 1], ratios: [1] });
const half = (slot: number): Backing => ({
  kind: 'solid',
  material: slot - 1,
  thickness: VGEOM.SBASE,
  then: { kind: 'lambert', r: PAPER_R },
});
/** A flat tile (or bare half) of `depth` mm over the half base of `slot`, as a 1D stack. */
export const top1d = (slot: number, depth: number): ObsGeometry => ({
  mode: 'top',
  theta: 0,
  psi: 0,
  depth,
  layer: PLATE_LAYER,
  backing: half(slot),
});

/** Camera of the synthetic readings (raw K and W of the references). */
export const SYNTH_RK: RGB = [0.02, 0.02, 0.02];
export const SYNTH_RW: RGB = [0.8, 0.8, 0.8];

export const WEDGE_THICK = [0.2, 0.4, 0.6, 0.8, 1.2, 1.6];
/** Wedge rows (Dec 3): filament name -> 0-based filament index of the P3C set (slots 1 to 5). */
export const WEDGE_ROWS: Record<string, number> = {
  Cyan: 0,
  Magenta: 1,
  Yellow: 2,
  Black: 3,
  White: 4,
};

export interface VSets {
  plan: BlackVPlan;
  /** Readings of V1 (RAW linear) and of the V2 T frame. */
  v1: Readings;
  v2: Readings;
}

export function loadV(root: string): VSets {
  const rd = (f: string): Readings =>
    JSON.parse(readFileSync(f, 'utf8')).readings;
  return {
    plan: planBlackV(),
    v1: rd(`${root}/project/test-prints/black-V/post-V1/measured-V1.json`),
    v2: rd(`${root}/project/test-prints/black-V/post-V1/measured-V2.json`),
  };
}

/** The V observations: V1 skins (kernel geometry) and tiles (1D), V2 tiles (1D). `rd` gives the reading of a window id. */
export function vObservations(
  plan: BlackVPlan,
  pieces: number[],
  rd: (w: VWindow) => RGB | undefined,
): ObservationV2[] {
  const ws = blackVWindows(plan).filter((w) => pieces.includes(w.piece));
  const byId = new Map(ws.map((w) => [w.id, w]));
  const obs: ObservationV2[] = [];
  const kern = (w: VWindow) => {
    const k = windowKernel(plan, w);
    if (w.feature === 'tile' || w.feature === 'bare') {
      const slot = w.backing === 'K' ? plan.refK : plan.refW;
      return { recipe: k.recipe, geometry: top1d(slot, w.depthMm ?? 0) };
    }
    return k;
  };
  for (const w of ws) {
    if (w.feature !== 'skin' && w.feature !== 'tile') continue;
    if (w.piece === 1 && w.feature === 'skin') continue; // V2 faces are not measured
    const kw = byId.get(w.refs!.k)!,
      ww = byId.get(w.refs!.w)!;
    const raw = rd(w),
      rk = rd(kw),
      rw = rd(ww);
    if (!raw || !rk || !rw) continue;
    const k = kern(w),
      kk = kern(kw),
      wk = kern(ww);
    const face = w.feature === 'skin';
    obs.push({
      id: w.id,
      unit: w.unit,
      piece: w.piece,
      feature: (face
        ? w.backing === 'K'
          ? 'skinK'
          : 'skinW'
        : w.backing === 'K'
          ? 'wedgeK'
          : 'wedgeW') as FeatureKind,
      photo: w.photo,
      recipe: k.recipe,
      geometry: k.geometry,
      raw,
      ref: {
        k: { raw: rk, geometry: kk.geometry, recipe: kk.recipe },
        w: { raw: rw, geometry: wk.geometry, recipe: wk.recipe },
      },
      orient: face ? 'wall' : 'top',
      sigma: face ? SIGMA.face : SIGMA.top,
      warnings: [],
    });
  }
  return obs;
}

/**
 * Single-point rows of the reference windows (K and W pins of the F photo, bare K and W halves of the T photos), with no
 * local reference: the raw-domain comparison r = Lab(gain h(R + sheen) + offset) - Lab(raw) of the engine. Why: the ratio
 * form q = (S - K) / (W - K) puts the data on the model's own K and W footing, so with K free it is blind to K's colour
 * (K = W makes every residual vanish). These rows carry the absolute K/W contrast. The raws of a photo are scaled by one
 * constant, WHITE_LEVEL / mean raw of its W references (the exposure normalisation by the white reference); gain and
 * offset nuisances (priors as before) absorb the rest. `usePhoto` selects the photos (piece, view) that are present.
 */
export function refObservations(
  plan: BlackVPlan,
  usePhoto: (piece: number, photo: 'F' | 'T') => boolean,
  rd: (w: VWindow) => RGB | undefined,
): ObservationV2[] {
  const ws = blackVWindows(plan).filter(
    (w) =>
      (w.feature === 'pin' || w.feature === 'bare') &&
      usePhoto(w.piece, w.photo) &&
      rd(w),
  );
  const scale = new Map<string, number>();
  for (const key of new Set(ws.map((w) => `${w.photo}${w.piece}`))) {
    const wr = ws.filter(
      (w) => `${w.photo}${w.piece}` === key && w.backing === 'W',
    );
    const mean =
      wr.reduce((a, w) => a + (rd(w)![0] + rd(w)![1] + rd(w)![2]) / 3, 0) /
      wr.length;
    scale.set(key, WHITE_LEVEL / mean);
  }
  return ws.map((w) => {
    const k = windowKernel(plan, w);
    const face = w.feature === 'pin';
    const slot = w.backing === 'K' ? plan.refK : plan.refW;
    const sc = scale.get(`${w.photo}${w.piece}`)!;
    return {
      id: `R${w.id}`,
      unit: w.unit,
      piece: w.piece,
      feature: (face
        ? w.id.includes('pinLow')
          ? 'pinLow'
          : 'pinMid'
        : 'pinTop') as FeatureKind,
      photo: w.photo,
      recipe: k.recipe,
      geometry: face ? k.geometry : top1d(slot, 0),
      raw: rd(w)!.map((x) => x * sc) as RGB,
      ref: null,
      orient: face ? 'wall' : 'top',
      sigma: face ? SIGMA.face : SIGMA.top,
      warnings: [],
    };
  });
}

interface WedgeTile {
  t: number | 'bare';
  over_white: Lab;
  over_black: Lab;
}

/**
 * The Dec 3 wedge as observations of one pseudo photo 'B' (piece 0): per row and thickness, the over-black and
 * over-white halves. Per photo i the linear sRGB of the halves is normalised onto the row's bare halves,
 * q_i = (S - K_i) / (W_i - K_i); the observation is the mean over the 3 photos of q, put back on the footing of the mean
 * bare halves (the same ratio form as the V tiles). sigma: the pooled between-photo sd of the Lab coordinates of the
 * reconstructed halves (replicate variance; nothing else enters it).
 */
export function wedgeObservations(root: string): {
  obs: ObservationV2[];
  sigma: number;
} {
  const files = [1, 2, 3].map(
    (i) =>
      JSON.parse(
        readFileSync(
          `${root}/project/calibration/wedge-results/p${i}_res.json`,
          'utf8',
        ),
      ) as Record<string, WedgeTile[]>,
  );
  const lin = (l: Lab): RGB => labToLin(l);
  type Rec = { k: RGB; w: RGB; s: RGB };
  const obs: ObservationV2[] = [];
  const sd2: number[] = [];
  const geomK = (d: number) => top1d(4, d);
  const geomW = (d: number) => top1d(5, d);
  for (const [name, f] of Object.entries(WEDGE_ROWS)) {
    const bare = files.map((p) => p[name].find((x) => x.t === 'bare')!);
    const Kbar = [0, 1, 2].map(
      (c) => bare.reduce((s, b) => s + lin(b.over_black)[c], 0) / 3,
    ) as RGB;
    const Wbar = [0, 1, 2].map(
      (c) => bare.reduce((s, b) => s + lin(b.over_white)[c], 0) / 3,
    ) as RGB;
    for (const t of WEDGE_THICK) {
      for (const halfK of [true, false]) {
        const recs: Rec[] = files.map((p, i) => {
          const tile = p[name].find((x) => x.t === t)!;
          return {
            k: lin(bare[i].over_black),
            w: lin(bare[i].over_white),
            s: lin(halfK ? tile.over_black : tile.over_white),
          };
        });
        const q = [0, 1, 2].map(
          (c) =>
            recs.reduce(
              (s, r) => s + (r.s[c] - r.k[c]) / (r.w[c] - r.k[c]),
              0,
            ) / 3,
        ) as RGB;
        // replicate variance of the Lab coordinates of the reconstructed half
        const labs = recs.map((r) =>
          linToLab(
            [0, 1, 2].map(
              (c) =>
                Kbar[c] +
                ((r.s[c] - r.k[c]) / (r.w[c] - r.k[c])) * (Wbar[c] - Kbar[c]),
            ) as RGB,
          ),
        );
        for (let c = 0; c < 3; c++) {
          const mu = labs.reduce((s, l) => s + l[c], 0) / 3;
          sd2.push(labs.reduce((s, l) => s + (l[c] - mu) ** 2, 0) / 2);
        }
        const raw = [0, 1, 2].map(
          (c) => Kbar[c] + q[c] * (Wbar[c] - Kbar[c]),
        ) as RGB;
        obs.push({
          id: `B:${name}:${t}:${halfK ? 'K' : 'W'}`,
          piece: 0,
          feature: halfK ? 'wedgeK' : 'wedgeW',
          photo: 'B',
          recipe: solo(f + 1),
          geometry: halfK ? geomK(t) : geomW(t),
          raw,
          ref: {
            k: { raw: Kbar, geometry: geomK(0), recipe: solo(4) },
            w: { raw: Wbar, geometry: geomW(0), recipe: solo(5) },
          },
          orient: 'top',
          sigma: 0,
          warnings: [],
        });
      }
    }
  }
  const sigma = Math.sqrt(sd2.reduce((a, b) => a + b, 0) / sd2.length);
  // single-point rows of the bare halves (mean over the 5 rows and 3 photos), scaled by WHITE_LEVEL / mean bare W
  const bares = Object.keys(WEDGE_ROWS).flatMap((n) =>
    files.map((p) => p[n].find((x) => x.t === 'bare')!),
  );
  const meanLin = (get: (b: WedgeTile) => Lab): RGB =>
    [0, 1, 2].map(
      (c) => bares.reduce((a, b) => a + labToLin(get(b))[c], 0) / bares.length,
    ) as RGB;
  const kM = meanLin((b) => b.over_black),
    wM = meanLin((b) => b.over_white);
  const sc = WHITE_LEVEL / ((wM[0] + wM[1] + wM[2]) / 3);
  for (const [half, v, slot] of [
    ['K', kM, 4],
    ['W', wM, 5],
  ] as const)
    obs.push({
      id: `B:bare:${half}`,
      piece: 0,
      feature: 'pinTop',
      photo: 'B',
      recipe: solo(slot),
      geometry: top1d(slot, 0),
      raw: v.map((x) => x * sc) as RGB,
      ref: null,
      orient: 'top',
      sigma: 0,
      warnings: [],
    });
  for (const o of obs) o.sigma = sigma;
  return { obs, sigma };
}

/** Deterministic prediction of one (recipe, geometry): the cell solver for rows it supports, adding-doubling otherwise. */
export function predictDet(
  m: ModelV2,
  recipe: RecipeRef,
  geometry: ObsGeometry,
): RGB {
  const route = routeOf(m, recipe, geometry, {}, { cell: true });
  if (route === 'ad')
    return adPredictGrad(m, recipe, geometry, { grad: false }).value;
  if (route === 'cell')
    return cellPredictGrad(m, recipe, geometry, {
      grad: false,
      cell: CELL_FAST,
    }).value;
  throw new Error(`row is not deterministic (route ${route})`);
}

/** Every row of the set must route to ad or cell. Returns the route counts. */
export function routeCounts(
  m: ModelV2,
  obs: ObservationV2[],
): Record<string, number> {
  const cnt: Record<string, number> = {};
  const seen = new Set<string>();
  const items = obs.flatMap((o) => [
    { recipe: o.recipe, geometry: o.geometry },
    ...(o.ref
      ? [
          { recipe: o.ref.k.recipe, geometry: o.ref.k.geometry },
          { recipe: o.ref.w.recipe, geometry: o.ref.w.geometry },
        ]
      : []),
  ]);
  for (const it of items) {
    const key = JSON.stringify(it);
    if (seen.has(key)) continue;
    seen.add(key);
    const r = routeOf(m, it.recipe, it.geometry, {}, { cell: true });
    cnt[r] = (cnt[r] ?? 0) + 1;
  }
  return cnt;
}

/**
 * Synthetic readings of an observation set from a truth model (deterministic route), on the made-up camera (raw K 0.02,
 * W 0.8), with Lab noise of the observation's sigma added to the sample on the model footing (seeded).
 */
export function synthesize(
  truth: ModelV2,
  obs: ObservationV2[],
  noise: boolean,
  seed: number,
  only?: 'ratio' | 'single',
): ObservationV2[] {
  let a = seed >>> 0;
  const rnd = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const gauss = () =>
    Math.sqrt(-2 * Math.log(rnd() + 1e-12)) * Math.cos(2 * Math.PI * rnd());
  const cache = new Map<string, RGB>();
  const pred = (recipe: RecipeRef, geometry: ObsGeometry) => {
    const key = JSON.stringify([recipe, geometry]);
    let v = cache.get(key);
    if (!v) cache.set(key, (v = predictDet(truth, recipe, geometry)));
    return v;
  };
  return obs.map((o) => {
    const nz = noise && (!only || (only === 'single') === !o.ref);
    if (!o.ref) {
      let v = pred(o.recipe, o.geometry);
      if (nz)
        v = labToLin(linToLab(v).map((x) => x + gauss() * o.sigma) as Lab);
      return { ...o, raw: v };
    }
    const K = pred(o.ref!.k.recipe, o.ref!.k.geometry);
    const W = pred(o.ref!.w.recipe, o.ref!.w.geometry);
    const S = pred(o.recipe, o.geometry);
    let v: RGB = S;
    if (nz) {
      const lab = linToLab(S);
      v = labToLin(lab.map((x) => x + gauss() * o.sigma) as Lab);
    }
    const q = [0, 1, 2].map((c) => (v[c] - K[c]) / (W[c] - K[c]));
    const raw = q.map(
      (x, c) => SYNTH_RK[c] + x * (SYNTH_RW[c] - SYNTH_RK[c]),
    ) as RGB;
    return {
      ...o,
      raw,
      ref: {
        k: { ...o.ref!.k, raw: SYNTH_RK },
        w: { ...o.ref!.w, raw: SYNTH_RW },
      },
    };
  });
}

export { deltaE00 };
