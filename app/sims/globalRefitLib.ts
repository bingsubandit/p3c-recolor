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

// ---- joint photometric likelihood (fitv2/joint.ts): windows of V1, V2 and the wedge, and their synthesis ----
import type { JointWindow } from '../src/lib/calibration/v3/types';
import { WHITE_LEVEL as WL } from '../src/lib/filaments';

/** Truth of the synthetic checks: shipped optics, C M Y W mut x1.25, K mut x1.6, K alb x0.6, d 0.008. */
export function synthTruthModel(base: ModelV2): ModelV2 {
  const fil = base.filaments.map((f, i) => ({
    ...f,
    mut: f.mut.map((x) => x * (i === 3 ? 1.6 : 1.25)) as RGB,
    alb: (i === 3 ? f.alb.map((x) => x * 0.6) : [...f.alb]) as RGB,
  }));
  return { ...base, filaments: fil, deposit: 0.008 };
}

const STAT_REL = Number(process.env.STAT_REL ?? 0.01);
/** Joint windows of the V photos present and of the three wedge photos. Readings are raw linear means. */
export function jointWindows(
  root: string,
  s: VSets,
  withWedge: boolean,
): JointWindow[] {
  const out: JointWindow[] = [];
  const plan = s.plan;
  const present = (w: VWindow) =>
    !(w.piece === 1 && w.photo === 'F') &&
    (w.piece === 0 ? s.v1[w.id] : s.v2[w.id]);
  const ws = blackVWindows(plan).filter(
    (w) => present(w) && ['skin', 'tile', 'pin', 'bare'].includes(w.feature),
  );
  const xOf = (w: VWindow) => w.corners3dMm.reduce((a, c) => a + c[0], 0) / 4;
  const zOf = (w: VWindow) => w.corners3dMm.reduce((a, c) => a + c[2], 0) / 4;
  for (const key of new Set(ws.map((w) => `${w.photo}${w.piece}`))) {
    const g = ws.filter((w) => `${w.photo}${w.piece}` === key);
    const xs = g.map(xOf);
    const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
    const half = Math.max(1e-6, (Math.max(...xs) - Math.min(...xs)) / 2);
    for (const w of g) {
      const k = windowKernel(plan, w);
      const flat = w.feature === 'tile' || w.feature === 'bare';
      const slot = w.backing === 'K' ? plan.refK : plan.refW;
      const ref = w.feature === 'pin' || w.feature === 'bare';
      out.push({
        id: w.id,
        photoKey: `${key}.0`,
        photo: w.photo,
        piece: w.piece,
        frame: 0,
        feature: (w.feature === 'skin'
          ? w.backing === 'K'
            ? 'skinK'
            : 'skinW'
          : w.feature === 'pin'
            ? w.id.includes('pinLow')
              ? 'pinLow'
              : 'pinMid'
            : w.feature === 'bare'
              ? 'pinTop'
              : 'top') as FeatureKind,
        role: ref ? (w.backing === 'K' ? 'K' : 'W') : 'sample',
        recipe: k.recipe,
        geometry: flat ? top1d(slot, w.depthMm ?? 0) : k.geometry,
        orient: flat ? 'top' : 'wall',
        cls: ref
          ? w.backing === 'K'
            ? 'pinK'
            : 'pinW'
          : w.feature === 'skin'
            ? 'wall'
            : 'wedge',
        group: 0,
        u: (xOf(w) - mid) / half,
        z: zOf(w),
        raw: (w.piece === 0 ? s.v1[w.id] : s.v2[w.id]) as RGB,
        statRel: STAT_REL,
        n: 100,
        clipFrac: 0,
        crushFrac: 0,
      });
    }
  }
  if (withWedge) {
    const files = [1, 2, 3].map(
      (i) =>
        JSON.parse(
          readFileSync(
            `${root}/project/calibration/wedge-results/p${i}_res.json`,
            'utf8',
          ),
        ) as Record<string, WedgeTile[]>,
    );
    files.forEach((p, pi) => {
      Object.entries(WEDGE_ROWS).forEach(([name, f], ri) => {
        const u = (ri - 2) / 2;
        const mk = (
          id: string,
          half: 'K' | 'W',
          t: number,
          lab: Lab,
          role: 'sample' | 'K' | 'W',
        ): JointWindow => ({
          id: `B:${name}:${id}`,
          photoKey: `B${pi}.0`,
          photo: 'B',
          piece: pi,
          frame: 0,
          feature: (role === 'sample'
            ? half === 'K'
              ? 'wedgeK'
              : 'wedgeW'
            : 'pinTop') as FeatureKind,
          role,
          recipe: solo(role === 'sample' ? f + 1 : half === 'K' ? 4 : 5),
          geometry: top1d(half === 'K' ? 4 : 5, t),
          orient: 'top',
          cls: role === 'sample' ? 'wedge' : role === 'K' ? 'pinK' : 'pinW',
          group: 0,
          u,
          z: 0,
          raw: labToLin(lab),
          statRel: STAT_REL,
          n: 100,
          clipFrac: 0,
          crushFrac: 0,
        });
        const bare = p[name].find((x) => x.t === 'bare')!;
        out.push(
          mk('bareK', 'K', 0, bare.over_black, 'K'),
          mk('bareW', 'W', 0, bare.over_white, 'W'),
        );
        for (const t of WEDGE_THICK) {
          const tile = p[name].find((x) => x.t === t)!;
          out.push(
            mk(`${t}:K`, 'K', t, tile.over_black, 'sample'),
            mk(`${t}:W`, 'W', t, tile.over_white, 'sample'),
          );
        }
      });
    });
  }
  return out;
}

/**
 * Synthetic raw readings in the photometric nuisance model (fitv2/photometric.ts): y_c = g_pc (F(u) R_c + e) with one
 * grey light field F = 1 + 0.15 u, a photo gain g_pc (white balance 1.06 / 1 / 0.93 times 0.25 + 0.05 (photo % 4)) and a
 * grey flare e = 0.008 (reflectance units), plus noise sd 0.02 max(y, 0.1 scale), scale = W median / WHITE_LEVEL.
 */
export function jointSynth(
  truth: ModelV2,
  wins: JointWindow[],
  noise: boolean,
  seed: number,
): JointWindow[] {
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
  const gains = new Map<string, number>();
  const ph = [...new Set(wins.map((w) => w.photoKey))];
  ph.forEach((k, i) => gains.set(k, 0.25 + 0.05 * (i % 4)));
  const balance = [1.06, 1, 0.93];
  const scale = (k: number) => k / WL;
  return wins.map((w) => {
    const R = predictDet(truth, w.recipe, w.geometry);
    const g = gains.get(w.photoKey)!;
    const raw = R.map((r, c) => {
      const y0 = g * balance[c] * ((1 + 0.15 * w.u) * r + 0.008);
      if (!noise) return y0;
      return y0 + gauss() * 0.02 * Math.max(y0, 0.1 * scale(g * 0.9));
    }) as RGB;
    return { ...w, raw };
  });
}

// ---- print-1 walls (project/prototypes/samples.json, the 32 walls of the shipped v1 fit) and IMG_2768 (C+K, M+K) ----
import { srgbToLinear } from '../src/lib/color';

interface P1Item {
  name: string;
  comps: number[];
  ratios: number[];
  core: number; // -1 none
  depth: number;
  key: string;
}
const C = 0,
  M = 1,
  Y = 2,
  K = 3,
  W = 4;
export function p1Items(): {
  items: P1Item[];
  whites: { key: string; row: number }[];
} {
  const items: P1Item[] = [];
  const add = (
    name: string,
    comps: number[],
    ratios: number[],
    core: number,
    depth: number,
    key: string,
  ) => items.push({ name, comps, ratios, core, depth, key });
  [2, 5, 10, 20, 33, 50].forEach((p, i) =>
    add(`Y+K ${p}%K`, [Y, K], [1 - p / 100, p / 100], -1, 1.2, `r2_${i + 1}`),
  );
  [5, 10, 20, 33, 50].forEach((p, i) =>
    add(`K+W ${p}%K`, [K, W], [p / 100, 1 - p / 100], -1, 1.2, `r2_${i + 7}`),
  );
  add('C+M+Y equal', [C, M, Y], [1 / 3, 1 / 3, 1 / 3], -1, 1.2, 'r2_12');
  let k = 1;
  for (const [a, b, n] of [
    [C, Y, 'C+Y'],
    [C, M, 'C+M'],
    [M, Y, 'M+Y'],
  ] as const)
    for (const p of [25, 50, 75]) {
      add(
        `${n} ${p}/${100 - p}`,
        [a, b],
        [p / 100, 1 - p / 100],
        -1,
        1.2,
        `r3_${k}`,
      );
      k++;
    }
  for (const [a, n] of [
    [C, 'C'],
    [M, 'M'],
    [Y, 'Y'],
  ] as const) {
    add(`${n}+W 50/50`, [a, W], [0.5, 0.5], -1, 1.2, `r3_${k}`);
    k++;
  }
  [
    [C, W, 0.42, 'C over white core'],
    [C, K, 0.42, 'C over black core'],
    [M, W, 0.42, 'M over white core'],
    [M, K, 0.42, 'M over black core'],
    [Y, W, 0.42, 'Y over white core'],
    [Y, K, 0.42, 'Y over black core'],
    [W, K, 0.42, 'W over black core'],
    [Y, K, 0.84, 'Y 2 walls over black core'],
  ].forEach(([f, c, d, n], i) =>
    add(
      n as string,
      [f as number],
      [1],
      c as number,
      d as number,
      `r1_${i + 6}`,
    ),
  );
  return {
    items,
    whites: [
      { key: 'r1_5', row: 1 },
      { key: 'r2_13', row: 2 },
      { key: 'r3_13', row: 3 },
    ],
  };
}
const WALL_D = 1.2;
const wallGeom = (
  recipe: RecipeRef,
  depth: number,
  core: number,
): ObsGeometry => ({
  mode: 'face',
  theta: 90,
  psi: 0,
  depth,
  layer: PLATE_LAYER,
  backing:
    core < 0
      ? {
          kind: 'cavity',
          gap: VGEOM.UD - 2 * depth,
          farWall: { recipe, depth },
          then: { kind: 'escape' },
        }
      : {
          kind: 'solid',
          material: core,
          thickness: VGEOM.UD - depth,
          then: { kind: 'escape' },
        },
});
/** 32 print-1 walls + the 3 row white nubs (one photo per row: IMG_2751 rows normalise by their white nub) and the IMG_2768 swatches. */
export function print1Windows(root: string, with2768: boolean): JointWindow[] {
  const S = JSON.parse(
    readFileSync(`${root}/project/prototypes/samples.json`, 'utf8'),
  ) as Record<string, { median: number[] }>;
  const lin = (key: string): RGB =>
    S[key].median.map((c) => srgbToLinear(c / 255)) as RGB;
  const { items, whites } = p1Items();
  const out: JointWindow[] = [];
  const rowOf = (key: string) => Number(key[1]);
  const mk = (
    id: string,
    row: number,
    col: number,
    role: 'sample' | 'W',
    recipe: RecipeRef,
    geometry: ObsGeometry,
    raw: RGB,
    cls: JointWindow['cls'],
  ): JointWindow => ({
    id,
    photoKey: `F${row + 1}.0`,
    photo: 'F',
    piece: row + 1,
    frame: 0,
    feature: (role === 'W' ? 'pinMid' : 'wall') as FeatureKind,
    role,
    recipe,
    geometry,
    orient: 'wall',
    cls,
    group: 0,
    u: (col - 7) / 6,
    z: 5,
    raw,
    statRel: STAT_REL,
    n: 100,
    clipFrac: 0,
    crushFrac: 0,
  });
  for (const it of items) {
    const recipe: RecipeRef = { comps: it.comps, ratios: it.ratios };
    const col = Number(it.key.split('_')[1]);
    out.push(
      mk(
        `P1:${it.name}`,
        rowOf(it.key),
        col,
        'sample',
        recipe,
        wallGeom(recipe, it.depth, it.core),
        lin(it.key),
        'wall',
      ),
    );
  }
  for (const w of whites) {
    const recipe = solo(W + 1);
    out.push(
      mk(
        `P1:white row${w.row}`,
        w.row,
        Number(w.key.split('_')[1]),
        'W',
        recipe,
        wallGeom(recipe, WALL_D, -1),
        lin(w.key),
        'pinW',
      ),
    );
  }
  if (with2768) {
    // IMG_2768 (data/measurements/README.md, corrected unfiltered re-export): Lab as stored; no white wall was read in the
    // photo, so a nominal W wall at WHITE_LEVEL fixes its field scale (assumption); its own photo nuisance terms
    const lab: Record<string, Lab> = {
      'C+K 20%K': [18.6, -1.3, -2.7],
      'C+K 50%K': [13.3, -1.0, -0.5],
      'M+K 20%K': [19.6, 3.1, -1.1],
      'M+K 50%K': [8.8, -0.3, 1.1],
    };
    const base = {
      photoKey: 'F5.0',
      photo: 'F' as const,
      piece: 5,
      frame: 0,
      orient: 'wall' as const,
      group: 0,
      z: 5,
      statRel: STAT_REL,
      n: 100,
      clipFrac: 0,
      crushFrac: 0,
    };
    Object.entries(lab).forEach(([name, l], i) => {
      const a = name.startsWith('C') ? C : M;
      const p = name.includes('20') ? 0.2 : 0.5;
      const recipe: RecipeRef = { comps: [a, K], ratios: [1 - p, p] };
      out.push({
        ...base,
        id: `P2768:${name}`,
        feature: 'wall' as FeatureKind,
        role: 'sample',
        recipe,
        geometry: wallGeom(recipe, WALL_D, -1),
        cls: 'wall',
        u: (i - 1.5) / 2,
        raw: labToLin(l),
      });
    });
    const wr = solo(W + 1);
    out.push({
      ...base,
      id: 'P2768:nominal white',
      feature: 'pinMid' as FeatureKind,
      role: 'W',
      recipe: wr,
      geometry: wallGeom(wr, WALL_D, -1),
      cls: 'pinW',
      u: 0,
      raw: [WL, WL, WL],
    });
  }
  return out;
}
