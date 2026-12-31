// What a calibration starts from, in one place: the black and white bases the photo measurement scales to, and the
// options of the fit. The calibration dialog and the production scorecard's arms (benchmark/arms.ts) both call this,
// so the benchmark exercises the dialog's own choice (stage 1 plan, step 8; risk R1: pin the start to a clean model).
import type { RGB } from '../color';
import { opaqueDarkSlot, setRoles, type FilamentSet } from '../filaments';
import type { Model } from '../lightmodel/model';
import type { RunFitOptions } from './fit';

export interface Bases {
  whiteBase?: RGB;
  blackBase?: RGB;
}

/**
 * The fit options for the filaments that the accepted cells determine (`free`). With `lowPhotons` (the `?calphotons`
 * code-path test override) every fit round runs at that fixed photon count and the final one at twice that.
 */
export function fitOptions(
  free: number[],
  lowPhotons?: number | null,
): RunFitOptions {
  return lowPhotons
    ? { photons: lowPhotons, finalPhotons: lowPhotons * 2, free }
    : { free };
}

/**
 * The measurement bases and fit options of a calibration of `set` that starts from `model`.
 * White: the model's measured base of the set's white-role filament. Black: that of the opaque dark filament.
 * A slot without a measured base gives `undefined` (the measurement then falls back to its own scale).
 */
export function calibrationInputs(
  model: Pick<Model, 'measuredBase'>,
  set: FilamentSet,
) {
  const white = setRoles(set).white;
  const dark = opaqueDarkSlot(set);
  const bases: Bases = {
    whiteBase:
      white !== undefined ? model.measuredBase?.[white - 1] : undefined,
    blackBase: dark !== undefined ? model.measuredBase?.[dark - 1] : undefined,
  };
  return { bases, fitOptions };
}
