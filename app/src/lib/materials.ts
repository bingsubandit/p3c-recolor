// Filament material: what the app can do with a non-PLA filament until material presets are mapped.
// The one switch to lift later is EXPORT_NON_PLA (docs/standing-rules.md, "Maia's decisions").

/**
 * false: export refuses a set that holds a filament that is not PLA (the export would use PLA print
 * settings, which are wrong for other materials). The preview and the optimiser keep working.
 * Set true once the preset for each material is mapped in the exporter.
 */
export const EXPORT_NON_PLA = false;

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

/** Plain refusal text for an export of a set with a non-PLA filament, or null when the export may go on. */
export function exportBlockMessage(
  fs: readonly { name: string; material?: string }[],
): string | null {
  if (EXPORT_NON_PLA) return null;
  const bad = nonPlaFilaments(fs);
  if (!bad.length) return null;
  const list = bad
    .map((f) =>
      f.name.toUpperCase().includes(materialOf(f))
        ? f.name
        : `${f.name} (${materialOf(f)})`,
    )
    .join(', ');
  return `Export is blocked: ${list} ${bad.length > 1 ? 'are' : 'is'} not PLA, and the print settings for ${bad.length > 1 ? 'those materials are' : 'that material is'} not available yet. The file would be printed with PLA settings, so it is not exported. The preview and the colour mixing still work.`;
}

/** Thrown by the exporter for a set it refuses; the message is complete plain text for the user. */
export class ExportBlockedError extends Error {}
