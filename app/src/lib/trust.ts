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
      label: 'Stale: filaments changed',
      detail: 'Filament changed: estimated until recalibrated.',
      estimatedSlots: est,
    };
  if (opts.estimate === 'simplified')
    return {
      kind: 'estimate',
      label: 'Rough estimate',
      detail:
        'Colour estimate did not finish: preview much rougher. Try again or calibrate.',
      estimatedSlots: est,
    };
  if (opts.estimate === 'provisional')
    return {
      kind: 'estimate',
      label: 'Preview not final yet',
      detail: 'Colours may still shift.',
      estimatedSlots: est,
    };
  if (opts.tableMissing)
    return {
      kind: 'stale',
      label: 'Latest calibration not in use',
      detail:
        'Latest calibration may not be saved, so it is not used. Recalibrate or load your file.',
      estimatedSlots: filaments.map((f) => f.slot),
    };
  const editedNote = opts.edited
    ? ' Edited set: only filaments measured before count as calibrated.'
    : '';
  const newerNote = opts.newerElsewhere
    ? ' Another set has a newer calibration; this one keeps its own.'
    : '';
  if (!filaments.length || est.length === filaments.length)
    return {
      kind: 'estimate',
      label: 'Estimate only (colour + TD)',
      detail: `From published colours and TD. Prints can differ.${editedNote}`,
      estimatedSlots: est,
    };
  if (opts.otherPrinter && est.length < filaments.length)
    return {
      kind: 'partial',
      label: `Calibrated on a ${opts.calibratedOn ?? 'P3C'}, not on this printer`,
      detail: 'Preview is an estimate until calibrated on this printer.',
      estimatedSlots: est,
    };
  if (opts.edited && !est.length)
    return {
      kind: 'partial',
      label: 'Edited set: calibrated separately',
      detail: 'Filaments measured separately.',
      estimatedSlots: [],
    };
  if (est.length)
    return {
      kind: 'partial',
      label: `Partly calibrated: ${est.length} filament${est.length === 1 ? '' : 's'} estimated`,
      detail: `Mixes with slot${est.length === 1 ? '' : 's'} ${est.join(', ')} are less certain.${editedNote}${newerNote}`,
      estimatedSlots: est,
    };
  const date = latestFit(filaments) ?? 'shipped fit';
  return {
    kind: 'calibrated',
    label: `Calibrated, ${date}`,
    detail: `From your calibration photo.${newerNote}`,
    estimatedSlots: [],
  };
}
