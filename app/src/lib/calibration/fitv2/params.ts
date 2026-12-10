// Parameter vector of the v2 fit (WS7): which parameters are free, their transforms to an unconstrained space,
// priors and bounds. Layout generalised from research/calibration-print-design-scripts/mdl.py.
//
// Keys (also the keys of FitV2Result.posteriorSd and .nuisance, in natural units):
//   mut:<f>:<c>  alb:<f>:<c>  g:<f>  ri  rback  dK dC hW hC  deposit | deposit:<f>  rLayer  rLoop
//   gamma:<P>  gain:<P>:<c>  offset:<P>:<c>  sheen:<P>:<wall|roof|top>  paper
// f is the 0-based filament, c the channel 0..2, P the photo key (photoKey: the photo type and the plan piece it
// shows, e.g. F0, F1, T2): every photo gets its own tone curve, gain, offset and sheen.
import { DEPOSIT_MAX } from '../../lightmodel/v2/predict';
import type { ModelV2 } from '../../lightmodel/v2/types';
import type { ObservationV2, Orient, PhotoId } from '../v3/types';
import type { FitV2Options, GeneralFree } from './types';

export type Transform = 'log' | 'logit' | 'softplus' | 'id';

export type ParamKind =
  | 'mut'
  | 'alb'
  | 'g'
  | 'ri'
  | 'rback'
  | 'black'
  | 'general'
  | 'gamma'
  | 'gain'
  | 'offset'
  | 'sheen'
  | 'paper'
  | 'bleed';

export interface ParamDef {
  key: string;
  kind: ParamKind;
  filament?: number;
  /** Colour channel for mut / alb / gain / offset; -1 when the parameter acts on all channels. */
  channel: number;
  /** Photo key (photoKey). */
  photo?: string;
  orient?: Orient;
  transform: Transform;
  /** Natural range of 'logit' parameters. */
  lo: number;
  hi: number;
  /** Scale of 'softplus' parameters. */
  scale: number;
  /** Bounds on the unconstrained variable. */
  ulo: number;
  uhi: number;
  /** Prior: mean and sd in the unconstrained ('unc') or natural ('nat') space. */
  prior: { space: 'unc' | 'nat'; mean: number; sd: number };
  /** Start value (unconstrained). */
  u0: number;
  /** Key of the kernel gradient this parameter chains to ('mut:3', 'ri', 'dK', ...). Empty for nuisance. */
  gradKey: string;
}

export const LOGIT_CLAMP = 9;
/** Bounds of the general-model terms: deposit d in [0, 0.05] mm, interface reflectance in [0, 0.5]. */
export const R_MAX = 0.5;
/** Floor of the interface reflectances: the score-function gradient needs reflections to be sampled. */
export const R_MIN = 0.005;
const sigmoid = (u: number) => 1 / (1 + Math.exp(-u));
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

/** Natural value of a parameter at unconstrained value u. */
export function natural(d: ParamDef, u: number): number {
  switch (d.transform) {
    case 'log':
      return Math.exp(u);
    case 'logit':
      return d.lo + (d.hi - d.lo) * sigmoid(u);
    case 'softplus':
      return d.scale * (u > 30 ? u : Math.log1p(Math.exp(u)));
    default:
      return u;
  }
}

/** d natural / d u. */
export function dNatural(d: ParamDef, u: number): number {
  switch (d.transform) {
    case 'log':
      return Math.exp(u);
    case 'logit': {
      const s = sigmoid(u);
      return (d.hi - d.lo) * s * (1 - s);
    }
    case 'softplus':
      return d.scale * sigmoid(u);
    default:
      return 1;
  }
}

/** Unconstrained value of a natural value (clamped into the transform's domain). */
export function unconstrained(d: ParamDef, v: number): number {
  switch (d.transform) {
    case 'log':
      return Math.log(Math.max(v, 1e-9));
    case 'logit': {
      const p = clamp((v - d.lo) / (d.hi - d.lo), 1e-4, 1 - 1e-4);
      return clamp(Math.log(p / (1 - p)), -LOGIT_CLAMP, LOGIT_CLAMP);
    }
    case 'softplus': {
      const y = Math.max(v / d.scale, 1e-6);
      return y > 30 ? y : Math.log(Math.expm1(y));
    }
    default:
      return clamp(v, d.ulo, d.uhi);
  }
}

/** Prior residual (value - mean) / sd and its derivative w.r.t. u. */
export function priorTerm(d: ParamDef, u: number): { r: number; dr: number } {
  const { space, mean, sd } = d.prior;
  if (space === 'unc') return { r: (u - mean) / sd, dr: 1 / sd };
  return { r: (natural(d, u) - mean) / sd, dr: dNatural(d, u) / sd };
}

export interface Layout {
  defs: ParamDef[];
  index: Map<string, number>;
  /** Nuisance values of photos / classes that are not parameters (RAW gamma = 1). */
  fixedGamma: Record<string, number>;
  /** Photo keys in the observation set. */
  photos: string[];
  /** Resolved structure. */
  blackModel: 'patch' | 'physical';
  interior: 'mirror' | 'cavity';
  fitG: boolean;
  /** The paper under the plate is a parameter. */
  hasPaper: boolean;
  /** General-model terms that are free in this layout (frozen ones are absent). */
  general: GeneralFree;
  warnings: string[];
}

/**
 * Key of the photo an observation was measured in: its type and, for the pieced v3 plate, the piece the photo
 * shows (each piece is photographed on its own, so each photo has its own camera nuisance terms).
 */
export const photoKey = (o: { photo: PhotoId; piece?: number }): string =>
  o.piece === undefined ? o.photo : `${o.photo}${o.piece}`;

/** Orientation class of a reference or sample geometry. */
export function orientOf(g: { mode: string; theta: number }): Orient {
  if (g.mode === 'top') return 'top';
  return g.theta >= 80 ? 'wall' : g.theta >= 20 ? 'roof' : 'top';
}

/** Does a backing chain (or z-core) end on a lambert paper? */
export function hasLambert(b: unknown): boolean {
  if (!b || typeof b !== 'object') return false;
  const o = b as Record<string, unknown>;
  if (o.kind === 'lambert') return true;
  if ('zSplit' in o) return hasLambert(o.below) || hasLambert(o.above);
  if (o.kind === 'solid' || o.kind === 'cavity' || o.kind === 'infill')
    return hasLambert(o.then);
  return false;
}

const def = (
  d: Partial<ParamDef> & Pick<ParamDef, 'key' | 'kind' | 'transform'>,
): ParamDef => ({
  channel: -1,
  lo: 0,
  hi: 1,
  scale: 1,
  ulo: -Infinity,
  uhi: Infinity,
  prior: { space: 'unc', mean: 0, sd: 1 },
  u0: 0,
  gradKey: '',
  ...d,
});

const BLACK_DEFAULT = { dK: 0.002, dC: 0.002, hW: 0.1, hC: 0.3 };
const BLACK_SD = { dK: 0.004, dC: 0.004, hW: 0.3, hC: 0.3 };

/** The free parameters for a model, an observation set and the options. */
export function buildLayout(
  model0: ModelV2,
  obs: ObservationV2[],
  opts: Pick<FitV2Options, 'free' | 'fitG' | 'interior' | 'raw' | 'general'> & {
    blackModel: 'patch' | 'physical';
  },
): Layout {
  const warnings: string[] = [];
  const defs: ParamDef[] = [];
  const nF = model0.filaments.length;
  const free = opts.free ?? Array.from({ length: nF }, (_, i) => i);
  const interior = opts.interior ?? model0.interior.kind;
  const fitG = !!opts.fitG;
  const photos = [...new Set(obs.map(photoKey))].sort();

  for (const f of free) {
    const fo = model0.filaments[f];
    for (let c = 0; c < 3; c++) {
      const mut = fo.mut[c];
      defs.push(
        def({
          key: `mut:${f}:${c}`,
          kind: 'mut',
          filament: f,
          channel: c,
          transform: 'log',
          prior: { space: 'unc', mean: Math.log(mut), sd: 0.7 },
          u0: Math.log(mut),
          gradKey: `mut:${f}`,
        }),
      );
    }
    for (let c = 0; c < 3; c++) {
      const a = clamp(fo.alb[c], 1e-4, 1 - 1e-5);
      const u = Math.log(a / (1 - a));
      defs.push(
        def({
          key: `alb:${f}:${c}`,
          kind: 'alb',
          filament: f,
          channel: c,
          transform: 'logit',
          ulo: -LOGIT_CLAMP,
          uhi: LOGIT_CLAMP,
          prior: { space: 'unc', mean: u, sd: 1.5 },
          u0: clamp(u, -LOGIT_CLAMP, LOGIT_CLAMP),
          gradKey: `alb:${f}`,
        }),
      );
    }
    if (fitG)
      defs.push(
        def({
          key: `g:${f}`,
          kind: 'g',
          filament: f,
          transform: 'id',
          ulo: -0.3,
          uhi: 0.8,
          prior: { space: 'unc', mean: 0, sd: 0.25 },
          u0: clamp(fo.g ?? 0, -0.3, 0.8),
          gradKey: `g:${f}`,
        }),
      );
  }

  const logit = (
    key: string,
    kind: ParamKind,
    lo: number,
    hi: number,
    mean: number,
    sd: number,
    v0: number,
    gradKey: string,
  ) => {
    const d = def({
      key,
      kind,
      transform: 'logit',
      lo,
      hi,
      ulo: -LOGIT_CLAMP,
      uhi: LOGIT_CLAMP,
      prior: { space: 'nat', mean, sd },
      gradKey,
    });
    d.u0 = unconstrained(d, v0);
    defs.push(d);
  };
  logit('ri', 'ri', 0.2, 0.85, model0.ri, 0.15, model0.ri, 'ri');
  if (interior === 'mirror') {
    const rb = model0.interior.kind === 'mirror' ? model0.interior.rback : 0.93;
    logit('rback', 'rback', 0.5, 0.99, rb, 0.08, rb, 'rback');
  }

  if (opts.blackModel === 'physical') {
    const b0 = { ...BLACK_DEFAULT, ...(model0.black ?? {}) };
    for (const k of ['dK', 'dC'] as const) {
      const d = def({
        key: k,
        kind: 'black',
        transform: 'softplus',
        scale: BLACK_SD[k],
        prior: { space: 'nat', mean: BLACK_DEFAULT[k], sd: BLACK_SD[k] },
        gradKey: k,
      });
      d.u0 = unconstrained(d, b0[k]);
      defs.push(d);
    }
    for (const k of ['hW', 'hC'] as const)
      logit(k, 'black', 0, 1, BLACK_DEFAULT[k], BLACK_SD[k], b0[k], k);
  }

  // General-model terms (black-physics plan): frozen unless freed. Box bounds on the natural value (transform 'id'),
  // start at the model's value, no prior beyond a very wide one that only keeps the normal matrix regular.
  const gen = opts.general ?? {};
  const wide = { space: 'nat' as const, mean: 0, sd: 1e3 };
  const dep0 = model0.deposit;
  const depAt = (f: number) =>
    typeof dep0 === 'number' ? dep0 : (dep0?.[f] ?? 0);
  const generalDef = (
    key: string,
    lo: number,
    hi: number,
    v0: number,
    gradKey: string,
  ) =>
    defs.push(
      def({
        key,
        kind: 'general',
        ...(key.startsWith('deposit:')
          ? { filament: Number(key.slice(8)) }
          : {}),
        transform: 'id',
        ulo: lo,
        uhi: hi,
        prior: wide,
        u0: clamp(v0, lo, hi),
        gradKey,
      }),
    );
  if (gen.deposit === 'shared')
    generalDef('deposit', 0, DEPOSIT_MAX, depAt(free[0] ?? 0), 'deposit');
  else if (gen.deposit === 'perFilament')
    for (const f of free)
      generalDef(`deposit:${f}`, 0, DEPOSIT_MAX, depAt(f), `deposit:${f}`);
  if (gen.rLayer)
    generalDef('rLayer', R_MIN, R_MAX, model0.rLayer ?? 0, 'rLayer');
  if (gen.rLoop) generalDef('rLoop', R_MIN, R_MAX, model0.rLoop ?? 0, 'rLoop');

  // nuisance terms of the photos present
  const fixedGamma: Layout['fixedGamma'] = {};
  for (const p of photos) {
    if (opts.raw?.[p[0] as PhotoId]) fixedGamma[p] = 1;
    else {
      defs.push(
        def({
          key: `gamma:${p}`,
          kind: 'gamma',
          photo: p,
          transform: 'log',
          prior: { space: 'unc', mean: 0, sd: 0.1 },
          ulo: Math.log(0.5),
          uhi: Math.log(1.5),
        }),
      );
      warnings.push(
        `Without RAW the camera tone curve of photo ${p} is estimated; accuracy may be lower.`,
      );
    }
    for (let c = 0; c < 3; c++) {
      defs.push(
        def({
          key: `gain:${p}:${c}`,
          kind: 'gain',
          photo: p,
          channel: c,
          transform: 'log',
          prior: { space: 'unc', mean: 0, sd: 0.2 },
          ulo: Math.log(0.5),
          uhi: Math.log(1.5),
        }),
      );
      defs.push(
        def({
          key: `offset:${p}:${c}`,
          kind: 'offset',
          photo: p,
          channel: c,
          transform: 'id',
          ulo: -0.1,
          uhi: 0.1,
          prior: { space: 'unc', mean: 0, sd: 0.01 },
        }),
      );
    }
    const classes = new Set<Orient>();
    for (const o of obs) {
      if (photoKey(o) !== p) continue;
      classes.add(o.orient);
      if (o.ref) {
        classes.add(orientOf(o.ref.k.geometry));
        classes.add(orientOf(o.ref.w.geometry));
      }
    }
    for (const orient of ['wall', 'roof', 'top'] as const) {
      if (!classes.has(orient)) continue;
      defs.push(
        def({
          key: `sheen:${p}:${orient}`,
          kind: 'sheen',
          photo: p,
          orient,
          transform: 'id',
          ulo: -0.1,
          uhi: 0.1,
          prior: { space: 'unc', mean: 0, sd: 0.02 },
        }),
      );
    }
  }
  const lambert = obs.some(
    (o) =>
      hasLambert(o.geometry.backing) ||
      (o.ref &&
        (hasLambert(o.ref.k.geometry.backing) ||
          hasLambert(o.ref.w.geometry.backing))),
  );
  if (lambert) logit('paper', 'paper', 0.5, 1, 0.9, 0.05, 0.9, '');

  return {
    defs,
    index: new Map(defs.map((d, i) => [d.key, i])),
    fixedGamma,
    photos,
    blackModel: opts.blackModel,
    interior,
    fitG,
    hasPaper: lambert,
    general: {
      ...(gen.deposit ? { deposit: gen.deposit } : {}),
      ...(gen.rLayer ? { rLayer: true } : {}),
      ...(gen.rLoop ? { rLoop: true } : {}),
    },
    warnings,
  };
}

/** Start vector (unconstrained). */
export const startVector = (l: Layout): Float64Array =>
  Float64Array.from(l.defs, (d) => d.u0);

/** Overwrite the start vector (unconstrained) with the natural values given by parameter key. */
export function applyStartParams(
  l: Layout,
  x: Float64Array,
  params: Record<string, number>,
): void {
  l.defs.forEach((d, j) => {
    const v = params[d.key];
    if (v !== undefined && Number.isFinite(v)) x[j] = unconstrained(d, v);
  });
}

export const lowerBounds = (l: Layout): Float64Array =>
  Float64Array.from(l.defs, (d) => d.ulo);
export const upperBounds = (l: Layout): Float64Array =>
  Float64Array.from(l.defs, (d) => d.uhi);

/** ModelV2 at a parameter vector (fixed filaments keep model0's optics). */
export function modelAt(
  model0: ModelV2,
  l: Layout,
  x: ArrayLike<number>,
): ModelV2 {
  const m: ModelV2 = {
    ...model0,
    filaments: model0.filaments.map((f) => ({
      mut: [...f.mut] as ModelV2['filaments'][number]['mut'],
      alb: [...f.alb] as ModelV2['filaments'][number]['alb'],
      ...(f.g !== undefined ? { g: f.g } : {}),
    })),
    blackModel: l.blackModel,
    interior:
      l.interior === 'cavity'
        ? { kind: 'cavity' }
        : { kind: 'mirror', rback: 0.93 },
  };
  if (l.blackModel === 'physical') {
    m.black = { ...(model0.black ?? BLACK_DEFAULT) };
  } else delete m.black;
  if (l.interior === 'mirror' && model0.interior.kind === 'mirror')
    m.interior = { kind: 'mirror', rback: model0.interior.rback };
  l.defs.forEach((d, i) => {
    const v = natural(d, x[i]);
    switch (d.kind) {
      case 'mut':
        m.filaments[d.filament!].mut[d.channel] = v;
        break;
      case 'alb':
        m.filaments[d.filament!].alb[d.channel] = v;
        break;
      case 'g':
        m.filaments[d.filament!].g = v;
        break;
      case 'ri':
        m.ri = v;
        break;
      case 'rback':
        m.interior = { kind: 'mirror', rback: v };
        break;
      case 'black':
        m.black![d.key as 'dK' | 'dC' | 'hW' | 'hC'] = v;
        break;
      case 'general':
        if (d.key === 'deposit') m.deposit = v;
        else if (d.key === 'rLayer') m.rLayer = v;
        else if (d.key === 'rLoop') m.rLoop = v;
        else {
          // 'deposit:<f>': per-filament array, starting from the model's values
          if (!Array.isArray(m.deposit))
            m.deposit = m.filaments.map((_, f) =>
              typeof model0.deposit === 'number'
                ? model0.deposit
                : (model0.deposit?.[f] ?? 0),
            );
          m.deposit[d.filament!] = v;
        }
        break;
    }
  });
  return m;
}

export interface NuisanceAt {
  gamma: (p: string) => number;
  gain: (p: string, c: number) => number;
  offset: (p: string, c: number) => number;
  sheen: (p: string, o: Orient) => number;
  paper: number;
  /** Natural value by key, for the result. */
  record: Record<string, number>;
}

/** Nuisance values at a parameter vector (non-parameters take their neutral value). */
export function nuisanceAt(l: Layout, x: ArrayLike<number>): NuisanceAt {
  const record: Record<string, number> = {};
  const vals = new Map<string, number>();
  let paper = 0.9;
  l.defs.forEach((d, i) => {
    const v = natural(d, x[i]);
    if (d.kind === 'paper') paper = v;
    if (d.photo !== undefined || d.kind === 'paper') {
      vals.set(d.key, v);
      record[d.key] = v;
    }
  });
  for (const p of l.photos) {
    if (l.fixedGamma[p] !== undefined) record[`gamma:${p}`] = l.fixedGamma[p]!;
  }
  if (!l.hasPaper) record.paper = paper;
  return {
    gamma: (p) => vals.get(`gamma:${p}`) ?? l.fixedGamma[p] ?? 1,
    gain: (p, c) => vals.get(`gain:${p}:${c}`) ?? 1,
    offset: (p, c) => vals.get(`offset:${p}:${c}`) ?? 0,
    sheen: (p, o) => vals.get(`sheen:${p}:${o}`) ?? 0,
    paper,
    record,
  };
}
