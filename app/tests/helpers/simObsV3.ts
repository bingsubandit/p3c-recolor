// Simulated v3 observations for the fit tests (WS7): a truth ModelV2 (drawn around a prior model) predicts the
// colour of every plate surface with the WS4 kernel API, the photo's tone curve, gain, offset and sheen turn it
// into a raw reading, noise is added, and the WS5 builder makes the ObservationV2 list. No camera or renderer.
import type { RGB } from '../../src/lib/color';
import { layoutBoxes } from '../../src/lib/calibration/v3/layout';
import { cmykwPlan, sceneCamera } from '../../src/lib/calibration/v3/synth';
import { buildObservationsV3 } from '../../src/lib/calibration/v3/observations';
import type {
  MeasuredV3,
  ObservationV2,
  PhotoId,
  PlateV3Plan,
  RawReading,
} from '../../src/lib/calibration/v3/types';
import { builtinModel } from '../../src/lib/historical/ownerFit';
import { cloneModelV2, v1ToV2 } from '../../src/lib/lightmodel/v2/model';
import { predictObs } from '../../src/lib/lightmodel/v2/predict';
import type {
  ModelV2,
  ObsGeometry,
  RecipeRef,
} from '../../src/lib/lightmodel/v2/types';
import { surfaceId, truthSurface } from './synthV3Truth';
import type { TruthOpts } from './synthV3Truth';
import { cameraCentre } from '../../src/lib/calibration/v3/camera';

/** Camera centres of the scene cameras the simulated photos are taken with. */
export function sceneCentres(
  plan: PlateV3Plan,
  piece = 0,
): TruthOpts['cameras'] {
  return {
    F: cameraCentre(sceneCamera(plan, 'F', { piece }).cam),
    T: cameraCentre(sceneCamera(plan, 'T', { piece }).cam),
  };
}

export { cmykwPlan };

/** mulberry32 */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export const gauss = (r: () => number): number =>
  Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

/** The shipped optics as a v2 model with the physical (cavity) interior: the prior model of the tests. */
export function priorModel(): ModelV2 {
  const m = v1ToV2(builtinModel());
  m.interior = { kind: 'cavity' };
  return m;
}

/** A truth drawn around a prior model: log mu_t +- 0.3, logit albedo +- 0.5, Ri 0.6 +- 0.04. */
export function drawTruth(prior: ModelV2, seed: number): ModelV2 {
  const r = rng(seed);
  const m = cloneModelV2(prior);
  m.filaments.forEach((f) => {
    for (let c = 0; c < 3; c++) {
      f.mut[c] *= Math.exp(0.3 * gauss(r));
      const a = Math.min(Math.max(f.alb[c], 1e-3), 1 - 1e-3);
      const u = Math.log(a / (1 - a)) + 0.5 * gauss(r);
      f.alb[c] = 1 / (1 + Math.exp(-u));
    }
  });
  m.ri = Math.min(0.8, Math.max(0.3, 0.6 + 0.04 * gauss(r)));
  return m;
}

/**
 * Shift the logit albedo of the white filament so that a bare white wall reads 0.85 (WHITE_LEVEL): the fit's
 * absolute-level convention (plan 2.2). Without it the synthetic truth would contradict the anchor prior.
 */
export function anchorWhite(
  truth: ModelV2,
  white = 4,
  photons = 20000,
): ModelV2 {
  const plan = cmykwPlan();
  const s = truthSurface(plan, 'F:pin:0', { cameras: sceneCentres(plan) })!;
  const m = cloneModelV2(truth);
  const mean = (mm: ModelV2) => {
    const v = predictObs(mm, s.recipe, s.geometry, { photons, seed: 5 }).value;
    return (v[0] + v[1] + v[2]) / 3;
  };
  const base = truth.filaments[white].alb;
  const at = (d: number) => {
    m.filaments[white].alb = base.map((a) => {
      const u = Math.log(a / (1 - a)) + d;
      return 1 / (1 + Math.exp(-u));
    }) as RGB;
    return mean(m) - 0.85;
  };
  let lo = -3,
    hi = 3;
  for (let i = 0; i < 9; i++) {
    const mid = (lo + hi) / 2;
    if (at(mid) < 0) lo = mid;
    else hi = mid;
  }
  at((lo + hi) / 2);
  return m;
}

export interface SimNuisance {
  gamma?: Partial<Record<PhotoId, number>>;
  gain?: Partial<Record<PhotoId, RGB>>;
  offset?: Partial<Record<PhotoId, RGB>>;
  sheen?: Partial<
    Record<PhotoId, Partial<Record<'wall' | 'roof' | 'top', number>>>
  >;
  paper?: number;
}

export interface SimOpts {
  plan?: PlateV3Plan;
  truth: ModelV2;
  /** Photons per channel of the truth predictions. */
  photons?: number;
  seed?: number;
  /** Relative noise on the raw readings. */
  noise?: number;
  nuisance?: SimNuisance;
  /** Only these units (and pins, bases) and wedge groups get readings. Default all. */
  units?: number[];
  groups?: number[];
}

const hash = (s: string): number => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++)
    h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h % 0x3fffffff;
};

export interface Simulated {
  plan: PlateV3Plan;
  obs: ObservationV2[];
  dropped: { id: string; reason: string }[];
  /** Noise-free truth prediction of any (recipe, geometry), cached. */
  truthOf: (recipe: RecipeRef, g: ObsGeometry, photons?: number) => RGB;
}

export function simulateObs(o: SimOpts): Simulated {
  const plan = o.plan ?? cmykwPlan();
  const photons = o.photons ?? 8000;
  const noise = o.noise ?? 0.004;
  const nu = o.nuisance ?? {};
  const r = rng(o.seed ?? 1);
  const cache = new Map<string, RGB>();
  const truthOf = (recipe: RecipeRef, g: ObsGeometry, ph = photons): RGB => {
    const geom =
      nu.paper === undefined
        ? g
        : (JSON.parse(
            JSON.stringify(g).replace(
              /"kind":"lambert","r":[0-9.]+/g,
              `"kind":"lambert","r":${nu.paper}`,
            ),
          ) as ObsGeometry);
    const key = JSON.stringify([recipe, geom, ph]);
    let v = cache.get(key);
    if (!v) {
      v = predictObs(o.truth, recipe, geom, {
        photons: ph,
        seed: hash(key),
      }).value;
      cache.set(key, v);
    }
    return v;
  };
  // each photo shows one piece, taken with its own camera
  const measured: Record<'F' | 'T', MeasuredV3[]> = { F: [], T: [] };
  for (const photo of ['F', 'T'] as const)
    plan.pieces.forEach((pc, piece) => {
      if (!pc.photos.includes(photo)) return;
      const cameras = sceneCentres(plan, piece);
      const boxes = layoutBoxes(plan, photo, undefined, piece);
      const readings: RawReading[] = [];
      for (const b of boxes) {
        if (b.unit !== undefined && o.units && !o.units.includes(b.unit)) {
          // pins are numbered across the plate: keep all pins
          if (!b.feature.startsWith('pin')) continue;
        }
        if (b.group !== undefined && o.groups && !o.groups.includes(b.group))
          continue;
        const s = truthSurface(plan, surfaceId(b.id), {
          paper: nu.paper,
          cameras,
        });
        if (!s) continue;
        const R = truthOf(s.recipe, s.geometry);
        const cls =
          s.geometry.mode === 'top'
            ? 'top'
            : s.geometry.theta >= 80
              ? 'wall'
              : 'roof';
        const gam = nu.gamma?.[photo] ?? 1;
        const gain = nu.gain?.[photo] ?? [1, 1, 1];
        const off = nu.offset?.[photo] ?? [0, 0, 0];
        const sh = nu.sheen?.[photo]?.[cls] ?? 0;
        const lin = R.map(
          (v, c) =>
            (gain[c] * Math.pow(Math.max(v + sh, 1e-6), gam) + off[c]) *
            (1 + noise * gauss(r)),
        ) as RGB;
        readings.push({
          id: b.id,
          lin,
          n: 200,
          clipFrac: 0,
          crushFrac: 0,
          spread: 0.01,
        });
      }
      measured[photo].push({
        piece,
        camera: sceneCamera(plan, photo, { piece }).cam,
        readings,
        features: boxes,
        issues: [],
      });
    });
  const built = buildObservationsV3(plan, measured, {
    ...(nu.paper !== undefined ? { paperR: nu.paper } : {}),
  });
  return { plan, obs: built.obs, dropped: built.dropped, truthOf };
}
