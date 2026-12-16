// The engine (reciprocal kernel, v2/kernel.ts) as the forward model of the user fit and of the 90-degree column of the
// user rebake. The model stays a v1 `Model` (same parameters, same ModelJson); this wraps its optics for the engine
// with the settings that match v1 on a plain wall: mirror interior, no black patch, no deposit, g = 0.
import type { RGB } from '../color';
import type { Model } from './model';
import { bakeGeometry } from './v2/backing';
import { runKernel } from './v2/kernel';
import { v1ToV2 } from './v2/model';
import { NO_BLACK } from './v2/materials';
import { buildKernelInput } from './v2/predict';
import type { ModelV2, ObsGeometry, RecipeRef } from './v2/types';

/** The engine view of a v1 model (copies the optics: later edits of `m` are not seen). */
export function engineModel(m: Model): ModelV2 {
  return {
    ...v1ToV2(m),
    blackModel: 'physical',
    black: NO_BLACK,
    deposit: 0,
  } as ModelV2;
}

/** A recipe on a vertical wall (90 degrees) with its geometry, built once per observation. */
export interface EngineObs {
  recipe: RecipeRef;
  geom: ObsGeometry;
}

export function engineObs(
  m: ModelV2,
  slots: readonly number[],
  ratios: readonly number[],
): EngineObs {
  const recipe: RecipeRef = { comps: [...slots], ratios: [...ratios] };
  return { recipe, geom: bakeGeometry(m, recipe, 90) };
}

export interface ChannelValue {
  value: number;
  /** Monte Carlo variance of `value` */
  variance: number;
  /** kernel steps: a machine independent measure of the cost */
  steps: number;
  /** effective sample size share of the anchoring likelihood ratios (anchored runs only) */
  ess?: number;
}

/** One channel of one wall observation. The kernel seeds channel c with seed + c, as `predictRecipe` does. */
export function engineChannel(
  m: ModelV2,
  o: EngineObs,
  ch: number,
  photons: number,
  seed: number,
  anchor?: ModelV2,
): ChannelValue {
  const out = runKernel(
    buildKernelInput(m, o.recipe, o.geom, ch, photons, seed, undefined, anchor)
      .input,
  );
  return {
    value: out.value,
    variance: out.variance ?? 0,
    steps: out.steps,
    ...(anchor && out.ess !== undefined ? { ess: out.ess } : {}),
  };
}

/** Three channels with their variances. */
export function engineRgb(
  m: ModelV2,
  o: EngineObs,
  photons: number,
  seed: number,
): { value: RGB; variance: RGB } {
  const value: RGB = [0, 0, 0];
  const variance: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const r = engineChannel(m, o, c, photons, seed);
    value[c] = r.value;
    variance[c] = r.variance;
  }
  return { value, variance };
}
