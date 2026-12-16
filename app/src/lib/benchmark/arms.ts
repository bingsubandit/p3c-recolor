// The arms of the production scorecard (project/research/stage1-plan-2026-12-15.md, section 2, D2, risk R3).
// An arm turns a filament set into a table and the table into a prediction set for a registered piece: for every
// cell its own prediction of the cell and of the cell's assigned K and W strips (the scorer maps them to
// reference-relative colour). The prediction set is written as canonical JSON and hashed FIRST; only then does the
// scorer read that file, by its hash, in the same run. Arms in this file: the estimate (production route: modelFromSet
// + bakeTable at the reference photons), comparators (E0 linear hex mix, a given historical table). The calibrated
// arm is step 9 and is not here. The optimizer module keeps global state (table, roles, process, roof weight,
// correction hook); it is reset before and after every arm so one arm cannot leak into the next.
import { type RGB } from '../color';
import {
  modelFromSet,
  quickTable,
  recipePlanFor,
  setRoles,
  tableMeta,
  type FilamentSet,
} from '../filaments';
import { calibrationInputs } from '../calibration/inputs';
import { ESTIMATE_SEED } from '../genericOptics';
import { bakeTable, DEFAULT_ANGLES, type RecipeSpec } from '../lightmodel/bake';
import { bakeRecord, bakeSnapshot } from '../lightmodel/bakeCore';
import { BAKE_TARGET_DE00 } from '../lightmodel/photonBudget';
import { noPredict, type PredictRecord } from '../lightmodel/predictApi';
import { materialOf } from '../materials';
import {
  DEFAULT_LAYER_HEIGHT_MM,
  minFractionAt,
  predictedLin,
  resetTable,
  setLabDeltaHook,
  setPrintProcess,
  setRoofWeight,
  setTable,
  type Table,
  type TableRecipe,
} from '../optimizer';
import {
  LOWER_BOUND_PHOTONS,
  REFERENCE_PHOTONS,
  REFERENCE_WORKERS,
} from './photons';
import type { Piece, Region } from './registry';
import { sha256Hex } from './registrationCache';
import {
  PREDICTIONS_SCHEMA,
  readFrozen,
  scoreArm,
  type ArmScore,
  type PredictionEntry,
  type PredictionHeader,
  type PredictionSet,
  type Purpose,
  type StrataContext,
} from './score';
import { canonicalJson, type MaskTable, type TargetTable } from './targets';

export { LOWER_BOUND_PHOTONS, REFERENCE_PHOTONS, REFERENCE_WORKERS };

/**
 * Put the optimizer's module-global state back to the app's defaults: the built-in table (and its roles), 0.2 mm
 * layers with sub-layer mixing, no correction hook, roof weight 0. Risk R3: without it one arm's table, process or
 * corrections would change the next arm's predictions.
 */
export function resetOptimizerState(): void {
  resetTable();
  setPrintProcess(DEFAULT_LAYER_HEIGHT_MM, true);
  setLabDeltaHook(null);
  setRoofWeight(0);
}

// ---- strata metadata from the set ---------------------------------------------------------------------------

export function strataContextFor(
  set: FilamentSet,
  layerMm: number,
): StrataContext {
  return {
    darkSlots: setRoles(set).dark,
    minFraction: minFractionAt(layerMm),
    familyOfSlot: Object.fromEntries(
      set.filaments.map((f, i) => [f.slot ?? i + 1, materialOf(f)]),
    ),
  };
}

/** The set must be the piece's material set: every named slot of the piece has this set's hex. */
export function assertSetMatchesPiece(set: FilamentSet, piece: Piece): void {
  const mats = (piece.materials ?? []) as {
    slot: number;
    hex?: string;
    empty?: boolean;
  }[];
  for (const m of mats) {
    if (m.empty) continue;
    const f = set.filaments[m.slot - 1];
    if (!f || f.hex.toLowerCase() !== (m.hex ?? '').toLowerCase())
      throw new Error(
        `${piece.pieceId}: slot ${m.slot} is ${m.hex}, the set has ${f?.hex ?? 'nothing'}`,
      );
  }
}

// ---- tables -------------------------------------------------------------------------------------------------

const recipeOfRegion = (r: Region) => r.recipeIntended;
const specKey = (s: RecipeSpec) => `${s.comps.join(',')}|${s.ratios.join(',')}`;

/** Distinct recipes of a piece's regions (cells and strips) as bake specs (0-based comps). */
export function specsOf(piece: Pick<Piece, 'regions'>): RecipeSpec[] {
  const seen = new Map<string, RecipeSpec>();
  for (const r of piece.regions ?? []) {
    const { comps, ratios } = recipeOfRegion(r);
    const s = { comps: comps.map((c) => c - 1), ratios: [...ratios] };
    seen.set(specKey(s), s);
  }
  return [...seen.values()];
}

export interface EstimateOptions {
  photons: number;
  seed?: number;
  /** the recipes to bake; default the whole recipe plan of the set (the browser's table) */
  specs?: RecipeSpec[];
}

/**
 * The production estimate: the set's default optics (`modelFromSet`, hex + TD, generic shared terms) and a bake
 * (`bakeTable`) at the given photons and seed, as `buildSetTable` does. Only the recipes of `specs` are baked: each
 * recipe is a separate deterministic call, so an entry equals the one of the full table (tests/unit/genericTable
 * test). Runs on the main thread (no Worker in Node), which does not change the numbers.
 */
export async function estimateTable(
  set: FilamentSet,
  opts: EstimateOptions,
): Promise<Table> {
  const seed = opts.seed ?? ESTIMATE_SEED;
  const plan = recipePlanFor(set);
  const model = modelFromSet(set, { seed });
  const specs = opts.specs ?? plan.specs;
  // the record and the bake take the same explicit options, so the manifest says what ran (1A M5)
  const engine90 = { mcTarget: BAKE_TARGET_DE00 };
  const predict = bakeRecord(bakeSnapshot(model), {
    photons: opts.photons,
    angles: DEFAULT_ANGLES,
    engine90,
  });
  const rt = await bakeTable(model, {
    specs,
    photons: opts.photons,
    angles: DEFAULT_ANGLES,
    engine90,
    seed,
    workers: 0,
  });
  return {
    version: `benchmark estimate (uncalibrated optics from hex/TD, engine 90 deg to ${BAKE_TARGET_DE00} dE00, slopes ${opts.photons} photons, ${specs.length} recipes)`,
    ...tableMeta(set),
    uncalibrated: true,
    prediction: {
      source: 'generic estimate (hex + TD, generic shared optics)',
      solver:
        'Monte Carlo wall-slice light model: albedo inversion per channel, recipe bake',
      seed,
      photons: opts.photons,
      mcTargetDE00: BAKE_TARGET_DE00,
      recipes: specs.length,
      predict,
    },
    angles_deg: rt.angles_deg,
    recipes: rt.recipes as unknown as TableRecipe[],
  };
}

/**
 * What the calibrated arm (step 9) starts a fit from: the bases and fit options of the dialog (`calibrationInputs`,
 * the same function the calibration dialog calls) on the CLEAN estimate model of the set, not on `currentModel()`
 * (risk R1: the dialog starts from the last fit, so production is path-dependent).
 */
export function calibratedStart(set: FilamentSet) {
  const model = modelFromSet(set, { seed: ESTIMATE_SEED });
  return { model, ...calibrationInputs(model, set) };
}

// ---- prediction sets ----------------------------------------------------------------------------------------

/**
 * One prediction set from the table in effect (set it first with `setTable`): the optimizer's own `predictedLin` at
 * the region's angle. Walls only; a top, slope or transparent region is `unsupported` (no such route was evaluated,
 * plan section 6): never a wall substitute.
 */
export function predictPiece(
  piece: Pick<Piece, 'pieceId' | 'regions'>,
  header: PredictionHeader,
): PredictionSet {
  const regions = piece.regions ?? [];
  const byId = new Map(regions.map((r) => [r.regionId, r]));
  const lin = (r: Region): RGB =>
    predictedLin(
      { slots: r.recipeIntended.comps, ratios: r.recipeIntended.ratios },
      r.angleDeg,
    );
  const out: PredictionEntry[] = [];
  for (const r of regions.filter((x) => x.kind === 'cell')) {
    if (r.surface !== 'wall') {
      out.push({
        regionId: r.regionId,
        unsupported: `the estimate route has no evaluated ${r.surface} prediction`,
      });
      continue;
    }
    const k = r.assignedRefs ? byId.get(r.assignedRefs.k) : undefined;
    const w = r.assignedRefs ? byId.get(r.assignedRefs.w) : undefined;
    if (!k || !w) {
      out.push({
        regionId: r.regionId,
        unsupported: 'no assigned K and W strips',
      });
      continue;
    }
    out.push({
      regionId: r.regionId,
      cell: lin(r),
      refK: lin(k),
      refW: lin(w),
    });
  }
  return { schema: PREDICTIONS_SCHEMA, header, regions: out };
}

// ---- arms ---------------------------------------------------------------------------------------------------

export interface ArmDef {
  id: string;
  label: string;
  family: PredictionHeader['family'];
  route: string;
  photons: number | null;
  workers: number | null;
  seed: number | null;
  notes?: string[];
  /** the predict route of an arm whose table is not baked by `build` (a table lookup, a hex mix); else the table's */
  predict?: PredictRecord;
  build: () => Promise<Table>;
}

/** The predict record of a built arm: its table's (set by `estimateTable`), else the arm's, else an explicit none. */
export function predictRecordOf(def: ArmDef, table: Table): PredictRecord {
  return (
    table.prediction?.predict ??
    def.predict ??
    noPredict(`arm ${def.id} gave no predict record`)
  );
}

/** The estimate arm at `photons` (default: the D2 reference). */
export function estimateArm(
  set: FilamentSet,
  piece: Pick<Piece, 'regions'>,
  opts: { id?: string; photons?: number; seed?: number } = {},
): ArmDef {
  const photons = opts.photons ?? REFERENCE_PHOTONS;
  const seed = opts.seed ?? ESTIMATE_SEED;
  return {
    id: opts.id ?? 'estimate',
    label: `production estimate from hex + TD, ${photons} photons`,
    family: 'estimate',
    route:
      'lib/filaments.modelFromSet + lib/lightmodel/bake.bakeTable (the calls of buildSetTable), piece recipes only, then optimizer.predictedLin',
    photons,
    workers: REFERENCE_WORKERS,
    seed,
    notes: [
      photons === REFERENCE_PHOTONS
        ? `reference budget: defaultPhotons(${REFERENCE_WORKERS}) = ${REFERENCE_PHOTONS}`
        : photons === LOWER_BOUND_PHOTONS
          ? 'lower bound of defaultPhotons (clamp at 2000)'
          : `non-reference budget (reference ${REFERENCE_PHOTONS})`,
    ],
    build: () => estimateTable(set, { photons, seed, specs: specsOf(piece) }),
  };
}

/** E0: the linear mix of the hex colours by deposited fraction (the quick preview). */
export function quickArm(set: FilamentSet): ArmDef {
  return {
    id: 'E0',
    label: 'linear mix of the filament hexes (quick preview)',
    family: 'comparator',
    route: 'lib/filaments.quickTable',
    photons: null,
    workers: null,
    seed: null,
    predict: noPredict('linear mix of the hexes: the light model is not run'),
    build: async () => quickTable(set),
  };
}

/** A comparator from an existing table (for example the owner's historical table); the caller loads it. */
export function tableArm(
  id: string,
  label: string,
  table: Table,
  route = 'given table',
): ArmDef {
  return {
    id,
    label,
    family: 'comparator',
    route,
    photons: null,
    workers: null,
    seed: null,
    predict: noPredict('a given table: not predicted in this run'),
    build: async () => table,
  };
}

export interface FrozenFiles {
  targets: { path: string; sha256: string };
  mask: { path: string; sha256: string };
}
export interface ArmRun {
  def: ArmDef;
  predictionsPath: string;
  predictionsSha256: string;
  score: ArmScore;
  /** wall time of building the table and the predictions, milliseconds */
  buildMs: number;
  /** the predict route and snapshot id the arm's numbers came from */
  predict: PredictRecord;
}
export interface RunArmsOptions {
  piece: Piece;
  arms: ArmDef[];
  /** the frozen target and mask files of the piece (read by hash) */
  frozen: FrozenFiles;
  strata: StrataContext;
  purpose?: Purpose;
  /** directory the prediction sets are written to */
  outDir: string;
  /** file access, injected (guarded by the caller) */
  io: {
    read: (path: string) => string;
    write: (path: string, text: string) => void;
  };
}

/**
 * Run the arms one at a time: reset the optimizer, build the table, write and hash the prediction set, reset the
 * optimizer again, then let the scorer read the written file by its hash. The scorer never sees a prediction that
 * is not on disk under a recorded hash.
 */
export async function runArms(opts: RunArmsOptions): Promise<ArmRun[]> {
  const { piece, io } = opts;
  const out: ArmRun[] = [];
  for (const def of opts.arms) {
    resetOptimizerState();
    const t0 = Date.now();
    let text: string;
    let predict: PredictRecord;
    try {
      const table = await def.build();
      predict = predictRecordOf(def, table);
      setTable(table);
      const header: PredictionHeader = {
        arm: def.id,
        label: def.label,
        family: def.family,
        pieceId: piece.pieceId,
        route: def.route,
        photons: def.photons,
        workers: def.workers,
        seed: def.seed,
        tableVersion: table.version,
        executedOn: 'main-thread',
        notes: def.notes ?? [],
      };
      text = canonicalJson(predictPiece(piece, header));
    } finally {
      resetOptimizerState();
    }
    const buildMs = Date.now() - t0;
    const sha256 = sha256Hex(text);
    const predictionsPath = `${opts.outDir}/predictions-${def.id}.json`;
    io.write(predictionsPath, text);
    // the scorer reads the file on disk, by hash
    const predictions = readFrozen<PredictionSet>(
      io.read,
      predictionsPath,
      sha256,
    );
    const targets = readFrozen<TargetTable>(
      io.read,
      opts.frozen.targets.path,
      opts.frozen.targets.sha256,
    );
    const mask = readFrozen<MaskTable>(
      io.read,
      opts.frozen.mask.path,
      opts.frozen.mask.sha256,
    );
    const score = scoreArm(
      [
        {
          piece,
          targets,
          mask,
          predictions,
          strata: opts.strata,
          hashes: {
            predictions: sha256,
            targets: opts.frozen.targets.sha256,
            mask: opts.frozen.mask.sha256,
          },
        },
      ],
      opts.purpose ?? 'estimate',
    );
    out.push({
      def,
      predictionsPath,
      predictionsSha256: sha256,
      score,
      buildMs,
      predict,
    });
  }
  return out;
}
