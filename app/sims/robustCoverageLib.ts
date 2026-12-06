// Scenes and coverage bookkeeping for the robust photo pipeline (v3/robust.ts): render a synthetic scene (v3/synth.ts
// sampleScene, renderRealistic) in several frames, run the pipeline, and compare every unit window's normalised
// colour with the scene's truth in signed dE00. Used by robust_coverage.sim.ts and by the unit test.
import {
  measureRobust,
  type RobustResult,
} from '../src/lib/calibration/v3/robust';
import { pinReference } from '../src/lib/calibration/v3/measure';
import { PIN_OF } from '../src/lib/calibration/v3/layout';
import { signedDE } from '../src/lib/calibration/v3/uncertainty';
import {
  cmykwPlan,
  renderRealistic,
  sampleScene,
  type LightFamily,
  type SceneSpec,
} from '../src/lib/calibration/v3/synth';
import type {
  FeatureKind,
  PlateV3Plan,
  RawReading,
  V3Photo,
} from '../src/lib/calibration/v3/types';
import type { RGB } from '../src/lib/color';

export interface WindowRecord {
  seed: number;
  id: string;
  feature: FeatureKind;
  view: 'F' | 'T';
  /** signed dE00 of the estimated colour against the truth */
  err: number;
  sigma: number;
  status: 'full' | 'weighted' | 'excluded';
  z: number;
  /** true luminance fraction of the window */
  qlum: number;
}

export interface SceneRun {
  spec: SceneSpec;
  result: RobustResult;
  windows: WindowRecord[];
}

/** The plan the scenes use: the CMYKW plan (two row pieces and the wedge strip). */
export const scenePlan = (): PlateV3Plan => cmykwPlan();

export function photosOf(
  plan: PlateV3Plan,
  spec: SceneSpec,
  piece: number,
  frames: number,
  size?: { width: number; height: number },
): V3Photo[] {
  const out: V3Photo[] = [];
  for (const photo of ['F', 'T'] as const)
    for (let f = 0; f < frames; f++) {
      const fr = renderRealistic(plan, spec, photo, piece, f, size);
      out.push({
        id: photo,
        piece,
        image: fr.image,
        clicks: fr.clicks,
        checks: fr.checks,
      });
    }
  return out;
}

/** Normalised colour of a unit window from the (merged) readings: (raw - K) / (W - K) with the pin references. */
export function normalisedOf(
  plan: PlateV3Plan,
  result: RobustResult,
  photo: 'F' | 'T',
  feature: FeatureKind,
  unit: number,
): RGB | undefined {
  const ms = photo === 'F' ? result.F : result.T;
  const piece = plan.units[unit].piece;
  const m = ms.find((x) => x.piece === piece);
  if (!m) return undefined;
  const byId = new Map(m.readings.map((r) => [r.id, r]));
  const raw = byId.get(`${photo}:${feature}:${unit}`);
  if (!raw || !raw.n) return undefined;
  const pf = PIN_OF[feature]!;
  const read = (id: string): RawReading | undefined => byId.get(id);
  const k = pinReference(plan, read, photo, pf, 'K', unit);
  const w = pinReference(plan, read, photo, pf, 'W', unit);
  if (!k || !w) return undefined;
  return [0, 1, 2].map(
    (c) =>
      (raw.lin[c] - k.reading.lin[c]) / (w.reading.lin[c] - k.reading.lin[c]),
  ) as RGB;
}

export function runScene(
  plan: PlateV3Plan,
  seed: number,
  family: LightFamily,
  opts: {
    frames?: number;
    piece?: number;
    size?: { width: number; height: number };
  } = {},
): SceneRun {
  const spec = sampleScene(plan, seed, family);
  const piece = opts.piece ?? 0;
  const photos = photosOf(plan, spec, piece, opts.frames ?? 3, opts.size);
  const result = measureRobust(plan, photos);
  const windows: WindowRecord[] = [];
  for (const photo of ['F', 'T'] as const) {
    const m = (photo === 'F' ? result.F : result.T).find(
      (x) => x.piece === piece,
    );
    if (!m?.uncertainty) continue;
    for (const [id, u] of Object.entries(m.uncertainty)) {
      const [, feature, unitS] = id.split(':');
      const unit = Number(unitS);
      const est = normalisedOf(
        plan,
        result,
        photo,
        feature as FeatureKind,
        unit,
      );
      const truth = spec.q.get(id);
      if (!est || !truth) continue;
      const err = signedDE(truth, est.map((v) => Math.max(0.002, v)) as RGB);
      windows.push({
        seed,
        id,
        feature: feature as FeatureKind,
        view: photo,
        err,
        sigma: u.sigma,
        status: u.status,
        z: err / Math.max(1e-6, u.sigma),
        qlum: (truth[0] + truth[1] + truth[2]) / 3,
      });
    }
  }
  return { spec, result, windows };
}

export interface Coverage {
  n: number;
  within1: number;
  within196: number;
  /** the fraction of windows by status */
  full: number;
  weighted: number;
  excluded: number;
  meanZ: number;
  sdZ: number;
}

export function coverage(ws: WindowRecord[]): Coverage {
  const n = ws.length;
  const frac = (f: (w: WindowRecord) => boolean) =>
    n ? ws.filter(f).length / n : NaN;
  const mz = n ? ws.reduce((s, w) => s + w.z, 0) / n : NaN;
  return {
    n,
    within1: frac((w) => Math.abs(w.z) <= 1),
    within196: frac((w) => Math.abs(w.z) <= 1.96),
    full: frac((w) => w.status === 'full'),
    weighted: frac((w) => w.status === 'weighted'),
    excluded: frac((w) => w.status === 'excluded'),
    meanZ: mz,
    sdZ: n ? Math.sqrt(ws.reduce((s, w) => s + (w.z - mz) ** 2, 0) / n) : NaN,
  };
}
