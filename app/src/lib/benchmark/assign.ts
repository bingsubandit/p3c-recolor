// Gamut and assignment error of the production scorecard (stage 1 plan, section 5 step 10, section 6).
// For every arm's table the production solve (the one-step solve the palette uses: gamut map Π, then each colour to
// the closest printable recipe) assigns recipes to a FIXED list of target colours, and three errors are reported in
// ΔE00, per target and summarised:
//   gamut       target -> Π(target): how far the colour is from anything the table can print (0 inside the gamut)
//   assignment  Π(target) -> the predicted colour of the chosen recipe: what the solve minimises
//   total       target -> the predicted colour of the chosen recipe (the distance the user would see in the preview)
// Predicted colour is the table's own 90 degree column. These are errors of the model's own PREDICTIONS: nothing is
// printed, so they say nothing about the printed colour (the target-to-print error stays `unknown`).
// The list is `data/benchmark/production/assign/targets-v1.json`, committed and pinned in HASHES.md before any run.
// No constant or solver setting here was chosen after seeing a score: N = every colour free (no palette limit),
// lambda = 0 (closest colour), the app's defaults for the rest.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { deltaE00, hexToLab } from '../color';
import {
  MAPPED_DE00,
  oneStepSolve,
  type Client,
  type OneStepResult,
} from '../onestep/solve';
import {
  DEFAULT_PARAMS,
  recipeKey,
  setMatchLevel,
  setTable,
  type OptimizerParams,
} from '../optimizer';
import {
  emptyState,
  solve as paletteSolve,
  surfaceAreas,
  type PaletteState,
} from '../palette';
import type { LoadedModel, Recipe } from '../types';
import type { FilamentSet } from '../filaments';
import {
  predictRecordOf,
  quickArm,
  resetOptimizerState,
  type ArmDef,
} from './arms';
import { APP_TRANSPARENT_INIT, BUILTIN_SET, modelFromSet } from '../filaments';
import { legacyTable } from './legacyTable';
import { bakeSnapshot } from '../lightmodel/bakeCore';
import { noPredict, type PredictRecord } from '../lightmodel/predictApi';
import { ESTIMATE_SEED } from '../genericOptics';
import { REFERENCE_WORKERS } from './photons';
import { HASHES_FILE, parseHashes } from './frozen';
import { sha256Hex } from './registrationCache';
import { quantile } from './score';

export const ASSIGN_TARGETS_FILE =
  'data/benchmark/production/assign/targets-v1.json';

export interface AssignTargets {
  /** the committed file's sha256 (checked against HASHES.md) */
  sha256: string;
  /** '#rrggbb' */
  targets: string[];
}

/** The committed target list, hashed from its bytes; throws when the hash differs from HASHES.md. */
export function loadAssignTargets(root: string): AssignTargets {
  const text = readFileSync(resolve(root, ASSIGN_TARGETS_FILE), 'utf8');
  const sha256 = sha256Hex(text);
  const pinned = parseHashes(readFileSync(resolve(root, HASHES_FILE), 'utf8'));
  if (pinned.get(ASSIGN_TARGETS_FILE) !== sha256)
    throw new Error(
      `${ASSIGN_TARGETS_FILE}: sha256 ${sha256} differs from ${HASHES_FILE} (${pinned.get(ASSIGN_TARGETS_FILE) ?? 'no entry'}). ` +
        'The list is fixed before any run: a changed list is a new version (targets-v2).',
    );
  const j = JSON.parse(text) as { schema: string; targets: string[] };
  if (j.schema !== 'assign-targets-v1')
    throw new Error(`${ASSIGN_TARGETS_FILE}: schema ${j.schema}`);
  return { sha256, targets: j.targets };
}

export interface AssignRow {
  target: string;
  recipeKey: string;
  gamutDE: number;
  assignDE: number;
  totalDE: number;
}
export interface ErrorSummary {
  n: number;
  mean: number;
  median: number;
  p90: number;
  worst: number;
}
export interface AssignSummary {
  arm: string;
  family: string;
  tableVersion: string;
  /** the predict route and snapshot id behind the table (1A M5) */
  predict?: PredictRecord;
  targets: number;
  candidates: number;
  distinctRecipes: number;
  /** targets farther than MAPPED_DE00 from their mapped colour (the colour is outside the printable gamut) */
  outsideGamut: number;
  outsideGamutThresholdDE00: number;
  gamut: ErrorSummary;
  assignment: ErrorSummary;
  total: ErrorSummary;
}
export interface AssignResult {
  summary: AssignSummary;
  rows: AssignRow[];
}

const summarise = (xs: number[]): ErrorSummary => ({
  n: xs.length,
  mean: xs.reduce((s, x) => s + x, 0) / xs.length,
  median: quantile(xs, 0.5),
  p90: quantile(xs, 0.9),
  worst: Math.max(...xs),
});

/** Assign recipes to the targets with the one-step solve on the table in effect (set it first). */
export function assignWithTableInEffect(
  def: Pick<ArmDef, 'id' | 'family'>,
  tableVersion: string,
  targets: readonly string[],
  predict: PredictRecord = noPredict('not recorded'),
): AssignResult {
  const clients: Client[] = targets.map((t) => ({ lab: hexToLab(t), w: 1 }));
  const r: OneStepResult = oneStepSolve(clients, { N: null, lambda: 0 });
  const rows: AssignRow[] = targets.map((t, i) => {
    const lab = hexToLab(t);
    const f = r.facilities[r.assign[i]];
    return {
      target: t,
      recipeKey: recipeKey(f.recipe),
      gamutDE: r.mapDe[i],
      assignDE: deltaE00(r.mapped[i], f.lab),
      totalDE: deltaE00(lab, f.lab),
    };
  });
  return {
    rows,
    summary: {
      arm: def.id,
      family: def.family,
      tableVersion,
      predict,
      targets: targets.length,
      candidates: r.facilities.length,
      distinctRecipes: new Set(rows.map((x) => x.recipeKey)).size,
      outsideGamut: rows.filter((x) => x.gamutDE > MAPPED_DE00).length,
      outsideGamutThresholdDE00: MAPPED_DE00,
      gamut: summarise(rows.map((x) => x.gamutDE)),
      assignment: summarise(rows.map((x) => x.assignDE)),
      total: summarise(rows.map((x) => x.totalDE)),
    },
  };
}

/**
 * Per arm: reset the optimizer, build the arm's table, set it, assign, reset again (module-global state, risk R3).
 * An arm whose table cannot be built is returned as a failure with its reason, never dropped.
 */
export async function assignArms(
  arms: readonly ArmDef[],
  targets: readonly string[],
): Promise<
  (
    | { arm: string; ok: true; result: AssignResult }
    | { arm: string; ok: false; error: string }
  )[]
> {
  const out: Awaited<ReturnType<typeof assignArms>> = [];
  for (const def of arms) {
    resetOptimizerState();
    // the registered gamut and assignment errors compare targets with unscaled predictions
    setMatchLevel(1);
    try {
      const table = await def.build();
      setTable(table);
      out.push({
        arm: def.id,
        ok: true,
        result: assignWithTableInEffect(
          def,
          table.version,
          targets,
          predictRecordOf(def, table),
        ),
      });
    } catch (e) {
      out.push({ arm: def.id, ok: false, error: String((e as Error).message) });
    } finally {
      resetOptimizerState();
    }
  }
  return out;
}

// ---- a loaded model: the browser's own palette solve --------------------------------------------------------

export interface ModelAssignment {
  state: PaletteState;
  areas: Record<number, number>;
  /** recipe per used source extruder */
  recipes: Record<number, Recipe>;
}

/**
 * The recipes the app gives a freshly loaded model: hooks/useOpenModels.ts `initPalette` (targets are the model's source palette,
 * `solve` with force) on the table in effect (set it first).
 */
export function assignModel(
  model: LoadedModel,
  params: OptimizerParams = DEFAULT_PARAMS,
): ModelAssignment {
  const targets: Record<number, string> = {};
  for (const e of model.usedExtruders)
    targets[e] = model.sourcePalette[e - 1] ?? '#808080';
  const areas = surfaceAreas(
    model.positions,
    model.states,
    model.usedExtruders[0] ?? 1,
  );
  const base = emptyState(model.usedExtruders, targets);
  const recipes = paletteSolve(base, areas, params, { force: true }).recipes;
  return { state: { ...base, recipes }, areas, recipes };
}

// ---- arms of the assignment run ------------------------------------------------------------------------------

/**
 * The estimate arm for the assignment: the whole table of the old built-in set, which is its shipped table
 * (public/legacy/table.json, the output of the estimate route at the shipped photons and seed). The card run bakes
 * only the 16 card recipes (`estimateArm`); the assignment needs every candidate recipe.
 */
export function shippedEstimateArm(set: FilamentSet = BUILTIN_SET): ArmDef {
  // the snapshot of the optics the shipped table was baked from (the estimate model at the prebaked photons and the
  // estimate seed; tests/unit/genericTable.test.ts pins the table to that bake); the table is looked up, not re-predicted
  const snap = bakeSnapshot(
    modelFromSet(set, {
      seed: ESTIMATE_SEED,
      transparentInit: APP_TRANSPARENT_INIT,
    }),
  );
  return {
    predict: noPredict(
      'the shipped prebaked table is looked up, not re-predicted in this run; snapshotId is that of its source optics',
      snap.id,
    ),
    id: 'estimate',
    label:
      'production estimate from hex + TD: the shipped generic table (every recipe)',
    family: 'estimate',
    route:
      'public/legacy/table.json, the table the app shipped with for BUILTIN_SET',
    photons: null,
    workers: REFERENCE_WORKERS,
    seed: ESTIMATE_SEED,
    notes: ['the shipped table, not a new bake'],
    build: async () => legacyTable,
  };
}

/**
 * The arms of the assignment run: estimate, comparators, and any extra arm (the calibrated arm of step 9 is added
 * here by its builder: an `ArmDef` whose `build` returns its fitted table).
 */
export function assignmentArms(
  set: FilamentSet,
  extra: readonly ArmDef[] = [],
): ArmDef[] {
  return [shippedEstimateArm(), quickArm(set), ...extra];
}
