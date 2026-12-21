// DRAFT of config-v1 (stage 2 step S8). Written to `config/prediction-config-v1.DRAFT.json`, NOT to the real v1 path:
// `tools/release_status.py` keeps S8 pending until `config/prediction-config-v1.json` exists.
//
// Every item is settled from a recorded decision except the two that need the owner or a photo session:
// `calibrationInputs.cardDesign` (S7) and `calibrationInputs.maxPhotos` (Maia). The values are the code's (`gatherValues`),
// no number is typed again here; only the state and the note of an item change, and the search item lists its three arms.
import {
  PREDICTION_CONFIG_PLAN,
  buildPredictionConfig,
  predictionConfigHash,
  type ConfigItem,
  type PredictionConfig,
  type PredictionConfigFile,
} from './predictionConfig';
import { canonicalJson } from './lightmodel/material';

export const PREDICTION_CONFIG_V1_SCHEMA = 'prediction-config-v1';
export const PREDICTION_CONFIG_V1_DRAFT_FILE =
  'config/prediction-config-v1.DRAFT.json';
/** the only items the draft leaves open */
export const DRAFT_OPEN_ITEMS = [
  'calibrationInputs.cardDesign',
  'calibrationInputs.maxPhotos',
] as const;

const settled = (note: string) => ({
  state: 'frozen' as const,
  settledBy: null,
  note,
});

/** State and note of each item the draft settles (keys of `ITEM_META`); the values stay the code's. */
const SETTLED: Record<string, ReturnType<typeof settled>> = {
  'estimate.albedoInversion': settled(
    'S1 done (decisions.md, "S3 v2 run ... Fix 1", Dec 16): engine kernel, photons planned per filament to BAKE_TARGET_DE00',
  ),
  'estimate.bakeKernel': settled(
    'S1 done (Dec 16): 90 degrees on the engine; slope columns stay on v1 (fold bug, stage 3B)',
  ),
  'estimate.photons': settled(
    'S1 done (Dec 16): 90 degrees planned per entry, slopes fixed at ESTIMATE_SLOPE_PHOTONS; no dependence on the device',
  ),
  'estimate.inputs': settled(
    'record of the owner set inputs and their sources; no step changes them',
  ),
  'calibrated.search': settled(
    'Amendment 2 (decisions.md, "Job 1 (2B): Amendment 2", Dec 17) supersedes "search per lmeb" of stage2-plan:114: the arm with the lowest E_a in job 1 ships (tie: coord, lmeb, lmmap). All three arms are carried; coord is the default until the job 1 analysis runs',
  ),
  'calibrated.start': settled(
    'stage 2 plan section 1: freeze as the clean estimate (the benchmark pins it). The dialog still passes currentModel() (CalibrationDialog.tsx, R1); wiring it is a code change outside this draft',
  ),
  'calibrated.priors': settled(
    'S3 closed without adoption (Dec 16): sigma_p ln 2 incumbent; alpha_c as declared for lmeb',
  ),
  'coverage.settings': settled(
    'S5/S6 closed (Dec 16): S5 v2 not adopted, production keeps the legacy ratio rule',
  ),
  'photons.calibrated': settled(
    'frozen at the current rule (photonsForTime for sets of calibrated filaments only). The lead decision of Dec 21 (fixed, device-independent count from MC_TARGET_DE00) is NOT implemented: the derived count is too slow (decisions.md); this item changes when it is',
  ),
};
export const SEARCH_ARMS = ['coord', 'lmeb', 'lmmap'] as const;

export interface PredictionConfigV1Draft extends PredictionConfig {
  draft: true;
  sha256: string;
}

/** The draft: the code's config with the settled items' states and the three search arms. */
export function buildV1Draft(
  base: PredictionConfig = buildPredictionConfig(),
): PredictionConfigV1Draft {
  const items: Record<string, ConfigItem> = {};
  for (const [k, item] of Object.entries(base.items)) {
    const s = SETTLED[k];
    // an item already closed in the code keeps its state; an open item is settled here or is one of the two left open
    if (
      item.state === 'open' &&
      !s &&
      !(DRAFT_OPEN_ITEMS as readonly string[]).includes(k)
    )
      throw new Error(
        `config v1 draft: open item ${k} is neither settled nor left open`,
      );
    items[k] = s ? { ...item, ...s } : item;
  }
  const search = items['calibrated.search'];
  items['calibrated.search'] = {
    ...search,
    value: {
      ...(search.value as object),
      arms: [...SEARCH_ARMS],
      default: 'coord',
      chosenBy: 'job 1 analysis, Amendment 2: lowest E_a',
    },
  };
  const body: PredictionConfig = {
    ...base,
    schema: PREDICTION_CONFIG_V1_SCHEMA as never,
    plan: PREDICTION_CONFIG_PLAN,
    items,
  };
  const withDraft = { ...body, draft: true as const };
  return { ...withDraft, sha256: predictionConfigHash(withDraft) };
}

/** Structural validation of a config file (v0, or the v1 draft). Returns the problems; empty when valid. */
export function validatePredictionConfigFile(f: unknown): string[] {
  const bad: string[] = [];
  const o = f as Partial<PredictionConfigFile> & Record<string, unknown>;
  if (!o || typeof o !== 'object') return ['not an object'];
  if (
    o.schema !== 'prediction-config-v0' &&
    o.schema !== PREDICTION_CONFIG_V1_SCHEMA
  )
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

export const serializeV1Draft = (f: PredictionConfigV1Draft): string =>
  `${JSON.stringify(JSON.parse(canonicalJson(f)), null, 2)}\n`;
