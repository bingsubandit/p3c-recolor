// Helper for robustness_pixelfree.sim.ts: the IMG_2751 stored medians, the perturbation factors applied to
// them, the app's normalisation (measure.ts normalizeLin), the in-browser fit (calibrate.ts fitAll) and the
// 500 fixed seeded recipes used to compare predictions.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  deltaE00,
  linToLab,
  linearToSrgb,
  srgbToLinear,
  type RGB,
} from '../src/lib/color';
import {
  normalizeLin,
  DEFAULT_BLACK_BASE,
} from '../src/lib/calibration/measure';
import {
  fitAll,
  type FitOptions,
  type Observation,
} from '../src/lib/lightmodel/calibrate';
import {
  cloneModel,
  modelFromJson,
  predict,
  type Model,
  type ModelJson,
} from '../src/lib/lightmodel/model';
import modelJson from '../tests/fixtures/historical/model_cone.json';

export const shipped = (): Model => modelFromJson(modelJson as ModelJson);

const SLOT: Record<string, number> = { C: 0, M: 1, Y: 2, K: 3, W: 4 };

/** Same parser as tools/bench.py parse_mix (only the forms present in the IMG_2751 rows). */
function parseMix(text: string): [string, number][] | null {
  const t = text.trim();
  let m = /^([CMYKW])\+([CMYKW]) (\d+)%([CMYKW])$/.exec(t);
  if (m) {
    const p = Number(m[3]) / 100;
    return [m[1], m[2]].map((k) => [k, k === m![4] ? p : 1 - p]);
  }
  m = /^([CMYKW])\+([CMYKW]) (\d+)\/(\d+)$/.exec(t);
  if (m)
    return [
      [m[1], Number(m[3]) / 100],
      [m[2], Number(m[4]) / 100],
    ];
  if (t === 'C+M+Y equal')
    return [
      ['C', 1 / 3],
      ['M', 1 / 3],
      ['Y', 1 / 3],
    ];
  if (/^[CMYKW]$/.test(t)) return [[t, 1]];
  return null;
}

export interface Swatch {
  id: string;
  row: 1 | 2 | 3;
  recipe: string;
  srgb: RGB; // raw stored medians, 0..255 (decoded as plain sRGB; they are Display P3 pixels)
  slots?: number[]; // fit observation (absent: reference or wall swatch)
  ratios?: number[];
  role: 'obs' | 'white' | 'black' | 'other';
}

export function loadSwatches(): Swatch[] {
  const root = resolve(process.cwd(), '..');
  const rows = JSON.parse(
    readFileSync(resolve(root, 'data/measurements/measurements.json'), 'utf8'),
  ) as {
    print: string;
    photo: string;
    swatch: string;
    recipe: string;
    measured: { srgb: number[] };
  }[];
  const out: Swatch[] = [];
  for (const r of rows) {
    if (r.print !== 'P3C model test print' || r.photo !== 'IMG_2751 (overhead)')
      continue;
    const m = /^Row (\d) \(\w+\) #(\d+)$/.exec(r.swatch)!;
    const row = Number(m[1]) as 1 | 2 | 3;
    const num = Number(m[2]);
    const mix = parseMix(r.recipe);
    const isWhiteRef = (row === 1 && num === 5) || (row !== 1 && num === 13);
    const sw: Swatch = {
      id: r.swatch,
      row,
      recipe: r.recipe,
      srgb: r.measured.srgb as RGB,
      role: 'other',
    };
    if (isWhiteRef) sw.role = 'white';
    else if (mix && r.recipe === 'W') sw.role = 'other';
    else if (mix) {
      sw.role = 'obs';
      sw.slots = mix.map(([k]) => SLOT[k]);
      sw.ratios = mix.map(([, q]) => q);
    }
    if (row === 1 && num === 4) sw.role = 'obs'; // K pure doubles as the row-1 black reference
    out.push(sw);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Factors. Each maps one stored sRGB triple (0..255) to the value the perturbed camera would have stored.
// Per-channel monotone maps commute with the patch median (median of mapped = mapped median), so applying
// them to the stored medians is exact; the P3 matrix mixes channels and is an approximation.

export type Perturb = (v: RGB) => RGB;
const enc = (x: number) => 255 * linearToSrgb(Math.min(1, Math.max(0, x)));
const dec = (x: number) => srgbToLinear(x / 255);
const clamp255 = (x: number) => Math.min(255, Math.max(0, x));

export const identity: Perturb = (v) => [...v] as RGB;

/** Power law on the encoded value (s' = s^g about sRGB, g<1 brightens). */
export const gamma =
  (g: number): Perturb =>
  (v) =>
    v.map((x) => 255 * Math.pow(x / 255, g)) as RGB;

/** Blend with smoothstep: a>0 more contrast (S-curve), a<0 flatter. s' = (1-a) s + a smoothstep(s). */
export const sCurve =
  (a: number): Perturb =>
  (v) =>
    v.map((x) => {
      const s = x / 255;
      const ss = s * s * (3 - 2 * s);
      return 255 * ((1 - a) * s + a * ss);
    }) as RGB;

/** Black lift (dn>0: dn' = dn + (255 - dn) * L/255) or crush (dn<0: values below |L| clip to 0). */
export const toe =
  (dn: number): Perturb =>
  (v) =>
    v.map((x) =>
      dn >= 0
        ? clamp255(dn + (x * (255 - dn)) / 255)
        : clamp255(((x + dn) * 255) / (255 + dn)),
    ) as RGB;

/** Linear gain 2^ev, clipped at 255 after re-encoding. */
export const exposure =
  (ev: number): Perturb =>
  (v) =>
    v.map((x) => clamp255(enc(dec(x) * Math.pow(2, ev)))) as RGB;

/** von Kries residual: linear R gain 1+k d, B gain 1-k d, k = 0.0125 per "degree" (1 deg ~ 100 K CCT, from memory). */
export const WB_PER_DEG = 0.0125;
export const whiteBalance =
  (deg: number): Perturb =>
  (v) => {
    const g = [1 + WB_PER_DEG * deg, 1, 1 - WB_PER_DEG * deg];
    return v.map((x, c) => clamp255(enc(dec(x) * g[c]))) as RGB;
  };

/** Display P3 -> linear sRGB (D65), standard matrices (CSS Color 4). */
const P3_TO_SRGB = [
  [1.2249401, -0.2249404, 0],
  [-0.0420569, 1.0420571, 0],
  [-0.0196376, -0.0786361, 1.0982735],
];
/** Treat the stored pixels as Display P3 (same transfer curve) and express them in sRGB primaries. */
export const p3Decode: Perturb = (v) => {
  const lin = v.map(dec);
  return P3_TO_SRGB.map((row) =>
    clamp255(
      enc(Math.max(1e-6, row[0] * lin[0] + row[1] * lin[1] + row[2] * lin[2])),
    ),
  ) as RGB;
};

export const chain =
  (...ps: Perturb[]): Perturb =>
  (v) =>
    ps.reduce((x, p) => p(x), v);

// ---------------------------------------------------------------------------------------------

export type NormKind = 'white' | 'kw1';

/** Observations as the app would build them: row-level references (white x0.85; kw1: row 1 also uses its K nub). */
export function observations(
  sw: Swatch[],
  p: Perturb,
  norm: NormKind,
): Observation[] {
  const lin = (s: Swatch) => p(s.srgb).map((x) => srgbToLinear(x / 255)) as RGB;
  const obs: Observation[] = [];
  for (const row of [1, 2, 3] as const) {
    const rs = sw.filter((s) => s.row === row);
    const white = lin(rs.find((s) => s.role === 'white')!);
    const kNub = row === 1 ? rs.find((s) => s.recipe === 'K') : undefined;
    const useKw = norm === 'kw1' && kNub;
    for (const s of rs.filter((x) => x.role === 'obs')) {
      const raw = lin(s);
      const measuredLin = useKw
        ? normalizeLin(raw, 'kw', {
            white,
            black: lin(kNub!),
            whiteBase: [0.85, 0.85, 0.85],
            blackBase: DEFAULT_BLACK_BASE,
          })
        : normalizeLin(raw, 'white', { white, whiteBase: [0.85, 0.85, 0.85] });
      obs.push({
        slots: s.slots!,
        ratios: s.ratios!,
        angle: 90,
        measuredLin,
      });
    }
  }
  return obs;
}

export function runFit(
  start: Model,
  obs: Observation[],
  seed: number,
  extra: Partial<FitOptions> = {},
): Model {
  return fitAll(start, obs, { photons: 4000, seed, ...extra }).model;
}

// ---------------------------------------------------------------------------------------------
// 500 fixed recipes (mulberry32 seed 20261204): 2-4 filaments of CMYKW, ratios in 5% steps.

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export interface Recipe {
  slots: number[];
  ratios: number[];
}
export function randomRecipes(n = 500): Recipe[] {
  const rnd = mulberry32(20261204);
  const out: Recipe[] = [];
  while (out.length < n) {
    const k = 2 + Math.floor(rnd() * 3);
    const pool = [0, 1, 2, 3, 4];
    const slots: number[] = [];
    for (let i = 0; i < k; i++)
      slots.push(pool.splice(Math.floor(rnd() * pool.length), 1)[0]);
    slots.sort((a, b) => a - b);
    // 20 units of 5%: each component gets at least one
    const units = Array(k).fill(1);
    for (let i = k; i < 20; i++) units[Math.floor(rnd() * k)]++;
    out.push({ slots, ratios: units.map((u: number) => u / 20) });
  }
  return out;
}

/** Linear RGB prediction for each recipe at each angle (common random numbers: same seeds for every model). */
export function predictAll(
  m: Model,
  recipes: Recipe[],
  angles: number[],
  photons: number,
): RGB[][] {
  return angles.map((a) =>
    recipes.map((r, i) => predict(m, r.slots, r.ratios, a, photons, 100 + i)),
  );
}

export function deltaTable(a: RGB[][], b: RGB[][]): number[][] {
  return a.map((row, ai) =>
    row.map((x, i) => deltaE00(linToLab(x), linToLab(b[ai][i]))),
  );
}

export const quantile = (xs: number[], q: number) => {
  const s = [...xs].sort((x, y) => x - y);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  return s[lo] + (s[Math.min(lo + 1, s.length - 1)] - s[lo]) * (i - lo);
};

/** Per filament and channel: log ratio of mut and difference of albedo, perturbed vs reference. */
export function opticsDiff(a: Model, ref: Model) {
  return a.filaments.map((f, i) => ({
    dlogMut: f.mut.map((x, c) => Math.log(x / ref.filaments[i].mut[c])),
    dAlb: f.alb.map((x, c) => x - ref.filaments[i].alb[c]),
  }));
}

export { cloneModel };
