// The finished colour estimate may find closer recipes than the partial bake an export was made from. The
// export keeps what it was made with: App records a hash of the exported assignment and, when the full
// estimate would change unlocked colours, asks before applying (App.tsx, "A finished estimate found ...").
import { buildGroups, type PaletteState } from './palette';
import { hasRecipe, recipeKey } from './optimizer';
import type { Recipe } from './types';

declare global {
  interface Window {
    /** test hook: the next finished estimate behaves as if it found a different recipe for one unlocked colour */
    __p3cForceResolveChange?: boolean;
  }
}

/** Order-independent fingerprint of an assignment (palette entry -> recipe). */
export const recipesHash = (recipes: Record<number, Recipe>): string =>
  Object.entries(recipes)
    .sort((a, b) => Number(a[0]) - Number(b[0]))
    .map(([e, r]) => `${e}:${recipeKey(r)}`)
    .join('|');

/** Number of colours (groups) whose recipe differs between the shown assignment and a new solve. */
export function changedColours(
  state: PaletteState,
  areas: Record<number, number>,
  next: Record<number, Recipe>,
): number {
  let n = 0;
  for (const g of buildGroups(state, areas)) {
    const e = g.members[0];
    const a = state.recipes[e];
    const b = next[e];
    if (a && b && recipeKey(a) !== recipeKey(b)) n++;
  }
  return n;
}

/** Test hook: change the recipe of the first unlocked colour to a pure filament that differs from it. */
export function forceChange(
  state: PaletteState,
  areas: Record<number, number>,
  next: Record<number, Recipe>,
): Record<number, Recipe> {
  const g = buildGroups(state, areas).find((x) => !x.locked);
  if (!g) return next;
  const cur = next[g.members[0]];
  for (let slot = 1; slot <= 5; slot++) {
    const alt: Recipe = { slots: [slot], ratios: [1] };
    if (hasRecipe(alt) && (!cur || recipeKey(alt) !== recipeKey(cur))) {
      const out = { ...next };
      for (const e of g.members) out[e] = alt;
      return out;
    }
  }
  return next;
}
