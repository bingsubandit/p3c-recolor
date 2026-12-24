// The prediction configuration, generated from code (stage 2 plan, section 1 and step S0).
//
// One manifest lists every item that decides what the app predicts: the estimate route from hex and TD, the
// calibrated route's search, start and priors, the coverage settings, the photon budget, the calibration inputs, the
// predict interface and the scoring version. Each item carries its current value, read from the constant that the
// code uses (never typed again here), and its state: `frozen`, or `open` with the step that will settle it. The
// manifest has a canonical serialisation and a sha256.
//
// Readers: `config/prediction-config-v1.json` (committed, written by `npm run config:write`, checked by
// `npm run config:check` and tools/check.sh), the app build (vite.config.ts embeds the committed hash,
// scripts/check_bundle.mjs checks the dist), and the benchmark manifest (`predictionConfig`).
//
// Test seam: `buildPredictionConfig(values)` takes the values, so a test can mutate any of them and see the hash move.
// This module is for Node and tests; the app bundle only carries the hash (predictionConfigId.ts).
import { PHOTO_WARN_AFTER, DEVICE_BUDGET_MB } from './calibration/photoBudget';
import {
  CARD_DESIGN_MATERIAL_V2,
  CARD_DESIGN_SLOT_V1,
} from './calibration/cardCanon';
import { CARD_GAP, CARD_MIN_FRACTION } from './calibration/card';
import { MIN_RECIPE_CELLS } from './calibration/cardCells';
import {
  MU_PRIOR_SD,
  PHOTO_SD_DE00,
  PURE_PHOTONS,
  ROW_BATCHES,
  ROW_PHOTONS,
  SIGMA_MODEL_PRIOR,
} from './calibration/cardCoverage';
import {
  DECISION_EPS,
  MAX_GROWTH,
  RIDGE,
} from './calibration/coverageDecision';
import { FIT_ROUNDS } from './calibration/inputs';
import {
  CONTAIN_MARGIN_PX,
  GUARD_ALPHA,
  GUARD_CHI2_P,
  HAND_CLICK_SIGMA_PX,
  HUBER_K,
  LIN_FLOOR as GUARD_LIN_FLOOR,
  MAD_TO_SIGMA,
  MEDIAN_SE_FACTOR,
  PIX_CORR,
  SIGMA_B_PRIOR,
  SNAPPED_CLICK_SIGMA_PX,
} from './calibration/guards';
import {
  BAND_PATCH_MM,
  CLIP_LIN,
  DEFAULT_BLACK_BASE,
  DEFAULT_WHITE_BASE,
  MAX_BLACK_MEAN,
  MAX_NUB_BLACK,
  MIN_WK_MARGIN,
  PAPER_TO_WHITE,
  REFUSE_WHEN_WHITE_NOT_BRIGHTER,
  VERTICAL_TOL,
  W_BLEED,
  W_UNIFORM_TOL,
} from './calibration/measure';
import {
  MAX_NOISE_AMPLIFICATION,
  MIN_ABSOLUTE_CONTRAST,
  MIN_REFERENCE_CONTRAST,
  REQUIRE_PAPER_WHEN_LOW_CONTRAST,
} from './calibration/referenceContrastCore';
import { REFINE_TARGET_DE00 } from './calibration/refine';
import {
  ALBEDO_INIT,
  CLEAR_TD_BAND,
  CLEAR_TD_OVERRIDE,
  DARK_FLOOR_TD,
  DARK_L_BAND,
  DARK_L_MAX,
  DEFAULT_TD,
  ESTIMATE_INVERT_ITERS,
  ESTIMATE_INVERT_PHOTONS,
  ESTIMATE_SLOPE_PHOTONS,
  MU_A,
  MU_MAX,
  MU_OLD_RULE_NUM,
  MU_TD_POW,
  MU_TMAX_OFF,
  MU_TMAX_POW,
  TARGET_FLOOR,
  WHITE_LEVEL,
} from './filaments';
import {
  ESTIMATE_SEED,
  ESTIMATE_SPEC,
  GENERIC_LAYER_MM,
  GENERIC_LINE_WIDTH_MM,
  GENERIC_WALL_LOOPS,
  PLA_INDEX,
  PREBAKED_PHOTONS,
  genericShared,
} from './genericOptics';
import {
  CALIBRATED_PHOTONS,
  CALIBRATED_REFERENCE_WORKERS,
  ENGINE_PILOT,
} from './lightmodel/bakeCore';
import { defaultFitSearch, fitSearchSettings } from './lightmodel/calibrate';
import { CONVENTIONS, canonicalJson, sha256Hex } from './lightmodel/material';
import { ALBEDO_BRACKET_HI, ANGLES_DEG } from './lightmodel/model';
import {
  BAKE_TARGET_DE00,
  FIT_PARAMETERS,
  MC_SHARE,
  PHOTON_LIMITS,
  MC_TARGET_DE00,
  PHOTO_NOISE_DE00,
} from './lightmodel/photonBudget';
import {
  CORRECTION_VERSION,
  PHOTON_KNOB,
  PILOT_PHOTONS,
  PREDICT_API_VERSION,
} from './lightmodel/predictApi';
import {
  CONVENTION_PRIMARY,
  CONVENTION_SENSITIVITY,
  LIN_FLOOR as SCORE_LIN_FLOOR,
  P90_MIN_N,
  PREDICTIONS_SCHEMA,
  STRATA_FIXED,
} from './benchmark/score';
import {
  COMBINE_RULE_ID_V2,
  DISAGREE_ALPHA,
  MASK_SCHEMA_V2,
  TARGETS_SCHEMA_V2,
} from './benchmark/targetsV2';
import {
  LOWER_BOUND_PHOTONS,
  REFERENCE_PHOTONS,
  REFERENCE_WORKERS,
} from './benchmark/photons';
import { BUILTIN_PROVENANCE } from './publishedFilaments';

export const PREDICTION_CONFIG_SCHEMA = 'prediction-config-v1';
export const PREDICTION_CONFIG_FILE = 'config/prediction-config-v1.json';
export const PREDICTION_CONFIG_PLAN =
  'project/research/stage2-plan-2026-12-16.md';

export type ItemState = 'frozen' | 'open';
export interface ItemMeta {
  state: ItemState;
  /** the step (or decision) that settles an open item; null when frozen */
  settledBy: string | null;
  note?: string;
}
export interface ConfigItem extends ItemMeta {
  value: unknown;
}
export interface PredictionConfig {
  schema: typeof PREDICTION_CONFIG_SCHEMA;
  plan: string;
  items: Record<string, ConfigItem>;
}
export interface PredictionConfigFile extends PredictionConfig {
  /** sha256 of the canonical serialisation of the config above (without this field) */
  sha256: string;
}

const FROZEN: ItemMeta = { state: 'frozen', settledBy: null };
const closed = (note: string): ItemMeta => ({
  state: 'frozen',
  settledBy: null,
  note,
});

/**
 * State of every item (plan section 1). The keys are the keys of `gatherValues()`; a test keeps the two equal.
 * Config v1 (stage 2 step S8, frozen Dec 24): every item is frozen. A change of a value is a new config version with
 * its own decision, never a change in the middle of an evaluation job.
 */
export const ITEM_META: Record<string, ItemMeta> = {
  'estimate.muPrior': closed('constants in production since Dec 3'),
  'estimate.defaultTd': FROZEN,
  'estimate.darkFloor': FROZEN,
  'estimate.tdOverride': closed(
    'S4a done (decisions.md, "S4a done", Dec 16): continuous TD blend, stated assumption',
  ),
  'estimate.whiteLevel': FROZEN,
  'estimate.genericShared': FROZEN,
  'estimate.albedoInversion': closed(
    'S1 done (decisions.md, "S3 v2 run ... Fix 1", Dec 16): engine kernel, photons planned per filament to BAKE_TARGET_DE00',
  ),
  'estimate.bakeKernel': closed(
    'S1 done (Dec 16): 90 degrees on the engine; slope columns stay on v1 (fold bug, stage 3B)',
  ),
  'estimate.photons': closed(
    'S1 done (Dec 16): 90 degrees planned per entry, slopes fixed at ESTIMATE_SLOPE_PHOTONS; no dependence on the device. Known limit (rehearsals/mc-noise-2026-12-21.md): median entry sd 1.13 against the planned 1.1 on two fixtures, not tuned',
  ),
  'estimate.inputs': closed(
    'record of the owner set inputs and their sources; no step changes them',
  ),
  'calibrated.search': closed(
    'Amendment 2 (decisions.md, "Job 1 (2B): Amendment 2", Dec 17): the arm with the lowest E_a in job 1 ships (tie: coord, lmeb, lmmap); all three arms are carried, coord the default until the job 1 analysis runs',
  ),
  'calibrated.start': closed(
    'stage 2 plan section 1: the clean estimate; the dialog resets the filaments it fits to it (cleanStartModel, R1, Dec 21)',
  ),
  'calibrated.priors': closed(
    'S3 closed without adoption (decisions.md, "S3 closed without adoption", Dec 16): sigma_p stays the ln 2 incumbent; alpha_c stays as declared for lmeb',
  ),
  'coverage.settings': closed(
    'S5/S6 closed (decisions.md, "S5 v2 / S6 close-out", Dec 16): S5 v2 failed S6 rules 1-3, not adopted; production keeps the legacy ratio rule; sigma_p ln 2 incumbent',
  ),
  'photons.calibrated': closed(
    'lead decision Dec 21 (decisions.md, "S8 draft"): a fixed, device-independent CALIBRATED_PHOTONS for sets of calibrated filaments, sized to the 90 s budget, not to MC_TARGET_DE00',
  ),
  'photons.refine': FROZEN,
  'calibrationInputs.cardDesign': closed(
    'S8, Dec 24: the current card design, no back skin, no top cap (preregistration Amendment 3)',
  ),
  'calibrationInputs.maxPhotos': closed(
    'S8, Dec 24: as coded, no hard cap, a warning after PHOTO_WARN_AFTER',
  ),
  'calibrationInputs.combineRule': FROZEN,
  'calibrationInputs.guards': FROZEN,
  'calibrationInputs.normalisation': closed(
    'S8, Dec 24: without the card clip fix (project/research/card-clip-second-test-2026-12.md); adopting it would be a new config version, not before job 1 is scored',
  ),
  'calibrationInputs.referencePolicy': FROZEN,
  'predictInterface.version': FROZEN,
  'scoring.version': FROZEN,
};

/** The search arms job 1 compares (Amendment 2). */
export const SEARCH_ARMS = ['coord', 'lmeb', 'lmmap'] as const;

/**
 * The values of every item, read from the constants of the code. Nothing is typed twice: a number here is an import.
 */
export function gatherValues(): Record<string, unknown> {
  const shared = genericShared();
  const fit = fitSearchSettings();
  return {
    'estimate.muPrior': {
      MU_A,
      MU_TD_POW,
      MU_TMAX_POW,
      MU_TMAX_OFF,
      MU_MAX,
      form: 'MU_A (TD/DEFAULT_TD)^-MU_TD_POW (MU_TMAX_OFF - tmax)^-MU_TMAX_POW, capped at MU_MAX',
    },
    'estimate.defaultTd': { DEFAULT_TD },
    'estimate.darkFloor': {
      DARK_L_MAX,
      DARK_L_BAND,
      DARK_FLOOR_TD,
      MU_OLD_RULE_NUM,
      form: 'w = clamp((L* - (DARK_L_MAX - BAND)) / (2 BAND), 0, 1); ln mu = (1 - w) ln max(mu0, MU_OLD_RULE_NUM / (TD or DARK_FLOOR_TD)) + w ln mu0; identical to the hard rule (floor below DARK_L_MAX) outside L* in [DARK_L_MAX - BAND, DARK_L_MAX + BAND]',
    },
    'estimate.tdOverride': {
      CLEAR_TD_OVERRIDE,
      CLEAR_TD_BAND,
      MU_OLD_RULE_NUM,
      form: 'w = clamp(ln(TD * BAND / OVERRIDE) / (2 ln BAND), 0, 1); ln mu = (1 - w) ln mu_A + w ln min(mu_A, MU_OLD_RULE_NUM / TD); identical to the hard rule outside TD in [OVERRIDE / BAND, OVERRIDE * BAND]',
    },
    'estimate.whiteLevel': { WHITE_LEVEL, TARGET_FLOOR },
    'estimate.genericShared': {
      rback: shared.rback,
      ri: shared.ri,
      layer: shared.layer,
      depth: shared.depth,
      PLA_INDEX,
      GENERIC_LAYER_MM,
      GENERIC_LINE_WIDTH_MM,
      GENERIC_WALL_LOOPS,
      ESTIMATE_SPEC,
      PREBAKED_PHOTONS,
    },
    'estimate.albedoInversion': {
      kernel: 'engine (engineChannel on the solo wall), per-channel bisection',
      iterations: ESTIMATE_INVERT_ITERS,
      photons:
        'planned per filament: a 1000-photon pass, then photonsFor() to mcTargetDE00, a second pass bracketed around the first',
      mcTargetDE00: BAKE_TARGET_DE00,
      pilotPhotons: ENGINE_PILOT,
      maxPhotons: PHOTON_LIMITS.max,
      seed: ESTIMATE_SEED,
      seedPerChannel: 'seed + channel',
      bracketHi: ALBEDO_BRACKET_HI,
      albedoInit: ALBEDO_INIT,
      v1InversionPhotons: ESTIMATE_INVERT_PHOTONS,
      v1Inversion:
        'kept as an option (modelFromSet kernel v1), not used by the estimate',
    },
    'estimate.bakeKernel': ANGLES_DEG.map((angle) => ({
      angle,
      kernel: angle === 90 ? 'engine' : 'v1-mc',
    })),
    'estimate.photons': {
      '90': {
        rule: 'planned per entry: 1000-photon pilot, photonsFor() to mcTargetDE00',
        mcTargetDE00: BAKE_TARGET_DE00,
        pilotPhotons: ENGINE_PILOT,
        maxPhotons: PHOTON_LIMITS.max,
      },
      slopes: { photons: ESTIMATE_SLOPE_PHOTONS, kernel: 'v1-mc' },
      dependsOnWorkers: false,
      referenceWorkers: REFERENCE_WORKERS,
      referencePhotons: REFERENCE_PHOTONS,
      lowerBoundPhotons: LOWER_BOUND_PHOTONS,
    },
    'estimate.inputs': BUILTIN_PROVENANCE,
    'calibrated.search': {
      default: defaultFitSearch(),
      rounds: FIT_ROUNDS,
      ...fit,
      lmebAlpha: fit.lmebAlpha,
      arms: [...SEARCH_ARMS],
      chosenBy: 'job 1 analysis, Amendment 2: lowest E_a',
    },
    'calibrated.start': {
      benchmark: 'clean estimate (benchmark/arms.ts calibratedStart)',
      dialog:
        'clean estimate (R1, Dec 21): the dialog resets the filaments it fits to the estimate (cleanStartModel); the others keep the model',
    },
    'calibrated.priors': {
      priorSigma: fit.priorSigma,
      lmebAlpha: fit.lmebAlpha,
      lmebAlphaInit: fit.lmebAlphaInit,
    },
    'coverage.settings': {
      PHOTO_SD_DE00,
      MU_PRIOR_SD,
      SIGMA_MODEL_PRIOR,
      ROW_BATCHES,
      ROW_PHOTONS,
      PURE_PHOTONS,
      DECISION_EPS,
      MAX_GROWTH,
      RIDGE,
      steps:
        'production: legacy ratio rule (steps 1-4); step 6 (rule s5) implemented but off; 5 (sigma_p) is the ln 2 placeholder; 7 open',
    },
    'photons.calibrated': {
      PHOTO_NOISE_DE00,
      MC_SHARE,
      MC_TARGET_DE00,
      FIT_PARAMETERS,
      BAKE_TARGET_DE00,
      ENGINE_PILOT,
      PILOT_PHOTONS,
      fitPilotPhotons: fit.pilotPhotons,
      PHOTON_KNOB,
      CALIBRATED_PHOTONS,
      CALIBRATED_REFERENCE_WORKERS,
      calibratedRule:
        'fixed count for a set of calibrated filaments only, whatever the device (S8, Dec 21); a set with an uncalibrated filament keeps photonsForTime for its calibrated-only recipes',
    },
    'photons.refine': { REFINE_TARGET_DE00, BAKE_TARGET_DE00 },
    'calibrationInputs.cardDesign': {
      current: CARD_DESIGN_MATERIAL_V2,
      dec13: CARD_DESIGN_SLOT_V1,
      CARD_GAP,
      CARD_MIN_FRACTION,
      MIN_RECIPE_CELLS,
    },
    'calibrationInputs.maxPhotos': {
      hardCap: null,
      note: 'the cap of three was removed Dec 15; only a soft memory warning remains',
      PHOTO_WARN_AFTER,
      DEVICE_BUDGET_MB,
    },
    'calibrationInputs.combineRule': {
      HUBER_K,
      SIGMA_B_PRIOR,
      MAD_TO_SIGMA,
      MEDIAN_SE_FACTOR,
      GUARD_ALPHA,
      GUARD_CHI2_P,
    },
    'calibrationInputs.guards': {
      PIX_CORR,
      HAND_CLICK_SIGMA_PX,
      SNAPPED_CLICK_SIGMA_PX,
      CONTAIN_MARGIN_PX,
      GUARD_LIN_FLOOR,
      MAX_NUB_BLACK,
      MAX_BLACK_MEAN,
    },
    'calibrationInputs.normalisation': {
      W_BLEED,
      PAPER_TO_WHITE,
      DEFAULT_WHITE_BASE,
      DEFAULT_BLACK_BASE,
      CLIP_LIN,
      MIN_WK_MARGIN,
      REFUSE_WHEN_WHITE_NOT_BRIGHTER,
      VERTICAL_TOL,
      W_UNIFORM_TOL,
      BAND_PATCH_MM,
    },
    'calibrationInputs.referencePolicy': {
      MAX_NOISE_AMPLIFICATION,
      MIN_ABSOLUTE_CONTRAST,
      MIN_REFERENCE_CONTRAST,
      REQUIRE_PAPER_WHEN_LOW_CONTRAST,
    },
    'predictInterface.version': {
      api: PREDICT_API_VERSION,
      correction: CORRECTION_VERSION,
      conventions: CONVENTIONS,
    },
    'scoring.version': {
      targets: TARGETS_SCHEMA_V2,
      mask: MASK_SCHEMA_V2,
      combineRule: COMBINE_RULE_ID_V2,
      DISAGREE_ALPHA,
      predictions: PREDICTIONS_SCHEMA,
      primary: CONVENTION_PRIMARY,
      sensitivity: CONVENTION_SENSITIVITY,
      LIN_FLOOR: SCORE_LIN_FLOOR,
      P90_MIN_N,
      strata: STRATA_FIXED,
    },
  };
}

/**
 * Non-integer numbers are written to 12 significant digits: values derived by `Math.pow`/`Math.log` (the Fresnel
 * reflectance, the chi median, sRGB linearisation) then hash alike on every Node build, and a real change (far above
 * 1e-12 relative) still moves the hash.
 */
const SIGNIFICANT_DIGITS = 12;
function normalise(v: unknown): unknown {
  if (typeof v === 'number')
    return Number.isInteger(v) || !Number.isFinite(v)
      ? v
      : Number(v.toPrecision(SIGNIFICANT_DIGITS));
  if (Array.isArray(v)) return v.map(normalise);
  if (v && typeof v === 'object')
    return Object.fromEntries(
      Object.entries(v).map(([k, x]) => [k, normalise(x)]),
    );
  return v;
}

/** The config from values (default: the code's). Items come out in the order of `ITEM_META`. */
export function buildPredictionConfig(
  values: Record<string, unknown> = gatherValues(),
): PredictionConfig {
  const items: Record<string, ConfigItem> = {};
  for (const key of Object.keys(ITEM_META)) {
    if (!(key in values))
      throw new Error(`prediction config: no value for ${key}`);
    items[key] = { ...ITEM_META[key], value: normalise(values[key]) };
  }
  const extra = Object.keys(values).filter((k) => !(k in ITEM_META));
  if (extra.length)
    throw new Error(
      `prediction config: value without a state: ${extra.join(', ')}`,
    );
  return {
    schema: PREDICTION_CONFIG_SCHEMA,
    plan: PREDICTION_CONFIG_PLAN,
    items,
  };
}

/** sha256 of the canonical serialisation (sorted keys, no spacing). */
export const predictionConfigHash = (c: PredictionConfig): string =>
  sha256Hex(canonicalJson(c));

/** The committed file: the config and its hash. */
export function predictionConfigFile(
  c: PredictionConfig = buildPredictionConfig(),
): PredictionConfigFile {
  return { ...c, sha256: predictionConfigHash(c) };
}

/** Text of the committed file (pretty JSON, sorted keys, final newline). */
export const serializePredictionConfig = (f: PredictionConfigFile): string =>
  `${JSON.stringify(JSON.parse(canonicalJson(f)), null, 2)}\n`;

/** Structural validation of a committed config file. Returns the problems; empty when valid. */
export function validatePredictionConfigFile(f: unknown): string[] {
  const bad: string[] = [];
  const o = f as Partial<PredictionConfigFile> & Record<string, unknown>;
  if (!o || typeof o !== 'object') return ['not an object'];
  if (o.schema !== PREDICTION_CONFIG_SCHEMA)
    bad.push(`schema ${String(o.schema)}`);
  if (typeof o.plan !== 'string') bad.push('plan');
  if (!o.items || typeof o.items !== 'object') return [...bad, 'items'];
  for (const [k, i] of Object.entries(o.items)) {
    if (!i || typeof i !== 'object' || !('value' in i)) {
      bad.push(`${k}: no value`);
      continue;
    }
    if (i.state !== 'frozen' && i.state !== 'open') bad.push(`${k}: state`);
    if (i.state === 'open' && !i.settledBy) bad.push(`${k}: open without step`);
    if (i.state === 'frozen' && i.settledBy !== null)
      bad.push(`${k}: frozen with a step`);
  }
  const { sha256, ...rest } = o as Record<string, unknown>;
  if (sha256 !== predictionConfigHash(rest as never)) bad.push('sha256');
  return bad;
}

/** What a benchmark manifest records of the configuration it ran under. */
export function predictionConfigRecord() {
  const c = buildPredictionConfig();
  return {
    schema: PREDICTION_CONFIG_SCHEMA,
    file: PREDICTION_CONFIG_FILE,
    sha256: predictionConfigHash(c),
    items: Object.keys(c.items).length,
    open: Object.entries(c.items)
      .filter(([, i]) => i.state === 'open')
      .map(([k]) => k),
  };
}
