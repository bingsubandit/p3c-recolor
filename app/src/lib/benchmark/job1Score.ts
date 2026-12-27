// The job-1 scorer (stage 2 step S10, after the photos): turns the photos of the printed evaluation plate and the
// frozen predictions into `errors[arm][recipe][set][seed]` (mean dE00 per recipe, per capture set, per calibration seed,
// per arm), the input of `scripts/job1_analysis.ts analyse`.
//
// Pre-registration: project/research/s9-amend-lmmap-arm-2026-12-17.md section 3.1 and Amendment 2 (A2.2), and
// s9-amend-2b-benefit-2026-12-17.md. The error of a calibration c on recipe r is "the dE00 between calibration c's frozen
// prediction for r and the job-1 measurement, by the frozen scoring (1A M0-M5, D1-D6, targets-v2)" (section 3.1). That is
// exactly the production scorecard, reused unchanged and not re-implemented here:
//   - the photos are read by the card pipeline the app uses (`intakePhoto`: decode, `detectInPhoto`, `measureCard` with its
//     guards G1-G6, per-nub K/W normalisation), one piece per card (A, B) built from the plan embedded in the printed 3MF;
//   - the photos of a card are combined into targets-v2 (`buildTargetsV2`: the frozen centre rule, between-photo term);
//   - each frozen prediction (the cell and the prediction's own K and W strips, `refK`, `refW`) is mapped into the
//     reference-relative space and compared on the D1 primary convention (bW* 0.85, bK* 0.02) by `scoreArm`; the D1
//     published-reference convention is carried along as a sensitivity.
// Primary recipes: the 24 seeded unseen ones (indices 0-23). The 28 (24 + the 4 repeats) are the sensitivity and B's set.
// The 4 optimizer-slot recipes (indices 28-31) are scored separately, descriptively (target-to-print error; section 5.2).
//
// Amendment 5 (before any job-1 photo): the photos are read by card-rel-v2, whose files are pinned (job1ReaderPins.ts);
// the freeze is the one made from targets-v3. Also written, deciding nothing: the white-only check on the same photos
// (job1WhiteCheck.ts), and the first freeze scored with the photos read by card-rel-v1 (the sensitivity).
//
// Amendment 7 (before any job-1 photo): the photos are read by card-rel-v3 (a patch's black interpolated between the
// enclosing black strips) and the freeze is the one made from targets-v4. Also deciding nothing: the report on the black reference (job1BlackCheck.ts), and freeze-2
// scored with the photos read by card-rel-v2 (the second sensitivity).
//
// Amendment 8 (before any job-1 photo): under every reader, a patch whose own black strip is too bright as a whole is
// not read, as in the app, and the status check prints each black strip as a percentage of the photo's white
// (job1Reader.ts).
//
// Amendment 6 (bookkeeping, before any job-1 photo): `checkJob1Photos` reports status only (accepted or refused with the
// reason, the cells no photo reads, "ready" or "take again": no colour, error or method result; it writes nothing) and
// the run refuses unless it says ready. Only the registered names enter the pool, the same content is never taken twice,
// and every file the score depends on is pinned by hash (job1ScorePins.ts).
//
// What it refuses (it writes nothing then): a freeze whose manifest or any file hash does not verify; a rehearsal
// manifest (unless `allowRehearsal`); a plate record that does not belong to the freeze's recipes-v2 or whose stop rule
// failed; a photo it cannot attribute to card A or B; any cell of the 32 that no accepted photo reads ("a failed capture
// means reshoot": nothing is substituted, nothing is dropped). The scoring is done once: the result file is written with
// flag 'wx' and a run refuses when it exists; `runJob1Score` also requires the scorer, the freeze and the plate files to
// be committed and unmodified. Node only. It writes errors and decisions, no colour value.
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
import { BUILTIN_SET } from '../filaments';
import { type RGB } from '../color';
import { ARMS, type Arm } from './job1Analysis';
import { JOB1_FIT_SEEDS, JOB1_SEARCHES } from './calibratedArm';
import { recipeIndexOf } from './evalPlate';
import {
  decodeDngPhoto,
  intakePhoto,
  MEASURE_VERSION,
  type Decoded,
  type Decoder,
  type IntakeOptions,
  type IntakePiece,
  type PhotoReading,
} from './intake';
import { sideOfReading, sidePlan } from './job1Side';
import { memoryCache, sha256Hex } from './registrationCache';
import type { Region } from './registry';
import {
  PREDICTIONS_SCHEMA,
  scoreArm,
  type PieceInput,
  type PredictionSet,
  type Purpose,
} from './score';
import { strataContextFor } from './arms';
import { buildTargetsV2, type BuiltTargetsV2 } from './targetsV2';
import { canonicalJson } from './targets';
import {
  measureCard as measureCardV1,
  MEASURE_VERSION_V1,
} from './cardMeasureV1';
import {
  measureCard as measureCardV2,
  MEASURE_VERSION_V2,
} from './cardMeasureV2';
import {
  blackStripCheck,
  repeatCheck,
  type RepeatCheck,
  type StripCheck,
} from './job1BlackCheck';
import { blackStripPercent, job1Measure } from './job1Reader';
import { measureCard, type Corners } from '../calibration/cardMeasure';
import { whiteLineCheck, type WhiteCheck } from './job1WhiteCheck';
import { verifyReaderPins } from './job1ReaderPins';
import { SCORE_PINS_FILE, verifyScorePins } from './job1ScorePins';
import { TARGETS_V4_SHA256 } from './job1CaptureSets';

export const JOB1_SCORE_SCHEMA = 'job1-score-v1';
/** The scorer's own source files: a run requires them committed and unmodified (the void rule). */
export const SCORER_FILES = [
  'app/src/lib/benchmark/job1Score.ts',
  'app/src/lib/benchmark/job1Side.ts',
  'app/src/lib/calibration/cardSide.ts',
  'app/sims/job1_score.sim.ts',
  'app/src/lib/benchmark/job1WhiteCheck.ts',
  'app/src/lib/benchmark/job1ReaderPins.ts',
  'app/src/lib/benchmark/cardMeasureV1.ts',
  'app/src/lib/benchmark/cardMeasureV2.ts',
  'app/src/lib/benchmark/job1BlackCheck.ts',
  'app/src/lib/benchmark/job1Reader.ts',
  'app/src/lib/calibration/ownBlack.ts',
  'app/sims/job1_check.sim.ts',
  'app/src/lib/benchmark/job1ScorePins.ts',
  SCORE_PINS_FILE,
];
/** Amendment 4: photos per card. */
export const PHOTOS_PER_CARD = 3; // at least (Amendment 9)
const N_FIXED = 28;
const N_SEEDED = 24;

// ---- the frozen inputs, verified --------------------------------------------------------------------------------------

interface FreezeManifest {
  schema: string;
  rehearsal?: boolean;
  targetsSha256?: string;
  recipesV2: { file: string; sha256: string };
  captureSets: { id: string }[];
  calibrations: {
    arm: string;
    set: string;
    seed: number;
    status: string;
    file: string;
    sha256: string;
  }[];
  references: { arm: string; file: string; sha256: string }[];
  R: Record<Arm, number>;
  darkRecipesPrimary24: number[];
  darkRecipesOf28Sensitivity: number[];
  darkSlotRecipes: number[];
}
interface RecipesV2 {
  unseen: { c: number[]; r: number[] }[];
  repeats: { c: number[]; r: number[] }[];
  slots: { c: number[] | null; r: number[] | null; target: string }[];
}
interface FrozenPrediction {
  keys: string[];
  lin: RGB[];
  refK: RGB;
  refW: RGB;
  arm: string;
  recipesV2Sha256: string;
}
export interface VerifiedFreeze {
  manifest: FreezeManifest;
  manifestSha256: string;
  recipesV2: RecipesV2;
  recipesV2Sha256: string;
  /** every frozen prediction file, parsed, by file name */
  predictions: Map<string, FrozenPrediction>;
}

/** Reads and verifies every hash of a freeze folder. Throws on the first mismatch; nothing is repaired. */
export function verifyFreeze(
  read: (file: string) => string,
  opts: { allowRehearsal?: boolean } = {},
): VerifiedFreeze {
  const manifestText = read('manifest.json');
  const manifestSha256 = sha256Hex(manifestText);
  const line = read('manifest.sha256').trim();
  if (line !== `${manifestSha256}  manifest.json`)
    throw new Error(
      `manifest.json hashes to ${manifestSha256}, manifest.sha256 says "${line}": not scoring`,
    );
  const manifest = JSON.parse(manifestText) as FreezeManifest;
  if (manifest.schema !== 'job1-freeze-manifest-v2')
    throw new Error(`freeze manifest schema ${manifest.schema} is not v2`);
  if (manifest.rehearsal && !opts.allowRehearsal)
    throw new Error(
      'the freeze is a REHEARSAL (smoke calibrations); the real scorer refuses it',
    );
  const recipesText = read(manifest.recipesV2.file);
  if (sha256Hex(recipesText) !== manifest.recipesV2.sha256)
    throw new Error('recipes-v2.json differs from the manifest hash');
  const predictions = new Map<string, FrozenPrediction>();
  for (const f of [...manifest.calibrations, ...manifest.references]) {
    const text = read(f.file);
    if (sha256Hex(text) !== f.sha256)
      throw new Error(`${f.file}: hash differs from the manifest`);
    const p = JSON.parse(text) as FrozenPrediction;
    if (p.recipesV2Sha256 !== manifest.recipesV2.sha256)
      throw new Error(`${f.file}: made for another recipes-v2.json`);
    if (!p.refK || !p.refW)
      throw new Error(
        `${f.file}: no refK / refW (the frozen scoring needs the prediction's own K and W strips)`,
      );
    predictions.set(f.file, p);
  }
  const n = manifest.calibrations.length;
  if (
    n !==
    JOB1_SEARCHES.length * manifest.captureSets.length * JOB1_FIT_SEEDS.length
  )
    throw new Error(`${n} calibrations in the manifest, expected a full grid`);
  return {
    manifest,
    manifestSha256,
    recipesV2: JSON.parse(recipesText) as RecipesV2,
    recipesV2Sha256: manifest.recipesV2.sha256,
    predictions,
  };
}

// ---- the plate record (eval2b_final_plate.sim.ts) ---------------------------------------------------------------------

export interface PlateRecord {
  schema: string;
  recipesV2Sha256: string;
  threeMfSha256: string;
  cards: { name: 'A' | 'B'; planFile: string; planSha256: string }[];
  stopRule: { passed: boolean | null; reason: string };
  check3mf: string;
}
export const PLATE_RECORD_SCHEMA = 'job1-final-plate-v1';

export interface ScoreInput {
  freeze: VerifiedFreeze;
  plate: PlateRecord;
  /** plan texts by card name (hash-checked against the plate record) */
  planTexts: Record<'A' | 'B', string>;
  photos: {
    card: 'A' | 'B';
    name: string;
    bytes: Uint8Array;
  }[];
  decode?: Decoder;
  allowRehearsal?: boolean;
  /** another reader than the app's (the sensitivity: card-rel-v1) */
  reader?: Pick<IntakeOptions, 'measure' | 'measureVersion'>;
  /** refuse, before any scoring, a photo set the status check does not call ready (the registered run) */
  requireReady?: boolean;
  /** the secondary report only (Amendment 9): cells no photo reads are left out (their errors are NaN); never set by the once-only run */
  partial?: boolean;
}

/** The card of a photo from its registered file name, `A_<n>.<ext>` or `B_<n>.<ext>` (either case). */
export function cardOfName(name: string): 'A' | 'B' {
  const m = /^([AB])_\d+\.[a-z]+$/i.exec(name);
  if (!m)
    throw new Error(
      `photo ${name}: not named A_<n>.dng or B_<n>.dng, so it cannot be attributed to a card`,
    );
  return m[1].toUpperCase() as 'A' | 'B';
}

/** A grey-card photo, `grey_A.<ext>` or `grey_B.<ext>`: it stays in the folder and never enters the pool. */
const isGreyName = (name: string) => /^grey_[AB]\.[a-z]+$/i.test(name);

export const CARD_SHEET_FILE = 'sheet.csv';

/**
 * The card of each photo from a sheet (the S7 intake's format, protocol.md "Or a sheet", with the card in place of
 * session and condition): one line per photo, `file,card` (card A or B), an optional header line `file,card`, blank and
 * `#` lines skipped. The phone's own file names stay as they are.
 */
export function parseCardSheet(csv: string): Map<string, 'A' | 'B'> {
  const out = new Map<string, 'A' | 'B'>();
  csv.split(/\r?\n/).forEach((line, i) => {
    const t = line.trim();
    if (!t || t.startsWith('#')) return;
    const [file, c] = t.split(',').map((x) => x.trim());
    if (i === 0 && /^file$/i.test(file)) return;
    const card = c?.toUpperCase();
    if (!file || (card !== 'A' && card !== 'B'))
      throw new Error(`sheet line ${i + 1}: expected file,card (A or B)`);
    if (out.has(file))
      throw new Error(`sheet line ${i + 1}: ${file} is listed twice`);
    out.set(file, card);
  });
  return out;
}

/**
 * The photos of a folder that enter the pool. Every entry must be a registered name (`A_<n>`, `B_<n>`, or listed in
 * `sheet.csv`), a grey-card photo (`grey_A`, `grey_B`) or the sheet itself; no two files may hold the same bytes.
 * Throws, naming every offending entry: nothing is skipped silently.
 */
export function loadJob1Photos(
  photoDir: string,
  extensions: readonly string[] = ['.dng'],
): ScoreInput['photos'] {
  const sheetPath = join(photoDir, CARD_SHEET_FILE);
  const sheet = existsSync(sheetPath)
    ? parseCardSheet(readFileSync(sheetPath, 'utf8'))
    : null;
  const entries = readdirSync(photoDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  );
  const problems: string[] = [];
  const photos: ScoreInput['photos'] = [];
  const byHash = new Map<string, string>();
  for (const e of entries) {
    const name = e.name;
    if (name === CARD_SHEET_FILE && e.isFile()) continue;
    const ext = name.slice(name.lastIndexOf('.')).toLowerCase();
    const grey = isGreyName(name);
    const named = /^([AB])_\d+\./i.exec(name)?.[1].toUpperCase();
    const listed = sheet?.get(name);
    if (
      !e.isFile() ||
      !extensions.includes(ext) ||
      (grey ? listed : sheet ? !listed : !/^[AB]_\d+\.[a-z]+$/i.test(name))
    ) {
      problems.push(
        `unknown file ${name}: not A_<n>.dng, B_<n>.dng, grey_A.dng or grey_B.dng${sheet ? `, or not listed in ${CARD_SHEET_FILE}` : ''}`,
      );
      continue;
    }
    if (listed && named && listed !== named)
      problems.push(
        `${name} is listed as card ${listed} in ${CARD_SHEET_FILE} but named for card ${named}`,
      );
    const bytes = new Uint8Array(readFileSync(join(photoDir, name)));
    const hash = sha256Hex(bytes);
    const same = byHash.get(hash);
    if (same) problems.push(`${name} is the same photo as ${same}`);
    byHash.set(hash, name);
    if (!grey) photos.push({ card: listed ?? cardOfName(name), name, bytes });
  }
  for (const f of sheet?.keys() ?? [])
    if (!entries.some((e) => e.name === f))
      problems.push(
        `${CARD_SHEET_FILE} lists a file that is not in the folder: ${f}`,
      );
  if (problems.length)
    throw new Error(`photo folder ${photoDir}:\n${problems.join('\n')}`);
  if (!photos.length) throw new Error(`no photo of a card in ${photoDir}`);
  return photos;
}

const cellId = (i: number) => `cell${i + 1}`;

function pieceOf(
  name: 'A' | 'B',
  plan: CardPlan,
  planSha256: string,
): IntakePiece {
  const regions: Region[] = plan.nubs.slice(0, plan.cells).map((n) => ({
    regionId: cellId(n.index),
    kind: 'cell',
    surface: 'wall',
    angleDeg: 90,
    recipeIntended: {
      comps: [...n.recipe.slots],
      ratios: [...n.recipe.ratios],
    },
    recipeSliced: null,
    slicedSource: null,
    assignedRefs: null,
    // a fresh print scored once: a confirmation set (the role only labels; every cell counts in the score)
    eligibility: { estimate: 'confirmation', calibrated: 'confirmation' },
  }));
  return {
    pieceId: `eval2b-job1-${name}`,
    design: { file: `plan_${name}.json`, sha256: planSha256 },
    regions,
  };
}

export interface JobScore {
  schema: string;
  /** errors[arm][recipe 0..27][set][seed]: the calibrated arms' mean-ready dE00, D1 primary convention */
  errors: Record<Arm, number[][][]>;
  errorsSensitivity: Record<Arm, number[][][]>;
  estimate: number[];
  estimateSensitivity: number[];
  /**
   * the optimizer-slot recipes (28..31), descriptive, one entry per target in `slotTargets` order (the recipes-v2 slot
   * order): per arm [slot][set][seed], and the estimate per slot. A blank slot (the list ran out; printed in the base
   * filament, not measured) is null: it is in no error, no E and no dark slot recipe.
   */
  slotErrors: Record<Arm, (number[][] | null)[]>;
  estimateSlots: (number | null)[];
  slotTargets: { target: string; blank: boolean; label: string }[];
  /** the scorecard comparators, estimate-nofloor and estimate-tdreg on the 28 (reported only) */
  referenceErrors: Record<string, number[]>;
  sets: string[];
  seeds: readonly number[];
  seeded24: number[];
  dark: number[];
  darkOf28Sensitivity: number[];
  darkSlotRecipes: number[];
  R: Record<Arm, number>;
  cards: Record<
    string,
    {
      planId: string;
      targetsSha256: string;
      maskSha256: string;
      photos: {
        name: string;
        sha256: string;
        status: string;
        reasons: string[];
      }[];
      disagree: string[];
      rejected: { photo: string; regionId: string | null; reason: string }[];
    }
  >;
  /** the recipe index of every cell, per card, 1-based cell number */
  cellRecipe: Record<string, number[]>;
  /** the white-only check of each photo the detector found a card in (descriptive) */
  whiteCheck: (WhiteCheck & { card: string; photo: string })[];
  /** the report on the black reference (descriptive); null under a sensitivity reader */
  blackCheck: {
    strips: (StripCheck & { card: string; photo: string })[];
    repeats: { cardRelV3: RepeatCheck; cardRelV2: RepeatCheck };
  } | null;
}

/** The photos read, the side check applied and targets-v2 built per card: everything before the first prediction is scored. */
function readCards(input: ScoreInput) {
  const { freeze, plate } = input;
  if (plate.schema !== PLATE_RECORD_SCHEMA)
    throw new Error(`plate record schema ${plate.schema}`);
  if (plate.recipesV2Sha256 !== freeze.recipesV2Sha256)
    throw new Error(
      'the plate was built from another recipes-v2.json than the freeze: not scoring',
    );
  if (plate.stopRule.passed !== true)
    throw new Error(
      `the plate's stop rule did not pass (${plate.stopRule.reason}): it was not to be printed`,
    );
  if (plate.check3mf !== 'OK') throw new Error('check_3mf did not print OK');
  const names = ['A', 'B'] as const;
  const plans = {} as Record<'A' | 'B', CardPlan>;
  const pieces = {} as Record<'A' | 'B', IntakePiece>;
  const cellRecipe = {} as Record<'A' | 'B', number[]>;
  for (const n of names) {
    const rec = plate.cards.find((c) => c.name === n);
    if (!rec) throw new Error(`plate record has no card ${n}`);
    const text = input.planTexts[n];
    if (sha256Hex(text) !== rec.planSha256)
      throw new Error(`plan of card ${n} differs from the plate record`);
    plans[n] = rebuildCardPlan(text);
    pieces[n] = pieceOf(n, plans[n], rec.planSha256);
    const k = plans[n].nubs.find((x) => x.kind === 'black');
    const w = plans[n].nubs.find((x) => x.kind === 'white');
    if (k?.recipe.slots.join() !== '4' || w?.recipe.slots.join() !== '5')
      throw new Error(
        `card ${n}: its K and W strips are not slot 4 and slot 5 (the freeze predicts those)`,
      );
    cellRecipe[n] = plans[n].nubs
      .slice(0, plans[n].cells)
      .map((c) =>
        recipeIndexOf(freeze.recipesV2, {
          slots: c.recipe.slots,
          ratios: c.recipe.ratios,
        }),
      );
  }
  const nRecipes =
    N_FIXED + freeze.recipesV2.slots.filter((s) => s.c && s.r).length;
  const covered = [...cellRecipe.A, ...cellRecipe.B].sort((a, b) => a - b);
  if (covered.length !== nRecipes || covered.some((v, i) => v !== i))
    throw new Error(
      `the 32 cells do not hold each of the ${nRecipes} recipes of recipes-v2 once`,
    );

  // 1. photos -> readings -> targets-v2 per card
  const decode = input.decode ?? decodeDngPhoto;
  const cache = memoryCache();
  const readings: Record<'A' | 'B', PhotoReading[]> = { A: [], B: [] };
  const reader = {
    measure: job1Measure(input.reader?.measure ?? measureCard),
    measureVersion: input.reader?.measureVersion ?? MEASURE_VERSION,
  };
  for (const p of input.photos) {
    readings[p.card].push(
      intakePhoto(
        pieces[p.card],
        { name: p.name, storedSha256: sha256Hex(p.bytes) },
        p.bytes,
        { plan: plans[p.card], cache, decode, ...reader },
      ),
    );
  }
  // the card's other face (preregistration Amendment 4): judged from the estimate only; never flipped, never overruled
  const estimateRef = freeze.manifest.references.find(
    (r) => r.arm === 'estimate',
  );
  if (!estimateRef) throw new Error('the freeze has no estimate arm');
  const estimatePrediction = freeze.predictions.get(estimateRef.file)!;
  const sides = {} as Record<'A' | 'B', PhotoReading[]>;
  for (const n of names) {
    const expected = sidePlan(plans[n], cellRecipe[n], estimatePrediction);
    sides[n] = readings[n].map((r) => {
      if (r.status !== 'accepted') return r;
      const { side } = sideOfReading(r, expected);
      if (side === 'front') return r;
      return {
        ...r,
        status: 'refused',
        reasons: [
          side === 'back'
            ? 'the back of the card (side check): retake, never flipped'
            : 'the side check cannot tell: retake',
        ],
        cells: [],
        unreadable: [],
      };
    });
  }

  const built = {} as Record<'A' | 'B', BuiltTargetsV2 | null>;
  /** per card, the cells that no accepted photo reads */
  const unread = {} as Record<'A' | 'B', string[]>;
  for (const n of names) {
    built[n] = sides[n].length ? buildTargetsV2(pieces[n], sides[n]) : null;
    unread[n] = built[n]
      ? built[n].targets.regions
          .filter((r) => !r.combined)
          .map((r) => r.regionId)
      : pieces[n].regions!.map((r) => r.regionId);
  }
  return { plans, pieces, cellRecipe, readings, sides, built, unread, decode };
}

/** What may be said about a photo set before it is scored: no colour, error or method result. */
export interface PhotoStatus {
  cards: Record<
    'A' | 'B',
    {
      photos: {
        name: string;
        accepted: boolean;
        reasons: string[];
        /** each black strip as % of the photo's white, left to right (checkJob1Photos; a photo with a card found) */
        blackStrips?: number[];
      }[];
      accepted: number;
      unread: string[];
    }
  >;
  /** at least PHOTOS_PER_CARD accepted photos per card and every cell read by at least one */
  ready: boolean;
}

function statusOf(read: ReturnType<typeof readCards>): PhotoStatus {
  const card = (n: 'A' | 'B') => ({
    photos: read.sides[n].map((r) => ({
      name: r.photo,
      accepted: r.status === 'accepted',
      reasons: r.status === 'accepted' ? [] : r.reasons,
    })),
    accepted: read.sides[n].filter((r) => r.status === 'accepted').length,
    unread: read.unread[n],
  });
  const cards = { A: card('A'), B: card('B') };
  return {
    cards,
    ready: Object.values(cards).every(
      (c) => c.accepted >= PHOTOS_PER_CARD && !c.unread.length,
    ),
  };
}

/** The status as text, ending in "ready" or "take again". */
export function statusText(s: PhotoStatus): string {
  const lines: string[] = [];
  for (const n of ['A', 'B'] as const) {
    const c = s.cards[n];
    lines.push(
      `card ${n}: ${c.accepted} accepted, at least ${PHOTOS_PER_CARD} are needed`,
    );
    for (const p of c.photos) {
      lines.push(
        `  ${p.name}: ${p.accepted ? 'accepted' : `refused (${p.reasons.join('; ')})`}`,
      );
      if (p.blackStrips)
        lines.push(
          `    black strips, % of white: ${p.blackStrips.map((v) => v.toFixed(1)).join(', ')}`,
        );
    }
    if (c.unread.length)
      lines.push(
        `  no photo reads ${c.unread.join(', ')}: take 3 new photos of card ${n} and move the old ones out of the folder`,
      );
    else if (c.accepted < PHOTOS_PER_CARD)
      lines.push(
        `  take ${PHOTOS_PER_CARD - c.accepted} more, with the next numbers`,
      );
  }
  lines.push(s.ready ? 'ready' : 'take again');
  return lines.join('\n');
}

/** Reads the photos, builds targets-v2 per card and scores every frozen prediction. Pure apart from the decode. */
export function scoreJob1(input: ScoreInput): JobScore {
  const { freeze } = input;
  const names = ['A', 'B'] as const;
  const read = readCards(input);
  const { plans, pieces, cellRecipe, readings, sides, decode } = read;
  if (input.requireReady) {
    const status = statusOf(read);
    if (!status.ready) throw new Error(`not scored:\n${statusText(status)}`);
  }
  const built = {} as Record<'A' | 'B', BuiltTargetsV2>;
  for (const n of names) {
    const b =
      read.built[n] ?? (input.partial ? buildTargetsV2(pieces[n], []) : null);
    if (!b) throw new Error(`card ${n}: no photo; nothing is scored`);
    if (read.unread[n].length && !input.partial)
      throw new Error(
        `card ${n}: ${read.unread[n].length} cell(s) unreadable in every accepted photo (${read.unread[n].join(', ')}): reshoot, nothing is substituted`,
      );
    built[n] = b;
  }
  const nRecipes =
    N_FIXED + freeze.recipesV2.slots.filter((s) => s.c && s.r).length;

  // 2. every frozen prediction against the targets, by the production scorer
  const strata = strataContextFor(BUILTIN_SET, 0.2);
  const pieceInputs = (pred: FrozenPrediction, arm: string): PieceInput[] =>
    names.map((n) => {
      const header = {
        arm,
        label: arm,
        family: 'calibrated' as const,
        pieceId: pieces[n].pieceId,
        route: 'frozen job-1 prediction (job1Freeze)',
        photons: null,
        workers: null,
        seed: null,
        tableVersion: null,
        executedOn: 'frozen file',
        notes: [],
      };
      const set: PredictionSet = {
        schema: PREDICTIONS_SCHEMA,
        header,
        regions: plans[n].nubs.slice(0, plans[n].cells).map((c) => ({
          regionId: cellId(c.index),
          cell: pred.lin[cellRecipe[n][c.index]],
          refK: pred.refK,
          refW: pred.refW,
        })),
      };
      return {
        piece: {
          pieceId: pieces[n].pieceId,
          regions: pieces[n].regions ?? null,
        },
        targets: built[n].targets as unknown as PieceInput['targets'],
        mask: built[n].mask,
        predictions: set,
        strata,
      };
    });
  /** the error of each recipe (index into recipes-v2), primary and sensitivity convention */
  const errorsOf = (pred: FrozenPrediction, arm: string, purpose: Purpose) => {
    const s = scoreArm(pieceInputs(pred, arm), purpose);
    const out = {
      primary: new Array<number>(nRecipes).fill(NaN),
      sensitivity: new Array<number>(nRecipes).fill(NaN),
    };
    for (const [key, conv] of [
      ['primary', s.conventions.primary],
      ['sensitivity', s.conventions.sensitivity],
    ] as const)
      for (const row of conv.rows) {
        const n = row.pieceId.endsWith('-A') ? 'A' : 'B';
        const idx =
          cellRecipe[n][Number(/^cell(\d+)$/.exec(row.regionId)![1]) - 1];
        out[key][idx] = row.dE00;
      }
    for (const key of ['primary', 'sensitivity'] as const)
      if (!input.partial && out[key].some((v) => !Number.isFinite(v)))
        throw new Error(
          `${arm}: a recipe has no error on the ${key} convention (degenerate references or an excluded cell)`,
        );
    return out;
  };

  const sets = freeze.manifest.captureSets.map((s) => s.id);
  const empty = () =>
    ({ coord: [], lmeb: [], lmmap: [] }) as unknown as Record<
      Arm,
      number[][][]
    >;
  const errors = empty();
  const errorsSensitivity = empty();
  const slotErrors = {
    coord: [],
    lmeb: [],
    lmmap: [],
  } as unknown as JobScore['slotErrors'];
  // recipe index of each recipes-v2 slot (null for a blank); filled slots follow the 28 in slot order
  let nextIdx = N_FIXED;
  const slotIdx = freeze.recipesV2.slots.map((s) =>
    s.c && s.r ? nextIdx++ : null,
  );
  const slotTargets = freeze.recipesV2.slots.map((s) => ({
    target: s.target,
    blank: !(s.c && s.r),
    label: s.c && s.r ? s.target : `${s.target}: blank, not measured`,
  }));
  for (const a of ARMS) {
    for (let r = 0; r < N_FIXED; r++) {
      errors[a][r] = sets.map(() => []);
      errorsSensitivity[a][r] = sets.map(() => []);
    }
    slotErrors[a] = slotIdx.map((i) =>
      i === null ? null : sets.map(() => []),
    ) as (number[][] | null)[];
  }
  for (const c of freeze.manifest.calibrations) {
    const a = c.arm.replace(/^cal-/, '') as Arm;
    const si = sets.indexOf(c.set);
    const zi = JOB1_FIT_SEEDS.indexOf(c.seed);
    if (si < 0 || zi < 0)
      throw new Error(`calibration ${c.file}: unknown set or seed`);
    const e = errorsOf(freeze.predictions.get(c.file)!, c.arm, 'calibrated');
    for (let r = 0; r < N_FIXED; r++) {
      errors[a][r][si][zi] = e.primary[r];
      errorsSensitivity[a][r][si][zi] = e.sensitivity[r];
    }
    slotIdx.forEach((idx, j) => {
      if (idx !== null)
        (slotErrors[a][j] as number[][])[si][zi] = e.primary[idx];
    });
  }
  const referenceErrors: Record<string, number[]> = {};
  let estimate: number[] = [];
  let estimateSensitivity: number[] = [];
  let estimateSlots: (number | null)[] = [];
  for (const ref of freeze.manifest.references) {
    const e = errorsOf(freeze.predictions.get(ref.file)!, ref.arm, 'estimate');
    referenceErrors[ref.arm] = e.primary.slice(0, N_FIXED);
    if (ref.arm === 'estimate') {
      estimate = e.primary.slice(0, N_FIXED);
      estimateSensitivity = e.sensitivity.slice(0, N_FIXED);
      estimateSlots = slotIdx.map((idx) =>
        idx === null ? null : e.primary[idx],
      );
    }
  }
  if (!estimate.length) throw new Error('the freeze has no estimate arm');

  const cards: JobScore['cards'] = {};
  for (const n of names)
    cards[n] = {
      planId: plans[n].planId,
      targetsSha256: built[n].targetsSha256,
      maskSha256: built[n].maskSha256,
      photos: sides[n].map((r) => ({
        name: r.photo,
        sha256: r.storedSha256,
        status: r.status,
        reasons: r.reasons,
      })),
      disagree: built[n].targets.regions
        .filter((r) => r.status === 'disagree')
        .map((r) => r.regionId),
      rejected: built[n].targets.rejected,
    };
  return {
    schema: JOB1_SCORE_SCHEMA,
    errors,
    errorsSensitivity,
    estimate,
    estimateSensitivity,
    slotErrors,
    estimateSlots,
    slotTargets,
    referenceErrors,
    sets,
    seeds: JOB1_FIT_SEEDS,
    seeded24: Array.from({ length: N_SEEDED }, (_, i) => i),
    dark: freeze.manifest.darkRecipesPrimary24,
    darkOf28Sensitivity: freeze.manifest.darkRecipesOf28Sensitivity,
    darkSlotRecipes: freeze.manifest.darkSlotRecipes,
    R: freeze.manifest.R,
    cards,
    cellRecipe,
    whiteCheck:
      input.reader || input.partial
        ? []
        : input.photos.flatMap((p) => {
            const r = readings[p.card].find(
              (x) => x.storedSha256 === sha256Hex(p.bytes),
            )!;
            const { corners, cov } = r.registration;
            if (!corners) return [];
            try {
              const shot = {
                image: decode(p.bytes).image,
                corners: corners as Corners,
                cornerCov: cov ?? undefined,
              };
              return [
                {
                  card: p.card,
                  photo: p.name,
                  ...whiteLineCheck(shot, plans[p.card]),
                },
              ];
            } catch {
              // a photo the measurement refuses has no check
              return [];
            }
          }),
    blackCheck: input.reader || input.partial ? null : blackReport(input, read),
  };
}

/** Amendment 7's descriptive report on the accepted photos. */
function blackReport(
  input: ScoreInput,
  read: ReturnType<typeof readCards>,
): JobScore['blackCheck'] {
  const strips: NonNullable<JobScore['blackCheck']>['strips'] = [];
  const now: PhotoReading[][] = [],
    before: PhotoReading[][] = [];
  const cache = memoryCache();
  for (const card of ['A', 'B'] as const) {
    const accepted = read.sides[card].filter((r) => r.status === 'accepted');
    now.push(accepted);
    before.push(
      accepted.map((r) => {
        const p = input.photos.find(
          (x) => sha256Hex(x.bytes) === r.storedSha256,
        )!;
        const { corners, cov } = r.registration;
        const shot = {
          image: read.decode(p.bytes).image,
          corners: corners as Corners,
          cornerCov: cov ?? undefined,
        };
        strips.push({
          card,
          photo: p.name,
          ...blackStripCheck(shot, read.plans[card]),
        });
        return intakePhoto(
          read.pieces[card],
          { name: p.name, storedSha256: r.storedSha256 },
          p.bytes,
          {
            plan: read.plans[card],
            cache,
            decode: read.decode,
            measure: job1Measure(measureCardV2),
            measureVersion: MEASURE_VERSION_V2,
          },
        );
      }),
    );
  }
  return {
    strips,
    repeats: {
      cardRelV3: repeatCheck(now),
      cardRelV2: repeatCheck(before),
    },
  };
}

/** The `analyse` input of scripts/job1_analysis.ts from a score: the primary (dark of the 24) and the 28-dark sensitivity. */
export function analyseInputs(s: JobScore) {
  const base = {
    errors: s.errors,
    estimate: s.estimate,
    seeded24: s.seeded24,
    frozen: { R: s.R },
  };
  return {
    primary: { ...base, dark: s.dark },
    dark28Sensitivity: { ...base, dark: s.darkOf28Sensitivity },
  };
}

// ---- the guarded, once-only run -----------------------------------------------------------------------------------------

export interface RunScoreOptions {
  /** the freeze folder (manifest.json, manifest.sha256, recipes-v2.json, freeze-*.json) */
  freezeDir: string;
  /** the plate folder: plate.json and plan_A.json, plan_B.json (eval2b_final_plate.sim.ts) */
  plateDir: string;
  /** the photo folder: A_*.dng and B_*.dng */
  photoDir: string;
  decode?: Decoder;
  extensions?: readonly string[];
  /** the repository root: the scorer, the freeze and the plate files must be committed and unmodified there. REQUIRED for a real run. */
  repoRoot: string | null;
  allowRehearsal?: boolean;
  /** the first freeze (card-rel-v1 inputs), scored with card-rel-v1 readings as the registered sensitivity */
  sensitivityFreezeDir?: string;
  /** freeze-2 (card-rel-v2 inputs), scored with card-rel-v2 readings (Amendment 7's sensitivity) */
  sensitivityV2FreezeDir?: string;
}

export interface RunScoreResult {
  resultFile: string;
  resultSha256: string;
  analyseInputFile: string;
  analyseInputDark28File: string;
}

/** The fixed result folder of a freeze: next to it, so a second run with another output path still finds it. */
export const resultDirOf = (freezeDir: string) =>
  join(dirname(resolve(freezeDir)), 'score');

function gitCommittedAndClean(root: string, files: string[]) {
  const git = (...a: string[]) =>
    execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
  for (const f of files) {
    if (!git('ls-files', '--', f))
      throw new Error(`${f} is not committed: commit it first (the void rule)`);
  }
  const dirty = git('status', '--porcelain', '--', ...files);
  if (dirty) throw new Error(`modified since the commit:\n${dirty}`);
}

/** Everything the status check and the scoring share: the verified freeze, pins, plate and photo folder. */
function prepare(o: RunScoreOptions) {
  const read =
    (dir: string) =>
    (f: string) =>
      readFileSync(join(dir, f), 'utf8');
  const freeze = verifyFreeze(read(o.freezeDir), {
    allowRehearsal: o.allowRehearsal,
  });
  if (o.repoRoot) {
    verifyReaderPins(o.repoRoot);
    const rel = (p: string) => {
      const r = resolve(p).replace(`${resolve(o.repoRoot!)}/`, '');
      if (r.startsWith('/') || r.startsWith('..'))
        throw new Error(`${p} is outside the repository: cannot be committed`);
      return r;
    };
    gitCommittedAndClean(o.repoRoot, [
      ...SCORER_FILES,
      rel(o.freezeDir),
      rel(o.plateDir),
      ...(o.sensitivityFreezeDir ? [rel(o.sensitivityFreezeDir)] : []),
      ...(o.sensitivityV2FreezeDir ? [rel(o.sensitivityV2FreezeDir)] : []),
    ]);
    if (
      !freeze.manifest.rehearsal &&
      freeze.manifest.targetsSha256 !== TARGETS_V4_SHA256
    )
      throw new Error(
        'the freeze was not made from targets-v4 (Amendment 7): not the primary freeze',
      );
    // after the checks of where the files are: main may have moved on since the pins (job1ScorePins.ts)
    verifyScorePins(o.repoRoot);
  } else if (!o.allowRehearsal)
    throw new Error('a real scoring needs repoRoot (committed-file check)');
  const plate = JSON.parse(read(o.plateDir)('plate.json')) as PlateRecord;
  const planTexts = {
    A: read(o.plateDir)(plate.cards.find((c) => c.name === 'A')!.planFile),
    B: read(o.plateDir)(plate.cards.find((c) => c.name === 'B')!.planFile),
  };
  const photos = loadJob1Photos(o.photoDir, o.extensions);
  return { read, freeze, plate, planTexts, photos };
}

/** The status check, to be run before the scoring: which photos pass and which cells none reads. Writes nothing. */
export function checkJob1Photos(o: RunScoreOptions): PhotoStatus {
  const { freeze, plate, planTexts, photos } = prepare(o);
  const read = readCards({
    freeze,
    plate,
    planTexts,
    photos,
    decode: o.decode,
  });
  const status = statusOf(read);
  for (const card of ['A', 'B'] as const)
    read.sides[card].forEach((r, i) => {
      const { corners } = r.registration;
      if (!corners) return;
      const p = photos.find((x) => sha256Hex(x.bytes) === r.storedSha256)!;
      status.cards[card].photos[i].blackStrips = blackStripPercent(
        { image: read.decode(p.bytes).image, corners: corners as Corners },
        read.plans[card],
      );
    });
  return status;
}

export function runJob1Score(o: RunScoreOptions): RunScoreResult {
  const outDir = resultDirOf(o.freezeDir);
  const resultFile = join(outDir, 'job1_score.json');
  // once: before anything is read or computed
  if (existsSync(resultFile))
    throw new Error(
      `${resultFile} exists: the scoring is done once (no overwrite)`,
    );
  const { read, freeze, plate, planTexts, photos } = prepare(o);
  // each photo is decoded once, for the reading, the check and the sensitivity
  const decoded = new Map<Uint8Array, Decoded>();
  const base = o.decode ?? decodeDngPhoto;
  const decode: Decoder = (bytes) => {
    let d = decoded.get(bytes);
    if (!d) decoded.set(bytes, (d = base(bytes)));
    return d;
  };
  const score = scoreJob1({
    freeze,
    plate,
    planTexts,
    photos,
    decode,
    allowRehearsal: o.allowRehearsal,
    requireReady: true,
  });
  // a sensitivity never blocks the registered scoring: a refusal of it is recorded instead
  const sensitivity = (
    dir: string | undefined,
    reader: NonNullable<ScoreInput['reader']>,
  ): JobScore | { error: string } | null => {
    if (!dir) return null;
    try {
      return scoreJob1({
        freeze: verifyFreeze(read(dir), {
          allowRehearsal: o.allowRehearsal,
        }),
        plate,
        planTexts,
        photos,
        decode,
        allowRehearsal: o.allowRehearsal,
        reader,
      });
    } catch (e) {
      return { error: String((e as Error).message) };
    }
  };
  const sensitivities = [
    [
      'oldreader',
      sensitivity(o.sensitivityFreezeDir, {
        measure: measureCardV1,
        measureVersion: MEASURE_VERSION_V1,
      }),
    ],
    [
      'v2reader',
      sensitivity(o.sensitivityV2FreezeDir, {
        measure: measureCardV2,
        measureVersion: MEASURE_VERSION_V2,
      }),
    ],
  ] as const;
  mkdirSync(outDir, { recursive: true });
  const ins = analyseInputs(score);
  const text = canonicalJson({
    ...score,
    freezeManifestSha256: freeze.manifestSha256,
    recipesV2Sha256: freeze.recipesV2Sha256,
    plateSha256: sha256Hex(read(o.plateDir)('plate.json')),
    rehearsal: !!freeze.manifest.rehearsal,
  });
  writeFileSync(resultFile, text, { flag: 'wx' });
  const a1 = join(outDir, 'analyse_input.json');
  const a2 = join(outDir, 'analyse_input_dark28.json');
  writeFileSync(a1, `${JSON.stringify(ins.primary)}\n`, { flag: 'wx' });
  writeFileSync(a2, `${JSON.stringify(ins.dark28Sensitivity)}\n`, {
    flag: 'wx',
  });
  for (const [name, other] of sensitivities) {
    if (!other) continue;
    writeFileSync(
      join(outDir, `job1_score_${name}.json`),
      canonicalJson(other),
      { flag: 'wx' },
    );
    if (!('error' in other))
      writeFileSync(
        join(outDir, `analyse_input_${name}.json`),
        `${JSON.stringify(analyseInputs(other).primary)}
`,
        { flag: 'wx' },
      );
  }
  return {
    resultFile,
    resultSha256: sha256Hex(text),
    analyseInputFile: a1,
    analyseInputDark28File: a2,
  };
}
