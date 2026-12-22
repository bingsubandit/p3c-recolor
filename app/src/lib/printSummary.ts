// What the print summary and the export dialog show of a print estimate (lib/printEstimate.ts): one row per
// filament in its head, and the wording of times and weights. An estimate is never shown as a bare number: the
// error against Bambu Studio's own slices is about 17 % at the 90th percentile for time and 16 % for weight, so
// both are shown as a range with "≈" (see ESTIMATE_ERROR, docs/print-estimates.md).
import { ESTIMATE_ERROR, type PrintEstimate } from './printEstimate';

export interface FilamentRow {
  /** head (physical slot, 1-based) the filament sits in */
  head: number;
  name: string;
  brand?: string;
  hex: string;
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

/**
 * The filaments the print uses, in head order. `heads[k]` is the head of the k-th filament of the set (the
 * printer's colour slots), `filaments[k]` that filament.
 */
export function filamentRows(
  estimate: PrintEstimate,
  filaments: readonly SetFilamentLike[],
  heads: readonly number[],
): FilamentRow[] {
  const total = estimate.grams;
  return estimate.filaments
    .filter((u) => u.grams > 0)
    .map((u) => {
      const k = heads.indexOf(u.slot);
      const f = filaments[k];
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

/**
 * A range as whole numbers. Both ends are rounded; when that makes them the same number the range is widened to the
 * whole numbers around the exact ones, so a range never reads as a single value.
 */
function wholeRange(lo: number, hi: number): [number, number] {
  const a = Math.round(lo);
  const b = Math.round(hi);
  return a < b ? [a, b] : [Math.floor(lo), Math.ceil(hi)];
}

/** The time as a range: minutes (to 5) under two hours, whole hours above. "≈ 3–5 h", "≈ 50–75 min". */
export function timeRangeText(
  seconds: number,
  error: number = ESTIMATE_ERROR.time,
): string {
  const lo = seconds * (1 - error);
  const hi = seconds * (1 + error);
  if (hi < 7200) {
    const r = (s: number) => Math.max(1, Math.round(s / 300) * 5);
    return `≈ ${r(lo)}–${r(hi)} min`;
  }
  const [a, b] = wholeRange(lo / 3600, hi / 3600);
  return `≈ ${a}–${b} h`;
}

/** The weight as a range in whole grams. "≈ 35–48 g". */
export function gramsRangeText(
  grams: number,
  error: number = ESTIMATE_ERROR.grams,
): string {
  const [a, b] = wholeRange(grams * (1 - error), grams * (1 + error));
  return `≈ ${a}–${b} g`;
}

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
