// Custom mix editor maths (pure): the user sets the filament mix of a palette row by hand with one slider
// per filament. The sliders always sum to 100%, every non-zero component is at least the shipped minimum
// sub-layer (MIN_SUBLAYER_MM, optimizer.ts), at most MAX_COMPONENTS are non-zero, and the result is always a
// recipe of the active table, so its colour is a table lookup (no light-model run while dragging).
import {
  getLayerHeightMm,
  getSublayerMixing,
  modelRecipe,
  minFractionAt,
  recipeFeasible,
} from './optimizer';
import { MAX_COMPONENTS } from './filaments';
import type { Recipe } from './types';

/** A ratio grid: `step` units sum to 100%; a non-zero component has at least `lo` units. */
export interface MixGrid {
  step: number;
  lo: number;
}

/**
 * Ratio grids to try, finest first. With sub-layer mixing on the optimiser's table is on the 5% grid
 * (step 20); coarser grids cover tables baked on coarser triples (more than 5 filaments). With it off Studio
 * prints p/q with q <= 10 (snapRatios), so only the 10% grid and its 20% subgrid are printable.
 */
export function mixGrids(
  layerMm: number = getLayerHeightMm(),
  sublayer: boolean = getSublayerMixing(),
): MixGrid[] {
  const steps = sublayer ? [20, 10, 5] : [10, 5];
  return steps.map((step) => ({
    step,
    lo: Math.max(1, Math.ceil(minFractionAt(layerMm) * step - 1e-9)),
  }));
}

/** Smallest share (0..1) a non-zero component may have on the finest grid in effect. */
export const minMixShare = (): number => {
  const g = mixGrids()[0];
  return g.lo / g.step;
};

/** Units of each filament (`slots`, 1-based) on a grid; undefined when the recipe is not on the grid. */
export function recipeToUnits(
  recipe: Recipe,
  slots: readonly number[],
  grid: MixGrid,
): number[] | undefined {
  const out = slots.map(() => 0);
  for (let k = 0; k < recipe.slots.length; k++) {
    const j = slots.indexOf(recipe.slots[k]);
    const u = recipe.ratios[k] * grid.step;
    if (j < 0 || Math.abs(u - Math.round(u)) > 1e-6) return undefined;
    out[j] = Math.round(u);
  }
  return out;
}

/** The recipe of a unit vector (ascending slots, zero components left out). */
export function unitsToRecipe(
  units: readonly number[],
  slots: readonly number[],
  grid: MixGrid,
): Recipe {
  const idx = units
    .map((u, j) => [u, j] as const)
    .filter(([u]) => u > 0)
    .sort((a, b) => slots[a[1]] - slots[b[1]]);
  return {
    slots: idx.map(([, j]) => slots[j]),
    ratios: idx.map(([u]) => Math.round((u / grid.step) * 1e4) / 1e4),
  };
}

/**
 * Move filament `i` to `to` units. The others share the rest in proportion to what they had (only the
 * non-zero ones: a zero stays zero until the user raises it). Returns null when the move is not possible:
 * raising a zero component when MAX_COMPONENTS are already used, or lowering the only non-zero component
 * (the rest has nowhere to go). A non-zero value below the minimum snaps to 0 or the minimum, whichever is
 * nearer; others that cannot keep the minimum drop to 0 (smallest first).
 */
export function moveMix(
  units: readonly number[],
  i: number,
  to: number,
  grid: MixGrid,
  maxComponents: number = MAX_COMPONENTS,
): number[] | null {
  const S = grid.step;
  const lo = grid.lo;
  let v = Math.min(S, Math.max(0, Math.round(to)));
  if (v > 0 && v < lo) v = v < lo / 2 ? 0 : lo;
  if (v === units[i]) return units.slice();
  const nonzero = units.filter((u) => u > 0).length;
  if (units[i] === 0 && nonzero >= maxComponents) return null;
  const others = units
    .map((u, j) => [u, j] as const)
    .filter(([u, j]) => j !== i && u > 0);
  if (!others.length) return null;
  const R = S - v;
  others.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  while (others.length && others.length * lo > R) others.shift();
  const out = units.map(() => 0);
  if (!others.length) {
    // the rest is below one minimum sub-layer: nothing else can hold it
    out[i] = S;
    return out;
  }
  out[i] = v;
  const sum = others.reduce((s, [u]) => s + u, 0);
  const exact = others.map(([u]) => (R * u) / sum);
  const base = exact.map(Math.floor);
  let left = R - base.reduce((s, x) => s + x, 0);
  const order = exact
    .map((x, k) => [x - Math.floor(x), k] as const)
    .sort((a, b) => b[0] - a[0] || a[1] - b[1]);
  for (let k = 0; left > 0; k = (k + 1) % order.length, left--)
    base[order[k][1]]++;
  for (let k = 0; k < base.length; k++)
    while (base[k] < lo) {
      let big = 0;
      base.forEach((x, m) => {
        if (x > base[big]) big = m;
      });
      base[big]--;
      base[k]++;
    }
  others.forEach(([, j], k) => (out[j] = base[k]));
  return out;
}

/**
 * Move the slider of `slot` to `percent` of a recipe. Tries the grids finest first and returns the first
 * result that is printable and in the active table (so its colour is known); null when no move is possible.
 * `slots` lists the filaments the sliders show (the same material only).
 */
export function moveRecipe(
  recipe: Recipe,
  slots: readonly number[],
  slot: number,
  percent: number,
  grids: readonly MixGrid[] = mixGrids(),
): Recipe | null {
  const i = slots.indexOf(slot);
  if (i < 0) return null;
  for (const g of grids) {
    const units = recipeToUnits(recipe, slots, g);
    if (!units) continue;
    const next = moveMix(units, i, (percent / 100) * g.step, g);
    if (!next) continue;
    const r = unitsToRecipe(next, slots, g);
    if (modelRecipe(r) && recipeFeasible(r)) return r;
  }
  return null;
}
