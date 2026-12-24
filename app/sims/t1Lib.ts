// Test print T1 (project/test-prints/T1/): predictions of every unit under three models of the space under a top
// shell, and the pre-registered decision rule. Shared by t1_predict.sim.ts (writes the predictions before the print
// exists) and t1_score.sim.ts (applies the rule to the measurements later). Nothing here fits anything.
//
// Models of the interior under the 5-layer shell (all deterministic adding-doubling, `adPredict`):
//   planar   the current model: a free cavity, then the bottom shell of the backing recipe, then the base (no infill);
//   atomic   backing.ts with the 5 % infill as a homogenised medium (mu_t x density) over the cavity height;
//   enclosure enclosure.ts (fe15c07): net-radiation box (aperture, bottom shell, four walls) with the infill as a
//            random-sheet medium. The box is the inner footprint (unit side minus two wall depths) by the cavity height.
// Below the bottom shell of every cap unit lies the 1 mm K base, then paper (PAPER_R), as printed.
import { deltaE00, linToHex, linToLab, type RGB } from '../src/lib/color';
import { PAPER_R } from '../src/lib/calibration/v3/observations';
import {
  backingFor,
  enclosureBackingFor,
  topDepth,
} from '../src/lib/lightmodel/v2/backing';
import { adEnclosure } from '../src/lib/lightmodel/v2/ad';
import { adPredict } from '../src/lib/lightmodel/v2/hybrid';
import { DEFAULT_DEPOSIT } from '../src/lib/lightmodel/v2/model';
import { buildKernelInput } from '../src/lib/lightmodel/v2/predict';
import type {
  Backing,
  ModelV2,
  ObsGeometry,
  PrintGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import { shippedV2 } from './plateALib';

export const MODELS = ['planar', 'atomic', 'enclosure'] as const;
export type InteriorName = (typeof MODELS)[number];

// slots 1..5 = C M Y K W -> 0-based material indices
const C = 0,
  M = 1,
  Y = 2,
  K = 3,
  W = 4;
const solo = (m: number): RecipeRef => ({ comps: [m], ratios: [1] });
export const RECIPE = {
  Y: solo(Y),
  C: solo(C),
  M: solo(M),
  M30W70: { comps: [M, W], ratios: [0.3, 0.7] } as RecipeRef,
  Y30W70: { comps: [Y, W], ratios: [0.3, 0.7] } as RecipeRef,
};
/**
 * 'design' = the registered file (slot 3 yellow, slot 6 M30W70); 'printed' = Amendment 1 (the printer had magenta and
 * yellow swapped: slot 3 printed magenta, slot 6 printed Y30W70). Only the recipe of those units differs.
 */
export type T1Variant = 'design' | 'printed';

// print geometry of the file (t1_make.py): mm
export const LAYER = 0.2;
export const BASE_Z = 1.0; // K base
export const UNIT_W = 14;
export const CAV = { default: 10, low: 6, high: 18 };
export const BLOCK_H = 4; // K|W blocks under a tile
export const PAD_H = 5; // K and W pads
export const TILE_T = 1.0; // 5 layers

export const pgOf = (cavity: number, density = 0.05): PrintGeometry => {
  const top = 5 * LAYER;
  const bottom = 3 * LAYER;
  return {
    wallLoops: 3,
    lineWidth: 0.42,
    infillDensity: density,
    topShellLayers: 5,
    bottomShellLayers: 3,
    layer: LAYER,
    partThickness: top + cavity + bottom,
    // inner footprint of the box under the shell (side minus two wall depths)
    partWidth: UNIT_W - 2 * 3 * 0.42,
  };
};

/** The shipped optics (model_cone.json as v2, cavity interior) with the default deposit of the P3C. */
export const t1Model = (): ModelV2 => ({
  ...shippedV2(),
  deposit: DEFAULT_DEPOSIT,
});

/** The K base then paper under a backing chain: replaces the terminal bed of backing.ts. */
const KBASE: Backing = {
  kind: 'solid',
  material: K,
  thickness: BASE_Z,
  then: { kind: 'lambert', r: PAPER_R },
};
function withBase(b: Backing): Backing {
  switch (b.kind) {
    case 'lambert':
      return KBASE;
    case 'cavity':
    case 'infill':
    case 'enclosure':
    case 'solid':
      return { ...b, then: withBase(b.then) } as Backing;
    default:
      return b;
  }
}

const topGeom = (depth: number, backing: Backing): ObsGeometry => ({
  mode: 'top',
  theta: 0,
  psi: 0,
  depth,
  layer: LAYER,
  backing,
});
const lam = (r: number): Backing => ({ kind: 'lambert', r });

export type TileShell = 'Y' | 'C' | 'M30W70' | 'M' | 'Y30W70';
export interface CapUnit {
  label: string;
  /** recipe of the 5-layer shell */
  shell: keyof typeof RECIPE;
  /** recipe of the walls, bottom shell and infill under it */
  back: keyof typeof RECIPE;
  cavity: number;
  /** Which tile pair measures this shell */
  tile: TileShell;
  row: number;
}
export const CAP_UNITS: CapUnit[] = [
  {
    label: 'cap Y',
    shell: 'Y',
    back: 'Y',
    cavity: CAV.default,
    tile: 'Y',
    row: 0,
  },
  {
    label: 'cap C',
    shell: 'C',
    back: 'C',
    cavity: CAV.default,
    tile: 'C',
    row: 0,
  },
  {
    label: 'cap M30W70',
    shell: 'M30W70',
    back: 'M30W70',
    cavity: CAV.default,
    tile: 'M30W70',
    row: 0,
  },
  {
    label: 'cap Y cavity 6',
    shell: 'Y',
    back: 'Y',
    cavity: CAV.low,
    tile: 'Y',
    row: 0,
  },
  {
    label: 'cap Y cavity 18',
    shell: 'Y',
    back: 'Y',
    cavity: CAV.high,
    tile: 'Y',
    row: 0,
  },
  {
    label: 'swap Y cap over C',
    shell: 'Y',
    back: 'C',
    cavity: CAV.default,
    tile: 'Y',
    row: 1,
  },
];
export const TILES: { shell: TileShell; label: string }[] = [
  { shell: 'Y', label: 'tile Y over K|W' },
  { shell: 'C', label: 'tile C over K|W' },
  { shell: 'M30W70', label: 'tile M30W70 over K|W' },
];

/** Amendment 1: the units as printed (Y -> M, M30W70 -> Y30W70; C unchanged). Labels map as printed. */
const printedShell = (k: keyof typeof RECIPE): keyof typeof RECIPE =>
  k === 'Y' ? 'M' : k === 'M30W70' ? 'Y30W70' : k;
const printedLabel = (l: string): string =>
  l.replace('M30W70', 'Y30W70').replace(/\bY\b/g, 'M');
export const CAP_UNITS_PRINTED: CapUnit[] = CAP_UNITS.map((u) => ({
  ...u,
  label: printedLabel(u.label),
  shell: printedShell(u.shell),
  back: printedShell(u.back),
  tile: printedShell(u.tile) as TileShell,
}));
export const TILES_PRINTED: { shell: TileShell; label: string }[] = TILES.map(
  (t) => ({
    shell: printedShell(t.shell) as TileShell,
    label: printedLabel(t.label),
  }),
);
export const unitsOf = (v: T1Variant | undefined) =>
  v === 'printed' ? CAP_UNITS_PRINTED : CAP_UNITS;
export const tilesOf = (v: T1Variant | undefined) =>
  v === 'printed' ? TILES_PRINTED : TILES;

/** Interior backing of a cap unit under one of the three models. */
export function interiorBacking(u: CapUnit, model: InteriorName): Backing {
  const back = RECIPE[u.back];
  if (model === 'planar')
    return withBase(
      backingFor(pgOf(u.cavity, 0), 'top', back, { kind: 'cavity' }),
    );
  if (model === 'atomic')
    return withBase(
      backingFor(pgOf(u.cavity), 'top', back, { kind: 'cavity' }),
    );
  return withBase(enclosureBackingFor(pgOf(u.cavity), back));
}

const blockBacking = (m: number, thickness: number): Backing => ({
  kind: 'solid',
  material: m,
  thickness,
  then: KBASE,
});

export interface Mobius {
  A: number;
  B: number;
  C: number;
}
/** f(x) = A + B x / (1 - C x) from f at x = 0, 1/2, 1 (exact for a Lambert terminal, see t1 pre-registration). */
export function mobius(f0: number, fh: number, f1: number): Mobius {
  const d1 = f1 - f0;
  const dh = fh - f0;
  const Cc = (d1 - 2 * dh) / (d1 - dh);
  return { A: f0, B: d1 * (1 - Cc), C: Cc };
}
export const mobiusAt = (p: Mobius, x: number): number =>
  p.A + (p.B * x) / (1 - p.C * x);
export const mobiusInv = (p: Mobius, v: number): number => {
  const h = (v - p.A) / p.B;
  return h / (1 + p.C * h);
};

/** Channel-wise value of a recipe's geometry (AD). */
const val = (
  m: ModelV2,
  recipe: RecipeRef,
  geom: ObsGeometry,
): { value: RGB; exact: boolean; notes: string[] } =>
  adPredict(m, recipe, geom);

/** Response of a shell (recipe, depth) over a Lambert backing of reflectance x, per channel (A, B, C). */
export function responseOf(
  m: ModelV2,
  recipe: RecipeRef,
  depth: number,
): Mobius[] {
  const at = (x: number) => val(m, recipe, topGeom(depth, lam(x))).value;
  const v0 = at(0);
  const vh = at(0.5);
  const v1 = at(1);
  return [0, 1, 2].map((c) => mobius(v0[c], vh[c], v1[c]));
}

/**
 * Response of a shell over a backing seen through the shell's air interface (the interior of a cap unit), per channel,
 * as a function of the Lambert reflectance x of everything beyond that interface: f_g(x) = A + B x / (1 - C x). The
 * same one-sided interface (rd = ri, ru = 0) the enclosure backing uses; three points come from enclosures of
 * unbounded size, no height, no infill, over a Lambert bed r = 0.1, 0.5, 0.95: there the enclosure's own Lambert
 * reflectance is the x of that point (adEnclosure) and its AD value the f_g at x (exact: a rank one change of the
 * lower operator makes f_g linear fractional in x).
 */
export function gapResponseOf(
  m: ModelV2,
  recipe: RecipeRef,
  depth: number,
): Mobius[] {
  const pts = [0.1, 0.5, 0.95].map((r) => {
    const backing: Backing = {
      kind: 'enclosure',
      recipe,
      size: 1e6,
      height: 1,
      wallDepth: 0.1,
      bottomDepth: 0,
      density: 0,
      lineWidth: 0.42,
      then: lam(r),
    };
    const geom = topGeom(depth, backing);
    const v = val(m, recipe, geom).value;
    const x = [0, 1, 2].map((c) =>
      adEnclosure(
        buildKernelInput(m, recipe, geom, c, 1, 0).input,
        backing as never,
      ),
    );
    return { v, x };
  });
  return [0, 1, 2].map((c) => {
    // f = A + B x / (1 - C x)  <=>  f = a + b x + C x f with a = A, b = B - A C: linear in (a, b, C)
    const rows = pts.map((p) => [1, p.x[c], p.x[c] * p.v[c], p.v[c]]);
    const s3 = solve3(rows);
    return { A: s3.A, B: s3.B + s3.A * s3.C, C: s3.C };
  });
}
function solve3(r: number[][]): Mobius {
  const a = r.map((x) => [...x]);
  for (let i = 0; i < 3; i++) {
    let p = i;
    for (let j = i + 1; j < 3; j++)
      if (Math.abs(a[j][i]) > Math.abs(a[p][i])) p = j;
    [a[i], a[p]] = [a[p], a[i]];
    for (let j = i + 1; j < 3; j++) {
      const f = a[j][i] / a[i][i];
      for (let k = i; k < 4; k++) a[j][k] -= f * a[i][k];
    }
  }
  const out = [0, 0, 0];
  for (let i = 2; i >= 0; i--) {
    let t = a[i][3];
    for (let k = i + 1; k < 3; k++) t -= a[i][k] * out[k];
    out[i] = t / a[i][i];
  }
  return { A: out[0], B: out[1], C: out[2] };
}

export interface UnitPrediction {
  label: string;
  row: number;
  shell: string;
  back: string;
  cavity: number;
  models: Record<
    InteriorName,
    {
      /** AD value on the model's footing, linear RGB */
      value: number[];
      /** Lambert-equivalent terminal reflectance seen by the shell, per channel */
      terminal: number[];
      lab: number[];
      hex: string;
      /** q = (v - RK) / (RW - RK) */
      q: number[];
      exact: boolean;
    }
  >;
}
export interface T1Predictions {
  /** absent = the registered design; 'printed' = Amendment 1 */
  variant?: T1Variant;
  note: string;
  model: { source: string; deposit: number; ri: number };
  pads: { K: number[]; W: number[] };
  /**
   * Per shell recipe: the response over a Lambert backing in contact with the shell (the tiles on the blocks), the
   * response through the shell's air interface (the cap units), and the Lambert equivalents of the K and W blocks
   * under that shell (xK, xW: the x at which the contact response gives the model's tile-over-K / tile-over-W value).
   */
  shells: Record<
    string,
    { contact: Mobius[]; gap: Mobius[]; xK: number[]; xW: number[] }
  >;
  tiles: Record<
    string,
    { overK: number[]; overW: number[]; qK: number[]; qW: number[] }
  >;
  units: UnitPrediction[];
  /** enclosure terminal from the inverted shell response against adEnclosure's own Lambert value (consistency) */
  enclosureConsistency: { maxAbsDiff: number };
}

const r5 = (v: number) => v;

/** Predictions of every unit of T1 under the three interior models. */
export function predictT1(
  m: ModelV2 = t1Model(),
  variant: T1Variant = 'design',
): T1Predictions {
  const pad = (mat: number) =>
    val(m, solo(mat), topGeom(0, blockBacking(mat, PAD_H))).value;
  const RK = pad(K);
  const RW = pad(W);
  const shells: T1Predictions['shells'] = {};
  const tiles: T1Predictions['tiles'] = {};
  for (const t of tilesOf(variant)) {
    const rec = RECIPE[t.shell];
    const tileOver = (mat: number) =>
      val(m, rec, topGeom(TILE_T, blockBacking(mat, BLOCK_H))).value;
    const overK = tileOver(K);
    const overW = tileOver(W);
    const contact = responseOf(m, rec, TILE_T);
    shells[t.shell] = {
      contact,
      gap: gapResponseOf(m, rec, TILE_T),
      xK: [0, 1, 2].map((c) => mobiusInv(contact[c], overK[c])),
      xW: [0, 1, 2].map((c) => mobiusInv(contact[c], overW[c])),
    };
    tiles[t.shell] = {
      overK: overK.map(r5),
      overW: overW.map(r5),
      qK: [0, 1, 2].map((c) => r5((overK[c] - RK[c]) / (RW[c] - RK[c]))),
      qW: [0, 1, 2].map((c) => r5((overW[c] - RK[c]) / (RW[c] - RK[c]))),
    };
  }
  let maxDiff = 0;
  const units: UnitPrediction[] = unitsOf(variant).map((u) => {
    const out = {} as UnitPrediction['models'];
    for (const mo of MODELS) {
      const backing = interiorBacking(u, mo);
      const geom = topGeom(topDepth(pgOf(u.cavity)), backing);
      const r = val(m, RECIPE[u.shell], geom);
      const resp = shells[u.shell].gap;
      const terminal = [0, 1, 2].map((c) => mobiusInv(resp[c], r.value[c]));
      if (mo === 'enclosure')
        for (let c = 0; c < 3; c++) {
          if (resp[c].B < 0.05) continue; // diagnostic only where the shell is sensitive to its backing
          const inp = buildKernelInput(m, RECIPE[u.shell], geom, c, 1, 0).input;
          const e = adEnclosure(inp, backing as never);
          maxDiff = Math.max(maxDiff, Math.abs(e - terminal[c]));
        }
      out[mo] = {
        value: r.value.map(r5),
        terminal: terminal.map(r5),
        lab: linToLab(safe(r.value)).map((v) => +v.toFixed(2)),
        hex: linToHex(r.value),
        q: [0, 1, 2].map((c) => r5((r.value[c] - RK[c]) / (RW[c] - RK[c]))),
        exact: r.exact,
      };
    }
    return {
      label: u.label,
      row: u.row,
      shell: u.shell,
      back: u.back,
      cavity: u.cavity,
      models: out,
    };
  });
  return {
    ...(variant === 'printed' ? { variant } : {}),
    note:
      variant === 'printed'
        ? 'T1 predictions AMENDED (Amendment 1): recipes as printed (slot 3 printed magenta, slot 6 printed Y30W70); same code, optics, deposit and rule as predictions.json. AD values on the model footing (the K and W pad predictions are RK and RW).'
        : 'T1 predictions, shipped optics (model_cone.json as v2, cavity interior) with the default deposit; AD values on the model footing (the K and W pad predictions are RK and RW).',
    model: { source: 'model_cone.json', deposit: DEFAULT_DEPOSIT, ri: m.ri },
    pads: { K: RK.map(r5), W: RW.map(r5) },
    shells,
    tiles,
    units,
    enclosureConsistency: { maxAbsDiff: maxDiff },
  };
}

const safe = (v: RGB): RGB => v.map((x) => Math.max(x, 1e-4)) as RGB;
const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  const n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
};

// ---------------------------------------------------------------- measurements and the decision rule
/**
 * Measured raw readings, linear RGB per window (any common scale: the pair normalisation removes it):
 *   rows[row] = { K, W }  the K and W pad of that row (means)
 *   samples[label] = { mean, se } of 'cap ...' / 'swap ...' units, and of the tile windows 'tile Y K' and 'tile Y W'
 *   (the tile over the K half and over the W half, windows inset 3 mm from the seam and 1.5 mm from the outer edge);
 *   se = standard error of the window mean (pixel sd / sqrt(effective pixels)), same scale as the mean.
 */
export interface T1Measured {
  rows: Record<string, { K: number[]; W: number[] }>;
  samples: Record<string, { mean: number[]; se: number[] }>;
}
/** Shadow flags (preregistration Amendment 1): unit labels flagged, and the row indices whose K or W pad is flagged. */
export interface T1Excluded {
  units: string[];
  rows: number[];
}
export interface T1Score {
  units: {
    label: string;
    /** x_eff per channel (model free) and whether the channel is informative (see the rule, step 5) */
    xEff: number[];
    included: boolean[];
    err: Record<InteriorName, number[]>;
    dE00: Record<InteriorName, number>;
  }[];
  /** PRIMARY: median absolute error of the terminal reflectance over the included cap units and channels */
  medianAbsErr: Record<InteriorName, number>;
  /** the same median over all 18 unit-channel pairs, reported only */
  medianAbsErrAll: Record<InteriorName, number>;
  /** secondary, reported only: median dE00 of predicted vs measured cap colour over the cap units */
  medianDE00: Record<InteriorName, number>;
  included: number;
  chosen: InteriorName;
  /** units not scored because of the shadow flags (Amendment 1); empty when none */
  skippedUnits: string[];
}

/**
 * The primary decision rule (project/test-prints/T1/preregistration.md).
 *  1. Footing: v = RK + q (RW - RK), q = (raw - rawK) / (rawW - rawK) with the K and W pads of the unit's row.
 *  2. Shell operators (adding-doubling of the shipped optics, the 1 mm shell of the tile = the cap's 5 layers): the
 *     response over a Lambert backing in contact, f_c(x) = A + B x / (1 - C x) (the tiles on the blocks), and through
 *     the shell's air interface, f_g (the cap units). Lambert equivalents xK, xW of the blocks: f_c(x) = the model's
 *     tile value.
 *  3. The tile pair corrects the shell with two numbers: v = A + d + s (f(x) - A), A = f_c(0): d the top reflection
 *     offset, s the scale of the transmission product. Solve s, d from f_c at xK and xW and the measured tile values.
 *  4. x_eff = f_g^-1(A + (v_cap - A - d) / s) per channel: the effective cavity reflectance, model free.
 *  5. A unit-channel pair counts only if the data can place x_eff inside the physical range: s is above zero at
 *     95 % (1.96 se_s from the two tile windows) and the corners of the 95 % intervals of the cap value (1.96 se_v)
 *     and of s map to an x range shorter than 1 (the span of the physical range).
 *  6. Each model's terminal x_m (predictT1) against x_eff; error |x_m - x_eff|; median over the counted pairs.
 *  7. The model with the lowest median is chosen. No other threshold, no tie rule.
 */
export function scoreT1(
  P: T1Predictions,
  meas: T1Measured,
  excluded?: T1Excluded,
): T1Score {
  const rowOf = (row: number) => meas.rows[String(row)];
  const scale = (row: number, c: number) =>
    (P.pads.W[c] - P.pads.K[c]) / (rowOf(row).W[c] - rowOf(row).K[c]);
  const foot = (row: number, raw: number[]): number[] =>
    [0, 1, 2].map(
      (c) => P.pads.K[c] + (raw[c] - rowOf(row).K[c]) * scale(row, c),
    );
  const rowOfTile = 1;
  const flagged = new Set(excluded?.units ?? []);
  const rowsOut = new Set(excluded?.rows ?? []);
  const capUnits = unitsOf(P.variant);
  // Amendment 1: a window flagged as shadowed is excluded; a flagged reference pad drops its row; the tile pair and
  // every unit are normalised on row index 1 (the tile row), so that row out drops everything
  const dropped = (u: (typeof capUnits)[number]) =>
    rowsOut.has(u.row) ||
    rowsOut.has(rowOfTile) ||
    flagged.has(u.label) ||
    flagged.has(`tile ${u.tile}`);
  const skippedUnits = capUnits.filter(dropped).map((u) => u.label);
  const units = P.units.flatMap((up, i) => {
    const u = capUnits[i];
    if (dropped(u)) return [];
    const sh = P.shells[u.tile];
    const tK = meas.samples[`tile ${u.tile} K`];
    const tW = meas.samples[`tile ${u.tile} W`];
    const vK = foot(rowOfTile, tK.mean);
    const vW = foot(rowOfTile, tW.mean);
    const cap = meas.samples[u.label];
    const vCap = foot(u.row, cap.mean);
    const xEff: number[] = [];
    const included: boolean[] = [];
    for (let c = 0; c < 3; c++) {
      const fc = (x: number) => mobiusAt(sh.contact[c], x);
      const A0 = sh.contact[c].A;
      // shell correction: top offset delta and transmission product scale s (two numbers, two tiles)
      const s = (vW[c] - vK[c]) / (fc(sh.xW[c]) - fc(sh.xK[c]));
      const delta = vK[c] - A0 - s * (fc(sh.xK[c]) - A0);
      // cap: v = A0 + delta + s (f_g(x) - A0)
      const fg = (v: number) => A0 + (v - A0 - delta) / s;
      xEff.push(mobiusInv(sh.gap[c], fg(vCap[c])));
      // 95 % corners: the cap value by +-1.96 se_v, the scale s by +-1.96 se_s (from the tile windows' se)
      const sev = Math.abs(cap.se[c] * scale(u.row, c));
      const seK = Math.abs(tK.se[c] * scale(rowOfTile, c));
      const seW = Math.abs(tW.se[c] * scale(rowOfTile, c));
      const ses = Math.hypot(seK, seW) / Math.abs(fc(sh.xW[c]) - fc(sh.xK[c]));
      const xs: number[] = [];
      for (const ds of [-1.96, 1.96])
        for (const dv of [-1.96, 1.96]) {
          const s2 = s + ds * ses;
          const d2 = vK[c] - A0 - s2 * (fc(sh.xK[c]) - A0);
          xs.push(
            mobiusInv(sh.gap[c], A0 + (vCap[c] + dv * sev - A0 - d2) / s2),
          );
        }
      const width = Math.max(...xs) - Math.min(...xs);
      included.push(s - 1.96 * ses > 0 && Number.isFinite(width) && width < 1);
    }
    const err = {} as Record<InteriorName, number[]>;
    const dE00 = {} as Record<InteriorName, number>;
    for (const mo of MODELS) {
      err[mo] = [0, 1, 2].map((c) =>
        Math.abs(up.models[mo].terminal[c] - xEff[c]),
      );
      dE00[mo] = deltaE00(
        linToLab(safe(up.models[mo].value as RGB)),
        linToLab(safe(vCap as RGB)),
      );
    }
    return [{ label: up.label, xEff, included, err, dE00 }];
  });
  if (!units.length) throw new Error('every unit is excluded');
  const medianAbsErr = {} as Record<InteriorName, number>;
  const medianAbsErrAll = {} as Record<InteriorName, number>;
  const medianDE00 = {} as Record<InteriorName, number>;
  for (const mo of MODELS) {
    medianAbsErr[mo] = median(
      units.flatMap((u) => u.err[mo].filter((_, c) => u.included[c])),
    );
    medianAbsErrAll[mo] = median(units.flatMap((u) => u.err[mo]));
    medianDE00[mo] = median(units.map((u) => u.dE00[mo]));
  }
  const chosen = [...MODELS].sort(
    (a, b) => medianAbsErr[a] - medianAbsErr[b],
  )[0];
  return {
    units,
    medianAbsErr,
    medianAbsErrAll,
    medianDE00,
    included: units.reduce((n, u) => n + u.included.filter(Boolean).length, 0),
    chosen,
    skippedUnits,
  };
}

/** Measured readings a model would give exactly (for the rule's self-test): raw = rawK + q (rawW - rawK). */
export function syntheticMeasured(
  P: T1Predictions,
  mo: InteriorName,
  rawK = [0.03, 0.04, 0.05],
  rawW = [0.8, 0.82, 0.78],
  se = 0.002,
): T1Measured {
  const raw = (q: number[]) => ({
    mean: q.map((x, c) => rawK[c] + x * (rawW[c] - rawK[c])),
    se: [se, se, se],
  });
  const samples: T1Measured['samples'] = {};
  for (const up of P.units) samples[up.label] = raw(up.models[mo].q);
  for (const t of tilesOf(P.variant)) {
    samples[`tile ${t.shell} K`] = raw(P.tiles[t.shell].qK);
    samples[`tile ${t.shell} W`] = raw(P.tiles[t.shell].qW);
  }
  return {
    rows: { '0': { K: rawK, W: rawW }, '1': { K: rawK, W: rawW } },
    samples,
  };
}

/**
 * Readings of a model's cap values and tile values after a shell error that the tile pair is meant to absorb:
 * v -> A + d + s (v - A) with A = f_c(0) of the unit's shell (the rule's own two-number family), for caps and tiles.
 */
export function distortedMeasured(
  P: T1Predictions,
  mo: InteriorName,
  s: number,
  d: number,
  rawK = [0.03, 0.04, 0.05],
  rawW = [0.8, 0.82, 0.78],
  se = 0.002,
): T1Measured {
  const raw = (v: number[], shell: string) => ({
    mean: v.map((x, c) => {
      const A = P.shells[shell].contact[c].A;
      const vd = A + d + s * (x - A);
      const q = (vd - P.pads.K[c]) / (P.pads.W[c] - P.pads.K[c]);
      return rawK[c] + q * (rawW[c] - rawK[c]);
    }),
    se: [se, se, se],
  });
  const samples: T1Measured['samples'] = {};
  for (const up of P.units)
    samples[up.label] = raw(up.models[mo].value, up.shell);
  for (const t of tilesOf(P.variant)) {
    samples[`tile ${t.shell} K`] = raw(P.tiles[t.shell].overK, t.shell);
    samples[`tile ${t.shell} W`] = raw(P.tiles[t.shell].overW, t.shell);
  }
  return {
    rows: { '0': { K: rawK, W: rawW }, '1': { K: rawK, W: rawW } },
    samples,
  };
}
