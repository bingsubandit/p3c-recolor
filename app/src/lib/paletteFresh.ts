import type { LoadedModel } from './types';
import { emptyState, type PaletteState } from './palette';
import { deepEqual } from './undo/equal';

/** A model's colours, or a whole plate's (lib/scene/scene.ts `sceneColours`). */
type ModelColours = Pick<LoadedModel, 'usedExtruders' | 'sourcePalette'>;

/**
 * The palette state a conversion of a model starts from: each colour's target is the model's own, and nothing is
 * locked, hand-set, merged or separated. The palette size, the simpler-mixes setting and the see-through settings
 * belong to the extruders and the user, not to the conversion, so they are taken over from `keep`.
 */
export function freshPalette(
  m: ModelColours,
  keep?: PaletteState,
): PaletteState {
  const targets: Record<number, string> = {};
  for (const e of m.usedExtruders)
    targets[e] = m.sourcePalette[e - 1] ?? '#808080';
  return {
    ...emptyState(m.usedExtruders, targets),
    ...(keep?.size != null ? { size: keep.size } : {}),
    ...(keep?.lambda ? { lambda: keep.lambda } : {}),
    ...(keep?.transparency ? { transparency: keep.transparency } : {}),
  };
}

/**
 * Whether the palette holds anything a new conversion of the model would throw away: it differs from what a
 * conversion gives in a target, a lock, a hand-set mix, a merge or a separation. The recipes of unlocked colours are
 * solved output, not an edit, so they are not compared. (The painted triangles are the conversion's own result and
 * nothing in the app changes them, so the palette is the whole of the user's say.)
 */
export function paletteHasEdits(pal: PaletteState, m: ModelColours): boolean {
  const fresh = freshPalette(m, pal);
  return !(
    deepEqual(pal.targets, fresh.targets) &&
    deepEqual(pal.locked, fresh.locked) &&
    deepEqual(pal.custom ?? [], fresh.custom ?? []) &&
    deepEqual(pal.links, fresh.links) &&
    deepEqual(pal.separated, fresh.separated)
  );
}
