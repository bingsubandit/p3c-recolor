// The scorer of an evaluation print of any filament set (plan step 3A.3). The measurement and the error are job 1's,
// reused unchanged: the app's card pipeline (`intakePhoto`), the side check (job1Side), targets-v2 and the production
// scorer (`scoreArm`). What differs from job1Score.ts is that set, cards, recipes, methods, capture sets and seeds come
// from the freeze (evalFreeze.ts). Done once; refuses changed or rehearsal freezes and missing cells. Node only.
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { rebuildCardPlan, type CardPlan } from '../calibration/card';
import type { RGB } from '../color';
import { strataContextFor } from './arms';
import { LIVE_FINDER } from './evalFinder';
import { EVAL_MANIFEST_SCHEMA, type EvalConfig } from './evalFreeze';
import { recipeIndexOf } from './evalPlate';
import { measureCard } from '../calibration/cardMeasure';
import { verifyEvalPins } from './evalPins';
import { job1Measure } from './job1Reader';
import {
  compareRivals,
  rivalEntries,
  RIVALS_BLIND,
  RIVALS_CALIBRATED,
  type RivalEntry,
} from './evalRivals';
import { cardPiece } from './evalSet';
import {
  decodeDngPhoto,
  intakePhoto,
  MEASURE_VERSION,
  type Decoder,
} from './intake';
import {
  B_BOOTSTRAP_SEED,
  quantile7,
  RELEASE_MEDIAN,
  RELEASE_P90,
  twoStageBootstrap,
} from './job1Analysis';
import { sideOfReading, sidePlan } from './job1Side';
import { memoryCache, sha256Hex } from './registrationCache';
import { PREDICTIONS_SCHEMA, scoreArm, type Purpose } from './score';
import { canonicalJson } from './targets';
import { buildTargetsV2 } from './targetsV2';

/** The scorer's own source files: a real run requires them committed and unmodified. */
export const EVAL_SCORER_FILES = [
  'app/src/lib/benchmark/evalScore.ts',
  'app/src/lib/benchmark/evalSet.ts',
  'app/src/lib/benchmark/evalFinder.ts',
  'app/src/lib/calibration/cardFinder.ts',
  'app/src/lib/calibration/cardDetectV2.ts',
  'app/src/lib/benchmark/job1Side.ts',
  'app/src/lib/calibration/cardSide.ts',
  'app/sims/eval_score.sim.ts',
  'app/src/lib/benchmark/evalRivals.ts',
  'tools/bench/fair_comparison.py',
  'tools/bench/colorlib.py',
];

interface Frozen {
  lin: RGB[];
  refK: RGB;
  refW: RGB;
}
interface Manifest {
  schema: string;
  rehearsal: boolean;
  config: EvalConfig;
  cards: { name: string; file: string; sha256: string }[];
  calibrations: {
    arm: string;
    set: string;
    seed: number;
    status: string;
    file: string;
    sha256: string;
  }[];
  references: { arm: string; file: string; sha256: string }[];
  /** the other methods, one file per arm and, when calibrated, capture set */
  rivals: (RivalEntry & { file: string; sha256: string })[];
  R: Record<string, number>;
  readerPins?: Record<string, string>;
}

/** Reads a freeze folder, checks every hash and that no registered arm of the other methods is missing. */
export function readFreeze(
  read: (file: string) => string,
  opts: { allowRehearsal?: boolean } = {},
) {
  const text = read('manifest.json');
  const manifestSha256 = sha256Hex(text);
  if (read('manifest.sha256').trim() !== `${manifestSha256}  manifest.json`)
    throw new Error('manifest.json differs from manifest.sha256');
  const manifest = JSON.parse(text) as Manifest;
  if (manifest.schema !== EVAL_MANIFEST_SCHEMA)
    throw new Error(`freeze manifest schema ${manifest.schema}`);
  if (manifest.rehearsal && !opts.allowRehearsal)
    throw new Error('the freeze is a REHEARSAL; a real run refuses it');
  const key = (e: RivalEntry) => `${e.arm} ${e.set}`;
  const listed = (manifest.rivals ?? []).map(key).sort();
  const expected = rivalEntries(manifest.config.captureSets.map((s) => s.id))
    .map(key)
    .sort();
  if (JSON.stringify(listed) !== JSON.stringify(expected))
    throw new Error('the freeze does not hold the registered arms');
  const files = new Map<string, string>();
  for (const f of [
    ...manifest.cards,
    ...manifest.calibrations,
    ...manifest.references,
    ...manifest.rivals,
  ]) {
    const t = read(f.file);
    if (sha256Hex(t) !== f.sha256)
      throw new Error(`${f.file}: hash differs from the manifest`);
    files.set(f.file, t);
  }
  return { manifest, manifestSha256, files };
}

export interface EvalPhoto {
  card: string;
  name: string;
  bytes: Uint8Array;
}

export interface EvalScore {
  /** errors[method][recipe][capture set][seed], dE00, the D1 primary convention */
  errors: Record<string, number[][][]>;
  /** reference arm -> error per recipe */
  references: Record<string, number[]>;
  /** the other methods: uncalibrated[arm][recipe], calibrated[arm][recipe][capture set] */
  rivals: {
    uncalibrated: Record<string, number[]>;
    calibrated: Record<string, number[][]>;
  };
  photos: {
    card: string;
    name: string;
    sha256: string;
    status: string;
    reasons: string[];
  }[];
}

export function scoreEval(input: {
  freeze: ReturnType<typeof readFreeze>;
  photos: EvalPhoto[];
  decode?: Decoder;
}): EvalScore {
  const { manifest, files } = input.freeze;
  const cfg = manifest.config;
  const predictionOf = (file: string) => JSON.parse(files.get(file)!) as Frozen;
  const estimateRef = manifest.references.find((r) => r.arm === 'estimate');
  if (!estimateRef) throw new Error('the freeze has no estimate arm');
  const estimate = predictionOf(estimateRef.file);
  const cache = memoryCache();
  const decode = input.decode ?? decodeDngPhoto;
  const photos: EvalScore['photos'] = [];
  const cards = manifest.cards.map((c) => {
    const plan: CardPlan = rebuildCardPlan(files.get(c.file)!);
    const piece = cardPiece(
      `${cfg.id}-${c.name}`,
      plan,
      c.sha256,
      'confirmation',
    );
    const cellRecipe = plan.nubs.slice(0, plan.cells).map((n) =>
      recipeIndexOf(
        { unseen: cfg.recipes, repeats: [], slots: [] },
        {
          slots: n.recipe.slots,
          ratios: n.recipe.ratios,
        },
      ),
    );
    const expected = sidePlan(plan, cellRecipe, estimate);
    const readings = input.photos
      .filter((p) => p.card === c.name)
      .map((p) => {
        const r = intakePhoto(
          piece,
          { name: p.name, storedSha256: sha256Hex(p.bytes) },
          p.bytes,
          {
            plan,
            cache,
            decode,
            ...LIVE_FINDER,
            // job 1's frozen reading (its Amendment 8): the app's rule for a black strip that reads too bright
            measure: job1Measure(measureCard),
            measureVersion: `${MEASURE_VERSION}+own-black`,
          },
        );
        if (r.status !== 'accepted') return r;
        const { side } = sideOfReading(r, expected);
        if (side === 'front') return r;
        return {
          ...r,
          status: 'refused' as const,
          reasons: [
            side === 'back'
              ? 'the back of the card (side check): retake, never flipped'
              : 'the side check cannot tell: retake',
          ],
          cells: [],
          unreadable: [],
        };
      });
    for (const r of readings)
      photos.push({
        card: c.name,
        name: r.photo,
        sha256: r.storedSha256,
        status: r.status,
        reasons: r.reasons,
      });
    if (!readings.length) throw new Error(`card ${c.name}: no photo`);
    const built = buildTargetsV2(piece, readings);
    const missing = built.targets.regions.filter((r) => !r.combined);
    if (missing.length)
      throw new Error(
        `card ${c.name}: ${missing.length} cell(s) unreadable in every accepted photo (${missing.map((r) => r.regionId).join(', ')}): reshoot, nothing is substituted`,
      );
    return { plan, piece, built, cellRecipe };
  });
  const covered = cards.flatMap((c) => c.cellRecipe).sort((a, b) => a - b);
  if (covered.length !== cfg.recipes.length || covered.some((v, i) => v !== i))
    throw new Error('the cards do not hold each recipe once');

  const strata = strataContextFor(cfg.set, 0.2);
  const errorsOf = (pred: Frozen, arm: string, purpose: Purpose) => {
    const s = scoreArm(
      cards.map((c) => ({
        piece: { pieceId: c.piece.pieceId, regions: c.piece.regions ?? null },
        targets: c.built.targets,
        mask: c.built.mask,
        predictions: {
          schema: PREDICTIONS_SCHEMA,
          header: {
            arm,
            label: arm,
            family: purpose === 'calibrated' ? 'calibrated' : 'estimate',
            pieceId: c.piece.pieceId,
            route: 'frozen prediction (evalFreeze)',
            photons: null,
            workers: null,
            seed: null,
            tableVersion: null,
            executedOn: 'frozen file',
            notes: [],
          },
          regions: c.cellRecipe.map((r, i) => ({
            regionId: `cell${i + 1}`,
            cell: pred.lin[r],
            refK: pred.refK,
            refW: pred.refW,
          })),
        },
        strata,
      })),
      purpose,
    );
    const out = new Array<number>(cfg.recipes.length).fill(NaN);
    for (const row of s.conventions.primary.rows) {
      const c = cards.find((x) => x.piece.pieceId === row.pieceId)!;
      out[c.cellRecipe[Number(row.regionId.slice(4)) - 1]] = row.dE00;
    }
    if (out.some((v) => !Number.isFinite(v)))
      throw new Error(`${arm}: a recipe has no error`);
    return out;
  };

  const errors: EvalScore['errors'] = {};
  for (const m of cfg.methods)
    errors[m] = cfg.recipes.map(() => cfg.captureSets.map(() => []));
  for (const c of manifest.calibrations) {
    const m = c.arm.replace(/^cal-/, '');
    const si = cfg.captureSets.findIndex((s) => s.id === c.set);
    const zi = cfg.seeds.indexOf(c.seed);
    errorsOf(predictionOf(c.file), c.arm, 'calibrated').forEach((e, r) => {
      errors[m][r][si][zi] = e;
    });
  }
  const references = Object.fromEntries(
    manifest.references.map((r) => [
      r.arm,
      errorsOf(predictionOf(r.file), r.arm, 'estimate'),
    ]),
  );
  const rivals: EvalScore['rivals'] = { uncalibrated: {}, calibrated: {} };
  for (const f of manifest.rivals) {
    const e = errorsOf(
      predictionOf(f.file),
      f.arm,
      f.set === null ? 'estimate' : 'calibrated',
    );
    if (f.set === null) rivals.uncalibrated[f.arm] = e;
    else {
      const si = cfg.captureSets.findIndex((s) => s.id === f.set);
      const m = (rivals.calibrated[f.arm] ??= cfg.recipes.map(() => []));
      e.forEach((v, r) => {
        m[r][si] = v;
      });
    }
  }
  return { errors, references, rivals, photos };
}

const mean = (a: readonly number[]) => a.reduce((s, x) => s + x, 0) / a.length;
export const errorSummary = (e: readonly number[]) => ({
  n: e.length,
  mean: mean(e),
  median: quantile7(e, 0.5),
  p90: quantile7(e, 0.9),
});

/**
 * The declared numbers over the primary recipes. Per calibration method: the error of a recipe is its mean over capture
 * sets and seeds; B is the median over recipes of (estimate error - calibrated error) with job 1's two-stage bootstrap
 * lower bound, read against R, the spread between calibrations frozen before printing. Release limits: median <= 5,
 * p90 <= 8. Which of these lines is the pass rule is the registration's, not this code's.
 */
export function analyseEval(
  cfg: Pick<EvalConfig, 'recipes' | 'methods' | 'shipped'>,
  score: Pick<EvalScore, 'errors' | 'references'>,
  R: Record<string, number>,
) {
  const where = (f: (x: EvalConfig['recipes'][number]) => boolean) =>
    cfg.recipes.flatMap((x, i) => (x.role === 'primary' && f(x) ? [i] : []));
  const primary = where(() => true);
  const strata = {
    all: primary,
    familiar: where((x) => x.familiar),
    unfamiliar: where((x) => !x.familiar),
  };
  const groups = [...new Set(primary.map((i) => cfg.recipes[i].group))];
  const summaries = (e: readonly number[]) =>
    Object.fromEntries(
      Object.entries({
        ...strata,
        ...Object.fromEntries(
          groups.map((g) => [`slots ${g}`, where((x) => x.group === g)]),
        ),
      })
        .filter(([, idx]) => idx.length)
        .map(([k, idx]) => [k, errorSummary(idx.map((i) => e[i]))]),
    );
  const estimate = score.references.estimate;
  const methods = Object.fromEntries(
    cfg.methods.map((m) => {
      const bySet = score.errors[m].map((r) => r.map(mean));
      const perRecipe = bySet.map(mean);
      const diff = primary.map((i) => bySet[i].map((v) => estimate[i] - v));
      const stat = (x: number[][]) => quantile7(x.map(mean), 0.5);
      const lower = quantile7(
        twoStageBootstrap(diff, stat, B_BOOTSTRAP_SEED),
        0.05,
      );
      const s = summaries(perRecipe);
      return [
        m,
        {
          error: s,
          B: stat(diff),
          /** per filament combination, description only: median over its recipes of estimate minus calibrated error */
          benefitByGroup: Object.fromEntries(
            groups.map((g) => [
              `slots ${g}`,
              quantile7(
                where((x) => x.group === g).map(
                  (i) => estimate[i] - perRecipe[i],
                ),
                0.5,
              ),
            ]),
          ),
          Blower: lower,
          R: R[m],
          medianWithin: s.all.median <= RELEASE_MEDIAN,
          p90Within: s.all.p90 <= RELEASE_P90,
          benefitShown: lower > R[m],
        },
      ];
    }),
  );
  return {
    shipped: cfg.shipped,
    methods,
    references: Object.fromEntries(
      Object.entries(score.references).map(([a, e]) => [a, summaries(e)]),
    ),
    repeats: cfg.recipes.flatMap((x, i) => (x.role === 'repeat' ? [i] : [])),
  };
}

/**
 * The other methods over the primary recipes, with the paired intervals and words of the registration. An arm's error of
 * a recipe is its mean over capture sets, as ours is (ours then over the fit seeds; 3A.3 registers one); ours calibrated is the shipped
 * method, ours uncalibrated the estimate.
 */
export function analyseRivals(
  cfg: Pick<EvalConfig, 'recipes' | 'shipped' | 'publishedHex'>,
  score: Pick<EvalScore, 'errors' | 'references' | 'rivals'>,
) {
  const primary = cfg.recipes.flatMap((x, i) =>
    x.role === 'primary' ? [i] : [],
  );
  const at = (e: readonly number[]) => primary.map((i) => e[i]);
  const bySet = (m: number[][]) => at(m.map(mean));
  const need = <T>(x: Record<string, T>, k: string): T => {
    if (!x[k]) throw new Error(`${k}: not scored`);
    return x[k];
  };
  return compareRivals({
    standIn: Object.values(cfg.publishedHex ?? {}).some((p) => p.standIn),
    estimate: at(score.references.estimate),
    calibrated: at(score.errors[cfg.shipped].map((r) => mean(r.map(mean)))),
    blind: Object.fromEntries(
      RIVALS_BLIND.map((a) => [a, at(need(score.rivals.uncalibrated, a))]),
    ),
    withCard: Object.fromEntries(
      RIVALS_CALIBRATED.map((a) => [
        a,
        bySet(need(score.rivals.calibrated, a)),
      ]),
    ),
  });
}

/** The card of a photo from its name (`A_1.dng`) or from `sheet.csv` (lines `file,card`). */
function cardOf(name: string, sheet: Map<string, string>): string {
  const card = sheet.get(name) ?? /^([A-Z])[_-]/i.exec(name)?.[1];
  if (!card) throw new Error(`photo ${name}: cannot be attributed to a card`);
  return card.toUpperCase();
}

export function runEvalScore(o: {
  freezeDir: string;
  photoDir: string;
  /** where the freeze and the scorer must be committed and unmodified; null only for a rehearsal */
  repoRoot: string | null;
  decode?: Decoder;
  extensions?: readonly string[];
  allowRehearsal?: boolean;
}) {
  const outDir = join(dirname(resolve(o.freezeDir)), 'score');
  const resultFile = join(outDir, 'eval_score.json');
  if (existsSync(resultFile))
    throw new Error(`${resultFile} exists: the scoring is done once`);
  const freeze = readFreeze(
    (f) => readFileSync(join(o.freezeDir, f), 'utf8'),
    o,
  );
  if (o.repoRoot) {
    if (!freeze.manifest.readerPins)
      throw new Error('the freeze pins no reader');
    verifyEvalPins(freeze.manifest.readerPins, o.repoRoot);
    const git = (...a: string[]) =>
      execFileSync('git', a, { cwd: o.repoRoot!, encoding: 'utf8' }).trim();
    const files = [...EVAL_SCORER_FILES, resolve(o.freezeDir)];
    for (const f of files)
      if (!git('ls-files', '--', f))
        throw new Error(`${f} is not committed (the void rule)`);
    const dirty = git('status', '--porcelain', '--', ...files);
    if (dirty) throw new Error(`modified since the commit:\n${dirty}`);
  } else if (!o.allowRehearsal)
    throw new Error('a real scoring needs repoRoot');
  const sheetPath = join(o.photoDir, 'sheet.csv');
  const sheet = new Map(
    existsSync(sheetPath)
      ? readFileSync(sheetPath, 'utf8')
          .split(/\r?\n/)
          .map((l) => l.split(',').map((x) => x.trim()))
          .filter((x) => x.length === 2 && x[0].toLowerCase() !== 'file')
          .map((x) => [x[0], x[1]] as const)
      : [],
  );
  const exts = o.extensions ?? ['.dng'];
  const names = readdirSync(o.photoDir)
    .filter((f) => exts.includes(f.slice(f.lastIndexOf('.')).toLowerCase()))
    .sort();
  for (const f of sheet.keys())
    if (!names.includes(f))
      throw new Error(`sheet.csv lists ${f}, which is not in the folder`);
  const score = scoreEval({
    freeze,
    decode: o.decode,
    photos: names.map((name) => ({
      card: cardOf(name, sheet),
      name,
      bytes: new Uint8Array(readFileSync(join(o.photoDir, name))),
    })),
  });
  const { manifest } = freeze;
  const analysis = {
    ...analyseEval(manifest.config, score, manifest.R),
    otherMethods: analyseRivals(manifest.config, score),
  };
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    resultFile,
    canonicalJson({
      ...score,
      analysis,
      freezeManifestSha256: freeze.manifestSha256,
      rehearsal: manifest.rehearsal,
    }),
    { flag: 'wx' },
  );
  return { resultFile, score, analysis };
}
