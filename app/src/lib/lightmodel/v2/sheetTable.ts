/**
 * R and T of a free uniform sheet behind a refracting surface (n = FORM_INDEX, air on both sides), for every filament,
 * mix and thickness at once: in adding-doubling they depend only on the optical depth tau = mut x mm and the albedo, so
 * one table over (tau, alb) replaces a table per wall (project/research/transparency-control-2026-12.md, step 2). The
 * conventions are those of slabTable.ts: camera cone at normal incidence, R over black without the front gloss, T all
 * that leaves the far face. Nodes are computed when first read (about 0.7 ms each) and kept; `fillSheetTable` computes
 * the rest.
 *
 * Interpolation is bilinear in the node index, ln tau and s = sqrt(1 - alb) (R is smooth in s near a pure scatterer,
 * not in alb). The unscattered light is exact Bouguer and Fresnel, so it is taken off the nodes and added at the asked
 * tau.
 */
import type { RGB } from '../../color';
import { FORM_INDEX } from '../../seeThrough';
import { fresnelAir } from '../../internalReflectance';
import { adValue } from './ad';
import { slabInput, type SlabOptics } from './slabTable';

export const SHEET_ALBEDOS = 56;
export const SHEET_DEPTHS = 48;
/** first and last optical depth past 0: below the first a sheet is its two surfaces, past the last nothing changes */
const TAU_1 = 0.005;
const TAU_MAX = 500;
const RATIO = (TAU_MAX / TAU_1) ** (1 / (SHEET_DEPTHS - 2));

export const sheetDepth = (i: number): number =>
  i === 0 ? 0 : TAU_1 * RATIO ** (i - 1);
export const sheetAlbedo = (j: number): number =>
  1 - (j / (SHEET_ALBEDOS - 1)) ** 2;

/** The unscattered light of the sheet, all echoes between its faces summed: straight through, and back. */
function direct(tau: number): { t: number; r: number } {
  const f = fresnelAir(FORM_INDEX, 1);
  const q = Math.exp(-tau);
  const e = (1 - f) / (1 - f * f * q * q);
  return { t: e * (1 - f) * q, r: e * (1 - f) * f * q * q };
}

/** R and T of one sheet by adding-doubling. */
export function exactSheet(tau: number, alb: number): { r: number; t: number } {
  const o = {
    mut: [1, 1, 1] as RGB,
    alb: [alb, alb, alb] as RGB,
    n: FORM_INDEX,
    ri: 0,
  };
  // a zero depth is the two surfaces alone; the kernel needs a positive one
  const mm = Math.max(tau, 1e-9);
  return {
    r: adValue(slabInput(o, mm, 0, 'r')).value,
    t: adValue(slabInput(o, mm, 0, 't')).diffuser!.ts,
  };
}

/** scattered R and T per node, NaN until computed */
const nodes = new Float64Array(SHEET_DEPTHS * SHEET_ALBEDOS * 2).fill(NaN);

function node(i: number, j: number): number {
  const k = (i * SHEET_ALBEDOS + j) * 2;
  if (Number.isNaN(nodes[k])) {
    const tau = sheetDepth(i);
    const v = exactSheet(tau, sheetAlbedo(j));
    const d = direct(Math.max(tau, 1e-9));
    nodes[k] = v.r - d.r;
    nodes[k + 1] = v.t - d.t;
  }
  return k;
}

export function fillSheetTable(): void {
  for (let i = 0; i < SHEET_DEPTHS; i++)
    for (let j = 0; j < SHEET_ALBEDOS; j++) node(i, j);
}

export function sheetAt(tau: number, alb: number): { r: number; t: number } {
  const x = Math.min(
    SHEET_DEPTHS - 1,
    tau <= TAU_1
      ? Math.max(0, tau) / TAU_1
      : 1 + Math.log(tau / TAU_1) / Math.log(RATIO),
  );
  const y = Math.sqrt(Math.min(1, Math.max(0, 1 - alb))) * (SHEET_ALBEDOS - 1);
  const i = Math.min(SHEET_DEPTHS - 2, Math.floor(x));
  const j = Math.min(SHEET_ALBEDOS - 2, Math.floor(y));
  const d = direct(Math.max(0, tau));
  const out = { r: d.r, t: d.t };
  for (const [a, wa] of [
    [i, 1 - (x - i)],
    [i + 1, x - i],
  ])
    for (const [b, wb] of [
      [j, 1 - (y - j)],
      [j + 1, y - j],
    ]) {
      const w = wa * wb;
      // a node without weight need not be computed
      if (!w) continue;
      const k = node(a, b);
      out.r += w * nodes[k];
      out.t += w * nodes[k + 1];
    }
  return out;
}

/** R and T of a wall of one optics `mm` thick, read from the sheet table; `o.n` must be its refracting surface. */
export function sheetSlab(
  o: Pick<SlabOptics, 'mut' | 'alb'>,
  mm: number,
): { r: RGB; t: RGB } {
  const at = [0, 1, 2].map((c) => sheetAt(o.mut[c] * mm, o.alb[c]));
  return {
    r: at.map((v) => v.r) as RGB,
    t: at.map((v) => v.t) as RGB,
  };
}

/**
 * The transparency of a part, percent: 100 x (1 - Y over black / Y over white), 100 less the contrast-ratio opacity of
 * paper testing (TAPPI T 425), from its linear colours over the two.
 */
export function sheetPercent(overWhite: RGB, overBlack: RGB): number {
  const y = (v: RGB) => 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
  const white = y(overWhite);
  return white > 0
    ? 100 * Math.max(0, Math.min(1, 1 - y(overBlack) / white))
    : 0;
}
