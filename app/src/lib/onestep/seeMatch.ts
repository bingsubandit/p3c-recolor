// The match of a transparent part (project/research/transparency-control-2026-12.md, section 3). The colours of a
// mix at a part's thickness come from the sheet table (design step 2) through `SheetOf`.
import { deltaE00, linToLab, linToXyz, type Lab, type RGB } from '../color';
import { seeCandidates } from '../optimizer';
import { PRINT_TOLERANCE_DE } from '../matchLevel';
import type { Recipe } from '../types';

/** A part of one mix: its colour over white and over black, linear sRGB on the scale of the mix colours. */
export interface SheetPair {
  white: RGB;
  black: RGB;
}

/** `mm` is the part's thickness, `chordMm` its mean chord 4 V / S. */
export type SheetOf = (
  recipe: Recipe,
  mm: number,
  chordMm: number,
) => SheetPair;

export interface SeeWish {
  /** wanted transparency, percent */
  percent: number;
  mm: number;
  chord: number;
}

/** 100 (1 - Y over black / Y over white): 100 less the contrast ratio. */
export function sheetPercent({ white, black }: SheetPair): number {
  const w = linToXyz(white)[1];
  return w > 0 ? 100 * Math.min(1, Math.max(0, 1 - linToXyz(black)[1] / w)) : 0;
}

/**
 * What is wanted: an ideal pane that shows `target` over white and is `percent` transparent without any haze or
 * gloss, so over black it shows the share 1 - percent / 100 of it (its contrast ratio). The match measures a mix
 * against this, and every swatch and the Model view draw it.
 */
export const wantedPair = (target: RGB, percent: number): SheetPair => ({
  white: target,
  black: target.map((v) => v * (1 - percent / 100)) as RGB,
});

const overBlack = (target: RGB, percent: number) =>
  linToLab(wantedPair(target, percent).black);

/** dE00 over black between two panes of the colour `target` that differ only in their percentage. */
export const percentDistance = (target: RGB, a: number, b: number): number =>
  deltaE00(overBlack(target, a), overBlack(target, b));

/** Whether the two percentages of a part of the colour `target` look different (design section 3). */
export const visiblyOff = (target: RGB, wish: number, reached: number) =>
  percentDistance(target, wish, reached) > PRINT_TOLERANCE_DE;

export interface SeeRow {
  /** distance of each mix to the wish */
  d: number[];
  /** transparency of each mix, percent */
  percent: number[];
  /** dE00 of each mix's colour over white to the wanted colour */
  colour: number[];
  /** the least and the most transparent any mix gets */
  lo: number;
  hi: number;
}

/**
 * Distances of the mixes `pairs` to a part that should be `target` over white and `wish` percent transparent. The
 * wish is first moved into the range the mixes reach. The second term is the visible difference, over black, between
 * two panes of the wanted colour that differ only in their percentage; the two terms add as dE00 adds its own parts.
 * `range` pins the range when `pairs` are not all the mixes.
 */
export function seeRow(
  target: Lab,
  targetLin: RGB,
  wish: number,
  pairs: readonly SheetPair[],
  range?: { lo: number; hi: number },
): SeeRow {
  const percent = pairs.map(sheetPercent);
  const lo = range?.lo ?? percent.reduce((a, b) => Math.min(a, b), Infinity);
  const hi = range?.hi ?? percent.reduce((a, b) => Math.max(a, b), -Infinity);
  const wanted = Math.min(hi, Math.max(lo, wish));
  const colour = pairs.map((s) => deltaE00(target, linToLab(s.white)));
  const d = percent.map((p, i) =>
    Math.hypot(colour[i], percentDistance(targetLin, wanted, p)),
  );
  return { d, percent, colour, lo, hi };
}

export interface SeeOption {
  recipe: Recipe;
  percent: number;
  /** dE00 of the colour over white */
  colour: number;
  d: number;
}

/**
 * Other mixes for a transparent part: the `count` closest, then the most transparent and the best coloured, so
 * both ends of the trade are at hand. No recipe twice.
 */
export function seeOptions(
  target: Lab,
  targetLin: RGB,
  wish: SeeWish,
  sheet: SheetOf,
  count: number,
): SeeOption[] {
  const mixes = seeCandidates();
  const row = seeRow(
    target,
    targetLin,
    wish.percent,
    mixes.map((c) => sheet(c.recipe, wish.mm, wish.chord)),
  );
  const all = mixes.map((c, i) => ({
    recipe: c.recipe,
    percent: row.percent[i],
    colour: row.colour[i],
    d: row.d[i],
  }));
  const by = (f: (o: SeeOption) => number) =>
    [...all].sort((a, b) => f(a) - f(b));
  return [
    ...new Set([
      ...by((o) => o.d).slice(0, count),
      ...by((o) => -o.percent).slice(0, 1),
      ...by((o) => o.colour).slice(0, 1),
    ]),
  ];
}
