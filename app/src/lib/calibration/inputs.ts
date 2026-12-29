// What a calibration starts from, in one place: the black and white bases the photo measurement scales to, and the
// options of the fit. The calibration dialog and the production scorecard's arms (benchmark/arms.ts) both call this,
// so the benchmark exercises the dialog's own choice (stage 1 plan, step 8; risk R1: pin the start to a clean model).
import { estimateAway } from '../userState/estimates';
import type { RGB } from '../color';
import { opaqueDarkSlot, setRoles, type FilamentSet } from '../filaments';
import { ESTIMATE_SEED } from '../genericOptics';
import type { Model } from '../lightmodel/model';
import type { RunFitOptions } from './fit';

/** Rounds of the fit; the dialog's value, kept here so the dialog and the benchmark cannot drift apart. */
export const FIT_ROUNDS = 2;

export interface Bases {
  whiteBase?: RGB;
  blackBase?: RGB;
}

/**
 * The fit options for the filaments that the accepted cells determine (`free`). With `lowPhotons` (the `?calphotons`
 * code-path test override) every fit round runs at that fixed photon count and the final one at twice that. `pairs`
 * (coverage rule 's5') frees (filament, channel) pairs instead of whole filaments.
 */
export function fitOptions(
  free: number[],
  lowPhotons?: number | null,
  pairs?: [number, number][],
): RunFitOptions {
  const base = lowPhotons
    ? {
        photons: lowPhotons,
        rounds: FIT_ROUNDS,
        finalPhotons: lowPhotons * 2,
        free,
      }
    : { rounds: FIT_ROUNDS, free };
  return pairs ? { ...base, freePairs: pairs } : base;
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

/**
 * The model a fit starts from (stage 2 plan section 1: the clean estimate; risk R1). A second calibration must not start
 * from the previous fit, or production is path-dependent: the filaments being fitted (`free`) are reset to the estimate
 * of their set entry (hex and TD, no optics, inverted on the engine at the shared target and seed, exactly as the
 * benchmark's `calibratedStart`), every other filament and every shared term keeps the model's value.
 */
export async function cleanStartModel(
  model: Model,
  set: FilamentSet,
  free: readonly number[],
  opts: {
    photons?: number;
    signal?: AbortSignal;
    onProgress?: (frac: number) => void;
  } = {},
): Promise<Model> {
  if (!free.length) return model;
  const estimate = await estimateAway(
    {
      ...set,
      filaments: set.filaments.map((f) => ({ ...f, optics: undefined })),
    },
    {
      seed: ESTIMATE_SEED,
      ...(opts.photons ? { photons: opts.photons } : {}),
    },
    opts.signal,
    opts.onProgress,
  );
  return {
    ...model,
    filaments: model.filaments.map((f, i) =>
      free.includes(i) ? { ...estimate.filaments[i] } : f,
    ),
  };
}
