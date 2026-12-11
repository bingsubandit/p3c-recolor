// Plate v3 geometry A' (16 recipes, two 8-unit pieces + wedge piece): predictions of every observation as the SHIPPED
// model gives them, and the scoring rule of the pre-registration (project/test-prints/plate-v3-A/predictions.md).
// Shared by plate_a_predict.sim.ts (writes the predictions before any photo exists) and plate_a_score.sim.ts (scores
// the photos later with the same model, seeds and photons). Nothing here fits anything.
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import modelJson from '../src/assets/model_cone.json' with { type: 'json' };
import { modelFromJson, type ModelJson } from '../src/lib/lightmodel/model';
import { v1ToV2 } from '../src/lib/lightmodel/v2/model';
import { predictObs } from '../src/lib/lightmodel/v2/predict';
import type {
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../src/lib/lightmodel/v2/types';
import type { EvalPool } from '../src/lib/calibration/fitv2/pool';
import {
  buildObservationsV3,
  type BuildOptions,
} from '../src/lib/calibration/v3/observations';
import { layoutBoxes } from '../src/lib/calibration/v3/layout';
import { pinPlace, piecePins } from '../src/lib/calibration/v3/pins';
import { cmykwPlan, sceneCamera } from '../src/lib/calibration/v3/synth';
import type {
  MeasuredV3,
  ObservationV2,
  PlateV3Plan,
  RawReading,
} from '../src/lib/calibration/v3/types';

export const PHOTON_SEEDS = [7, 13];
export const PHOTONS = 200000;
/** Nominal camera of the print instructions (level, square) and an alternative for the sensitivity check. */
export const PSI = {
  nominal: { psiF: 0, psiT: 0 },
  alt: { psiF: 10, psiT: 5 },
} as const;
export const predKeyOf = (
  o: Pick<ObservationV2, 'recipe' | 'geometry'>,
): string => JSON.stringify([o.recipe, o.geometry]);

/** The shipped model as the app predicts with it before any calibration: model_cone.json as v2, cavity interior. */
export const shippedV2 = (): ModelV2 => ({
  ...v1ToV2(modelFromJson(modelJson as unknown as ModelJson)),
  interior: { kind: 'cavity' },
});

export const plateAPlan = (): PlateV3Plan => cmykwPlan();

/** Synthetic readings for every box of every photo: only geometry matters (the builder needs a reading per box). */
export function syntheticPhotos(plan: PlateV3Plan): {
  F: MeasuredV3[];
  T: MeasuredV3[];
} {
  const out = { F: [] as MeasuredV3[], T: [] as MeasuredV3[] };
  plan.pieces.forEach((pc, piece) => {
    for (const photo of ['F', 'T'] as const) {
      if (!pc.photos.includes(photo)) continue;
      const { cam } = sceneCamera(plan, photo, { piece });
      const boxes = layoutBoxes(plan, photo, cam, piece);
      const readings: RawReading[] = boxes.map((b) => {
        const pinK =
          b.feature.startsWith('pin') &&
          pinPlace(plan, b.unit ?? 0).colour === 'K';
        const wedgeK = /wedgeK:\d+:0$/.test(b.id);
        const wedgeW = /wedgeW:\d+:0$/.test(b.id);
        const v = pinK || wedgeK ? 0.02 : wedgeW ? 0.8 : 0.3;
        return {
          id: b.id,
          lin: [v, v, v] as RGB,
          n: 100,
          clipFrac: 0,
          crushFrac: 0,
          spread: 0.02,
        };
      });
      out[photo].push({
        piece,
        camera: cam,
        readings,
        features: boxes,
        issues: [],
      });
    }
  });
  return out;
}

export interface Pred {
  value: RGB;
  sd: RGB;
}
const predKey = predKeyOf;

/** Predictions of unique (recipe, geometry) pairs: mean of PHOTON_SEEDS independent runs. */
export function predictUnique(
  m: ModelV2,
  items: Pick<ObservationV2, 'recipe' | 'geometry'>[],
  photons: number,
  seeds = PHOTON_SEEDS,
): { map: Map<string, Pred>; seedSpread: Map<string, number> } {
  const map = new Map<string, Pred>();
  const seedSpread = new Map<string, number>();
  for (const it of items) {
    const key = predKey(it);
    if (map.has(key)) continue;
    const runs = seeds.map((seed) =>
      predictObs(m, it.recipe, it.geometry, { photons, seed }),
    );
    const n = runs.length;
    const value = [0, 1, 2].map(
      (c) => runs.reduce((s, r) => s + r.value[c], 0) / n,
    ) as RGB;
    const sd = [0, 1, 2].map(
      (c) =>
        Math.sqrt(runs.reduce((s, r) => s + (r.variance?.[c] ?? 0), 0)) / n,
    ) as RGB;
    map.set(key, { value, sd });
    if (n > 1)
      seedSpread.set(
        key,
        deltaE00(safeLab(runs[0].value), safeLab(runs[1].value)),
      );
  }
  return { map, seedSpread };
}

/**
 * `predictUnique` on a worker pool: the same runs (every unique pair at every seed, one pool item each, so the
 * heaviest run is the only tail), the same sums in the same order, hence bit-identical results for any pool size.
 */
export async function predictUniqueAsync(
  pool: EvalPool,
  m: ModelV2,
  items: Pick<ObservationV2, 'recipe' | 'geometry'>[],
  photons: number,
  seeds = PHOTON_SEEDS,
): Promise<{ map: Map<string, Pred>; seedSpread: Map<string, number> }> {
  const keys: string[] = [];
  const work: { recipe: RecipeRef; geometry: ObsGeometry; seed: number }[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const key = predKey(it);
    if (seen.has(key)) continue;
    seen.add(key);
    keys.push(key);
    for (const seed of seeds)
      work.push({ recipe: it.recipe, geometry: it.geometry, seed });
  }
  const res = await pool.run({ model: m, items: work, photons, grad: false });
  const map = new Map<string, Pred>();
  const seedSpread = new Map<string, number>();
  const n = seeds.length;
  keys.forEach((key, k) => {
    const runs = res.slice(k * n, (k + 1) * n);
    const value = [0, 1, 2].map(
      (c) => runs.reduce((s, r) => s + r.value[c], 0) / n,
    ) as RGB;
    const sd = [0, 1, 2].map(
      (c) => Math.sqrt(runs.reduce((s, r) => s + r.variance[c], 0)) / n,
    ) as RGB;
    map.set(key, { value, sd });
    if (n > 1)
      seedSpread.set(
        key,
        deltaE00(safeLab(runs[0].value), safeLab(runs[1].value)),
      );
  });
  return { map, seedSpread };
}

/** Lab as the app's observation function takes it (channels floored at 1e-4). */
export const safeLab = (v: RGB) =>
  linToLab(v.map((x) => Math.max(x, 1e-4)) as RGB);

export type PlateClass =
  'wall' | 'roof' | 'top' | 'skin over K' | 'skin over W' | 'wedge' | 'pin';

export const classOf = (o: Pick<ObservationV2, 'feature'>): PlateClass =>
  o.feature === 'wall'
    ? 'wall'
    : o.feature === 'roofF' || o.feature === 'roofT'
      ? 'roof'
      : o.feature === 'top'
        ? 'top'
        : o.feature === 'skinK'
          ? 'skin over K'
          : o.feature === 'skinW'
            ? 'skin over W'
            : 'wedge';

/** Build the observations of the whole plate (nominal camera psi when psiF / psiT are given). */
export function plateObservations(
  plan: PlateV3Plan,
  photos: { F: MeasuredV3[]; T: MeasuredV3[] },
  opts: BuildOptions = {},
): ObservationV2[] {
  return buildObservationsV3(plan, photos, opts).obs;
}

/** Measured value on the model's footing: v = RK + q (RW - RK), q = (raw - rawK) / (rawW - rawK) per channel. */
export function measuredOnModelFooting(
  raw: RGB,
  rawK: RGB,
  rawW: RGB,
  RK: RGB,
  RW: RGB,
): RGB {
  return [0, 1, 2].map((c) => {
    const q = (raw[c] - rawK[c]) / (rawW[c] - rawK[c]);
    return RK[c] + q * (RW[c] - RK[c]);
  }) as RGB;
}

export interface ScoredObs {
  id: string;
  cls: PlateClass;
  unit?: number;
  piece?: number;
  dE00: number;
}

/** Score the observations with references (pair path): dE00 of the model's sample value vs the measured one. */
export function scoreObservations(
  obs: ObservationV2[],
  preds: Map<string, Pred>,
): ScoredObs[] {
  const out: ScoredObs[] = [];
  for (const o of obs) {
    const Rx = preds.get(predKey(o))!.value;
    if (!o.ref) {
      // paper path: the reading is already on the model's scale (anchored), compare directly
      out.push({
        id: o.id,
        cls: classOf(o),
        unit: o.unit,
        piece: o.piece,
        dE00: deltaE00(safeLab(Rx), safeLab(o.raw)),
      });
      continue;
    }
    const RK = preds.get(predKey(o.ref.k))!.value;
    const RW = preds.get(predKey(o.ref.w))!.value;
    const v = measuredOnModelFooting(o.raw, o.ref.k.raw, o.ref.w.raw, RK, RW);
    out.push({
      id: o.id,
      cls: classOf(o),
      unit: o.unit,
      piece: o.piece,
      dE00: deltaE00(safeLab(Rx), safeLab(v)),
    });
  }
  return out;
}

export const quantile = (v: number[], q: number): number => {
  if (!v.length) return NaN;
  const s = [...v].sort((a, b) => a - b);
  const p = q * (s.length - 1);
  const lo = Math.floor(p),
    hi = Math.ceil(p);
  return s[lo] + (s[hi] - s[lo]) * (p - lo);
};

export const summary = (v: number[]) => ({
  n: v.length,
  median: quantile(v, 0.5),
  p90: quantile(v, 0.9),
  mean: v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN,
});

/** Pin geometry predictions of one pin reading id: which feature it is and whether it is K or W. */
export interface PinItem {
  id: string;
  photo: 'F' | 'T';
  piece: number;
  pin: number;
  local: number;
  colour: 'K' | 'W';
  feature: string;
  x: number;
}

export function pinItems(plan: PlateV3Plan): PinItem[] {
  const out: PinItem[] = [];
  for (const [piece, pc] of plan.pieces.entries()) {
    if (pc.kind !== 'row') continue;
    for (const k of piecePins(plan, piece)) {
      const p = pinPlace(plan, k);
      for (const [photo, feats] of [
        ['F', ['pinLow', 'pinMid', 'pinRoofF']],
        ['T', ['pinTop', 'pinRoofT']],
      ] as const)
        for (const f of feats)
          out.push({
            id: `${photo}:${f}:${k}`,
            photo,
            piece,
            pin: k,
            local: p.local,
            colour: p.colour,
            feature: f,
            x: p.x0 + p.w / 2,
          });
    }
  }
  return out;
}

/**
 * Leave-one-out pin check of one pin: its reading against the same-colour pins on either side (interpolated in x) and the
 * opposite colour interpolated at its x. Defined only for pins with a same-colour and an opposite-colour pin on both
 * sides (interior pins). Returns the measured q (0 for a perfect K pin, 1 for a perfect W pin, per channel) and the
 * relative luminance error of the pin against its same-colour interpolation.
 */
export function pinLoo(
  items: PinItem[],
  read: (id: string) => RGB | undefined,
  it: PinItem,
): { q: RGB; sameInterp: RGB; otherInterp: RGB; lumErr: number } | undefined {
  const same = items.filter(
    (p) =>
      p.piece === it.piece &&
      p.feature === it.feature &&
      p.colour === it.colour &&
      p.pin !== it.pin,
  );
  const other = items.filter(
    (p) =>
      p.piece === it.piece &&
      p.feature === it.feature &&
      p.colour !== it.colour,
  );
  const interp = (pts: PinItem[]): RGB | undefined => {
    const l = pts.filter((p) => p.x < it.x).sort((a, b) => b.x - a.x)[0];
    const r = pts.filter((p) => p.x > it.x).sort((a, b) => a.x - b.x)[0];
    if (!l || !r) return undefined;
    const a = read(l.id),
      b = read(r.id);
    if (!a || !b) return undefined;
    const t = (it.x - l.x) / (r.x - l.x);
    return [0, 1, 2].map((c) => a[c] + (b[c] - a[c]) * t) as RGB;
  };
  const s = interp(same),
    o = interp(other),
    me = read(it.id);
  if (!s || !o || !me) return undefined;
  const K = it.colour === 'K' ? s : o,
    W = it.colour === 'K' ? o : s;
  const q = [0, 1, 2].map((c) => (me[c] - K[c]) / (W[c] - K[c])) as RGB;
  const mean = (v: RGB) => (v[0] + v[1] + v[2]) / 3;
  return {
    q,
    sameInterp: s,
    otherInterp: o,
    lumErr: mean(me) / mean(s) - 1,
  };
}
