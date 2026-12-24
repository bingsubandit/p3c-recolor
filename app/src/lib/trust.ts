import type { EstimateState, FilamentStatus } from './sets';

export type TrustKind = 'estimate' | 'calibrated' | 'partial' | 'stale';

export interface Trust {
  kind: TrustKind;
  /** chip text */
  label: string;
  /** popover text, words only (no accuracy numbers until the plate v3 results are in) */
  detail: string;
  /** 1-based slots whose filament is only estimated (partial state) */
  estimatedSlots: number[];
}

/** Date (YYYY-MM-DD) of the newest fit among the filaments; none for the shipped fit alone. */
export function latestFit(filaments: FilamentStatus[]): string | undefined {
  const fitted = filaments
    .map((f) => f.fittedAt)
    .filter((d): d is string => !!d && d !== 'built-in')
    .sort();
  return fitted.length ? fitted[fitted.length - 1].slice(0, 10) : undefined;
}

/**
 * Trust state of the preview from the per-filament calibration status of the active set. `stale` is for
 * the day calibrations record the filament they were fitted for; nothing sets it yet.
 */
export function trustState(
  filaments: FilamentStatus[],
  opts: {
    stale?: boolean;
    /** fits are stored whose table is not the one in use (sets.ts tableHoldsFits) */
    tableMissing?: boolean;
    /** another set has calibrated these filaments since the table in use was made (sets.ts newerFitElsewhere) */
    newerElsewhere?: boolean;
    /**
     * The set was edited (a custom set that was not fitted as a whole): filaments that still match a
     * stored calibration reuse its optics, but the set itself is never reported as calibrated.
     */
    edited?: boolean;
    /** a catalogue printer other than the P3C: the shipped and fitted calibrations were made on a P3C */
    otherPrinter?: boolean;
    /** short name of the printer the calibrations were made on (default 'P3C'); only read with otherPrinter */
    calibratedOn?: string;
    /**
     * State of the automatic estimate (sets.ts getEstimateState). `provisional`: the quick preview is shown
     * while the estimate runs; `simplified`: it failed and the quick preview stays. Default `finished`.
     */
    estimate?: EstimateState;
  } = {},
): Trust {
  const est = filaments.filter((f) => !f.calibrated).map((f) => f.slot);
  if (opts.stale)
    return {
      kind: 'stale',
      label: 'Stale: filaments changed since calibration',
      detail:
        'A filament in this set is not the one the calibration was made for. The preview falls back to estimates for it until you calibrate again.',
      estimatedSlots: est,
    };
  if (opts.estimate === 'simplified')
    return {
      kind: 'estimate',
      label: 'Simplified estimate (the full estimate failed)',
      detail:
        'The full estimate from each filament’s published colour and transparency (TD) could not be calculated, so the preview only mixes the published colours simply and ignores transparency. Real prints can differ more than usual. Try again after changing a filament, or calibrate for this printer and these filaments.',
      estimatedSlots: est,
    };
  if (opts.estimate === 'provisional')
    return {
      kind: 'estimate',
      label: 'Provisional preview (colour estimate still running)',
      detail:
        'The preview mixes the published colours simply while the full estimate, which also uses each filament’s transparency (TD), is calculated. Colours may shift a little when it finishes, and the unlocked colours are chosen again then. You do not need a calibration print for it.',
      estimatedSlots: est,
    };
  if (opts.tableMissing)
    return {
      kind: 'stale',
      label: 'Latest calibration not in use',
      detail:
        'The colour table in use does not include your latest calibration (it may not have been saved), so the preview does not follow it. Calibrate again, or import a calibration file you kept.',
      estimatedSlots: filaments.map((f) => f.slot),
    };
  const editedNote = opts.edited
    ? ' You changed this set, so it counts as calibrated only for filaments that match an earlier measurement.'
    : '';
  const newerNote = opts.newerElsewhere
    ? ' Another set has a newer calibration of these filaments; this set keeps its own.'
    : '';
  if (!filaments.length || est.length === filaments.length)
    return {
      kind: 'estimate',
      label: 'Estimate only (published colour + TD)',
      detail: `The preview is guessed from each filament’s published colour and transparency (TD). It is a good first look, but real prints can differ. Calibrate for this printer and these filaments to make it accurate.${editedNote}`,
      estimatedSlots: est,
    };
  if (opts.otherPrinter && est.length < filaments.length)
    return {
      kind: 'partial',
      label: `Calibrated on a ${opts.calibratedOn ?? 'P3C'}, not on this printer`,
      detail: `The measurements of these filaments were made on a ${opts.calibratedOn ?? 'P3C'}. Another printer can lay the colours down a little differently, so treat the preview as an estimate until you calibrate on this printer.`,
      estimatedSlots: est,
    };
  if (opts.edited && !est.length)
    return {
      kind: 'partial',
      label: 'Edited set: not calibrated as a whole',
      detail:
        'Every filament matches an earlier measurement and reuses it, but this exact set has not been calibrated together. Calibrate it to confirm the preview.',
      estimatedSlots: [],
    };
  if (est.length)
    return {
      kind: 'partial',
      label: `Partly calibrated: ${est.length} filament${est.length === 1 ? '' : 's'} estimated`,
      detail: `Calibrated filaments use measured optics;${est.length ? ` slot${est.length === 1 ? '' : 's'} ${est.join(', ')} still use published colour + TD.` : ' the others are estimates.'} Mixes with the estimated filaments are less certain.${editedNote}${newerNote}`,
      estimatedSlots: est,
    };
  const date = latestFit(filaments) ?? 'shipped fit';
  return {
    kind: 'calibrated',
    label: `Calibrated for this printer and these filaments, ${date}`,
    detail: `Every filament of this set has optics measured from a photo of a calibration print, so the preview follows what these filaments actually do on this printer.${newerNote}`,
    estimatedSlots: [],
  };
}

/** Plain-language description of the two colour routes, shown in the status popover (no accuracy numbers). */
export const ROUTE_ESTIMATE =
  'Estimate: the preview is worked out from each filament’s published colour and transparency (TD). You need no print for it, and it is a good first look.';
export const ROUTE_CALIBRATED =
  'Calibrated: you print a calibration card, photograph it and the app measures how these filaments look on your printer. The preview then follows that measurement.';
export const ROUTE_HOW =
  'To go from estimate to calibrated, press Calibrate in Setup and follow the steps.';

/**
 * The route sentences the status detail does not already say. The detail of an estimate
 * names the estimate route, that of a calibrated set the calibrated route; a partly
 * calibrated set names the estimate route only when it lists published-colour slots.
 */
export function routeNote(kind: TrustKind, detail = ''): string[] {
  if (kind === 'calibrated') return [ROUTE_ESTIMATE];
  if (kind === 'partial')
    return /published/.test(detail)
      ? [ROUTE_CALIBRATED, ROUTE_HOW]
      : [ROUTE_CALIBRATED, ROUTE_ESTIMATE, ROUTE_HOW];
  return [ROUTE_CALIBRATED, ROUTE_HOW];
}
