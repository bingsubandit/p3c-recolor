// 1A M1: one `predict` / `prepare` interface over the existing wall predictors (stage 1 plan section 4). Two routes
// are wrapped, with no change of numbers: 'v1-mc' (model.ts predict, the v1 kernel, any wall angle) and
// 'engine-kernel' (engine.ts, the reciprocal kernel of v2/kernel.ts, 90 degrees). Both call the same functions with
// the same arguments as the direct callers, so the values are bitwise equal (predictApi.test.ts). What neither
// predictor models returns `unsupported` with the reason; a mixed wall is never replaced by a uniform slab.
import type { RGB } from '../color';
import {
  engineChannel,
  engineModel,
  engineObs,
  type ChannelValue,
} from './engine';
import {
  CONVENTIONS,
  canonicalJson,
  modelFromSnapshot,
  sha256Hex,
  type MaterialSnapshot,
} from './material';
import { predictChannel, stack, channelArrays, type Model } from './model';
import type { ModelV2 } from './v2/types';
import { BAKE_TARGET_DE00, mcSdDE00, photonsFor } from './photonBudget';

export type V3 = readonly [number, number, number];
export const PREDICT_API_VERSION = 'predict-v1';
/** Version of the correction applied after the kernels (1A M5: part of the cache key). None exists yet. */
export const CORRECTION_VERSION = 'none';
/**
 * Which photon knob of the request each route really uses (recorded in `method.settings.photonKnob` and in the
 * benchmark manifests). v1-mc runs exactly `budget.photons`; engine-kernel runs `budget.photons`, or without it the
 * count planned from a pilot of PILOT_PHOTONS (`targetSdDE00`, `maxPhotons`).
 */
export const PHOTON_KNOB = {
  'v1-mc': 'budget.photons (fixed count of the v1 kernel)',
  'engine-kernel':
    'budget.photons (fixed), else planned from a 1000-photon pilot to targetSdDE00 (capped at maxPhotons)',
} as const;
/** photons of the pilot run that measures a recipe's noise (adaptive budget); same value as bakeCore ENGINE_PILOT */
export const PILOT_PHOTONS = 1000;

export interface ProcessGeometry {
  version: string;
  layerMm: number;
  /** wall depth, mm */
  depthMm: number;
  lineWidthMm?: number;
  wallLoops?: number;
  sublayerMixing?: boolean;
}
export type Route = 'auto' | 'v1-mc' | 'engine-kernel';
/** Which composition a prediction is made for: the recipe as designed, or the one Bambu Studio sliced (stage 2 S2). */
export type RecipeBasis = 'intended' | 'sliced';
export interface PredictRequest {
  materials: MaterialSnapshot;
  recipe: {
    /** 0-based filament indices into materials.materials */
    comps: readonly number[];
    ratios: readonly number[];
    order: 'slot-ascending-bottom';
    /**
     * The composition measured in a headless slice of the file (same indices as `comps`; `tools/gcode_check.py
     * --cells`, `recipeSliced` in pieces.json). Read only when `recipeBasis` is 'sliced'.
     */
    sliced?: { comps: readonly number[]; ratios: readonly number[] };
  };
  /** default 'intended': `recipe.comps` and `recipe.ratios`. 'sliced' predicts `recipe.sliced` (unsupported if absent). */
  recipeBasis?: RecipeBasis;
  geometry: {
    surface: 'wall' | 'top' | 'slope' | 'transparent-slab';
    angleDeg: number;
    process: ProcessGeometry;
  };
  boundary: {
    backing: 'hollow' | 'mirror' | 'black' | 'white';
    interfaces: string;
  };
  observable: { kind: 'linear-rgb-reflectance' | 'linear-rgb-transmittance' };
  budget: { photons: number } | { targetSdDE00?: number; maxPhotons?: number };
  seed: number;
  route?: Route;
  /** version of the post-kernel correction (default CORRECTION_VERSION); part of the cache key */
  correctionVersion?: string;
}
/**
 * What a benchmark manifest records of how numbers were predicted: the api version, the snapshot id of the optics
 * and, per group of angles, the route and the photon knob that route really uses. `api: null` = nothing was
 * predicted by the light model (the arm is a table lookup or a hex mix).
 */
export interface PredictRecord {
  api: string | null;
  snapshotId: string | null;
  correctionVersion: string | null;
  routes: {
    angles: number[];
    route: 'v1-mc' | 'engine-kernel';
    photonKnob: string;
    /** fixed photons of the route, null when planned */
    photons: number | null;
    /** planned routes only */
    targetSdDE00?: number;
    maxPhotons?: number;
  }[];
  note?: string;
}
/** A record for an arm that did not run the light model, with the reason. */
export const noPredict = (
  note: string,
  snapshotId: string | null = null,
): PredictRecord => ({
  api: null,
  snapshotId,
  correctionVersion: null,
  routes: [],
  note,
});

export interface PredictResult {
  value: V3;
  numericalSd?: V3;
  method: {
    route: string;
    implementation: string;
    version: string;
    settings: Record<string, number | string>;
  };
  approximations: string[];
  fallback?: { from: string; reason: string };
  cacheKey: string;
  cost: { steps: number; photons: number };
}
export interface Unsupported {
  unsupported: true;
  reason: string;
}
export type PredictOutcome = PredictResult | Unsupported;
export const isUnsupported = (
  o: { unsupported?: true } | object,
): o is Unsupported => 'unsupported' in o;

const unsupported = (reason: string): Unsupported => ({
  unsupported: true,
  reason,
});

/**
 * The composition a request is predicted for: `recipe` itself (intended) or `recipe.sliced`. Everything downstream
 * (plan, cache key, kernels) reads this, so a sliced recipe equal to the intended one gives the same value and key.
 */
function effectiveRecipe(req: {
  recipe: PredictRequest['recipe'];
  recipeBasis?: RecipeBasis;
}): PredictRequest['recipe'] | Unsupported {
  const basis = req.recipeBasis ?? 'intended';
  const { comps, ratios, order, sliced } = req.recipe;
  if (basis === 'intended') return { comps, ratios, order };
  if (basis !== 'sliced') return unsupported(`recipe basis ${basis}`);
  if (!sliced)
    return unsupported('recipe basis sliced but recipe.sliced is absent');
  return { comps: sliced.comps, ratios: sliced.ratios, order };
}

interface Models {
  v1: Model;
  v2?: ModelV2;
}
const cache = new WeakMap<MaterialSnapshot, Models>();
function modelsFor(s: MaterialSnapshot): Models {
  let m = cache.get(s);
  if (!m) cache.set(s, (m = { v1: modelFromSnapshot(s) }));
  return m;
}
function engineFor(s: MaterialSnapshot): ModelV2 {
  const m = modelsFor(s);
  return (m.v2 ??= engineModel(m.v1));
}

type Plan =
  | {
      ok: true;
      route: 'v1-mc' | 'engine-kernel';
      fallback?: PredictResult['fallback'];
    }
  | (Unsupported & { ok?: false });

/** Which wrapped predictor serves the request, or why none does. */
function plan(
  req: Omit<PredictRequest, 'seed' | 'budget'> & Partial<PredictRequest>,
): Plan {
  const { geometry: g, boundary: b, materials: s } = req;
  const rec = effectiveRecipe(req);
  if ('unsupported' in rec) return rec;
  if (s.schema !== 'material-v1')
    return unsupported(`snapshot schema ${s.schema}`);
  if (g.surface !== 'wall')
    return unsupported(
      `surface ${g.surface} is not modelled by the wall predictors (no uniform-slab substitute for a mixed wall)`,
    );
  if (!(g.angleDeg > 0 && g.angleDeg <= 90))
    return unsupported(
      `angle ${g.angleDeg} outside (0, 90] degrees from horizontal`,
    );
  if (b.backing !== 'hollow')
    return unsupported(
      `backing ${b.backing}: only the hollow rback interior is modelled`,
    );
  if (b.interfaces !== CONVENTIONS.interface)
    return unsupported(
      `interface convention ${b.interfaces} (have ${CONVENTIONS.interface})`,
    );
  if (req.observable.kind !== 'linear-rgb-reflectance')
    return unsupported(`observable ${req.observable.kind}`);
  if (rec.order !== 'slot-ascending-bottom')
    return unsupported(`recipe order ${rec.order}`);
  const { comps, ratios } = rec;
  if (
    comps.length === 0 ||
    comps.length !== ratios.length ||
    comps.some((c) => !Number.isInteger(c) || c < 0 || c >= s.materials.length)
  )
    return unsupported('recipe components do not index the snapshot materials');
  const p = g.process;
  if (p.layerMm !== s.process.layerMm || p.depthMm !== s.process.depthMm)
    return unsupported(
      `process geometry (${p.layerMm}, ${p.depthMm}) differs from the snapshot's (${s.process.layerMm}, ${s.process.depthMm})`,
    );
  const route = req.route ?? 'auto';
  if (route === 'v1-mc') return { ok: true, route };
  if (route === 'engine-kernel')
    return g.angleDeg === 90
      ? { ok: true, route }
      : unsupported(`engine-kernel serves 90 degrees only, not ${g.angleDeg}`);
  if (route !== 'auto') return unsupported(`route ${route} is not available`);
  // auto: the reciprocal kernel on vertical walls, the v1 kernel on every other angle
  return { ok: true, route: g.angleDeg === 90 ? 'engine-kernel' : 'v1-mc' };
}

/** `recipeBasis: 'sliced'` is recorded in the result settings; the default leaves them as they were. */
const basisSetting = (req: {
  recipeBasis?: RecipeBasis;
}): Record<string, string> =>
  req.recipeBasis === 'sliced' ? { recipeBasis: 'sliced' } : {};

/** The key of a request on a route: everything that can change the value, and nothing else (provenance stays out). */
export function predictCacheKey(req: PredictRequest, route: string): string {
  return sha256Hex(
    canonicalJson({
      api: PREDICT_API_VERSION,
      snapshot: req.materials.id,
      process: req.geometry.process,
      recipe: effectiveRecipe(req),
      surface: req.geometry.surface,
      angle: req.geometry.angleDeg,
      boundary: req.boundary,
      observable: req.observable,
      budget: req.budget,
      seed: req.seed,
      route,
      correction: req.correctionVersion ?? CORRECTION_VERSION,
    }),
  );
}

const sdOf = (variance: V3): V3 =>
  [
    Math.sqrt(variance[0]),
    Math.sqrt(variance[1]),
    Math.sqrt(variance[2]),
  ] as const;

/** One prediction. Same numbers as `model.predict` (v1-mc) or `engineRgb` (engine-kernel) with the same seed. */
export function predict(req: PredictRequest): PredictOutcome {
  const pl = plan(req);
  if (!('ok' in pl) || !pl.ok) return pl as Unsupported;
  const { route } = pl;
  const { comps, ratios } = effectiveRecipe(req) as PredictRequest['recipe'];
  const key = predictCacheKey(req, route);
  const fixed = 'photons' in req.budget ? req.budget.photons : undefined;
  if (route === 'v1-mc') {
    if (fixed === undefined)
      return unsupported('v1-mc takes a fixed photon budget only');
    const value = predictV1(
      modelsFor(req.materials).v1,
      comps,
      ratios,
      req.geometry.angleDeg,
      fixed,
      req.seed,
    );
    return {
      value,
      method: {
        route,
        implementation: 'lightmodel/model.ts predict (mc.ts reflectSlope)',
        version: 'v1',
        settings: {
          photons: fixed,
          photonKnob: PHOTON_KNOB['v1-mc'],
          seed: req.seed,
          seedPerChannel: 'seed+c',
          ...basisSetting(req),
        },
      },
      approximations: [
        'v1 staircase wall cross-section',
        'mirror rback interior',
      ],
      cacheKey: key,
      cost: { steps: 0, photons: fixed },
    };
  }
  const m2 = engineFor(req.materials);
  const obs = engineObs(m2, comps, ratios);
  const rgb = (n: number) => {
    const value: RGB = [0, 0, 0];
    const variance: RGB = [0, 0, 0];
    let steps = 0;
    for (let c = 0; c < 3; c++) {
      const r = engineChannel(m2, obs, c, n, req.seed);
      value[c] = r.value;
      variance[c] = r.variance;
      steps += r.steps;
    }
    return { value, variance, steps };
  };
  let n = fixed;
  let pilotSteps = 0;
  const settings: Record<string, number | string> = {
    photonKnob: PHOTON_KNOB['engine-kernel'],
    seed: req.seed,
    seedPerChannel: 'seed+c',
    ...basisSetting(req),
  };
  if (n === undefined) {
    const b = req.budget as { targetSdDE00?: number; maxPhotons?: number };
    const p = rgb(PILOT_PHOTONS);
    pilotSteps = p.steps;
    const target = b.targetSdDE00 ?? BAKE_TARGET_DE00;
    const max = b.maxPhotons ?? 200000;
    n = photonsFor(mcSdDE00(p.value, p.variance), PILOT_PHOTONS, target, {
      min: PILOT_PHOTONS,
      max,
    });
    Object.assign(settings, {
      pilotPhotons: PILOT_PHOTONS,
      targetSdDE00: target,
      maxPhotons: max,
    });
  }
  settings.photons = n;
  const out = rgb(n);
  return {
    value: out.value,
    numericalSd: sdOf(out.variance),
    method: {
      route,
      implementation: 'lightmodel/engine.ts engineChannel (v2/kernel.ts wasm)',
      version: 'engine',
      settings,
    },
    approximations: [
      'reciprocal kernel with mirror rback interior, no black patch, no deposit, g = 0',
    ],
    cacheKey: key,
    cost: { steps: pilotSteps + out.steps, photons: n },
  };
}

function predictV1(
  model: Model,
  comps: readonly number[],
  ratios: readonly number[],
  angle: number,
  photons: number,
  seed: number,
): RGB {
  // identical to model.ts predict(): the same stack, arrays and per-channel seed
  const { fil, zend } = stack(comps, ratios, model.layer);
  const out: RGB = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const { mut, alb } = channelArrays(model, c);
    out[c] = predictChannel(
      model,
      fil,
      zend,
      c,
      mut,
      alb,
      angle,
      photons,
      seed + c,
    );
  }
  return out;
}

/**
 * Optics a fit changes between evaluations. A snapshot is immutable, so the fit works on a private copy of its
 * optics: `channels` are the v1 kernel's per-channel arrays (the caller edits them in place) and `setEngine` writes
 * the engine's copy (lazily, as the fit always did). `prepare(req, live)` reads them at every `channel` call.
 */
export interface LiveOptics {
  /** v1 geometry and shared terms (layer, depth, ri, rback) of the snapshot; the optics in it are not read */
  readonly model: Model;
  readonly channels: readonly { mut: Float64Array; alb: Float64Array }[];
  /** the engine's private copy of the optics (written through `setEngine`) */
  readonly engine: ModelV2;
  setEngine(f: number, c: number, mut: number, alb: number): void;
  /**
   * Anchored importance sampling (descriptive lmeb diagnostic): when set, engine-route channels are drawn at this
   * model's optics and reweighted to the live optics. Absent: the plain kernel.
   */
  anchor?: ModelV2;
}
export function liveOptics(s: MaterialSnapshot): LiveOptics {
  const model = modelFromSnapshot(s);
  const channels = [0, 1, 2].map((c) => channelArrays(model, c));
  const engine = engineModel(model);
  return {
    model,
    channels,
    engine,
    setEngine(f, c, mut, alb) {
      engine.filaments[f].mut[c] = mut;
      engine.filaments[f].alb[c] = alb;
    },
  };
}

export interface Prepared {
  route: 'v1-mc' | 'engine-kernel';
  /** One channel at a photon count and a seed (channel c is seeded seed + c, as in `predict`). v1 has no variance (NaN). */
  channel(c: 0 | 1 | 2, photons: number, seed: number): ChannelValue;
}
/** Per-observation setup done once for a fit's hot loop; the same numbers as `predict` channel by channel. */
export function prepare(
  req: Omit<PredictRequest, 'seed' | 'budget'>,
  live?: LiveOptics,
): Prepared | Unsupported {
  const pl = plan(req);
  if (!('ok' in pl) || !pl.ok) return pl as Unsupported;
  const { comps, ratios } = effectiveRecipe(req) as PredictRequest['recipe'];
  if (pl.route === 'v1-mc') {
    const model = live ? live.model : modelsFor(req.materials).v1;
    const { fil, zend } = stack(comps, ratios, model.layer);
    const arrays = live
      ? live.channels
      : [0, 1, 2].map((c) => channelArrays(model, c));
    const angle = req.geometry.angleDeg;
    return {
      route: 'v1-mc',
      channel: (c, photons, seed) => ({
        value: predictChannel(
          model,
          fil,
          zend,
          c,
          arrays[c].mut,
          arrays[c].alb,
          angle,
          photons,
          seed + c,
        ),
        variance: Number.NaN,
        steps: 0,
      }),
    };
  }
  const m2 = live ? live.engine : engineFor(req.materials);
  const obs = engineObs(m2, comps, ratios);
  return {
    route: 'engine-kernel',
    channel: (c, photons, seed) =>
      engineChannel(m2, obs, c, photons, seed, live?.anchor),
  };
}
