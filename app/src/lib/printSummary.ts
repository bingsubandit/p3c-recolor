// What the print summary and the export dialog show of a print estimate (lib/printEstimate.ts): one row per
// filament in its head, and the wording of times and weights. An estimate is never shown as a bare number: the
// error against Bambu Studio's own slices is about 17 % at the 90th percentile for time and 16 % for weight, so
// both are shown as one value with "≈" (see docs/print-estimates.md).
import type { PrintEstimate } from './printEstimate';

export interface FilamentRow {
  /** head (physical slot, 1-based) the filament sits in */
  head: number;
  name: string;
  brand?: string;
  hex: string;
  /** a see-through filament: `hex` is it over white, this over the checker's dark tone */
  dark?: string;
  /** grams printed into this filament, waste included */
  grams: number;
  /** share of all filament used, 0..1 */
  share: number;
}

interface SetFilamentLike {
  name: string;
  brand?: string;
  hex: string;
}

/** The filaments the print uses, in head order: `filaments[k]` sits in head k + 1. */
export function filamentRows(
  estimate: PrintEstimate,
  filaments: readonly SetFilamentLike[],
): FilamentRow[] {
  const total = estimate.grams;
  return estimate.filaments
    .filter((u) => u.grams > 0)
    .map((u) => {
      const f = filaments[u.slot - 1];
      return {
        head: u.slot,
        name: f?.name ?? `Filament ${u.slot}`,
        brand: f?.brand,
        hex: f?.hex ?? '#888888',
        grams: u.grams,
        share: total > 0 ? u.grams / total : 0,
      };
    });
}

/** "3 h 42 min", "42 min", "1 h" */
export function durationText(seconds: number): string {
  const m = Math.max(0, Math.round(seconds / 60));
  const h = Math.floor(m / 60);
  const r = m % 60;
  if (h === 0) return `${r} min`;
  return r === 0 ? `${h} h` : `${h} h ${r} min`;
}

/** The print time as one value, to 5 minutes: "≈ 5 h 30 min". One value, not a range: docs/print-estimates.md. */
export const timeText = (seconds: number): string =>
  `≈ ${durationText(Math.max(1, Math.round(seconds / 300)) * 300)}`;

/** The weight of the whole print in whole grams: "≈ 42 g". */
export const totalGramsText = (grams: number): string =>
  `≈ ${Math.max(1, Math.round(grams))} g`;

/** One value with "≈": for a single filament, whose error is larger than the total's. */
export const gramsText = (grams: number): string =>
  `≈ ${grams < 100 ? grams.toFixed(1) : Math.round(grams)} g`;

/** Percent share for a bar or a list: "<10%" under 10 %. */
export const shareText = (v: number): string =>
  v >= 0.1 ? `${Math.round(v * 100)}%` : v > 0 ? '<10%' : '0%';

/** How far an estimate is from what Bambu Studio shows: "5% below Studio", "equal", null without a Studio value. */
export function compareText(ours: number, studio: number): string | null {
  if (!(studio > 0) || !(ours > 0)) return null;
  const d = (ours / studio - 1) * 100;
  if (Math.abs(d) < 0.5) return 'equal to Studio';
  return `${Math.abs(d).toFixed(0)}% ${d < 0 ? 'below' : 'above'} Studio`;
}

/** Whether Studio's value lies inside the stated range of our estimate. */
export const insideRange = (
  ours: number,
  studio: number,
  error: number,
): boolean => studio >= ours * (1 - error) && studio <= ours * (1 + error);
