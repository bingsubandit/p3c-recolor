// Calibration state per filament of the active set, from the stored optics (sets.calibrationStatus): a
// filament is calibrated when optics fitted from a photo (or the shipped fit) are stored for it, and "on
// another printer" when those were fitted on a printer other than the active one (they still apply). Rows
// whose mix uses a filament that is not calibrated are less certain; the palette marks them.
import { P3C_ID } from './printers';
import type { Recipe } from './types';
import type { FilamentStatus } from './sets';

export type CalState = 'calibrated' | 'uncalibrated' | 'elsewhere';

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
  return recipe.slots
    .map((s) => cal.find((c) => c.slot === s))
    .filter((c): c is FilamentCal => !!c && c.state === 'uncalibrated')
    .map((c) => c.name);
}

/** Plain-language tooltip of a filament's state. */
export function calTip(c: FilamentCal, printerName?: string): string {
  if (c.state === 'calibrated') return `${c.name} is calibrated.`;
  if (c.state === 'elsewhere')
    return `${c.name} was calibrated on ${printerName ? `a ${printerName}` : 'another printer'}. It still works; calibration on this printer is more accurate.`;
  return `${c.name} is not calibrated. Its colours are estimated from its hex colour and TD, so predictions are less certain.`;
}

export const CAL_LABEL: Record<CalState, string> = {
  calibrated: 'Calibrated',
  uncalibrated: 'Not calibrated',
  elsewhere: 'Calibrated on another printer',
};
