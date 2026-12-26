// Conversion of one fit to other shared terms (see sharedTerms.ts). Kept apart from the cache so that the worker
// holds only this.
import type { RGB } from '../color';
import { deltaE00, linToLab } from '../color';
import { ESTIMATE_SEED } from '../genericOptics';
import { ENGINE_PILOT } from '../lightmodel/bakeCore';
import { engineModel, engineObs, engineRgb } from '../lightmodel/engine';
import { invertFilamentEngine } from '../lightmodel/engineInvert';
import type { Model } from '../lightmodel/model';
import {
  BAKE_TARGET_DE00,
  mcSdDE00,
  PHOTON_LIMITS,
  photonsFor,
} from '../lightmodel/photonBudget';

export interface Terms {
  rback: number;
  ri: number;
  layer: number;
  depth: number;
}
export interface Optics {
  mut: RGB;
  alb: RGB;
}
export interface Conversion {
  optics: Optics;
  from: Terms;
  to: Terms;
}

export const sameTerms = (a: Terms, b: Terms): boolean =>
  a.rback === b.rback &&
  a.ri === b.ri &&
  a.layer === b.layer &&
  a.depth === b.depth;

const wall = (o: Optics, t: Terms): Model => ({
  filaments: [{ mut: [...o.mut], alb: [...o.alb] }],
  rback: t.rback,
  ri: t.ri,
  layer: t.layer,
  depth: t.depth,
  dark: [],
  white: [],
});

/**
 * The albedo that gives `optics` under `to` the solid it has under `from`, or null when the albedo reaches its limit
 * before that: the solid then stays further off than the inversion's own noise target (BAKE_TARGET_DE00). Both solids
 * use the same photons and seed.
 */
export function convertFit({ optics, from, to }: Conversion): RGB | null {
  const own = engineModel(wall(optics, from));
  const obs = engineObs(own, [0], [1]);
  const pilot = engineRgb(own, obs, ENGINE_PILOT, ESTIMATE_SEED);
  const photons = photonsFor(
    mcSdDE00(pilot.value, pilot.variance),
    ENGINE_PILOT,
    BAKE_TARGET_DE00,
    { min: ENGINE_PILOT, max: PHOTON_LIMITS.max },
  );
  const target = engineRgb(own, obs, photons, ESTIMATE_SEED).value;
  const model = wall(optics, to);
  const { alb } = invertFilamentEngine(model, 0, target, {
    seed: ESTIMATE_SEED,
    photons,
  });
  model.filaments[0].alb = alb;
  const conv = engineModel(model);
  const got = engineRgb(conv, engineObs(conv, [0], [1]), photons, ESTIMATE_SEED)
    .value;
  return deltaE00(linToLab(got), linToLab(target)) <= BAKE_TARGET_DE00
    ? alb
    : null;
}
