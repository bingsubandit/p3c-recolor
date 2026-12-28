// The peeled 3D view is behind `?peel` until its speed is measured on real devices (U.23).
import {
  GENERIC_LINE_WIDTH_MM,
  genericShared,
} from './genericOptics';
import type { SetFilament } from './filaments';
import type { PeelPrint } from './peelCompose';
import type { ProcessSettings } from './printers';

export const PEEL_ON =
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('peel');

/** What the peeled view needs besides the light model. */
export interface PeelSetup {
  /** the active set: which filaments are see-through */
  filaments: readonly SetFilament[];
  print: PeelPrint;
}

/** Sparse infill of the default process ("0.20mm CMYK"), for a printer whose template states none. */
const DEFAULT_INFILL = 0.05;

/** Walls and infill as the export prints them: the active printer's process. */
export function peelPrint(
  s: Pick<ProcessSettings, 'wallLoops' | 'settings'>,
): PeelPrint {
  const v: unknown = s.settings.sparse_infill_density;
  const pct = parseFloat(String(Array.isArray(v) ? v[0] : (v ?? '')));
  return {
    // the light model's convention: loops of the generic line width (3 x 0.4 = its 1.2 mm wall)
    wall: s.wallLoops
      ? s.wallLoops * GENERIC_LINE_WIDTH_MM
      : genericShared().depth,
    infill: Number.isFinite(pct) ? pct / 100 : DEFAULT_INFILL,
  };
}
