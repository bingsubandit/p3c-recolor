// `lib/slopePair` at 200 photons, for tests of what is done with the values: jsdom and node have no Worker, so the
// engine would hold the test's only thread for minutes. Use as `vi.mock(path, () => import(...))`.
import { vi } from 'vitest';
import {
  LOW_SLOPE_ANGLE,
  SLOPE_ANGLES,
  staircaseGeometry,
} from '../../src/lib/flatTopColour';
import { predictObs } from '../../src/lib/lightmodel/v2/predict';

export const SLOPE_VERSION = 1;

export const slopePair = vi.fn<
  typeof import('../../src/lib/slopePair').slopePair
>((model, { recipe, side }) => {
  const ref = {
    comps: recipe.slots.map((x) => x - 1),
    ratios: recipe.ratios,
    ...(side === 'under' ? { fromBelow: true } : {}),
  };
  const at = (angle: number) =>
    predictObs(model, ref, staircaseGeometry(model, recipe, side, angle), {
      photons: 200,
      seed: 7,
    }).value;
  return [at(SLOPE_ANGLES[0]), at(SLOPE_ANGLES[1])];
});

export const slopeLow = vi.fn<
  typeof import('../../src/lib/slopePair').slopeLow
>((model, { recipe, side }) => {
  const ref = {
    comps: recipe.slots.map((x) => x - 1),
    ratios: recipe.ratios,
    ...(side === 'under' ? { fromBelow: true } : {}),
  };
  return predictObs(
    model,
    ref,
    staircaseGeometry(model, recipe, side, LOW_SLOPE_ANGLE),
    { photons: 200, seed: 7 },
  ).value;
});
