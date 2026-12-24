// Shared by the 3C plate generators.
/** Pure: apply a flattened preset to the filaments `slots` (1-based) of a project_settings object; returns the keys set. */
export function applyPreset(
  d: Record<string, unknown>,
  preset: { preset: string; settings: Record<string, unknown> },
  slots: number[],
): string[] {
  const n = (d.filament_colour as string[]).length;
  const done: string[] = [];
  for (const [k, v] of Object.entries(preset.settings)) {
    const a = d[k];
    if (!Array.isArray(a) || !Array.isArray(v) || a.length % n) continue;
    const per = a.length / n;
    if (per > 2 || v.length === 0) continue;
    for (const slot of slots)
      for (let j = 0; j < per; j++)
        a[(slot - 1) * per + j] = v[Math.min(j, v.length - 1)];
    done.push(k);
  }
  const ids = d.filament_settings_id as string[];
  for (const slot of slots) ids[slot - 1] = preset.preset;
  return done;
}
