import { hasRecipe, type OptimizerParams } from './optimizer';
import {
  buildGroups,
  solve,
  type PaletteState,
  type SeeThroughSlotFn,
} from './palette';

/** Whether any recipe of the palette is one the active table cannot draw (a filament set changed under it). */
export const isStale = (pal: PaletteState): boolean =>
  Object.values(pal.recipes).some((r) => !hasRecipe(r));

/**
 * Make a palette drawable again after the table changed, keeping what the user decided: colours (targets),
 * merges, palette size, simpler-mixes setting, see-through settings, and every lock or hand-set mix whose recipe
 * the new table still draws. A lock or hand-set mix the table cannot draw cannot be kept (there is nothing to
 * show or export), so that one group becomes automatic again; every automatic group is solved again.
 */
export function refreshStale(
  pal: PaletteState,
  areas: Record<number, number>,
  params: OptimizerParams,
  seeThroughSlot?: SeeThroughSlotFn,
): PaletteState {
  const lost = new Set<number>();
  for (const g of buildGroups(pal, areas))
    if (g.members.some((e) => !pal.recipes[e] || !hasRecipe(pal.recipes[e])))
      for (const e of g.members) lost.add(e);
  const kept: PaletteState = {
    ...pal,
    locked: pal.locked.filter((e) => !lost.has(e)),
    ...(pal.custom ? { custom: pal.custom.filter((e) => !lost.has(e)) } : {}),
  };
  return {
    ...kept,
    recipes: solve(kept, areas, params, { force: true, seeThroughSlot })
      .recipes,
  };
}
