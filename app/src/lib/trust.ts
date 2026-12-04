import type { FilamentStatus } from './sets';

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

/**
 * Trust state of the preview from the per-filament calibration status of the active set. `stale` is for
 * the day calibrations record the filament they were fitted for; nothing sets it yet.
 */
export function trustState(
  filaments: FilamentStatus[],
  opts: { stale?: boolean } = {},
): Trust {
  const est = filaments.filter((f) => !f.calibrated).map((f) => f.slot);
  const fitted = filaments
    .map((f) => f.fittedAt)
    .filter((d): d is string => !!d && d !== 'built-in')
    .sort();
  if (opts.stale)
    return {
      kind: 'stale',
      label: 'Stale: filaments changed since calibration',
      detail:
        'A filament in this set is not the one the calibration was made for. The preview falls back to estimates for it until you calibrate again.',
      estimatedSlots: est,
    };
  if (!filaments.length || est.length === filaments.length)
    return {
      kind: 'estimate',
      label: 'Estimate only (published colour + TD)',
      detail:
        'The preview is guessed from each filament’s published colour and transparency (TD). It is a good first look, but real prints can differ. Calibrate for this printer and these filaments to make it accurate.',
      estimatedSlots: est,
    };
  if (est.length)
    return {
      kind: 'partial',
      label: `Partly calibrated: ${est.length} filament${est.length === 1 ? '' : 's'} estimated`,
      detail: `Calibrated filaments use measured optics; slot${est.length === 1 ? '' : 's'} ${est.join(', ')} still use published colour + TD. Mixes with the estimated filaments are less certain.`,
      estimatedSlots: est,
    };
  const date = fitted.length
    ? fitted[fitted.length - 1].slice(0, 10)
    : 'shipped fit';
  return {
    kind: 'calibrated',
    label: `Calibrated for this printer and these filaments, ${date}`,
    detail:
      'Every filament of this set has optics measured from a photo of a calibration print, so the preview follows what these filaments actually do on this printer.',
    estimatedSlots: [],
  };
}
