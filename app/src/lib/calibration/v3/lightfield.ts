// Illumination field of one v3 photo of a row piece and the per-window error budget (robust-photo pipeline,
// steps (a) to (d) of project/research/robust-photo-pipeline.md): the light on the white pins is fitted as a
// smooth field (field.ts), the black pins give a robust K level relative to it (no global black offset), the
// white pins are corrected for light bleeding into their darker neighbours, and every window gets its own
// components of uncertainty (statistical, field, black, bleed, glare). Nothing here fails a photo: a doubtful
// window gets a larger sigma (uncertainty.ts turns the components into dE00 and decides what is kept).
import { PIX_CORR } from '../guards';
import { cameraCentre } from './camera';
import {
  chooseField,
  fitOrder,
  looResiduals,
  nParams,
  shapeAt,
  type FieldChoice,
  type FieldObs,
  type FieldOrder,
} from './field';
import { BASE_CELLS, PIN_OF } from './layout';
import { adjacentPins, piecePins, pinPlace } from './pins';
import type {
  CameraModel,
  FeatureBox,
  FeatureKind,
  MeasuredV3,
  PlateV3Plan,
  RawReading,
  V3,
} from './types';
import type { RGB } from '../../color';

export interface BleedPrior {
  mean: number;
  sd: number;
}

/**
 * Bleed of a white pin into darker neighbours, as a fraction of the pin's luminance per unit of (1 - neighbour
 * luminance fraction), for the central 50% of a 6 mm pin. From project/research/lateral-leakage.md: the 3D Monte
 * Carlo gives 3.8 to 4.4 dE00 for 5 mm pins beside strongly coloured and black mixes, which is a few percent of the
 * luminance in the central window. Pooled per print geometry (poolBleed) once there are several photos.
 */
export const BLEED_PRIOR: BleedPrior = { mean: 0.05, sd: 0.04 };

/** Unit feature served by each pin feature (the inverse of layout.PIN_OF; the white half for the low band). */
const UNIT_OF_PIN: Partial<Record<FeatureKind, FeatureKind>> = {
  pinTop: 'top',
  pinRoofT: 'roofT',
  pinMid: 'wall',
  pinLow: 'skinW',
  pinRoofF: 'roofF',
};

/** Pin features and their group (the scale shared by windows of the group). */
const GROUPS: Record<'T' | 'F', Partial<Record<FeatureKind, number>>> = {
  T: { pinTop: 0, pinRoofT: 1 },
  F: { pinLow: 0, pinMid: 0, pinRoofF: 1 },
};

/** Unit features of each photo. */
export const UNIT_FEATURES: Record<'T' | 'F', FeatureKind[]> = {
  T: ['top', 'roofT'],
  F: ['wall', 'skinK', 'skinW', 'roofF'],
};

/** Tuning of the glare components. */
export const GLARE = {
  /** Fraction of the p90-p30 excess (in white units) that reaches the reading, per window statistic. */
  kappaMedian: 0.4,
  kappaP30: 0.25,
  /** Gain of stripes and chromaticity shift on the glare component. */
  stripeGain: 1.5,
  chromaGain: 1.0,
  /** A K pin is glare-free below this p90-p30 excess (white units) and this stripe score. */
  kExcess: 0.012,
  kStripe: 0.3,
  /** Geometric prior: window near the mirror direction of the estimated light. */
  mirrorDeg: 20,
  mirrorGain: 3,
  mirrorFloor: 0.006,
  /** Share of the photo's median glare excess that every window carries at least. */
  photoFloor: 1,
} as const;

/** Statistical sigma floors. */
const STAT_FLOOR_REL = 0.003;
const STAT_FLOOR_ABS = 0.0008;

export interface WindowEstimate {
  id: string;
  feature: FeatureKind;
  unit?: number;
  piece?: number;
  /** Pin feature of the same height and orientation (the reference family). */
  family: FeatureKind;
  /** Value as a fraction of the local white of the family (per channel). */
  v: RGB;
  /** Black level of the family as a fraction of its white (per channel), at the window. */
  rho: RGB;
  /** White level of the family per channel at the reference position (absolute units of the frame). */
  scale: RGB;
  /** Component that changes from frame to frame: statistical (relative to v). */
  ind: { stat: number };
  /**
   * Components shared by the frames of one photo (one lamp, the phone moved a few cm): field and bleed (relative
   * to v), glare (additive, white units), black (additive on rho), frame disagreement (relative, set by the merge).
   */
  sh: {
    field: number;
    bleed: number;
    glare: number;
    K: number;
    frames: number;
  };
  /** Geometric mirror factor in [0, 1] (1 = at the mirror direction). */
  mirror: number;
  /** G6 (guards.ts frameAgreement): frame-to-frame scatter of this window as a chi-square over the frames' errors, and the flag chi2 > chi2_0.99(dof). Set by the merge; reported, no frame is dropped. */
  frameChi2?: { chi2: number; dof: number; flag: boolean };
  n: number;
  clipFrac: number;
  crushFrac: number;
}

export interface FrameField {
  photo: 'T' | 'F';
  order: FieldOrder;
  /** Leave-one-pin-out RMS of the white-pin fit, relative (sigma_field). */
  sigmaField: number;
  tried: FieldChoice['tried'];
  nWhitePins: number;
  /** Per family: white level per channel at the reference position (z = 0, u = 0) and the K level per channel. */
  white: Partial<Record<FeatureKind, RGB>>;
  black: Partial<Record<FeatureKind, RGB>>;
  /** Per family: sigma of the K level (additive, white units). */
  sigmaK: Partial<Record<FeatureKind, number>>;
  /** Mean neighbour darkness (1 - rho_nbr) of the white pins and the sigma of the bleed correction (relative). */
  bleed: { beta: number; meanDark: number; sigma: number };
  /** Level error common to all windows: relative error of the mean white level, and of the K level. */
  common: { white: number; black: number };
  /** Estimated light direction (plate coordinates, unit) and its fit quality, for the geometric prior. */
  light?: V3;
  /** Windows read for the K level that were excluded as glared. */
  kExcluded: number[];
  /**
   * Reference residuals the pipeline can see, as a chi-square over their expected statistical noise: the white
   * pins against the field (leave-one-pin-out) and the black pins against their level. chi2 / dof above 1 means
   * the references disagree more than the model says (Birge ratio, robust.ts).
   */
  consistency: { chi2: number; dof: number; k: number[]; w: number[] };
  /** Samples for pooling the bleed coefficient over photos: centred neighbour darkness and minus the centred residual. */
  bleedSamples: { dark: number; resid: number; sigma: number }[];
}

export interface FrameAnalysis {
  photo: 'T' | 'F';
  piece: number;
  field: FrameField;
  windows: WindowEstimate[];
  /** Per-pin outliers of the white fit (Huber weight < 0.5). */
  whiteOutliers: number[];
}

const mean3 = (v: RGB | number[]): number => (v[0] + v[1] + v[2]) / 3;
const centreOf = (f: FeatureBox): V3 => [
  f.corners3d.reduce((s, p) => s + p[0], 0) / 4,
  f.corners3d.reduce((s, p) => s + p[1], 0) / 4,
  f.corners3d.reduce((s, p) => s + p[2], 0) / 4,
];

/** Weighted Huber location of values (relative scale floor given). */
export function huberLocation(
  vals: number[],
  weights: number[],
  scaleFloor: number,
): { loc: number; scale: number } {
  if (!vals.length) return { loc: NaN, scale: NaN };
  const wsum = (w: number[]) => w.reduce((s, v) => s + v, 0);
  let loc = vals[0];
  {
    // weighted median start
    const idx = vals.map((_, i) => i).sort((a, b) => vals[a] - vals[b]);
    let acc = 0;
    const half = wsum(weights) / 2;
    for (const i of idx) {
      acc += weights[i];
      if (acc >= half) {
        loc = vals[i];
        break;
      }
    }
  }
  const absdev = vals.map((v) => Math.abs(v - loc)).sort((a, b) => a - b);
  const mad = (absdev[absdev.length >> 1] ?? 0) / 0.6745;
  const scale = Math.max(scaleFloor, mad);
  for (let it = 0; it < 20; it++) {
    let num = 0,
      den = 0;
    vals.forEach((v, i) => {
      const r = Math.abs(v - loc);
      const h = r <= 1.345 * scale ? 1 : (1.345 * scale) / r;
      num += weights[i] * h * v;
      den += weights[i] * h;
    });
    const nl = num / den;
    if (Math.abs(nl - loc) < 1e-9) break;
    loc = nl;
  }
  return { loc, scale };
}

/** Pin number to the units it stands beside. */
function pinNeighbours(
  plan: PlateV3Plan,
  piece: number,
): Map<number, number[]> {
  const m = new Map<number, number[]>();
  for (const i of plan.pieces[piece].units) {
    const { left, right } = adjacentPins(plan, i);
    for (const k of [left, right]) m.set(k, [...(m.get(k) ?? []), i]);
  }
  return m;
}

/** Estimate the light direction in plate coordinates from the white-pin scales of the roof and the other face. */
export function estimateLight(
  photo: 'T' | 'F',
  roofOverFace: number,
  slope: number,
): V3 | undefined {
  if (!(roofOverFace > 0)) return undefined;
  const amb = 0.3;
  const lx = Math.max(-0.7, Math.min(0.7, 2.5 * slope));
  let best: { lz: number; err: number; ly: number } | undefined;
  for (let lz = 0.05; lz <= 1; lz += 0.01) {
    const rest = 1 - lx * lx - lz * lz;
    if (rest < 0) break;
    const ly = -Math.sqrt(rest);
    const roof = Math.max(0, (lz - ly) / Math.SQRT2);
    const face = photo === 'T' ? lz : Math.max(0, -ly);
    const r = (amb + roof) / (amb + face);
    const err = Math.abs(Math.log(r / roofOverFace));
    if (!best || err < best.err) best = { lz, err, ly };
  }
  if (!best || best.err > 0.25) return undefined;
  return [lx, best.ly, best.lz];
}

const NORMAL: Partial<Record<FeatureKind, V3>> = {
  top: [0, 0, 1],
  roofT: [0, -Math.SQRT1_2, Math.SQRT1_2],
  roofF: [0, -Math.SQRT1_2, Math.SQRT1_2],
  wall: [0, -1, 0],
  skinK: [0, -1, 0],
  skinW: [0, -1, 0],
};

/** Mirror factor of a window: 1 at the mirror direction of the light seen from the camera, falling off with angle. */
export function mirrorFactor(
  feature: FeatureKind,
  at: V3,
  cam: V3,
  light: V3 | undefined,
): number {
  const n = NORMAL[feature];
  if (!n || !light) return 0;
  const nl = n[0] * light[0] + n[1] * light[1] + n[2] * light[2];
  if (nl <= 0) return 0;
  const m: V3 = [
    2 * nl * n[0] - light[0],
    2 * nl * n[1] - light[1],
    2 * nl * n[2] - light[2],
  ];
  const v: V3 = [cam[0] - at[0], cam[1] - at[1], cam[2] - at[2]];
  const vl = Math.hypot(...v);
  const cos = (m[0] * v[0] + m[1] * v[1] + m[2] * v[2]) / vl;
  const ang = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
  return Math.exp(-((ang / GLARE.mirrorDeg) ** 2));
}

export interface AnalyseOptions {
  bleed?: BleedPrior;
  /** Prior sigma of the field when it is fitted on only 3 white pins. */
  fieldPrior?: number;
}

/**
 * Analyse one measured photo of a row piece: the field, the K level, the bleed and the components of every unit
 * window. Undefined when there are too few usable white pins for a field (the caller keeps the plain readings).
 */
export function analyseFrame(
  plan: PlateV3Plan,
  m: MeasuredV3,
  photo: 'T' | 'F',
  opts: AnalyseOptions = {},
): FrameAnalysis | undefined {
  const pc = plan.pieces[m.piece];
  if (pc.kind !== 'row') return undefined;
  const bleedPrior = opts.bleed ?? BLEED_PRIOR;
  const byId = new Map(m.readings.map((r) => [r.id, r]));
  const fById = new Map(
    m.features.map((f) => [(f as FeatureBox & { id: string }).id, f]),
  );
  const groups = GROUPS[photo];
  const pins = piecePins(plan, m.piece);
  const places = pins.map((k) => pinPlace(plan, k));
  const xFirst = places[0].x0 + places[0].w / 2;
  const xLast = places[places.length - 1].x0 + places[places.length - 1].w / 2;
  const xMid = (xFirst + xLast) / 2,
    half = Math.max(1e-6, (xLast - xFirst) / 2);
  const uOf = (x: number) => (x - xMid) / half;
  const nbrs = pinNeighbours(plan, m.piece);
  const featureList = Object.keys(groups) as FeatureKind[];

  interface WPin {
    id: string;
    k: number;
    feature: FeatureKind;
    group: number;
    u: number;
    z: number;
    wall: boolean;
    lin: RGB;
    reading: RawReading;
  }
  const wpins: WPin[] = [];
  const kpins: WPin[] = [];
  for (const [j, k] of pins.entries()) {
    const colour = places[j].colour;
    for (const feature of featureList) {
      const id = `${photo}:${feature}:${k}`;
      const r = byId.get(id),
        f = fById.get(id);
      if (!r || !f || !r.n) continue;
      const c = centreOf(f);
      const base = {
        id,
        k,
        feature,
        group: groups[feature]!,
        u: uOf(c[0]),
        z: c[2],
        wall: feature === 'pinLow' || feature === 'pinMid',
        reading: r,
      };
      if (colour === 'W') {
        const cr = r.central && r.central.n >= 8 ? r.central : r;
        if (cr.clipFrac > 0.05 || !(mean3(cr.lin) > 0)) continue;
        wpins.push({ ...base, lin: cr.lin });
      } else kpins.push({ ...base, lin: r.lin });
    }
  }
  if (new Set(wpins.map((w) => w.k)).size < 2) return undefined;

  // ---- white field with the bleed correction (2 iterations) -----------------------------------------------
  const beta = bleedPrior.mean;
  let choice: FieldChoice | undefined;
  let rhoNbr = new Map<string, RGB>();
  let scaleC = new Map<number, RGB>();
  const shapeOf = (u: number, z: number, wall: boolean): number =>
    choice ? shapeAt(choice.fit, u, z, wall) : 0;
  const darkOf = (id: string): RGB => {
    const r = rhoNbr.get(id);
    return r ? [1 - r[0], 1 - r[1], 1 - r[2]] : [0, 0, 0];
  };
  const corrected = (w: WPin, b: number): RGB => {
    const d = darkOf(w.id);
    return [0, 1, 2].map((c) => w.lin[c] / Math.max(0.2, 1 - b * d[c])) as RGB;
  };
  for (let it = 0; it < 3; it++) {
    const b = it === 0 ? 0 : beta;
    const obs: FieldObs[] = wpins.map((w) => ({
      y: Math.log(mean3(corrected(w, b))),
      u: w.u,
      z: w.z,
      group: w.group,
      pin: w.k,
      wall: w.wall,
    }));
    // an F field needs both groups represented: a missing roof group falls back to the wall group only
    const used = new Set(obs.map((o) => o.group));
    const g = used.size === 2 ? 2 : 1;
    const o2 = g === 2 ? obs : obs.map((o) => ({ ...o, group: 0 }));
    const c = chooseField(o2, photo, g, opts.fieldPrior ?? 0.02);
    if (!c) return undefined;
    choice = c;
    // per-group, per-channel white level at the reference position
    scaleC = new Map();
    for (let gi = 0; gi < g; gi++) {
      const idx = wpins.map((_, i) => i).filter((i) => o2[i].group === gi);
      const s: RGB = [0, 0, 0];
      for (let ch = 0; ch < 3; ch++) {
        const vals = idx.map((i) => {
          const cc = corrected(wpins[i], b)[ch];
          return cc / Math.exp(shapeOf(o2[i].u, o2[i].z, o2[i].wall));
        });
        s[ch] = huberLocation(
          vals,
          idx.map((i) => c.fit.weights[i]),
          0.002 * mean3(vals),
        ).loc;
      }
      scaleC.set(gi, s);
    }
    if (g === 1) scaleC.set(1, scaleC.get(0)!);
    if (it === 2) break;
    // neighbour darkness: unit window / local white at the unit window
    rhoNbr = new Map();
    for (const w of wpins) {
      const uf = UNIT_OF_PIN[w.feature]!;
      const lins: RGB[] = [];
      for (const i of nbrs.get(w.k) ?? []) {
        const r = byId.get(`${photo}:${uf}:${i}`),
          f = fById.get(`${photo}:${uf}:${i}`);
        if (!r || !f || !r.n || r.clipFrac > 0.3) continue;
        const cc = centreOf(f);
        const sc = scaleC.get(groups[w.feature]!)!;
        const sh = Math.exp(shapeOf(uOf(cc[0]), cc[2], w.wall));
        lins.push([0, 1, 2].map((ch) => r.lin[ch] / (sc[ch] * sh)) as RGB);
      }
      if (lins.length)
        rhoNbr.set(
          w.id,
          [0, 1, 2].map((ch) =>
            Math.max(
              0,
              Math.min(1, lins.reduce((s, l) => s + l[ch], 0) / lins.length),
            ),
          ) as RGB,
        );
    }
  }
  const fit = choice!;
  const groupOf = (f: FeatureKind) => groups[f]!;
  const gCount = new Set(wpins.map((w) => w.group)).size;
  const scaleOfGroup = (g: number): RGB => scaleC.get(gCount === 1 ? 0 : g)!;
  const fieldAt = (family: FeatureKind, x: number, z: number): number =>
    Math.exp(shapeOf(uOf(x), z, family === 'pinLow' || family === 'pinMid'));
  const whiteOf = (family: FeatureKind): RGB => scaleOfGroup(groupOf(family));
  const meanDark = wpins.length
    ? wpins.reduce((s, w) => s + mean3(darkOf(w.id)), 0) / wpins.length
    : 0;

  // ---- black level per family: robust, glare-free pins plus (T) the base cells ---------------------------------
  const white: FrameField['white'] = {};
  const black: FrameField['black'] = {};
  const sigmaK: FrameField['sigmaK'] = {};
  const kExcluded: number[] = [];
  let kChi2 = 0,
    kDof = 0;
  for (const family of featureList) white[family] = whiteOf(family);
  for (const family of featureList) {
    const W = whiteOf(family);
    const cands = kpins.filter((p) => p.feature === family);
    const rel = (lin: RGB, x: number, z: number): RGB => {
      const sh = fieldAt(family, x, z);
      return [0, 1, 2].map((c) => lin[c] / (W[c] * sh)) as RGB;
    };
    const samples = cands.map((p) => {
      const f = fById.get(p.id)!;
      const cc = centreOf(f);
      const sh = fieldAt(family, cc[0], cc[2]);
      const g = p.reading.glare;
      const exW = g ? g.excess / (mean3(W) * sh) : 0;
      const bad = !!g && (exW > GLARE.kExcess || g.stripe > GLARE.kStripe);
      return { p, r: rel(p.lin, cc[0], cc[2]), bad, w: 1 };
    });
    // the black base (T, top family): lower and in other light, so it counts less
    if (photo === 'T' && family === 'pinTop')
      for (let c = 0; c < BASE_CELLS; c++) {
        const id = `T:base:${m.piece * BASE_CELLS + c}`;
        const r = byId.get(id),
          f = fById.get(id);
        if (!r || !f || !r.n || r.clipFrac > 0.05) continue;
        const cc = centreOf(f);
        const g = r.glare;
        const exW = g ? g.excess / (mean3(W) * fieldAt(family, cc[0], 0)) : 0;
        samples.push({
          p: { id } as unknown as WPin,
          r: rel(r.lin, cc[0], 0),
          bad: !!g && (exW > GLARE.kExcess || g.stripe > GLARE.kStripe),
          w: 0.4,
        });
      }
    const clean = samples.filter((s) => !s.bad);
    const use = clean.length >= 2 ? clean : samples;
    if (clean.length < samples.length)
      for (const s of samples)
        if (s.bad && s.p.k !== undefined) kExcluded.push(s.p.k);
    if (!use.length) continue;
    const rho: RGB = [0, 0, 0];
    let scale = 0;
    for (let c = 0; c < 3; c++) {
      const h = huberLocation(
        use.map((s) => s.r[c]),
        use.map((s) => s.w),
        0.0008,
      );
      rho[c] = Math.max(0, h.loc);
      scale = Math.max(scale, h.scale);
    }
    black[family] = rho;
    {
      // black pins against their level, over the expected statistical noise of each pin
      const pinsUsed = use.filter((u) => u.p.reading);
      if (pinsUsed.length >= 2) {
        for (const u of pinsUsed) {
          const r = u.p.reading;
          const sg = Math.max(
            0.0008,
            (2.2 * r.spread * mean3(u.r)) / Math.sqrt(Math.max(1, r.n / 6)),
          );
          kChi2 += ((mean3(u.r) - mean3(rho)) / sg) ** 2;
        }
        kDof += pinsUsed.length - 1;
      }
    }
    const nEff = use.reduce((s, u) => s + u.w, 0);
    // all pins glared: the K level is only an upper bound; its sigma is the level itself
    const allBad = clean.length < 2;
    sigmaK[family] = Math.max(
      0.0015,
      (1.25 * scale) / Math.sqrt(Math.max(1, nEff)),
      allBad ? 0.5 * mean3(rho) : 0,
    );
  }

  // ---- common errors, light estimate ---------------------------------------------------------------------
  const sigmaW = fit.sigmaRef;
  const nWp = fit.nPins;
  const bleedSigma = bleedPrior.sd * meanDark;
  const consistency = (() => {
    let chi2 = kChi2,
      dof = kDof;
    let wChi = 0,
      wDof = 0;
    const g = new Set(wpins.map((w) => w.group)).size === 2 ? 2 : 1;
    const obsW: FieldObs[] = wpins.map((w) => ({
      y: Math.log(mean3(corrected(w, beta))),
      u: w.u,
      z: w.z,
      group: g === 2 ? w.group : 0,
      pin: w.k,
      wall: w.wall,
    }));
    const res = nWp >= 4 ? looResiduals(obsW, fit.fit.order, g) : undefined;
    if (res) {
      const lev = Math.min(2, nParams(fit.fit.order, g) / Math.max(1, nWp));
      res.forEach((r, i) => {
        const rd = wpins[i].reading;
        const nz = Math.max(
          0.004,
          (2.2 * rd.spread) /
            Math.sqrt(Math.max(1, (rd.central?.n ?? rd.n) / 6)),
        );
        chi2 += r ** 2 / (nz ** 2 * (1 + lev));
        wChi += r ** 2 / (nz ** 2 * (1 + lev));
      });
      dof += res.length;
      wDof = res.length;
    }
    return { chi2, dof, k: [kChi2, kDof], w: [wChi, wDof] };
  })();
  const common = {
    white: Math.sqrt(
      fit.fit.resScale ** 2 / Math.max(1, nWp) + bleedSigma ** 2,
    ),
    black:
      Object.values(sigmaK).reduce((s, v) => s + v, 0) /
      Math.max(1, Object.values(sigmaK).length),
  };
  let light: V3 | undefined;
  {
    const fam: [FeatureKind, FeatureKind] =
      photo === 'T' ? ['pinRoofT', 'pinTop'] : ['pinRoofF', 'pinMid'];
    const a = white[fam[0]],
      b = white[fam[1]];
    if (a && b) {
      const zm = (() => {
        const w = wpins.find((p) => p.feature === fam[1]);
        return w ? w.z : 0;
      })();
      const bz = fam[1] === 'pinMid' ? Math.exp(shapeOf(0, zm, true)) : 1;
      // slope of ln field across the half length
      const slope = shapeOf(1, 0, false) - shapeOf(-1, 0, false);
      light = estimateLight(photo, mean3(a) / (mean3(b) * bz), slope / 2);
    }
  }
  const cam = cameraCentre(m.camera as CameraModel);

  // ---- unit windows ----------------------------------------------------------------------------------------
  // One lamp lights the whole piece: the typical glare excess over every window of the photo (in white units) is a
  // floor for each window, because a stripe that the window's own statistics miss is as likely as not elsewhere.
  const excessOf = (r: RawReading, family: FeatureKind, id: string): number => {
    const f = fById.get(id);
    const W = white[family];
    if (!f || !W || !r.glare) return 0;
    const cc = centreOf(f);
    return r.glare.excess / (mean3(W) * fieldAt(family, cc[0], cc[2]));
  };
  const photoExcess = (() => {
    const xs: number[] = [];
    for (const feature of UNIT_FEATURES[photo])
      for (const i of pc.units) {
        const id = `${photo}:${feature}:${i}`;
        const r = byId.get(id);
        if (r?.n) xs.push(excessOf(r, PIN_OF[feature]!, id));
      }
    xs.sort((a, b) => a - b);
    return xs.length ? xs[xs.length >> 1] : 0;
  })();
  const windows: WindowEstimate[] = [];
  const dark = meanDark;
  for (const feature of UNIT_FEATURES[photo]) {
    const family = PIN_OF[feature]!;
    if (!white[family]) continue;
    for (const i of pc.units) {
      const id = `${photo}:${feature}:${i}`;
      const r = byId.get(id),
        f = fById.get(id);
      if (!r || !f || !r.n) continue;
      const cc = centreOf(f);
      const W = white[family]!;
      const sh = fieldAt(family, cc[0], cc[2]);
      const v = [0, 1, 2].map((c) => r.lin[c] / (W[c] * sh)) as RGB;
      const rho = black[family] ?? ([0, 0, 0] as RGB);
      const lumV = Math.max(1e-4, mean3(v));
      // statistical and placement (click noise through the camera fit and the local gradient) errors both change
      // from frame to frame (each frame is registered on its own clicks)
      const statRel = Math.hypot(
        Math.max(
          STAT_FLOOR_REL,
          r.spread / Math.sqrt(Math.max(1, r.n / PIX_CORR)),
          STAT_FLOOR_ABS / lumV,
        ),
        r.geom ?? 0,
      );
      const g = r.glare;
      const mirror = mirrorFactor(feature, cc, cam, light);
      const kappa = f.stat === 'p30' ? GLARE.kappaP30 : GLARE.kappaMedian;
      const exW = Math.max(
        g ? g.excess / (mean3(W) * sh) : 0,
        GLARE.photoFloor * photoExcess,
      );
      const gain =
        1 +
        GLARE.stripeGain * (g?.stripe ?? 0) +
        GLARE.chromaGain * (g?.chroma ?? 0) +
        GLARE.mirrorGain * mirror;
      const glare = kappa * exW * gain + GLARE.mirrorFloor * mirror;
      windows.push({
        id,
        feature,
        unit: i,
        piece: m.piece,
        family,
        v,
        rho,
        scale: W,
        ind: { stat: statRel },
        sh: {
          field: sigmaW,
          bleed: bleedPrior.sd * dark,
          glare,
          K: sigmaK[family] ?? 0.003,
          frames: 0,
        },
        mirror,
        n: r.n,
        clipFrac: r.clipFrac,
        crushFrac: r.crushFrac,
      });
    }
  }

  // Samples for the pooled bleed coefficient (Frisch-Waugh): the log readings without the bleed correction and the
  // neighbour darkness are both residualised on the field basis, so the part of the darkness that a smooth field
  // could absorb does not count (with few pins that is most of it, and the posterior sd says so).
  function bleedSamples(): { dark: number; resid: number; sigma: number }[] {
    const g = new Set(wpins.map((w) => w.group)).size === 2 ? 2 : 1;
    const base = wpins.map((w) => ({
      y: Math.log(mean3(w.lin)),
      u: w.u,
      z: w.z,
      group: g === 2 ? w.group : 0,
      pin: w.k,
      wall: w.wall,
    }));
    const dark = wpins.map((w) => mean3(darkOf(w.id)));
    const fy = fitOrder(base, fit.fit.order, g);
    const fd = fitOrder(
      base.map((o, i) => ({ ...o, y: dark[i] })),
      fit.fit.order,
      g,
    );
    if (!fy || !fd) return [];
    const pred = (f: typeof fy, o: (typeof base)[number]) =>
      f.scale[o.group] + shapeAt(f, o.u, o.z, o.wall);
    return base.map((o, i) => ({
      dark: dark[i] - pred(fd, { ...o }),
      resid: -(o.y - pred(fy, o)),
      sigma: Math.max(0.004, fit.fit.resScale),
    }));
  }

  return {
    photo,
    piece: m.piece,
    field: {
      photo,
      order: fit.fit.order,
      sigmaField: sigmaW,
      tried: fit.tried,
      nWhitePins: nWp,
      white,
      black,
      sigmaK,
      bleed: { beta, meanDark, sigma: bleedSigma },
      common,
      light,
      kExcluded: [...new Set(kExcluded)],
      consistency,
      bleedSamples: bleedSamples(),
    },
    windows,
    whiteOutliers: wpins
      .filter((_, i) => fit.fit.weights[i] < 0.5)
      .map((w) => w.k),
  };
}

/**
 * Pool the bleed coefficient over several photos of one print geometry: the residual of every white pin from the
 * smooth field is regressed on its neighbour darkness, with the prior as one pseudo-observation. Returns the
 * posterior mean and sd.
 */
export function poolBleed(
  samples: { dark: number; resid: number; sigma: number }[],
  prior: BleedPrior = BLEED_PRIOR,
): BleedPrior {
  // resid = beta * dark (both centred): weighted least squares with the prior as one pseudo-observation
  let num = prior.mean / prior.sd ** 2,
    den = 1 / prior.sd ** 2;
  for (const s of samples) {
    const w = 1 / s.sigma ** 2;
    num += w * s.dark * s.resid;
    den += w * s.dark * s.dark;
  }
  return {
    mean: Math.max(0, Math.min(0.3, num / den)),
    sd: Math.sqrt(1 / den),
  };
}
