// Stage 3C see-through test: the forward model of every piece and background, and the fit of the see-through strengths
// (registration: project/test-prints/s3c-seethrough/REGISTRATION.md). Deterministic: adding-doubling (`ad.ts`) on the
// same KernelInput the Monte Carlo kernel takes (the plate's pieces are stacks of parallel layers, which it solves
// exactly), so a frozen prediction can be replayed bit for bit. Not imported by the app.
import { deltaE00, hexToLin, linToLab, type RGB } from '../color';
import {
  adExitDistribution,
  adReturnExitDistribution,
  adValue,
} from '../lightmodel/v2/ad';
import {
  CLEAR_MUS,
  DEFAULT_ATTENUATION_MM,
  MIN_TINT_T,
} from '../lightmodel/v2/transparent';
import { BACK_K, BACK_W } from '../lightmodel/v2/opacity';
import type { Backing, KernelInput } from '../lightmodel/v2/types';
import {
  arrivalWindowFactor,
  backlitT,
  effectiveDiffuser,
  returnWindowFactor,
} from '../lightmodel/v2/viewFactor';
import { PLA_INDEX } from '../genericOptics';
import {
  BASE_MM,
  MASK_T,
  MIXES,
  MIX_MM,
  WINDOW_MM,
  type Piece,
  type PieceMat,
} from './s3cPlate';

const LAYER = 0.2;
export const APERTURE = { window: WINDOW_MM, gap: MASK_T };

/** S0: no refracting surface (the tile bonded to its backing). S1: smooth faces at the PLA index and an air gap. */
export type Form = 'S0' | 'S1';
export const FORMS: Form[] = ['S0', 'S1'];
export type Bg = 'W' | 'K' | 'T';
export const BGS: Bg[] = ['W', 'K', 'T'];

/** Optics of one material per channel. */
export interface Optics {
  mut: RGB;
  alb: RGB;
  g: number;
}
/** The three fitted strengths. Absorption and scattering of Clear (1/mm), strength of a tint. */
export interface Params {
  muaClear: number;
  musClear: number;
  tint: number;
}
/** The see-through start from colour plus "clear or tinted" (`transparentOptics`). */
export const START: Params = { muaClear: 0, musClear: CLEAR_MUS, tint: 1 };

const fromAbsScat = (mua: RGB, mus: number): Optics => {
  const mut = mua.map((a) => a + mus) as RGB;
  return { mut, alb: mut.map((m) => mus / m) as RGB, g: 0 };
};
export const clearOptics = (p: Params): Optics =>
  fromAbsScat([p.muaClear, p.muaClear, p.muaClear], p.musClear);
/** A tinted filament: `transparentOptics`' Beer-Lambert tint times the strength, with the scattering of Clear. */
export function tintedOptics(hex: string, p: Params): Optics {
  const t = hexToLin(hex);
  return fromAbsScat(
    t.map(
      (v) =>
        (-Math.log(Math.min(1, Math.max(MIN_TINT_T, v))) /
          DEFAULT_ATTENUATION_MM) *
        p.tint,
    ) as RGB,
    p.musClear,
  );
}

export type MaterialName = 'clear' | 'blue' | 'orange' | 'cyan' | 'white';
export type Materials = Record<MaterialName, Optics>;

/** The materials of one arm: see-through filaments from the strengths, cyan and white as given (estimate or calibration). */
export function materialsOf(
  p: Params,
  hex: { blue: string; orange: string },
  opaque: { cyan: Optics; white: Optics },
): Materials {
  return {
    clear: clearOptics(p),
    blue: tintedOptics(hex.blue, p),
    orange: tintedOptics(hex.orange, p),
    cyan: opaque.cyan,
    white: opaque.white,
  };
}

const NAMES: MaterialName[] = ['clear', 'blue', 'orange', 'cyan', 'white'];

/** Sub-layers from the bed up: one Clear layer, then every 0.2 mm layer as colour below and Clear on top (slot order). */
function stackOf(mat: PieceMat, t: number): { mat: number[]; zend: number[] } {
  const mix = MIXES[mat];
  if (!mix) return { mat: [NAMES.indexOf(mat as MaterialName)], zend: [LAYER] };
  const out = { mat: [NAMES.indexOf('clear')], zend: [BASE_MM] };
  for (let i = 0; i < Math.round(MIX_MM / LAYER); i++) {
    const z = BASE_MM + i * LAYER;
    out.mat.push(NAMES.indexOf(mix.colour), NAMES.indexOf('clear'));
    out.zend.push(z + mix.share * LAYER, z + LAYER);
  }
  out.zend[out.zend.length - 1] = t;
  return out;
}

export interface Rig {
  form: Form;
  /** index ratio of the legacy boundary (S0) */
  ri: number;
  /** reflectances of the white and black boards */
  rW: number;
  rK: number;
}
export const defaultRig = (form: Form, ri: number): Rig => ({
  form,
  ri,
  rW: BACK_W,
  rK: BACK_K,
});

export function kernelInput(
  m: Materials,
  piece: Pick<Piece, 'mat' | 't'>,
  backing: Backing,
  transmit: boolean,
  rig: Rig,
  c: number,
): KernelInput {
  const s = stackOf(piece.mat, piece.t);
  return {
    geometry: {
      mode: transmit ? 'transmit' : 'top',
      theta: 0,
      psi: 0,
      depth: piece.t,
      layer: LAYER,
      backing,
    },
    stack: { mat: Int32Array.from(s.mat), zend: Float64Array.from(s.zend) },
    materials: {
      mut: Float64Array.from(NAMES, (n) => m[n].mut[c]),
      alb: Float64Array.from(NAMES, (n) => m[n].alb[c]),
      g: Float64Array.from(NAMES, (n) => m[n].g),
    },
    ri: rig.ri,
    photons: 1,
    seed: 1,
    lambertWeight: true,
    ...(rig.form === 'S1' ? { surface: { n: PLA_INDEX } } : {}),
  };
}

/** Reflected value of a piece over a board. */
export function reflected(
  m: Materials,
  piece: Pick<Piece, 'mat' | 't'>,
  bg: 'W' | 'K',
  rig: Rig,
): RGB {
  const paper: Backing = { kind: 'lambert', r: bg === 'W' ? rig.rW : rig.rK };
  const backing: Backing =
    rig.form === 'S1' ? { kind: 'air', then: paper } : paper;
  return [0, 1, 2].map(
    (c) => adValue(kernelInput(m, piece, backing, false, rig, c)).value,
  ) as RGB;
}

/** The part of the transmission that does not depend on the diffuser's reflectance r_d, per channel. */
export interface Transmit {
  ts: RGB;
  rs: RGB;
  reach: RGB;
  reachReturn: RGB;
}
export function transmitTerms(
  m: Materials,
  piece: Pick<Piece, 'mat' | 't'>,
  rig: Rig,
): Transmit {
  const ap = effectiveDiffuser(0.5, APERTURE);
  const out: Transmit = {
    ts: [0, 0, 0],
    rs: [0, 0, 0],
    reach: [0, 0, 0],
    reachReturn: [0, 0, 0],
  };
  for (let c = 0; c < 3; c++) {
    const input = kernelInput(
      m,
      piece,
      { kind: 'diffuser', r: 0, specular: ap.specular },
      true,
      rig,
      c,
    );
    const pair = adValue(input).diffuser!;
    out.ts[c] = pair.ts;
    out.rs[c] = pair.rs;
    // a channel with no arrival at all has an empty exit distribution: its T is 0 whatever the factors
    const reach = arrivalWindowFactor(adExitDistribution(input), APERTURE);
    const back = returnWindowFactor(adReturnExitDistribution(input), APERTURE);
    out.reach[c] = Number.isFinite(reach) ? reach : 0;
    out.reachReturn[c] = Number.isFinite(back) ? back : 0;
  }
  return out;
}
/** T seen by the camera over a diffuser of reflectance r_d through the mask window. */
export function transmissionAt(t: Transmit, rd: RGB): RGB {
  return [0, 1, 2].map((c) =>
    backlitT(
      t.ts[c],
      t.rs[c],
      rd[c],
      effectiveDiffuser(rd[c], APERTURE).f,
      t.reach[c],
      t.reachReturn[c],
    ),
  ) as RGB;
}

/** A prediction of one piece: reflected over both boards and the transmission terms. */
export interface PieceModel {
  W: RGB;
  K: RGB;
  T: Transmit;
}
export const predictPiece = (
  m: Materials,
  piece: Pick<Piece, 'mat' | 't'>,
  rig: Rig,
): PieceModel => ({
  W: reflected(m, piece, 'W', rig),
  K: reflected(m, piece, 'K', rig),
  T: transmitTerms(m, piece, rig),
});

export const valueAt = (p: PieceModel, bg: Bg, rd: RGB): RGB =>
  bg === 'T' ? transmissionAt(p.T, rd) : p[bg];

const lab = (v: RGB) => linToLab(v.map((x) => Math.max(0, x)) as RGB);
/** Colour difference of two linear values (transmission: the open window is white). */
export const diff = (a: RGB, b: RGB) => deltaE00(lab(a), lab(b));

// ---- fit -----------------------------------------------------------------------------------------------------------

export interface Reading {
  piece: Pick<Piece, 'id' | 'mat' | 't' | 'role'>;
  bg: Bg;
  value: RGB;
}

/** Nelder-Mead (reflection 1, expansion 2, contraction 0.5, shrink 0.5) from x0 with initial step `step`. */
export function nelderMead(
  f: (x: number[]) => number,
  x0: number[],
  step: number,
  tol: number,
  maxEval: number,
): { x: number[]; f: number; evals: number } {
  const n = x0.length;
  let evals = 0;
  const at = (x: number[]) => {
    evals++;
    return { x, f: f(x) };
  };
  let s = [
    x0,
    ...x0.map((_, i) => x0.map((v, j) => v + (i === j ? step : 0))),
  ].map(at);
  while (evals < maxEval) {
    s.sort((a, b) => a.f - b.f);
    const size = Math.max(
      ...s
        .slice(1)
        .map((p) => Math.max(...p.x.map((v, i) => Math.abs(v - s[0].x[i])))),
    );
    if (size < tol) break;
    const c = x0.map(
      (_, i) => s.slice(0, n).reduce((a, p) => a + p.x[i], 0) / n,
    );
    const mix = (k: number) => c.map((v, i) => v + k * (s[n].x[i] - v));
    const r = at(mix(-1));
    if (r.f < s[0].f) {
      const e = at(mix(-2));
      s[n] = e.f < r.f ? e : r;
    } else if (r.f < s[n - 1].f) s[n] = r;
    else {
      const k = at(mix(r.f < s[n].f ? -0.5 : 0.5));
      if (k.f < Math.min(r.f, s[n].f)) s[n] = k;
      else
        s = [
          s[0],
          ...s.slice(1).map((p) => at(p.x.map((v, i) => (v + s[0].x[i]) / 2))),
        ];
    }
  }
  s.sort((a, b) => a.f - b.f);
  return { ...s[0], evals };
}

export interface FitResult {
  form: Form;
  params: Params;
  /** mean dE00 over the fit readings */
  loss: number;
  evals: number;
}

/** Starts of the search: the see-through start and one cloudy, absorbing, weakly tinted point. */
export const FIT_STARTS: Params[] = [
  { muaClear: 0.01, musClear: CLEAR_MUS, tint: 1 },
  { muaClear: 0.1, musClear: 1, tint: 0.5 },
];

const toX = (p: Params) => [p.muaClear, p.musClear, p.tint].map(Math.log);
const fromX = (x: number[]): Params => {
  const [muaClear, musClear, tint] = x.map(Math.exp);
  return { muaClear, musClear, tint };
};

/**
 * Fit of the three strengths on the fit readings (held-out readings are refused), loss: mean dE00. The r_d is the
 * measured diffuser reflectance. Cyan and white play no part (no fit piece holds them).
 */
export function fitForm(
  form: Form,
  readings: Reading[],
  hex: { blue: string; orange: string },
  ri: number,
  rd: RGB,
  opts: { tol?: number; maxEval?: number; starts?: Params[] } = {},
): FitResult {
  if (readings.some((r) => r.piece.role !== 'fit'))
    throw new Error('fit: only fit readings may be given');
  const rig = defaultRig(form, ri);
  const none: Optics = { mut: [1, 1, 1], alb: [0, 0, 0], g: 0 };
  const loss = (x: number[]) => {
    const m = materialsOf(fromX(x), hex, { cyan: none, white: none });
    const terms = new Map<string, Transmit>();
    let sum = 0;
    for (const r of readings) {
      let v: RGB;
      if (r.bg === 'T') {
        let t = terms.get(r.piece.id);
        if (!t) terms.set(r.piece.id, (t = transmitTerms(m, r.piece, rig)));
        v = transmissionAt(t, rd);
      } else v = reflected(m, r.piece, r.bg, rig);
      sum += diff(v, r.value);
    }
    return sum / readings.length;
  };
  const runs = (opts.starts ?? FIT_STARTS).map((s) =>
    nelderMead(loss, toX(s), 0.7, opts.tol ?? 0.01, opts.maxEval ?? 300),
  );
  const best = runs.reduce((a, b) => (b.f < a.f ? b : a));
  return {
    form,
    params: fromX(best.x),
    loss: best.f,
    evals: runs.reduce((a, r) => a + r.evals, 0),
  };
}

/** S0 against S1 on the fit loss alone (equal number of parameters); a tie keeps S0. */
export const chooseForm = (fits: FitResult[]): FitResult =>
  fits.reduce((a, b) =>
    b.loss < a.loss || (b.loss === a.loss && b.form === 'S0') ? b : a,
  );
