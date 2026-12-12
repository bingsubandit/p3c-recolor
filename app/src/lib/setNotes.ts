// Plain-language notes about the active filament set and printer, shown in the calibration dialog ("check
// the set") and in the trust popover. Pure: no jargon, nothing about how the optimiser works inside.
import type { FilamentStatus } from './sets';
import { filamentRoles, hasOpaqueDark, type FilamentSet } from './filaments';
import { materialOf, nonPlaFilaments } from './materials';
import { P3C_ID } from './printers';
import { findPrinterModel } from './printers/catalogue';
import {
  LOW_CONTRAST_MESSAGE,
  REQUIRE_PAPER_WHEN_LOW_CONTRAST,
  setNeedsPaper,
} from './calibration/referenceContrast';

export interface SetNote {
  id:
    | 'single'
    | 'paper'
    | 'no-white'
    | 'no-black'
    | 'see-through'
    | 'material'
    | 'printer';
  text: string;
  /** a problem the user should act on (shown in the warning colour) */
  bad?: boolean;
}

/** Shown in the trust popover when a recipe mixes black with a colour (measured: median about 8 dE00 against about 3). */
export const BLACK_MIX_MESSAGE =
  'Some colours mix black with a colour; these are the least accurate mixes in the preview, so check them on a print.';

export const SINGLE_FILAMENT_MESSAGE =
  'Add at least a second filament to calibrate mixes.';

/** Short printer name for a catalogue model id ("P3C", "X1 Carbon"); 'another printer' when unknown. */
export function printerShortName(id: string): string {
  const m = findPrinterModel(id);
  return m ? m.name.replace(/^Bambu Lab /, '') : 'another printer';
}

const list = (names: string[]) =>
  names.length < 3
    ? names.join(' and ')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

/**
 * Notes for a set. `calibratedOn` is the printer id the set's stored calibrations were made on when that
 * is not the active printer (absent: nothing to say).
 */
export function setNotes(
  set: FilamentSet,
  opts: { calibratedOn?: string } = {},
): SetNote[] {
  const fs = set.filaments;
  const out: SetNote[] = [];
  if (fs.length < 2) {
    out.push({ id: 'single', text: SINGLE_FILAMENT_MESSAGE, bad: true });
    return out;
  }
  const roles = filamentRoles(fs);
  const paper = REQUIRE_PAPER_WHEN_LOW_CONTRAST && setNeedsPaper(set);
  if (paper) out.push({ id: 'paper', text: LOW_CONTRAST_MESSAGE, bad: true });
  else {
    if (!roles.some((r) => r.white))
      out.push({
        id: 'no-white',
        text: 'This set has no white filament. Put white paper in the photo so the white level can be read from it, or add a white filament.',
      });
    if (!hasOpaqueDark(fs))
      out.push({
        id: 'no-black',
        text: 'This set has no opaque black filament, so there is no dark reference. The calibration is an estimate until it is measured from a photo.',
      });
  }
  const see = fs.filter((f) => f.transparency);
  if (see.length)
    out.push({
      id: 'see-through',
      text: `${list(see.map((f) => f.name))} ${see.length > 1 ? 'are' : 'is'} clear or see-through. ${see.length > 1 ? 'They are' : 'It is'} calibrated as a colour and never used as a reference. Mark a solid part see-through to print it in ${see.length > 1 ? 'one of them' : 'it'}.`,
    });
  const other = nonPlaFilaments(fs);
  if (other.length)
    out.push({
      id: 'material',
      text: `${list(
          other.map((f) =>
            f.name.toUpperCase().includes(materialOf(f))
              ? f.name
              : `${f.name} (${materialOf(f)})`,
          ),
        )} ${other.length > 1 ? 'are' : 'is'} not PLA. Colours are only mixed between filaments of the same material, and the preview works.`,
    });
  if (opts.calibratedOn)
    out.push({
      id: 'printer',
      text: `Calibration was done on a ${printerShortName(opts.calibratedOn)}. Another printer can lay the colours down a little differently.`,
    });
  return out;
}

/**
 * Printer id the calibrated filaments were fitted on when that is not the active printer (the first one
 * found); undefined when every calibrated filament was fitted on the active printer or none is calibrated.
 * A calibration without a printer id counts as made on the P3C.
 */
export function calibratedElsewhere(
  statuses: readonly FilamentStatus[],
  activePrinterKey: string,
): string | undefined {
  return statuses.find(
    (s) => s.calibrated && (s.printer ?? P3C_ID) !== activePrinterKey,
  )?.printer;
}
