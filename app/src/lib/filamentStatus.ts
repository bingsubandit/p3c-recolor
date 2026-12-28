// Calibration state per filament of the active set, from the stored optics (sets.calibrationStatus): a
// filament is calibrated when optics fitted from a photo (or the shipped fit) are stored for it, and "on
// another printer" when those were fitted on a printer other than the active one (they still apply). Rows
// whose mix uses a filament that is not calibrated are less certain; the palette marks them.
import { P3C_ID } from './printers';
import type { Recipe } from './types';
import type { FilamentStatus } from './sets';

export type CalState =
  'calibrated' | 'uncalibrated' | 'elsewhere' | 'reference';

export interface FilamentCal {
  slot: number;
  name: string;
  state: CalState;
  /** printer id the optics were fitted on, when 'elsewhere' */
  printer?: string;
}

/**
 * State of every filament. `activePrinterKey` is the catalogue id of the active printer; pass undefined when
 * the printer cannot be compared (a custom template): calibrated filaments then count as calibrated. A
 * calibration without a printer id counts as made on the P3C.
 */
export function filamentCalStates(
  statuses: readonly FilamentStatus[],
  activePrinterKey?: string,
): FilamentCal[] {
  return statuses.map((s) => {
    if (!s.calibrated)
      return { slot: s.slot, name: s.name, state: 'uncalibrated' };
    if (s.reference) return { slot: s.slot, name: s.name, state: 'reference' };
    const on = s.printer ?? P3C_ID;
    if (activePrinterKey !== undefined && on !== activePrinterKey)
      return { slot: s.slot, name: s.name, state: 'elsewhere', printer: on };
    return { slot: s.slot, name: s.name, state: 'calibrated' };
  });
}

/** Filaments that count in "N of M filaments calibrated": calibrated, here or on another printer. */
export const calibratedCount = (cal: readonly FilamentCal[]): number =>
  cal.filter((c) => c.state !== 'uncalibrated').length;

/** Names of the filaments of the recipe that are not calibrated (empty: the prediction is as certain as it gets). */
export function uncalibratedIn(
  recipe: Recipe,
  cal: readonly FilamentCal[],
): string[] {
  return uncalibratedNames([recipe], cal);
}

/** Names of the uncalibrated filaments that any of the recipes uses, in slot order. */
export function uncalibratedNames(
  recipes: readonly Recipe[],
  cal: readonly FilamentCal[],
): string[] {
  const used = new Set(recipes.flatMap((r) => r.slots));
  return cal
    .filter((c) => c.state === 'uncalibrated' && used.has(c.slot))
    .sort((a, b) => a.slot - b.slot)
    .map((c) => c.name);
}

/**
 * What a saved set can say about its calibration, from its per-filament status: "calibrated 2026-12-10"
 * (the newest fit), "4 of 5 filaments calibrated" or "estimates only".
 */
export function calibrationSummary(
  statuses: readonly Pick<FilamentStatus, 'calibrated' | 'fittedAt'>[],
): string {
  const done = statuses.filter((s) => s.calibrated);
  if (done.length === 0) return 'estimates only';
  if (done.length < statuses.length)
    return `${done.length} of ${statuses.length} filaments calibrated`;
  const times = done
    .map((s) => Date.parse(s.fittedAt ?? ''))
    .filter(Number.isFinite);
  return times.length
    ? `calibrated ${new Date(Math.max(...times)).toISOString().slice(0, 10)}`
    : 'calibrated';
}

/** Plain-language tooltip of a filament's state. */
export function calTip(c: FilamentCal, printerName?: string): string {
  if (c.state === 'calibrated') return `${c.name} is calibrated.`;
  if (c.state === 'reference') return `${c.name}: used as reference.`;
  if (c.state === 'elsewhere')
    return `${c.name}: calibrated on ${printerName ? `a ${printerName}` : 'another printer'}. Calibrating on this one is more accurate.`;
  return `${c.name}: not calibrated, less certain (estimated from colour and TD).`;
}

export const CAL_LABEL: Record<CalState, string> = {
  calibrated: 'Calibrated',
  uncalibrated: 'Not calibrated',
  elsewhere: 'Calibrated on another printer',
  reference: 'Used as reference',
};
