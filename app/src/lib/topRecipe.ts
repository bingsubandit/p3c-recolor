// Stage 3B (flag `?toprecipe`, off by default): the flat-top column and its installation into the optimizer.
// The column is `top_lin` of every table recipe by adding-doubling with the printed sub-layer order and the actual
// layer thickness (`topLinV2`, `adPredict`/`topPieces`). The shipped table carries none, so it is computed here, once
// per table, and kept next to the table (`setTopColumn`); a table that carries its own `top_lin` (v2 bake) needs nothing.
import type { Model } from './lightmodel/model';
import { topLinV2 } from './lightmodel/bakeCoreV2';
import { v1ToV2 } from './lightmodel/v2/model';
import { NO_BLACK } from './lightmodel/v2/materials';
import type { ModelV2 } from './lightmodel/v2/types';
import type { RGB } from './color';
import {
  recipeKey,
  setTopColumn,
  subscribeTable,
  table,
  topColumnReady,
  topRecipeEnabled,
  type TableRecipe,
} from './optimizer';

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

/**
 * Keep the optimizer's flat-top column current while the flag is on: whenever the table changes and has no flat-top
 * values, compute them from `model()` (the calibrated v2 model, else the set's estimate mapped by `flatTopModel`).
 * Returns the unsubscribe function. With the flag off nothing is computed.
 */
export function installTopRecipe(model: () => ModelV2): () => void {
  let pending: ReturnType<typeof setTimeout> | undefined;
  const fill = () => {
    pending = undefined;
    if (!topRecipeEnabled() || topColumnReady()) return;
    const t = table;
    const col = bakeTopColumn(model(), t.recipes);
    if (t === table) setTopColumn(col);
  };
  const check = () => {
    if (pending !== undefined || !topRecipeEnabled() || topColumnReady())
      return;
    pending = setTimeout(fill, 0);
  };
  const off = subscribeTable(check);
  check();
  return () => {
    off();
    if (pending !== undefined) clearTimeout(pending);
  };
}
