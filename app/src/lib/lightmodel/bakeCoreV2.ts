import { ANGLES_DEG, type Recipe } from './model';
import type { BakeOptions, RecipeSpec } from './bakeCore';
import { bakeGeometry } from './v2/backing';
import { adPredict } from './v2/hybrid';
import { DEFAULT_DEPOSIT } from './v2/model';
import { predictRecipe } from './v2/predict';
import type { ModelV2 } from './v2/types';

// v2 bake (WS10, minimal): the colour table of a ModelV2. Flat tops by adding-doubling (exact for a 1D stack, no
// noise), walls and roofs by the v2 Monte Carlo at the photon count of the v1 bake. Worker-safe (no optimizer import).

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** The model the bake runs on: a model without a deposit gets the printer default (stored calibrations may lack it). */
export const bakeModelV2 = (m: ModelV2): ModelV2 =>
  m.deposit === undefined ? { ...m, deposit: DEFAULT_DEPOSIT } : m;

/** Flat-top linear RGB of a recipe: adding-doubling; Monte Carlo only when the stack is not exactly solvable. */
export function topLinV2(
  m: ModelV2,
  comps: number[],
  ratios: number[],
  photons: number,
  seed: number,
): number[] {
  const recipe = { comps, ratios };
  const ad = adPredict(m, recipe, bakeGeometry(m, recipe, 'top'));
  const v = ad.exact
    ? ad.value
    : predictRecipe(m, comps, ratios, 'top', photons, seed);
  return [...v].map(r5);
}

/** Synchronous v2 bake of a list of recipes (worker, node, main-thread fallback). Same table schema as bakeRecipes plus `top_lin`. */
export function bakeRecipesV2(
  model: ModelV2,
  specs: RecipeSpec[],
  opts: BakeOptions,
  onEach?: (done: number) => void,
): Recipe[] {
  const m = bakeModelV2(model);
  const seed = opts.seed ?? 7;
  const out: Recipe[] = [];
  for (let i = 0; i < specs.length; i++) {
    const { comps, ratios } = specs[i];
    const lin = opts.angles.map((a) =>
      [...predictRecipe(m, comps, ratios, a, opts.photons, seed)].map(r5),
    );
    out.push({
      c: comps.map((x) => x + 1),
      r: ratios.map((x) => Math.round(x * 1e4) / 1e4),
      lin,
      top_lin: topLinV2(m, comps, ratios, opts.photons, seed),
    });
    onEach?.(i + 1);
  }
  return out;
}

export const DEFAULT_ANGLES_V2 = ANGLES_DEG;
