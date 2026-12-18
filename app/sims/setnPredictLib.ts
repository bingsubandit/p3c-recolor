// Shared pieces of the set N stage 3B prediction sim (setn_s3b_predict.sim.ts) and its test: the generic model, the plan
// of the top and roof cells and the Monte Carlo items, with the camera angle option (PSI_F, PSI_T in degrees; the default
// 0 is the registered nominal camera and reproduces project/research/s3b-setN/predictions.json).
import type { RGB } from '../src/lib/color';
import { BUILTIN_SET, modelFromSet } from '../src/lib/filaments';
import { BAKE_TARGET_DE00 } from '../src/lib/lightmodel/photonBudget';
import { ESTIMATE_SEED } from '../src/lib/genericOptics';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import { NO_BLACK } from '../src/lib/lightmodel/v2/materials';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import type {
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import {
  PHOTON_SEEDS,
  plateAPlan,
  plateObservations,
  predKeyOf,
  syntheticPhotos,
} from './plateALib';

import { readFileSync } from 'node:fs';
import { psiFromAcceptedList, type Psi } from './setnPsiLib';

export type { Psi };
/**
 * The camera angles of the run, degrees, default 0 (nominal): PSI_F (elevation of the F photos) and PSI_T (tilt of the T
 * photos), or, from the registration, ACCEPTED_PHOTOS=<accepted_photos.json>: the angles computed from its cameras by the
 * rule of `setnPsiLib.ts` (Amendment 8 (5c)). Both at once is an error.
 */
export function psiFromEnv(
  env: Record<string, string | undefined> = process.env,
): Psi {
  if (env.ACCEPTED_PHOTOS) {
    if (env.PSI_F || env.PSI_T)
      throw new Error('ACCEPTED_PHOTOS and PSI_F / PSI_T are exclusive');
    return psiFromAcceptedList(
      JSON.parse(readFileSync(env.ACCEPTED_PHOTOS, 'utf8')),
    );
  }
  const num = (v: string | undefined) =>
    v === undefined || v === '' ? 0 : Number(v);
  const psi = { psiF: num(env.PSI_F), psiT: num(env.PSI_T) };
  if (!Number.isFinite(psi.psiF) || !Number.isFinite(psi.psiT))
    throw new Error('PSI_F and PSI_T must be numbers (degrees)');
  return psi;
}
export const isNominal = (psi: Psi) => psi.psiF === 0 && psi.psiT === 0;

export const r5 = (v: number) => Math.round(v * 1e5) / 1e5;
export const SLOT = ['C', 'M', 'Y', 'K', 'W'];
export const label = (r: RecipeRef) =>
  r.comps
    .map((c, i) => `${SLOT[c]}${Math.round(r.ratios[i] * 100)}`)
    .join('')
    .replace(/^([CMYKW])100$/, '$1');
export const K_MAT = 3;
export const W_MAT = 4;
/** Scorable under Amendments 2 and 3 (set N has no top-down photo of piece A). */
export const SCORABLE = (id: string, unit: number) =>
  id.startsWith('F:roofF:') || unit >= 8;

let model: ModelV2 | null = null;
export function genericModel(): ModelV2 {
  if (!model) {
    const v1 = modelFromSet(BUILTIN_SET, {
      kernel: 'engine',
      mcTarget: BAKE_TARGET_DE00,
      seed: ESTIMATE_SEED,
    });
    model = {
      ...v1ToV2(v1),
      blackModel: 'physical',
      black: { ...NO_BLACK },
      deposit: 0,
    };
  }
  return model;
}

export function plan(psi: Psi = { psiF: 0, psiT: 0 }) {
  const p = plateAPlan();
  return plateObservations(p, syntheticPhotos(p), psi).filter((o) =>
    ['top', 'roofF', 'roofT'].includes(o.feature),
  );
}
export type Obs = ReturnType<typeof plan>[number];
export const parts = (o: Obs): [RecipeRef, ObsGeometry][] => [
  [o.recipe, o.geometry],
  [o.ref!.k.recipe, o.ref!.k.geometry],
  [o.ref!.w.recipe, o.ref!.w.geometry],
];
export const mcKey = (recipe: RecipeRef, geometry: ObsGeometry) =>
  predKeyOf({ recipe, geometry });

/** The Monte Carlo items: every E45 cell and pin (roofs), deduplicated, in a fixed order. */
export function mcItems(
  psi: Psi = { psiF: 0, psiT: 0 },
): [RecipeRef, ObsGeometry][] {
  const seen = new Set<string>();
  const out: [RecipeRef, ObsGeometry][] = [];
  for (const o of plan(psi))
    if (o.feature !== 'top')
      for (const [r, g] of parts(o)) {
        const k = mcKey(r, g);
        if (seen.has(k)) continue;
        seen.add(k);
        out.push([r, g]);
      }
  return out;
}
export const mc = (r: RecipeRef, g: ObsGeometry, photons: number): RGB => {
  const runs = PHOTON_SEEDS.map(
    (seed) => predictObs(genericModel(), r, g, { photons, seed }).value,
  );
  return [0, 1, 2].map(
    (c) => runs.reduce((s, v) => s + v[c], 0) / runs.length,
  ) as RGB;
};
