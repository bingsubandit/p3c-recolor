// The freeze of an evaluation print of any filament set (plan step 3A.3): every arm's prediction of every printed
// recipe, hashed before a photo of the evaluation cards exists. Inputs are the frozen configuration (set, recipes, card
// plans, calibration methods, capture sets, seeds) and the fitted tables. Same prediction files as job 1's freeze
// (job1Freeze.ts, which stays as it is). Node only; refuses to overwrite; scores nothing.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CardPlan } from '../calibration/card';
import { rebuildCardPlan, serializeCardPlan } from '../calibration/card';
import type { RGB } from '../color';
import { STAGES } from '../calibration/stages';
import type { FilamentSet } from '../filaments';
import { predictedLin, setTable, type Table } from '../optimizer';
import { predictionConfigRecord } from '../predictionConfig';
import {
  estimateArm,
  priorComparatorArms,
  resetOptimizerState,
  type ArmDef,
} from './arms';
import type { Job1Search, ListedRecipe } from './calibratedArm';
import {
  comparatorArms,
  pythonRunner,
  type ComparatorRunner,
} from './comparators';
import {
  predictRivals,
  rivalEntries,
  rivalFile,
  rivalFilaments,
  type PublishedHex,
} from './evalRivals';
import type { CardCapture, EvalCard, EvalRecipe } from './evalSet';
import { spreadS, type Predictions } from './job1Analysis';
import { evalReaderPins } from './evalPins';
import { FREEZE_PREDICTIONS_SCHEMA } from './job1Freeze';
import { sha256Hex } from './registrationCache';
import { canonicalJson } from './targets';

export const EVAL_MANIFEST_SCHEMA = 'eval-freeze-manifest-v1';

/** The frozen inputs of one evaluation: everything the freeze and the scorer need to know about set and plan. */
export interface EvalConfig {
  id: string;
  set: FilamentSet;
  /** the unseen and repeat recipes, in prediction order */
  recipes: EvalRecipe[];
  /** the calibration methods (fit searches) that are frozen; `shipped` is the one the pass rule reads */
  methods: Job1Search[];
  shipped: Job1Search;
  /** the capture sets of the calibration card (at least 2, or the spread between calibrations is undefined) */
  captureSets: {
    id: string;
    photos: { name: string; sha256: string }[];
    /** how the set was read, where not as registered: results carry it */
    note?: string;
  }[];
  seeds: number[];
  calibrationCardPlanSha256: string;
  /**
   * what a user of the other methods types in: each filament's published hex and its source, every slot (required by
   * the freeze). Where a maker publishes none, the source says so and names the stand-in.
   */
  publishedHex?: Record<number, PublishedHex>;
}

export interface EvalCalibration {
  method: Job1Search;
  set: string;
  seed: number;
  /** the fitted table; null: the fit failed and the user keeps the fallback table */
  table: Table | null;
  /** the fit's form, for the record: the filaments it determined and those it held as references (0-based) */
  free?: number[];
  references?: number[];
}

export interface EvalFreezeOptions {
  config: EvalConfig;
  cards: EvalCard[];
  calibrations: EvalCalibration[];
  /** the printed calibration card and its capture sets: the other methods are calibrated from the same readings */
  calibrationCard: CardPlan;
  captures: CardCapture[];
  /** what a failed fit leaves the user with (the set's estimate) */
  fallback: Table;
  outDir: string;
  commit: string;
  /** sha256 of the plate 3MF the cards are printed from */
  plate3mfSha256: string;
  photons?: number;
  comparatorRunner?: ComparatorRunner;
  /** test seam: default estimate, the two prior comparators and the hex-only formulas */
  referenceArms?: (recipes: ListedRecipe[]) => ArmDef[];
  /** synthetic data: the real scorer refuses the manifest */
  rehearsal?: boolean;
}

/** The one black and the one white strip recipe of the cards; the frozen scoring is relative to both. */
export function stripRecipes(cards: readonly { plan: CardPlan }[]) {
  const of = (kind: 'black' | 'white') => {
    const found = new Set(
      cards.map((c) => {
        const n = c.plan.nubs.find((x) => x.kind === kind);
        if (!n)
          throw new Error(
            `a card without a ${kind} strip cannot be scored: the scoring is relative to a black and a white strip`,
          );
        return n.recipe.slots.join();
      }),
    );
    if (found.size !== 1)
      throw new Error(`the cards differ in their ${kind} strips`);
    return { c: [...found][0].split(',').map(Number), r: [1] };
  };
  return { k: of('black'), w: of('white') };
}

async function predictWith(
  build: () => Promise<Table> | Table,
  recipes: ListedRecipe[],
): Promise<RGB[]> {
  resetOptimizerState();
  try {
    setTable(await build());
    return recipes.map(
      (x) => predictedLin({ slots: x.c, ratios: x.r }, 90) as RGB,
    );
  } finally {
    resetOptimizerState();
  }
}

export async function freezeEval(o: EvalFreezeOptions) {
  const { config: cfg } = o;
  if (cfg.captureSets.length < 2)
    throw new Error('at least 2 capture sets are needed');
  if (!cfg.methods.includes(cfg.shipped))
    throw new Error('the shipped method is not among the frozen methods');
  if (
    sha256Hex(serializeCardPlan(o.calibrationCard)) !==
    cfg.calibrationCardPlanSha256
  )
    throw new Error('the calibration card is not the configured one');
  const cells = cfg.captureSets.map((s) => {
    const hit = o.captures.find((c) => c.id === s.id);
    if (!hit || canonicalJson(hit.photos) !== canonicalJson(s.photos))
      throw new Error(
        `capture set ${s.id}: its readings are not of the configured photos`,
      );
    return [
      s.id,
      hit.readings.map((x) => {
        const { slots, ratios } = o.calibrationCard.nubs[x.index].recipe;
        return { c: slots, r: ratios, rel: x.rel };
      }),
    ] as const;
  });
  if (!cfg.publishedHex)
    throw new Error('the published hexes of the filaments are not configured');
  const filaments = rivalFilaments(cfg.set, cfg.publishedHex);
  const recipes = cfg.recipes.map((x) => ({ c: x.c, r: x.r }));
  const strips = stripRecipes(o.cards);
  const unmeasured = Object.entries(cfg.publishedHex).filter(
    ([slot, p]) =>
      p.standIn &&
      ![strips.k, strips.w].some((s) => s.c[0] === Number(slot)) &&
      !cells.every(([, rows]) =>
        rows.some((x) => x.c.length === 1 && x.c[0] === Number(slot)),
      ),
  );
  if (unmeasured.length)
    throw new Error(
      `slot ${unmeasured.map(([s]) => s).join()}: no published colour and no measured colour on the card`,
    );
  const all = [...recipes, strips.k, strips.w];
  const split = (lin: RGB[]) => ({
    lin: lin.slice(0, recipes.length),
    refK: lin[recipes.length],
    refW: lin[recipes.length + 1],
  });
  const grid = cfg.methods.flatMap((method) =>
    cfg.captureSets.flatMap((s) =>
      cfg.seeds.map((seed) => {
        const hits = o.calibrations.filter(
          (c) => c.method === method && c.set === s.id && c.seed === seed,
        );
        if (hits.length !== 1)
          throw new Error(
            `calibration ${method} ${s.id} ${seed}: ${hits.length} given, expected 1`,
          );
        return hits[0];
      }),
    ),
  );
  const nameOf = (c: EvalCalibration) =>
    `freeze-cal-${c.method}-${c.set}-${c.seed}.json`;
  const planOf = (c: EvalCard) => `plan_${c.name}.json`;
  if (existsSync(join(o.outDir, 'manifest.json')))
    throw new Error(`${o.outDir} holds a freeze already: nothing is rewritten`);
  mkdirSync(o.outDir, { recursive: true });
  const written = (file: string, text: string) => {
    writeFileSync(join(o.outDir, file), text, { flag: 'wx' });
    const sha = sha256Hex(readFileSync(join(o.outDir, file), 'utf8'));
    if (sha !== sha256Hex(text)) throw new Error(`${file}: read back differs`);
    return { file, sha256: sha };
  };
  const common = { schema: FREEZE_PREDICTIONS_SCHEMA, angleDeg: 90 };

  const cards = o.cards.map((c) => {
    if (rebuildCardPlan(c.text).planId !== c.plan.planId)
      throw new Error(`card ${c.name}: its text is not its plan`);
    return { name: c.name, ...written(planOf(c), c.text) };
  });
  const lins = new Map<Job1Search, Predictions>();
  const calibrations = [];
  for (const c of grid) {
    const p = split(await predictWith(() => c.table ?? o.fallback, all));
    const si = cfg.captureSets.findIndex((s) => s.id === c.set);
    const m = lins.get(c.method) ?? cfg.captureSets.map(() => []);
    m[si].push(p.lin);
    lins.set(c.method, m);
    const meta = {
      arm: `cal-${c.method}`,
      set: c.set,
      seed: c.seed,
      status: c.table ? 'ok' : 'failed',
      ...(c.free ? { free: c.free, references: c.references } : {}),
    };
    calibrations.push({
      ...meta,
      ...written(nameOf(c), canonicalJson({ ...common, ...meta, ...p })),
    });
  }
  const piece = {
    regions: all.map((x) => ({ recipeIntended: { comps: x.c, ratios: x.r } })),
  } as unknown as Parameters<typeof estimateArm>[1];
  const defs = o.referenceArms
    ? o.referenceArms(all)
    : [
        estimateArm(cfg.set, piece, { photons: o.photons }),
        ...priorComparatorArms(cfg.set, piece, { photons: o.photons }),
        ...comparatorArms(cfg.set, o.comparatorRunner ?? pythonRunner),
      ];
  const references = [];
  for (const d of defs) {
    const p = split(await predictWith(d.build, all));
    references.push({
      arm: d.id,
      ...written(
        `freeze-${d.id}.json`,
        canonicalJson({ ...common, arm: d.id, ...p }),
      ),
    });
  }
  const other = predictRivals({
    ...filaments,
    black: strips.k.c[0],
    white: strips.w.c[0],
    captureSets: Object.fromEntries(cells),
    recipes,
  });
  const rivals = rivalEntries(cfg.captureSets.map((s) => s.id)).map((e) => {
    const p =
      e.set === null
        ? other.withoutCalibration[e.arm]
        : other.withCalibration[e.set][e.arm];
    return {
      ...e,
      ...written(
        rivalFile(e),
        canonicalJson({ ...common, arm: e.arm, set: e.set, ...p }),
      ),
    };
  });
  const primary = cfg.recipes.flatMap((x, i) =>
    x.role === 'primary' ? [i] : [],
  );
  const R = Object.fromEntries(
    cfg.methods.map((m) => [m, spreadS(lins.get(m)!, primary)]),
  );
  const config = predictionConfigRecord();
  const manifest = canonicalJson({
    schema: EVAL_MANIFEST_SCHEMA,
    commit: o.commit,
    rehearsal: !!o.rehearsal,
    predictionConfigSha256: config.sha256,
    /** the app's calibration stages the fits ran with */
    stages: STAGES,
    /** the files that turn a photo into a score: the scorer refuses when one has changed */
    readerPins: evalReaderPins(),
    config: cfg,
    cards,
    plate3mfSha256: o.plate3mfSha256,
    calibrations,
    references,
    rivals,
    R,
  });
  const m = written('manifest.json', manifest);
  written('manifest.sha256', `${m.sha256}  manifest.json\n`);
  return { manifestSha256: m.sha256, R };
}
