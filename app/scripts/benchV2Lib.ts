// ours_cal_v2: the v2 light model scored on Prusa's open swatch data (see tools/bench.py for the other methods).
// Pre-registration: project/research/v2-takeover-registration.md. Method text: project/research/ours-cal-v2.md.
//
// Honest-evaluation guard: this module reads data/benchmark/prusa/fitting-set.jsonl freely, but the holdout
// (holdout-set.jsonl) only through `loadSet('holdout-set')`, which throws unless SCORE_HOLDOUT=1 is set. Nothing in
// the CV path (benchV2Cv.ts, sims/bench_v2_cv.sim.ts) calls it with that name.
//
// Model of a Prusa swatch (assumptions, none verified against Prusa's print files, which are not published):
//   * a wall face seen at 90 degrees (the same as the v1 bench: prusaAngle 90), no camera tilt;
//   * a homogeneous block of the recipe, `SWATCH_DEPTH` mm deep with nothing behind it (backing 'escape'): a swatch
//     thick enough that the part behind it does not show, as opposed to the 1.26 mm wall + cavity of a P3C part;
//   * ColorMix alternates whole layers: `LAYER_H` = 0.15 mm (Prusa's recommended height for ColorMix), the mix
//     ratios 1/4, 1/2, 1/3 repeat every q = 4, 2, 3 layers, so the stack period is q x 0.15 mm and a component with
//     ratio r occupies r x period of it (the v2 stack of one period);
//   * deposit d (mm per head visit, ModelV2.deposit): the head of a component prints its run of layers in one visit per
//     period (A, then B B B), so every component of a mix gets D = d per period: r_i' = (r_i P + d) / (P + n d), n the
//     number of components (materials.ts depositRatios with the shared number). Per-layer visits would be a no-op:
//     d x (layers) is proportional to the ratio, so it cancels (checked: identical predictions at d = 0.01).
// Optics of a filament, from published data only (the v1 prior): grey mu_t = s x muPrior(hex, TD) (benchLib.ts), the
// albedo of each channel inverted so that the single filament's own swatch reproduces its hex (level 1, cap 0.97).
// Shared terms fitted: the extinction scale s (a global multiplier of the prior) and the deposit d.
// Solvers: all deterministic. A single filament and its inversion by adding-doubling (ad.ts); a mix is a periodic
// laminate seen face on, solved by the 2D cell solver (cell2d.ts, CELL_FAST settings). No Monte Carlo anywhere.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  deltaE00,
  hexToLin,
  linToLab,
  type Lab,
  type RGB,
} from '../src/lib/color.ts';
import { muPrior } from './benchLib.ts';
import { adIsExact, adValue } from '../src/lib/lightmodel/v2/ad.ts';
import { cellSolve } from '../src/lib/lightmodel/v2/cell2d.ts';
import { CELL_FAST, cellSupports } from '../src/lib/lightmodel/v2/hybrid.ts';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict.ts';
import type {
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types.ts';
import modelJson from '../tests/fixtures/historical/model_cone.json' with { type: 'json' };

const HERE = dirname(fileURLToPath(import.meta.url));
export const PRUSA_DIR = join(HERE, '../../data/benchmark/prusa');

export const LAYER_H = 0.15;
export const SWATCH_DEPTH = 4;
/** Albedo-inversion target cap (the v1 bench's 'cap': a hex above it is not reachable). */
export const TARGET_CAP = 0.97;
export const MU_MAX = 250;
/** Internal reflectance of the shipped optics (model_cone.json). */
const RI = (modelJson as unknown as { ri: number }).ri;

export type SetName = 'fitting-set' | 'holdout-set';

export interface Filament {
  hex: string;
  name: string;
  /** published TD (mm), undefined = none */
  td?: number;
}
export interface Mix {
  id: string;
  /** component filament hexes (lower case) and ratios */
  hex: string[];
  ratios: number[];
  /** measured Lab: only on the fitting set (holdout labs come from `loadHoldoutLabs`) */
  lab?: Lab;
}
export interface SetData {
  name: SetName;
  filaments: Filament[];
  mixes: Mix[];
}

interface Row {
  hex: string;
  lab: { L: number; a: number; b: number };
  note?: string;
  combinations: { hex: string; ratio: number }[];
}

/** '3 - Prusament PLA Simply Green' -> 'Simply Green' (the key of filament-td.json; as tools/bench.py prusa_name). */
export function prusaName(note: string): string {
  let n = note.replace(/^\d+\s*-\s*/, '').trim();
  if (n.startsWith('Prusament') || n.startsWith('PLA'))
    n = n.replace('Prusament PLA ', '').replace('PLA ', '');
  return n;
}

export function holdoutAllowed(): boolean {
  return process.env.SCORE_HOLDOUT === '1';
}

function readRows(name: SetName): Row[] {
  if (name === 'holdout-set' && !holdoutAllowed())
    throw new Error(
      'holdout-set is locked: set SCORE_HOLDOUT=1 (bench_v2_holdout.ts only; v2-takeover-registration.md)',
    );
  return readFileSync(join(PRUSA_DIR, `${name}.jsonl`), 'utf8')
    .split('\n')
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l) as Row);
}

/**
 * Filaments (single-filament rows, with their published TD) and mixes of one set. Holdout rows come back without
 * their measured Lab; `loadHoldoutLabs` returns those separately, after the predictions are written.
 */
export function loadSet(name: SetName): SetData {
  const rows = readRows(name);
  const td = (
    JSON.parse(readFileSync(join(PRUSA_DIR, 'filament-td.json'), 'utf8')) as {
      td: Record<string, number>;
    }
  ).td;
  const filaments: Filament[] = [];
  const seen = new Set<string>();
  const mixes: Mix[] = [];
  rows.forEach((r, i) => {
    if (r.combinations.length < 2) {
      const hex = r.hex.toLowerCase();
      if (seen.has(hex)) return;
      seen.add(hex);
      const nm = prusaName(r.note ?? '');
      filaments.push({ hex, name: nm, ...(nm in td ? { td: td[nm] } : {}) });
      return;
    }
    mixes.push({
      id: `${name}:${i}`,
      hex: r.combinations.map((c) => c.hex.toLowerCase()),
      ratios: r.combinations.map((c) => c.ratio),
      ...(name === 'fitting-set'
        ? { lab: [r.lab.L, r.lab.a, r.lab.b] as Lab }
        : {}),
    });
  });
  // a mix component without a single-filament row still needs optics (no TD)
  for (const m of mixes)
    for (const h of m.hex)
      if (!seen.has(h)) {
        seen.add(h);
        filaments.push({ hex: h, name: h });
      }
  return { name, filaments, mixes };
}

/** Measured Labs of the holdout mixes, same order as `loadSet('holdout-set').mixes`. Needs SCORE_HOLDOUT=1. */
export function loadHoldoutLabs(): Lab[] {
  return readRows('holdout-set')
    .filter((r) => r.combinations.length >= 2)
    .map((r) => [r.lab.L, r.lab.a, r.lab.b] as Lab);
}

/** Smallest period q (layers) with every ratio a multiple of 1/q, within a 2 % tolerance; at most 12. */
export function periodLayers(ratios: number[]): number {
  for (let q = 1; q <= 12; q++)
    if (ratios.every((r) => Math.abs(r * q - Math.round(r * q)) < 0.02 * q))
      return q;
  return 12;
}

export interface Theta {
  /** global extinction scale applied to the prior mu_t */
  s: number;
  /** deposit, mm per head visit */
  d: number;
}

const geometryOf = (period: number): ObsGeometry => ({
  mode: 'face',
  theta: 90,
  psi: 0,
  depth: SWATCH_DEPTH,
  layer: period,
  backing: { kind: 'escape' },
});

/** One channel of a recipe by the deterministic solvers; throws when neither applies (never falls back to Monte Carlo). */
export function solveChannel(
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
  ch: number,
): number {
  const inp = buildKernelInput(m, recipe, geom, ch, 1, 0).input;
  if (adIsExact(inp)) return adValue(inp).value;
  if (cellSupports(inp, false)) return cellSolve(inp, CELL_FAST).value;
  throw new Error('no deterministic solver for this swatch geometry');
}

const solveRGB = (m: ModelV2, recipe: RecipeRef, geom: ObsGeometry): RGB =>
  [0, 1, 2].map((c) => solveChannel(m, recipe, geom, c)) as RGB;

/** Albedo whose single-filament swatch has linear reflectance `target` in channel ch (bisection; monotone in albedo). */
export function invertAlbedo(mu: number, target: number, ch: number): number {
  const base: ModelV2 = {
    family: 'v2',
    filaments: [{ mut: [mu, mu, mu], alb: [0.5, 0.5, 0.5] }],
    ri: RI,
    interior: { kind: 'cavity' },
    layer: LAYER_H,
    depth: SWATCH_DEPTH,
    blackModel: 'patch',
    dark: [],
    white: [],
  };
  const rec: RecipeRef = { comps: [0], ratios: [1] };
  const geom = geometryOf(LAYER_H);
  const f = (a: number): number => {
    base.filaments[0].alb = [a, a, a];
    return solveChannel(base, rec, geom, ch);
  };
  let lo = 0.0005;
  let hi = 0.9999;
  if (f(hi) <= target) return hi;
  if (f(lo) >= target) return lo;
  for (let i = 0; i < 40 && hi - lo > 1e-6; i++) {
    const mid = (lo + hi) / 2;
    if (f(mid) < target) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Prior optics of every filament of a set at extinction scale s: grey mu_t, per-channel albedo inverted from the hex. */
export function priorOptics(
  filaments: Filament[],
  s: number,
): { mu: number; alb: RGB }[] {
  return filaments.map((f) => {
    const mu = Math.min(MU_MAX, s * muPrior(f.hex, f.td));
    const lin = hexToLin(f.hex);
    const alb = [0, 1, 2].map((c) =>
      invertAlbedo(mu, Math.min(TARGET_CAP, Math.max(0.02, lin[c])), c),
    ) as RGB;
    return { mu, alb };
  });
}

/** Predicted linear RGB of every mix of a set (deterministic) for given prior optics and deposit. */
export function predictMixes(
  set: SetData,
  optics: { mu: number; alb: RGB }[],
  d: number,
): RGB[] {
  const slot = new Map(set.filaments.map((f, i) => [f.hex, i]));
  return set.mixes.map((mx) => {
    const comps = mx.hex.map((h) => slot.get(h)!);
    const q = periodLayers(mx.ratios);
    const period = q * LAYER_H;
    const m: ModelV2 = {
      family: 'v2',
      filaments: optics.map((o) => ({
        mut: [o.mu, o.mu, o.mu] as RGB,
        alb: [...o.alb] as RGB,
      })),
      ri: RI,
      interior: { kind: 'cavity' },
      layer: period,
      depth: SWATCH_DEPTH,
      blackModel: 'patch',
      dark: [],
      white: [],
    };
    if (d > 0) m.deposit = d;
    return solveRGB(m, { comps, ratios: mx.ratios }, geometryOf(period));
  });
}

export const labOf = (lin: RGB): Lab => linToLab(lin);
export const de00 = (a: Lab, b: Lab): number => deltaE00(a, b);

export const sha256 = (s: string): string =>
  createHash('sha256').update(s).digest('hex');
