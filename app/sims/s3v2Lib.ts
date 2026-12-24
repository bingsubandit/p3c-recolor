// Shared pieces of the S3 v2 sims: start models, box, fit options. Reads only through s3Data.ts.
import { modelFromSet, muPrior, type FilamentSet } from '../src/lib/filaments';
import type { FitOptions } from '../src/lib/lightmodel/calibrate';
import type { Model } from '../src/lib/lightmodel/model';
import type { Material } from './s3Data';
import { S3V2_CONFIG } from './s3v2Config';

export type StartKind = 'mid' | 'E1' | 'E2';

export const lnMuOf = (m: Material) => ({
  E1: Math.log(muPrior(m.hex, undefined)),
  E2: Math.log(muPrior(m.hex, m.td)),
});
/** the centre of the box and the primary start: the midpoint of E1 and E2 in ln mu_t */
export const lnMid = (m: Material): number => {
  const l = lnMuOf(m);
  return (l.E1 + l.E2) / 2;
};

export const setOf = (mats: Material[]): FilamentSet => ({
  id: 'prusa-fitting',
  name: 'prusa-fitting',
  filaments: mats.map((m, i) => ({
    slot: i + 1,
    name: m.name,
    hex: m.hex,
    ...(m.td !== undefined ? { td: m.td } : {}),
  })),
});

/** the production model of the set with every mu_t (grey) replaced by the start */
export function startModel(
  mats: Material[],
  kind: StartKind,
  smoke = false,
): Model {
  const m = modelFromSet(
    setOf(mats),
    smoke ? { photons: 1500, kernel: 'v1' } : undefined,
  );
  mats.forEach((x, i) => {
    const ln = kind === 'mid' ? lnMid(x) : lnMuOf(x)[kind];
    m.filaments[i].mut = [Math.exp(ln), Math.exp(ln), Math.exp(ln)];
  });
  return m;
}

export function fitOpts(
  mats: Material[],
  seed: number,
  free: number[],
  smoke = false,
): FitOptions {
  const f = S3V2_CONFIG.fit;
  return {
    search: 'lm',
    lmRounds: smoke ? 2 : f.lmRounds,
    lmIters: smoke ? 2 : f.lmIters,
    lmLastIters: smoke ? 4 : f.lmLastIters,
    lmTolSeeds: smoke ? 3 : f.lmTolSeeds,
    invertIters: f.invertIters,
    ...(smoke ? { photons: 1500 } : {}),
    seed,
    free,
    laplace: true,
    boxCentre: mats.map(lnMid),
  };
}
