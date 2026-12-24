import {
  resetCustomMix,
  toggleLock,
  type Group,
  type PaletteState,
} from './palette';

/**
 * The one lock of a colour: filled means "keep this mix". Locking keeps the mix the colour has now. Unlocking
 * gives the automatic mix back: the colour loses its recipe and is no longer custom, so the caller solves it
 * again (`solve: true`). The hand-set mix itself is restored with undo, not here.
 */
export function toggleKeepMix(
  state: PaletteState,
  groups: Group[],
  ext: number,
): { state: PaletteState; solve: boolean } {
  const g = groups.find((x) => x.members.includes(ext));
  if (g?.locked)
    return { state: resetCustomMix(state, groups, ext), solve: true };
  return { state: toggleLock(state, groups, ext), solve: false };
}
