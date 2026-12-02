import {
  ANGLES_DEG,
  enumerateRecipes,
  predict,
  type Model,
  type Recipe,
} from './model';

export interface BakeOptions {
  photons: number;
  angles: number[];
  seed?: number;
}
export interface RecipeSpec {
  comps: number[];
  ratios: number[];
}

/** Recipes (0-based comps) containing the given 0-based filament index. */
export function selectRecipes(onlySlot?: number, nFil = 5): RecipeSpec[] {
  const all = enumerateRecipes(nFil);
  return onlySlot === undefined
    ? all
    : all.filter((r) => r.comps.includes(onlySlot));
}

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** Synchronous bake of a list of recipes (used by the worker, node and the main-thread fallback). */
export function bakeRecipes(
  model: Model,
  specs: RecipeSpec[],
  opts: BakeOptions,
  onEach?: (done: number) => void,
): Recipe[] {
  const out: Recipe[] = [];
  for (let i = 0; i < specs.length; i++) {
    const { comps, ratios } = specs[i];
    const lin = opts.angles.map((a) =>
      predict(model, comps, ratios, a, opts.photons, opts.seed ?? 7).map(r5),
    );
    out.push({
      c: comps.map((x) => x + 1),
      r: ratios.map((x) => Math.round(x * 1e4) / 1e4),
      lin,
    });
    onEach?.(i + 1);
  }
  return out;
}

export const DEFAULT_ANGLES = ANGLES_DEG;
