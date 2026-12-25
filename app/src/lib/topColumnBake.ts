// Stage 3B: bake of the flat-top column (`top_lin`) by adding-doubling with the printed sub-layer order and the
// actual layer thickness (`topLinV2` -> `adPredict`/`topPieces`). Used by the generator of the shipped column and by
// tests; the app reads the pre-baked `assets/generic_top_lin.json` for the shipped table and computes other tables'
// flat tops on demand (`flatTopPreview.ts`, which takes `flatTopModel` from here).
import type { Model } from './lightmodel/model';
import { topLinV2 } from './lightmodel/bakeCoreV2';
import { v1ToV2 } from './lightmodel/v2/model';
import { NO_BLACK } from './lightmodel/v2/materials';
import type { ModelV2 } from './lightmodel/v2/types';
import type { RGB } from './color';
import { recipeKey, type TableRecipe } from './optimizer';

/**
 * A v1 model in the v2 engine with every v2-only term at its null value (no black patch, no deposit, no interface
 * reflectances), as `scripts/flat_top_lin.ts` and the stage 3B sims map the production estimate.
 */
export const flatTopModel = (m: Model): ModelV2 => ({
  ...v1ToV2(m),
  blackModel: 'physical',
  black: { ...NO_BLACK },
  deposit: 0,
});

/** `top_lin` of every recipe, keyed like the optimizer (`recipeKey`). Adding-doubling is deterministic; photons and seed only matter for an inexact stack. */
export function bakeTopColumn(
  model: ModelV2,
  recipes: readonly Pick<TableRecipe, 'c' | 'r'>[],
  photons = 20000,
  seed = 7,
): Map<string, RGB> {
  const out = new Map<string, RGB>();
  for (const r of recipes)
    out.set(
      recipeKey({ slots: r.c, ratios: r.r }),
      topLinV2(
        model,
        r.c.map((c) => c - 1),
        r.r,
        photons,
        seed,
      ) as RGB,
    );
  return out;
}
