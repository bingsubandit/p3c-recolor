// Filament material: PETG and other non-PLA filaments export like any other; the optimiser only mixes one material per recipe.

/** Material family of a filament: 'PLA' (also PLA+, Silk PLA ...; and no material stored), else the upper-cased text. */
export function materialOf(f: { material?: string }): string {
  const m = (f.material ?? '').trim().toUpperCase();
  return !m || m.startsWith('PLA') ? 'PLA' : m;
}

/** Filaments of a set that are not PLA. */
export const nonPlaFilaments = <T extends { material?: string }>(
  fs: readonly T[],
): T[] => fs.filter((f) => materialOf(f) !== 'PLA');

/** The optimiser only mixes filaments of the same material in one recipe. */
export const sameMaterial = (
  fs: readonly { material?: string }[],
  comps: readonly number[],
): boolean =>
  comps.every(
    (c) => materialOf(fs[c] ?? {}) === materialOf(fs[comps[0]] ?? {}),
  );

/** True when the recipe (1-based slots) only combines filaments of the active set that share a material. */
export const recipeSameMaterial = (
  fs: readonly { material?: string }[] | undefined,
  slots: readonly number[],
): boolean =>
  !fs ||
  sameMaterial(
    fs,
    slots.map((s) => s - 1),
  );
