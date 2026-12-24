// Stage 3B (flag `?toprecipe`, off by default): installs the flat-top column into the optimizer.
// The shipped table carries no `top_lin`. The column of the built-in set's generic table is pre-baked
// (`assets/generic_top_lin.json`, generator and drift test in `tests/unit/topColumn.test.ts`, bake in
// `topColumnBake.ts`) so that adding-doubling stays out of the bundle. A table that carries its own `top_lin` (v2 bake)
// needs nothing. Any other table without `top_lin` gets no top recipe: the flag then changes nothing for it.
import column from '../assets/generic_top_lin.json';
import type { RGB } from './color';
import {
  isDefaultTable,
  recipeKey,
  defaultTable,
  setTopColumn,
  subscribeTable,
  topColumnReady,
  topRecipeEnabled,
} from './optimizer';

export interface TopColumnAsset {
  /** version string of the table the column belongs to */
  table: string;
  /** how the column was made */
  model: string;
  /** `top_lin` per recipe of that table, in table order */
  top_lin: number[][];
}

/** The pre-baked column of the shipped generic table, keyed like the optimizer (`recipeKey`). */
export function shippedTopColumn(): Map<string, RGB> | null {
  const a = column as TopColumnAsset;
  const rs = defaultTable.recipes;
  if (a.table !== defaultTable.version || a.top_lin.length !== rs.length)
    return null;
  return new Map(
    rs.map((r, i) => [
      recipeKey({ slots: r.c, ratios: r.r }),
      a.top_lin[i] as RGB,
    ]),
  );
}

/**
 * Keep the optimizer's flat-top column current while the flag is on: whenever the table changes and has no flat-top
 * values, the shipped column is installed if the table is the shipped one. Returns the unsubscribe function.
 */
export function installTopRecipe(): () => void {
  const fill = () => {
    if (!topRecipeEnabled() || topColumnReady() || !isDefaultTable()) return;
    const col = shippedTopColumn();
    if (col) setTopColumn(col);
  };
  const off = subscribeTable(fill);
  fill();
  return off;
}
