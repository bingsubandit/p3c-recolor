// The S10 freeze of job 1 (stage 2 step S10; s9-amend-lmmap-arm-2026-12-17.md sections 5.2, 6 item 5 and 9;
// s9-amend-2b-benefit-2026-12-17.md section 4.2). Runs after all 60 calibrations (3 arms x 3 capture sets (2 without cloth1) x 5 seeds,
// sims/eval2b_calibrations.sim.ts) and before any photo of plate 2. Node only (reads and writes files). It
//   1. runs `fillOptimizerSlots` on the optimizer picks the calibrations wrote (never on an error or a measurement);
//   2. reads back every saved fitted table (table-*.json.gz, by its recorded hash) and predicts the 4 slot recipes,
//      with the 28 fixed ones, from it; the 28 are checked bit for bit against what the calibration wrote;
//   3. predicts the same recipes for the estimate arm, the P4 comparators (estimate-nofloor, estimate-tdreg) and the
//      scorecard comparators (bambu, prusa, prusa-refit);
//   4. writes recipes-v2.json (the 28 frozen recipes plus the slot fill), one predictions file per arm and
//      calibration, and the manifest: every hash, the config hash, the commit, S_a per arm (from predictions only,
//      job1Analysis.freeze) and R = S_coord.
// It refuses to run when any file it would write already exists (no overwrite) and never scores anything.
// The 3MF with the real slot recipes is NOT rebuilt here (the provisional plate has placeholders): `rebuild3mf` in the
// manifest says so.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { RGB } from '../color';
import type { FilamentSet } from '../filaments';
import {
  type Table,
  predictedLin,
  recipeFeasible,
  recipeKey as optimizerKey,
  setTable,
} from '../optimizer';
import { legacyTable } from './legacyTable';
import {
  bakeRefined,
  refined90Table,
  REFINE_TARGET_DE00,
} from '../calibration/refine';
import { modelFromJson, type Model, type ModelJson } from '../lightmodel/model';
import { predictionConfigRecord } from '../predictionConfig';
import {
  estimateArm,
  priorComparatorArms,
  resetOptimizerState,
  type ArmDef,
} from './arms';
import {
  JOB1_FIT_SEEDS,
  JOB1_SEARCHES,
  recipeKey,
  type ListedRecipe,
} from './calibratedArm';
import { job1CaptureSets } from './job1CaptureSets';
import {
  comparatorArms,
  pythonRunner,
  type ComparatorRunner,
} from './comparators';
import {
  freeze,
  OPTIMISM_BOOTSTRAP_SEED,
  type Arm,
  type Predictions,
} from './job1Analysis';
import { sha256Hex } from './registrationCache';
import { fillOptimizerSlots, modalPick, type ArmPicks } from './slotFill';
import { canonicalJson } from './targets';

export const RECIPES_V2_SCHEMA = 'eval-card-2b-recipes-v2';
export const FREEZE_PREDICTIONS_SCHEMA = 'job1-freeze-predictions-v1';
export const FREEZE_MANIFEST_SCHEMA = 'job1-freeze-manifest-v2';
/** The declared stop condition: more than 1 failed fit in an arm's calibrations (lmmap amendment, section 6). */
export const MAX_FAILED_PER_ARM = 1;
const ANGLE_DEG = 90;
const SCALE = 'model scale (white-normalised linear), the table value';

export interface FreezeOptions {
  /** the directory of the calibration outputs (run-*.json, predictions-*.json, table-*.json.gz) */
  calDir: string;
  /** cloth1.json (benchmark/cloth1.ts): the capture set of the five photos, with their hashes */
  cloth1Text: string;
  /** data/benchmark/production/targets/dec13/targets-v3.json: the two existing photo pairs (job1CaptureSets) */
  targetsText: string;
  /**
   * Amendment 5: the recipes-v2.json of the first freeze, whose slot recipes are on the printed plate. It is copied
   * byte for byte and no slot is filled again; the calibrations' picks are only reported.
   */
  printedRecipesText?: string;
  /** where everything is written; every file name is checked absent before anything is written */
  outDir: string;
  /** data/benchmark/production/eval-2b/recipes-v1.json, and data/benchmark/production/calibrated/recipes-v1.json */
  recipesText: string;
  calibratedListText: string;
  /** git sha of the code that ran the freeze (the caller reads it) and whether the tree was clean */
  commit: string;
  treeClean: boolean | null;
  /** the filament set of the job (the frozen 5-filament set) */
  set: FilamentSet;
  /** estimate arms only: slope photons (default the production reference); the P4 arms and the estimate share it */
  photons?: number;
  /** comparators: default the python formulas of tools/bench */
  comparatorRunner?: ComparatorRunner;
  /**
   * REHEARSAL ONLY (app/sims/job1_rehearsal.sim.ts): accept calibrations made with SMOKE_FIT_PHOTONS. The manifest then
   * says `rehearsal: true` and the scorer refuses it. Never set for the real freeze.
   */
  allowSmoke?: boolean;
  /**
   * REHEARSAL ONLY (needs `allowSmoke`): make every pick of every arm for this target (0-based) count as excluded, so
   * the list runs out and the slot is blank (printed in the base filament, not measured; decisions Dec 21). Never set
   * for the real freeze.
   */
  rehearsalForceBlankTarget?: number;
  /**
   * Refine of the 4 slot recipes (Dec 21, MC noise on the calibrated route): each saved fitted model re-bakes the slot
   * recipes' 90-degree values at the refined target (the app's refinement, calibration/refine.ts) before they are
   * predicted. Test seam; default `bakeRefined` on the main thread.
   */
  refineSlots?: (model: Model, recipes: ListedRecipe[]) => Promise<RGB[]>;
  /** refuse an ok calibration that saved no model (no refine possible); the real freeze sets it, the default is off */
  requireSlotRefine?: boolean;
  /** test seam: the reference arms (default `referenceArmDefs`: estimate, P4, scorecard comparators) */
  referenceArms?: (recipes: ListedRecipe[]) => ArmDef[];
}

/** The estimate arm, the two P4 comparators and the three scorecard comparators, for these recipes. */
export function referenceArmDefs(
  set: FilamentSet,
  recipes: ListedRecipe[],
  photons?: number,
  runner: ComparatorRunner = pythonRunner,
): ArmDef[] {
  const piece = {
    regions: recipes.map((x) => ({
      recipeIntended: { comps: x.c, ratios: x.r },
    })),
  } as unknown as Parameters<typeof estimateArm>[1];
  return [
    estimateArm(set, piece, { photons }),
    ...priorComparatorArms(set, piece, { photons }),
    ...comparatorArms(set, runner),
  ];
}

interface PrintedRecipes {
  schema: string;
  recipesV1Sha256: string;
  slots: { c: number[] | null; r: number[] | null }[];
}
interface EvalList {
  unseen: ListedRecipe[];
  repeats: ListedRecipe[];
  reservedTargets: string[];
}
interface RunRecord {
  status: 'ok' | 'failed';
  arm: string;
  set: string;
  seed: number;
  smoke: number | null;
  captureSetsSha256: string;
  targetsSha256?: string;
  recipeListSha256: string;
  configV1: { sha256: string };
  commit: string | null;
  capturePhotos: { name: string; sha256: string }[];
  predictionsFile: string;
  predictionsSha256: string;
  tableFile?: string;
  tableGzSha256?: string;
  /** the fitted model (ModelJson, gzipped), saved so that the freeze can refine the slot recipes */
  modelFile?: string;
  modelGzSha256?: string;
  picks?: string[];
}
interface CalPredictions {
  calibrated: { c: number[]; r: number[]; lin: RGB }[];
  generic: { c: number[]; r: number[]; lin: RGB }[];
  picks: { target: string; c: number[]; r: number[]; key: string }[] | null;
}

/** the app's refinement bake, on the main thread, for the slot recipes of one calibration */
const defaultRefineSlots: NonNullable<FreezeOptions['refineSlots']> = (
  model,
  recipes,
) =>
  bakeRefined(
    model,
    recipes.map((x) => ({
      comps: x.c.map((c) => c - 1),
      ratios: [...x.r],
    })),
    {
      workers: 0,
      signal: new AbortController().signal,
      onProgress: () => {},
    },
  );

const sameLin = (a: RGB, b: RGB) => a.every((v, i) => Object.is(v, b[i]));

/**
 * The card's reference strips are solid K (slot 4) and W (slot 5) walls. The frozen scoring maps a prediction into the
 * reference-relative space with the candidate's own prediction of the assigned K and W strips
 * (score.ts, stage1-plan section 3.4 point 4), so every frozen prediction carries `refK` and `refW`, predicted from the
 * same table as its recipes. They are appended to the recipe list for the prediction and split off again.
 */
export const REF_K_RECIPE: ListedRecipe = { c: [4], r: [1] };
export const REF_W_RECIPE: ListedRecipe = { c: [5], r: [1] };

function predictAll(recipes: ListedRecipe[]): RGB[] {
  return recipes.map(
    (x) => predictedLin({ slots: x.c, ratios: x.r }, ANGLE_DEG) as RGB,
  );
}

/** The table in effect for `build()`, predictions for `recipes` and for the K and W strips; the optimizer is reset before and after. */
async function predictWith(
  build: () => Promise<Table> | Table,
  recipes: ListedRecipe[],
): Promise<{ lin: RGB[]; refK: RGB; refW: RGB }> {
  resetOptimizerState();
  try {
    setTable(await build());
    const all = predictAll([...recipes, REF_K_RECIPE, REF_W_RECIPE]);
    return {
      lin: all.slice(0, recipes.length),
      refK: all[recipes.length],
      refW: all[recipes.length + 1],
    };
  } finally {
    resetOptimizerState();
  }
}

export interface FreezeResult {
  manifestFile: string;
  manifestSha256: string;
  recipesV2Sha256: string;
  files: string[];
}

export async function runFreeze(o: FreezeOptions): Promise<FreezeResult> {
  const list = JSON.parse(o.recipesText) as EvalList;
  const fixed: ListedRecipe[] = [...list.unseen, ...list.repeats].map((x) => ({
    c: x.c,
    r: x.r,
  }));
  if (fixed.length !== 28 || list.unseen.length !== 24)
    throw new Error('recipes-v1.json must hold 24 unseen and 4 repeat recipes');
  const sets = job1CaptureSets(o.cloth1Text, o.targetsText);
  const cloth1Sha = sha256Hex(o.cloth1Text);
  const recipesSha = sha256Hex(o.recipesText);
  const config = predictionConfigRecord();
  const stem = (arm: string, set: string, seed: number) =>
    `${arm}-${set}-${seed}`;
  const arms = JOB1_SEARCHES.map((s) => `cal-${s}` as const);

  // 0. nothing is overwritten: every file this step writes is named now and must be absent
  const refArms = [
    'estimate',
    'estimate-nofloor',
    'estimate-tdreg',
    'bambu',
    'prusa',
    'prusa-refit',
  ];
  const planned = [
    'recipes-v2.json',
    'manifest.json',
    'manifest.sha256',
    ...refArms.map((a) => `freeze-${a}.json`),
    ...arms.flatMap((a) =>
      sets.flatMap((s) =>
        JOB1_FIT_SEEDS.map((z) => `freeze-${stem(a, s.id, z)}.json`),
      ),
    ),
  ];
  const present = planned.filter((f) => existsSync(join(o.outDir, f)));
  if (present.length)
    throw new Error(
      `refusing to overwrite ${present.length} frozen file(s) in ${o.outDir}: ${present.slice(0, 5).join(', ')}`,
    );

  // 1. the calibrations: every run record must be there, from this rel.json, this list and this configuration
  const readText = (f: string) => readFileSync(join(o.calDir, f), 'utf8');
  const missing: string[] = [];
  const runs = new Map<string, { rec: RunRecord; file: string; sha: string }>();
  for (const a of arms)
    for (const s of sets)
      for (const z of JOB1_FIT_SEEDS) {
        const file = `run-${stem(a, s.id, z)}.json`;
        if (!existsSync(join(o.calDir, file))) {
          missing.push(file);
          continue;
        }
        const text = readText(file);
        runs.set(stem(a, s.id, z), {
          rec: JSON.parse(text) as RunRecord,
          file,
          sha: sha256Hex(text),
        });
      }
  if (missing.length)
    throw new Error(
      `${missing.length} calibration record(s) missing: ${missing.slice(0, 5).join(', ')}`,
    );
  for (const [k, { rec }] of runs) {
    const why =
      rec.smoke != null && !o.allowSmoke
        ? 'a smoke run'
        : rec.captureSetsSha256 !== cloth1Sha
          ? 'made from another cloth1.json'
          : (o.printedRecipesText || rec.targetsSha256) &&
              rec.targetsSha256 !== sha256Hex(o.targetsText)
            ? 'made from another targets file'
            : rec.recipeListSha256 !== recipesSha
              ? 'made with another recipe list'
              : rec.configV1.sha256 !== config.sha256
                ? 'made under another prediction configuration'
                : null;
    if (why) throw new Error(`calibration ${k}: ${why}; nothing is frozen`);
  }
  const failed: Record<string, number> = {};
  for (const a of arms) {
    failed[a] = [...runs.values()].filter(
      (r) => r.rec.arm === a && r.rec.status === 'failed',
    ).length;
    if (failed[a] > MAX_FAILED_PER_ARM)
      throw new Error(
        `${a}: ${failed[a]} of ${sets.length * JOB1_FIT_SEEDS.length} calibrations failed (stop condition: more than ${MAX_FAILED_PER_ARM}); report to the lead`,
      );
  }

  // 2. the slot fill, from the optimizer picks alone
  const byKey = new Map<string, ListedRecipe>();
  const armPicks: ArmPicks[] = arms.map((a) => ({ arm: a, picks: [] }));
  const readPredictions = (rec: RunRecord): CalPredictions => {
    const text = readText(rec.predictionsFile);
    if (sha256Hex(text) !== rec.predictionsSha256)
      throw new Error(`${rec.predictionsFile}: hash differs from its record`);
    return JSON.parse(text) as CalPredictions;
  };
  const preds = new Map<string, CalPredictions>();
  for (const [k, { rec }] of runs) {
    const p = readPredictions(rec);
    preds.set(k, p);
    if (rec.status !== 'ok') continue;
    if (
      !p.picks ||
      p.picks.map((x) => x.key).join(' ') !== rec.picks?.join(' ')
    )
      throw new Error(`calibration ${k}: picks differ from its record`);
    for (const x of p.picks) {
      if (x.key !== recipeKey(x.c, x.r))
        throw new Error(`calibration ${k}: pick key is not its recipe`);
      byKey.set(x.key, { c: x.c, r: x.r });
    }
    armPicks
      .find((a) => a.arm === rec.arm)!
      .picks.push(p.picks.map((x) => x.key));
  }
  const calList = JSON.parse(o.calibratedListText) as {
    card: ListedRecipe[];
    sample: ListedRecipe[];
  };
  resetOptimizerState();
  const forced = new Set<string>();
  if (o.rehearsalForceBlankTarget !== undefined) {
    if (!o.allowSmoke)
      throw new Error(
        'rehearsalForceBlankTarget is for a rehearsal freeze only',
      );
    for (const a of armPicks)
      for (const pk of a.picks) {
        const k = pk[o.rehearsalForceBlankTarget];
        if (k) forced.add(k);
      }
  }
  const slotFill = fillOptimizerSlots({
    nTargets: list.reservedTargets.length,
    arms: armPicks,
    alreadyOnCard: new Set(fixed.map((x) => recipeKey(x.c, x.r))),
    notMeasured: new Set(
      [...calList.card, ...calList.sample]
        .map((x) => recipeKey(x.c, x.r))
        .concat([...forced]),
    ),
    feasible: (key) => {
      const x = byKey.get(key)!;
      return recipeFeasible({ slots: x.c, ratios: x.r });
    },
  });
  const filled = slotFill.map((s) => ({
    target: list.reservedTargets[s.target],
    ...(s.key
      ? { ...byKey.get(s.key)!, key: s.key }
      : { c: null, r: null, key: null }),
    score: s.score,
    skipped: s.skipped,
  }));
  const printed = o.printedRecipesText
    ? (JSON.parse(o.printedRecipesText) as PrintedRecipes)
    : null;
  if (
    printed &&
    (printed.recipesV1Sha256 !== recipesSha ||
      printed.schema !== RECIPES_V2_SCHEMA)
  )
    throw new Error('the printed recipes-v2.json is from another recipe list');
  const slots = printed ? printed.slots : filled;
  const slotRecipes = slots.flatMap((s) =>
    s.c && s.r ? [{ c: s.c, r: s.r }] : [],
  );
  const modalPickPerArm = Object.fromEntries(
    armPicks.map((a) => [
      a.arm,
      list.reservedTargets.map((_, t) => modalPick(a, t)),
    ]),
  );
  const all = [...fixed, ...slotRecipes];
  const keys = all.map((x) => recipeKey(x.c, x.r));
  const recipesV2 =
    o.printedRecipesText ??
    canonicalJson({
      schema: RECIPES_V2_SCHEMA,
      recipesV1Sha256: recipesSha,
      calibratedListSha256: sha256Hex(o.calibratedListText),
      unseen: list.unseen,
      repeats: list.repeats,
      reservedTargets: list.reservedTargets,
      slots,
      slotRule:
        's9-amend-lmmap-arm-2026-12-17.md section 5.2: arm-weighted pooled mode of the optimizer picks, fixed from picks alone',
      modalPickPerArm,
      order: 'unseen (24), repeats (4), then the filled slots in target order',
    });
  const recipesV2Sha = sha256Hex(recipesV2);

  // 3. predictions: every calibration (from its saved table), then the estimate, P4 and scorecard comparators
  const written: { file: string; sha256: string }[] = [];
  const write = (file: string, text: string) => {
    writeFileSync(join(o.outDir, file), text, { flag: 'wx' });
    if (
      sha256Hex(readFileSync(join(o.outDir, file), 'utf8')) !== sha256Hex(text)
    )
      throw new Error(`${file}: read back differs`);
    written.push({ file, sha256: sha256Hex(text) });
    return sha256Hex(text);
  };
  const lins: Record<Arm, Predictions> = { coord: [], lmeb: [], lmmap: [] };
  let slotRefined = 0;
  const calibrations: unknown[] = [];
  mkdirSync(o.outDir, { recursive: true });
  // the default table is what a failed fit leaves (the calibration sim wrote it as `generic` for the 28)
  const generic = await predictWith(() => legacyTable, all);
  for (const a of arms)
    sets.forEach((_, si) => {
      lins[a.slice(4) as Arm][si] = [];
    });
  for (const a of arms)
    for (const [si, s] of sets.entries())
      for (const [zi, z] of JOB1_FIT_SEEDS.entries()) {
        const k = stem(a, s.id, z);
        const { rec, file, sha } = runs.get(k)!;
        const p = preds.get(k)!;
        let lin: RGB[];
        let refs: { refK: RGB; refW: RGB };
        let substituted: string | null = null;
        let tableSha: string | null = null;
        if (rec.status === 'ok') {
          const gz = readFileSync(join(o.calDir, rec.tableFile!));
          tableSha = sha256Hex(gz);
          if (tableSha !== rec.tableGzSha256)
            throw new Error(`${rec.tableFile}: hash differs from its record`);
          const table = JSON.parse(gunzipSync(gz).toString('utf8')) as Table;
          let got = await predictWith(() => table, all);
          // the slot recipes refined on this calibration's own model (rule of calibration/refine.ts); the 28 are not
          if (rec.modelFile && slotRecipes.length) {
            const mgz = readFileSync(join(o.calDir, rec.modelFile));
            if (sha256Hex(mgz) !== rec.modelGzSha256)
              throw new Error(`${rec.modelFile}: hash differs from its record`);
            const model = modelFromJson(
              JSON.parse(gunzipSync(mgz).toString('utf8')) as ModelJson,
            );
            const lins = await (o.refineSlots ?? defaultRefineSlots)(
              model,
              slotRecipes,
            );
            const values = new Map(
              slotRecipes.map((x, i) => [
                optimizerKey({ slots: x.c, ratios: x.r }),
                lins[i],
              ]),
            );
            const refinedTable = refined90Table(table, values);
            got = await predictWith(() => refinedTable, all);
            slotRefined++;
          } else if (o.requireSlotRefine && slotRecipes.length)
            throw new Error(
              `calibration ${k}: no saved model, so the slot recipes cannot be refined`,
            );
          lin = got.lin;
          refs = { refK: got.refK, refW: got.refW };
          p.calibrated.forEach((x, i) => {
            if (!sameLin(x.lin, lin[i]))
              throw new Error(
                `${k}: the saved table predicts recipe ${i} differently from the calibration's own predictions`,
              );
          });
        } else {
          lin = generic.lin;
          refs = { refK: generic.refK, refW: generic.refW };
          substituted =
            'failed fit: the default table, as the calibration wrote for the 28 (`generic`)';
          p.generic.forEach((x, i) => {
            if (!sameLin(x.lin, lin[i]))
              throw new Error(
                `${k}: generic predictions differ from the default table`,
              );
          });
        }
        lins[a.slice(4) as Arm][si][zi] = lin;
        const text = canonicalJson({
          schema: FREEZE_PREDICTIONS_SCHEMA,
          kind: 'calibration',
          arm: a,
          set: s.id,
          seed: z,
          status: rec.status,
          substituted,
          angleDeg: ANGLE_DEG,
          scale: SCALE,
          recipesV2Sha256: recipesV2Sha,
          keys,
          lin,
          refK: refs.refK,
          refW: refs.refW,
          capturePhotos: rec.capturePhotos,
          runRecord: { file, sha256: sha },
          calibrationPredictions: {
            file: rec.predictionsFile,
            sha256: rec.predictionsSha256,
          },
          tableGzSha256: tableSha,
        });
        const outFile = `freeze-${k}.json`;
        calibrations.push({
          arm: a,
          set: s.id,
          seed: z,
          status: rec.status,
          file: outFile,
          sha256: write(outFile, text),
          runSha256: sha,
          tableGzSha256: tableSha,
          commit: rec.commit,
        });
      }

  // the estimate arm, the P4 comparators and the scorecard comparators, same recipes
  const refDefs = o.referenceArms
    ? o.referenceArms([...all, REF_K_RECIPE, REF_W_RECIPE])
    : referenceArmDefs(
        o.set,
        // the reference tables must also hold the solid K and W strips the scoring maps each prediction with
        [...all, REF_K_RECIPE, REF_W_RECIPE],
        o.photons,
        o.comparatorRunner,
      );
  const references: unknown[] = [];
  for (const def of refDefs) {
    const { lin, refK, refW } = await predictWith(def.build, all);
    const text = canonicalJson({
      schema: FREEZE_PREDICTIONS_SCHEMA,
      kind: def.family,
      arm: def.id,
      label: def.label,
      route: def.route,
      photons: def.photons,
      seed: def.seed,
      angleDeg: ANGLE_DEG,
      scale: SCALE,
      recipesV2Sha256: recipesV2Sha,
      keys,
      lin,
      refK,
      refW,
    });
    const file = `freeze-${def.id}.json`;
    if (!planned.includes(file)) throw new Error(`unplanned file ${file}`);
    references.push({
      arm: def.id,
      family: def.family,
      file,
      sha256: write(file, text),
    });
  }

  // 4. S_a per arm from the predictions alone, R = S_coord; S_a is reported only (Amendment 2, no gate or branch)
  // dark = recipes with black (slot 4); the P2 rule's list is over the primary 24 (lead, Dec 17), the 28 a sensitivity
  const darkOf = (n: number) =>
    fixed
      .slice(0, n)
      .map((x, i) => (x.c.includes(4) ? i : -1))
      .filter((i) => i >= 0);
  const dark = darkOf(24);
  const analysis = freeze({
    predictions: lins,
    seeded24: Array.from({ length: 24 }, (_, i) => i),
    dark,
  });
  const recipesFile = 'recipes-v2.json';
  write(recipesFile, recipesV2);
  const manifest = canonicalJson({
    schema: FREEZE_MANIFEST_SCHEMA,
    commit: o.commit,
    treeClean: o.treeClean,
    rehearsal: !!o.allowSmoke,
    node: process.version,
    config: { sha256: config.sha256, file: config.file, open: config.open },
    cloth1Sha256: cloth1Sha,
    targetsSha256: sha256Hex(o.targetsText),
    ...(printed
      ? {
          printedRecipes: true,
          // descriptive: these calibrations' own picks; the printed slots stay
          modalPickPerArmOfTheseCalibrations: modalPickPerArm,
        }
      : {}),
    captureSets: sets.map((s) => ({ id: s.id, photos: s.photos })),
    recipesV1Sha256: recipesSha,
    recipesV2: { file: recipesFile, sha256: recipesV2Sha },
    estimatePhotons: o.photons ?? null,
    failedCalibrations: failed,
    slotRefine: {
      targetDE00: REFINE_TARGET_DE00,
      calibrationsRefined: slotRefined,
      rule: 'calibration/refine.ts: 90-degree column of the slot recipes re-baked on each calibration model at MC_TARGET_DE00',
    },
    calibrations,
    references,
    S: analysis.spread.S,
    S_jackknife: analysis.spread.jackknife,
    dS: analysis.spread.dS,
    spreadGateReportedOnly: analysis.spreadGate,
    selectionRule:
      's9-amend-lmmap-arm-2026-12-17.md Amendment 2 (lowest point E; exact tie by arm order; MCB set, S_a and release gate reported only)',
    optimismSeed: OPTIMISM_BOOTSTRAP_SEED,
    R: analysis.R,
    S_coord: analysis.R.coord,
    darkRecipesPrimary24: analysis.darkRecipes,
    darkRecipesOf28Sensitivity: darkOf(28),
    darkSlotRecipes: slotRecipes
      .map((x, i) => (x.c.includes(4) ? 28 + i : -1))
      .filter((i) => i >= 0),
    mde: analysis.mde,
    neededTrueB: analysis.neededTrueB,
    rebuild3mf:
      'needed: the provisional plate (eval2b_card_export.sim.ts) carries placeholder optimizer cells; rebuild it with the slot recipes of recipes-v2.json, then tools/check_3mf.py, before printing',
    recipeOrder:
      'predictions follow recipes-v2.json order: 24 unseen, 4 repeats, filled slots; seeded24 = the first 24',
  });
  const manifestSha = write('manifest.json', manifest);
  write('manifest.sha256', `${manifestSha}  manifest.json\n`);
  return {
    manifestFile: join(o.outDir, 'manifest.json'),
    manifestSha256: manifestSha,
    recipesV2Sha256: recipesV2Sha,
    files: written.map((w) => w.file),
  };
}
