// Filament material: PETG and other non-PLA filaments export and mix like any other.

/** Material family of a filament: 'PLA' (also PLA+, Silk PLA ...; and no material stored), else the upper-cased text. */
export function materialOf(f: { material?: string }): string {
  const m = (f.material ?? '').trim().toUpperCase();
  return !m || m.startsWith('PLA') ? 'PLA' : m;
}

/** Filaments of a set that are not PLA. */
export const nonPlaFilaments = <T extends { material?: string }>(
  fs: readonly T[],
): T[] => fs.filter((f) => materialOf(f) !== 'PLA');

/** The filament types of a set, PLA first: more than one means mixes that may not stick (lib/warnings.ts). */
export const materialTypes = (fs: readonly { material?: string }[]): string[] =>
  [...new Set(fs.map(materialOf))].sort(
    (a, b) => Number(b === 'PLA') - Number(a === 'PLA') || a.localeCompare(b),
  );

/**
 * The cell filter of the first card design (CARD_DESIGN_SLOT_V1), which left out mixes across materials. Nothing
 * else filters by material (Maia, Dec 24: every filament of a set may be mixed): this only describes printed cards.
 */
export const recipeSameMaterial = (
  fs: readonly { material?: string }[] | undefined,
  slots: readonly number[],
): boolean =>
  !fs || new Set(slots.map((s) => materialOf(fs[s - 1] ?? {}))).size <= 1;
