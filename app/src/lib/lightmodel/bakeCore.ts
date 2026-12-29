import { engineModel, engineObs, engineRgb } from './engine';
import { modelFromSnapshot } from './material';
import { behindHollow } from './hollow';
import { BACK_W } from './v2/opacity';
import {
  CONVENTIONS,
  snapshotFromModel,
  type MaterialSnapshot,
} from './material';
import {
  CORRECTION_VERSION,
  PHOTON_KNOB,
  PREDICT_API_VERSION,
  isUnsupported,
  predict as predictApi,
  type PredictRecord,
} from './predictApi';
import { BAKE_TARGET_DE00, mcSdDE00, photonsFor } from './photonBudget';
import { ANGLES_DEG, enumerateRecipes, type Model, type Recipe } from './model';

export interface BakeOptions {
  /** photons of the v1 kernel (the slope columns, and 90 degrees without `engine90`) */
  photons: number;
  angles: number[];
  seed?: number;
  /**
   * Bake the 90-degree column on the engine instead of the v1 kernel. With `photons` the engine runs a fixed count;
   * without it each recipe gets the photons that bring its Monte Carlo noise to `mcTarget` dE00 (default
   * BAKE_TARGET_DE00; photonBudget.ts): a pilot run of ENGINE_PILOT photons measures the variance, a second run at the
   * planned count (capped at `maxPhotons`) gives the value.
   */
  engine90?: { photons?: number; mcTarget?: number; maxPhotons?: number };
  /**
   * 0-based see-through filaments. Every column of a recipe with one of them is the hollow part over white
   * (`hollow.ts`), and the entry gets `dark`, the same over a backing of reflectance `darkR`.
   */
  seeThrough?: { comps: number[]; darkR: number };
}
export interface RecipeSpec {
  comps: number[];
  ratios: number[];
}

/** Recipes (0-based comps) containing the given 0-based filament index. */
export function selectRecipes(onlySlot?: number, nFil = 5): RecipeSpec[] {
  const all = enumerateRecipes(nFil);
  return onlySlot === undefined
    ? all
    : all.filter((r) => r.comps.includes(onlySlot));
}

const r5 = (v: number) => Math.round(v * 1e5) / 1e5;

/** photons of the pilot run that measures a recipe's noise */
export const ENGINE_PILOT = 1000;

/** 90-degree prediction of a recipe on the engine; `steps` counts the kernel steps spent (the cost). */
export function bake90(
  m2: ReturnType<typeof engineModel>,
  comps: readonly number[],
  ratios: readonly number[],
  cfg: NonNullable<BakeOptions['engine90']>,
  seed: number,
  cost?: { steps: number; photons: number },
  /** the backing of a hollow see-through part; absent: the wall's own */
  hollowR?: number,
) {
  const wall = engineObs(m2, comps, ratios);
  const o = hollowR === undefined ? wall : behindHollow(wall, hollowR);
  let n = cfg.photons;
  if (n === undefined) {
    const p = engineRgb(m2, o, ENGINE_PILOT, seed);
    n = photonsFor(
      mcSdDE00(p.value, p.variance),
      ENGINE_PILOT,
      cfg.mcTarget ?? BAKE_TARGET_DE00,
      { min: ENGINE_PILOT, max: cfg.maxPhotons ?? 200000 },
    );
  }
  if (cost) cost.photons += n;
  return engineRgb(m2, o, n, seed).value;
}

/** The snapshot a bare Model is baked as (used where no snapshot is passed yet; the id ignores provenance). */
export function bakeSnapshot(model: Model): MaterialSnapshot {
  return snapshotFromModel(model, {
    kind: 'historical',
    inputs: { hex: '', td: null, tdAssumed: false },
  });
}

/** Synchronous bake of a list of recipes from a Model (the main-thread fallback and tests): see `bakeSnapshotRecipes`. */
export function bakeRecipes(
  model: Model,
  specs: RecipeSpec[],
  opts: BakeOptions,
  onEach?: (done: number) => void,
): Recipe[] {
  return bakeSnapshotRecipes(bakeSnapshot(model), specs, opts, onEach);
}

/** What a bake worker receives (1A M4: the immutable snapshot, structured-cloned, not a Model). */
export interface BakeJob {
  id: number;
  snapshot: MaterialSnapshot;
  specs: RecipeSpec[];
  opts: BakeOptions;
}
export interface BakeJobResult {
  id: number;
  recipes: Recipe[];
}
/** The worker's whole job, as a function so it can be tested without a Worker. */
export function runBakeJob(job: BakeJob): BakeJobResult {
  return {
    id: job.id,
    recipes: bakeSnapshotRecipes(job.snapshot, job.specs, job.opts),
  };
}

/**
 * Synchronous bake of a list of recipes (used by the worker, node and the main-thread fallback). Every prediction goes
 * through the shared `predict` interface; the numbers equal those of the direct v1 `predict` and
 * `bake90` calls (predictApi.test.ts).
 */
export function bakeSnapshotRecipes(
  snap: MaterialSnapshot,
  specs: RecipeSpec[],
  opts: BakeOptions,
  onEach?: (done: number) => void,
): Recipe[] {
  const out: Recipe[] = [];
  const process = {
    version: snap.process.version,
    layerMm: snap.process.layerMm,
    depthMm: snap.process.depthMm,
  };
  const e90 = opts.engine90;
  let m2: ReturnType<typeof engineModel> | undefined;
  for (let i = 0; i < specs.length; i++) {
    const { comps, ratios } = specs[i];
    const see = opts.seeThrough?.comps.some((c) => comps.includes(c))
      ? opts.seeThrough
      : undefined;
    const hollow = (backR: number, cfg: NonNullable<BakeOptions['engine90']>) =>
      Array.from(
        bake90(
          (m2 ??= engineModel(modelFromSnapshot(snap))),
          comps,
          ratios,
          cfg,
          opts.seed ?? 7,
          undefined,
          backR,
        ),
      ).map(r5);
    // a see-through part has one colour from every side here: the wall models of the other angles are of an opaque print
    const through = see && hollow(BACK_W, e90 ?? { photons: opts.photons });
    const lin = opts.angles.map((a) => {
      if (through) return [...through];
      const engine = !!e90 && a === 90;
      const r = predictApi({
        materials: snap,
        recipe: { comps, ratios, order: 'slot-ascending-bottom' },
        geometry: { surface: 'wall', angleDeg: a, process },
        boundary: { backing: 'hollow', interfaces: CONVENTIONS.interface },
        observable: { kind: 'linear-rgb-reflectance' },
        budget: engine
          ? e90!.photons !== undefined
            ? { photons: e90!.photons }
            : { targetSdDE00: e90!.mcTarget, maxPhotons: e90!.maxPhotons }
          : { photons: opts.photons },
        seed: opts.seed ?? 7,
        route: engine ? 'engine-kernel' : 'v1-mc',
      });
      if (isUnsupported(r)) throw new Error(`bake: unsupported (${r.reason})`);
      return Array.from(r.value).map(r5);
    });
    out.push({
      c: comps.map((x) => x + 1),
      r: ratios.map((x) => Math.round(x * 1e4) / 1e4),
      lin,
      // only drawn, never matched: a fixed count
      ...(see
        ? {
            dark: hollow(see.darkR, { photons: e90?.photons ?? ENGINE_PILOT }),
          }
        : {}),
    });
    onEach?.(i + 1);
  }
  return out;
}

/**
 * The predict record of a bake with these options: which route serves which angles and which photon knob counts.
 * Mirrors the request `bakeSnapshotRecipes` builds (route per angle, budget per route); a test checks both agree.
 */
export function bakeRecord(
  snap: MaterialSnapshot,
  opts: Pick<BakeOptions, 'photons' | 'angles' | 'engine90'>,
): PredictRecord {
  const e90 = opts.engine90;
  const engine: number[] = e90 ? opts.angles.filter((a) => a === 90) : [];
  const v1 = opts.angles.filter((a) => !engine.includes(a));
  const routes: PredictRecord['routes'] = [];
  if (v1.length)
    routes.push({
      angles: v1,
      route: 'v1-mc',
      photonKnob: PHOTON_KNOB['v1-mc'],
      photons: opts.photons,
    });
  if (engine.length)
    routes.push({
      angles: engine,
      route: 'engine-kernel',
      photonKnob: PHOTON_KNOB['engine-kernel'],
      photons: e90!.photons ?? null,
      ...(e90!.photons === undefined
        ? {
            targetSdDE00: e90!.mcTarget ?? BAKE_TARGET_DE00,
            maxPhotons: e90!.maxPhotons ?? 200000,
          }
        : {}),
    });
  return {
    api: PREDICT_API_VERSION,
    snapshotId: snap.id,
    correctionVersion: CORRECTION_VERSION,
    routes,
  };
}

export const DEFAULT_ANGLES = ANGLES_DEG;

/**
 * Measured cost: a full table (1905 recipes x 4 angles x 3 channels) takes ~0.097 cpu-seconds per
 * 1000 photons in node/V8 (4000 photons = 386 cpu-s). Default photons target a ~90 s wall time for
 * the given worker count, clamped to [2000, 6000].
 *
 * The estimate table does not use this rule. Its noise target is BAKE_TARGET_DE00
 * whatever the device, so a slower device takes longer; `targetWallSeconds` is not a gate for it. Measured cold
 * CMYKW bake (project/research/s1-estimate-mc-results-2026-12-16.md): 335 s on 2 cores with 1 worker, 180 s with 2,
 * 175 s on 4 cores with 3 workers, 123 s with 4. The rule still serves the calibrated route's v1 columns
 * (CalibrationDialog) and the recipes of calibrated filaments only in `buildSetTable` (`photonsForTime`); an estimated
 * recipe uses it nowhere.
 */
export const DEFAULT_PHOTONS_RULE = {
  targetWallSeconds: 90,
  referencePhotons: 4000,
  referenceCpuSeconds: 386,
  min: 2000,
  max: 6000,
  roundTo: 100,
} as const;
export function defaultPhotons(workers: number): number {
  const w = Math.max(1, workers);
  const r = DEFAULT_PHOTONS_RULE;
  return (
    Math.round(
      Math.min(
        r.max,
        Math.max(
          r.min,
          (r.targetWallSeconds * w * r.referencePhotons) /
            r.referenceCpuSeconds,
        ),
      ) / r.roundTo,
    ) * r.roundTo
  );
}

/**
 * Workers of the reference bench for the calibrated bake (the repo's 4-core box). The photons
 * of a table of calibrated filaments no longer depend on the device.
 */
export const CALIBRATED_REFERENCE_WORKERS = 4;
/**
 * The fixed photon count of a calibrated-only bake: the largest count at which the full 1905-recipe table meets
 * `DEFAULT_PHOTONS_RULE.targetWallSeconds` (90 s) on `CALIBRATED_REFERENCE_WORKERS` workers, from the measured
 * 386 cpu-s per 4000 photons: 90 x 4 x 4000 / 386 = 3731, rounded to 100 = 3700. Sized to the cost budget, not to
 * MC_TARGET_DE00 (that target would need about 173000 photons, 190 times the budget: decisions.md). The bake seed is
 * fixed and every recipe is baked from its own spec with that seed, so the table is the same for any worker count.
 */
export const CALIBRATED_PHOTONS = defaultPhotons(CALIBRATED_REFERENCE_WORKERS);
