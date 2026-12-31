// The evaluation print of ANY filament set (plan step 3A.3): the unseen mixes, the cards that print them and the
// card photos as fit input. The job-1 tools (evalCardList, evalPlate, job1*) are bound to the built-in set and are
// frozen with job 1; these stand beside them and reuse their set-independent parts. Callers set the optimizer's table
// to the set's own estimate and the active filament set first (the card planner reads both). Pure; no photo is opened.
import JSZip from 'jszip';
import {
  buildCardsPrint,
  cardPlanId,
  CARD,
  CARD_PLAN_FILE,
  arrangeRows,
  planCardGrid,
  serializeCardPlan,
  type CardPlan,
} from '../calibration/card';
import { armInputs } from '../calibration/armInputs';
import {
  acceptedRecipeCells,
  acceptedSet,
  minRecipeCells,
} from '../calibration/cardCells';
import { outlineFault } from '../calibration/cardEnds';
import {
  cardQuality,
  cardReadings,
  measureCard,
  type CardMeasurement,
  type CardShot,
} from '../calibration/cardMeasure';
import { cardSide } from '../calibration/cardSide';
import type { QualityIssue } from '../calibration/photoQuality';
import { combineMeasurements } from '../calibration/combine';
import type { Bases } from '../calibration/inputs';
import type { MeasuredNub } from '../calibration/measure';
import { CARD_DESIGN_SLOT_V1 } from '../calibration/cardCanon';
import { rec, type Item } from '../calibration/print';
import { recipePlanFor, type FilamentSet } from '../filaments';
import { minFractionAt, DEFAULT_LAYER_HEIGHT_MM } from '../optimizer';
import {
  mulberry32,
  recipeKey,
  type CardReading,
  type ListedRecipe,
} from './calibratedArm';
import { draw } from './evalCardList';
import {
  intakePhoto,
  MEASURE_VERSION,
  type Decoder,
  type IntakePiece,
  type PhotoReading,
} from './intake';
import { LIVE_FINDER } from './evalFinder';
import { job1Measure } from './job1Reader';
import { memoryCache, sha256Hex } from './registrationCache';
import type { Region } from './registry';

/** Recipe cells of one evaluation card (the card format: two rows of eight). */
export const CELLS_PER_CARD = CARD.maxCells;
const EPS = 1e-9;

export interface EvalRecipe extends ListedRecipe {
  /** `primary`: a mix that is on no calibration card cell; `repeat`: a card cell printed again, scored apart */
  role: 'primary' | 'repeat';
  /** the filaments of the mix, as slots */
  group: string;
  /** a calibration card cell mixes exactly these filaments (at another ratio); false: an unfamiliar combination */
  familiar: boolean;
}

/** Slots a model may be mixed from: every filament that is not for calibration only. */
export const mixSlots = (set: FilamentSet): number[] =>
  set.filaments.flatMap((f, i) => (f.calibrationOnly ? [] : [f.slot ?? i + 1]));

const groupOf = (c: number[]) => [...c].sort((a, b) => a - b).join('+');

/**
 * `nPrimary` mixes of two or more model filaments, every share at or above the sub-layer floor, none of them a cell of
 * the calibration card; dealt over the filament combinations in turn (each combination gets the same number while it
 * has recipes) and drawn without replacement inside one. `nRepeat` card mixes made of model filaments only.
 */
export function evalRecipes(
  set: FilamentSet,
  card: Pick<CardPlan, 'nubs' | 'cells'>,
  opts: { nPrimary: number; nRepeat: number; seed: number },
): EvalRecipe[] {
  const mix = new Set(mixSlots(set));
  const floor = minFractionAt(DEFAULT_LAYER_HEIGHT_MM);
  const cells = card.nubs.slice(0, card.cells).map((n) => n.recipe);
  const onCard = new Set(cells.map((x) => recipeKey(x.slots, x.ratios)));
  const cardGroups = new Set(cells.map((x) => groupOf(x.slots)));
  const pools = new Map<string, ListedRecipe[]>();
  for (const s of recipePlanFor(set).specs) {
    const c = s.comps.map((x) => x + 1);
    const r = s.ratios.map((v) => Math.round(v * 1e4) / 1e4);
    if (c.length < 2 || !c.every((x) => mix.has(x))) continue;
    if (s.ratios.some((v) => v < floor - EPS) || onCard.has(recipeKey(c, r)))
      continue;
    const g = groupOf(c);
    pools.set(g, [...(pools.get(g) ?? []), { c, r }]);
  }
  const rnd = mulberry32(opts.seed);
  const groups = draw([...pools.keys()].sort(), pools.size, rnd);
  const shuffled = groups.map((g) =>
    draw(pools.get(g)!, pools.get(g)!.length, rnd),
  );
  const out: EvalRecipe[] = [];
  for (let k = 0; out.length < opts.nPrimary; k++) {
    if (shuffled.every((p) => k >= p.length))
      throw new Error(
        `only ${out.length} unseen mixes of this set, ${opts.nPrimary} asked for`,
      );
    shuffled.forEach((p, i) => {
      if (k < p.length && out.length < opts.nPrimary)
        out.push({
          ...p[k],
          role: 'primary',
          group: groups[i],
          familiar: cardGroups.has(groups[i]),
        });
    });
  }
  const repeatable = cells.filter(
    (x) => x.slots.length > 1 && x.slots.every((s) => mix.has(s)),
  );
  if (repeatable.length < opts.nRepeat)
    throw new Error(
      `the card has ${repeatable.length} mixes of model filaments, ${opts.nRepeat} repeats asked for`,
    );
  for (const x of draw(repeatable, opts.nRepeat, rnd))
    out.push({
      c: [...x.slots],
      r: [...x.ratios],
      role: 'repeat',
      group: groupOf(x.slots),
      familiar: true,
    });
  return out;
}

export interface EvalCard {
  /** `A`, `B`, ... (the letter written under the card) */
  name: string;
  plan: CardPlan;
  /** the serialized plan, as embedded in the 3MF and hashed by the freeze */
  text: string;
}

/** The recipes on as many cards as they need, in a seeded order, each card arranged like a calibration card. */
export function evalCards(
  set: FilamentSet,
  recipes: readonly ListedRecipe[],
  seed: number,
): EvalCard[] {
  const slots = set.filaments.map((f, i) => f.slot ?? i + 1);
  const order = draw(recipes, recipes.length, mulberry32(seed));
  const items: Item[] = order.map((x) => ({
    recipe: rec(x.c, x.r),
    role: x.c.length === 2 ? 'pair' : 'white-mix',
  }));
  const n = Math.ceil(items.length / CELLS_PER_CARD);
  return Array.from({ length: n }, (_, k) => {
    const mine = items.slice(k * CELLS_PER_CARD, (k + 1) * CELLS_PER_CARD);
    const { rows, cols } = arrangeRows(mine);
    const plan = planCardGrid(slots, rows, cols, {
      design: CARD_DESIGN_SLOT_V1,
    });
    plan.planId = cardPlanId(plan);
    const name = String.fromCharCode(65 + k);
    return { name, plan, text: serializeCardPlan(plan) };
  });
}

/** The plate: one 3MF with every card (front tab on) and every card plan embedded. */
export async function evalPlate3mf(
  cards: readonly EvalCard[],
): Promise<Uint8Array> {
  const built = await buildCardsPrint(
    cards.map((c) => c.plan),
    { frontMark: true },
  );
  const zip = await JSZip.loadAsync(built.bytes);
  for (const c of cards)
    zip.file(CARD_PLAN_FILE.replace('.json', `_${c.name}.json`), c.text);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** A printed card as a registry piece for the intake and the scorer: its cells are 90 degree walls. */
export function cardPiece(
  pieceId: string,
  plan: CardPlan,
  planSha256: string,
  use: 'fit' | 'confirmation',
): IntakePiece {
  const regions: Region[] = plan.nubs.slice(0, plan.cells).map((n) => ({
    regionId: `cell${n.index + 1}`,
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
    eligibility: {
      estimate: 'confirmation',
      calibrated: use,
    },
  }));
  return {
    pieceId,
    design: { file: `${pieceId}.json`, sha256: planSha256 },
    regions,
  };
}

export interface CardCapture {
  id: string;
  photos: { name: string; sha256: string }[];
  /** what the live fit takes: every photo's readings, strips included, and the cells the dialog would accept */
  perPhoto: MeasuredNub[][];
  accepted: number[];
  /** per accepted colour cell, the values the fit uses: the other methods are calibrated from these */
  readings: CardReading[];
}

/**
 * One capture set of the calibration card, read as the app's dialog reads it: its card finder, the card reader with its
 * own-black-strip rule, no readings from a photo of the back (a side the colours cannot tell is read) or with the
 * outline off the card, a photo with a blocking issue that names no cell not used (the dialog does not calibrate with
 * it in), the cells with a blocking quality issue not accepted. No corners by hand and no override. A cell that is not accepted is left out of the fit; a set without a usable photo, or with fewer colour
 * cells than the dialog asks for, throws.
 */
export function captureCard(
  id: string,
  plan: CardPlan,
  photos: { name: string; bytes: Uint8Array }[],
  bases: Bases,
  decode?: Decoder,
): CardCapture {
  const planSha = sha256Hex(serializeCardPlan(plan));
  const piece = cardPiece(`card-${id}`, plan, planSha, 'fit');
  const cache = memoryCache();
  const used: CardCapture['photos'] = [];
  const perPhoto: MeasuredNub[][] = [];
  const issues: QualityIssue[] = [];
  const refused: string[] = [];
  for (const p of photos) {
    const seen: { shot?: CardShot; m?: CardMeasurement; failed?: Error } = {};
    const sha256 = sha256Hex(p.bytes);
    let r: PhotoReading;
    try {
      r = intakePhoto(piece, { name: p.name, storedSha256: sha256 }, p.bytes, {
        plan,
        cache,
        decode,
        bases,
        ...LIVE_FINDER,
        measure: (shot, pl, b) => {
          seen.shot = shot;
          try {
            seen.m = job1Measure(measureCard)(shot, pl, b, {});
          } catch (e) {
            seen.failed = e as Error;
            throw e;
          }
          return seen.m;
        },
        measureVersion: `${MEASURE_VERSION}+own-black`,
      });
    } catch (e) {
      // the dialog shows a reading that fails as a refused photo
      if (e !== seen.failed) throw e;
      refused.push(`${p.name}: ${(e as Error).message}`);
      continue;
    }
    if (r.status !== 'accepted') {
      refused.push(`${p.name}: ${r.reasons.join(' ')}`);
      continue;
    }
    const nubs = cardReadings(seen.m!, plan);
    const quality = cardQuality(seen.m!, plan);
    const stop = quality.find((i) => i.severity === 'block' && !i.nubs.length);
    const why =
      cardSide(nubs, plan).side === 'back'
        ? 'the back of the card'
        : outlineFault(seen.shot!.image, seen.shot!.corners, plan)
          ? 'the outline is not on the card'
          : !nubs.length
            ? 'no readings'
            : (stop?.message ?? null);
    if (why) {
      refused.push(`${p.name}: ${why}`);
      continue;
    }
    used.push({ name: p.name, sha256 });
    perPhoto.push(nubs);
    issues.push(...quality);
  }
  if (!perPhoto.length)
    throw new Error(
      `capture set ${id}: no accepted photo (${refused.join('; ')})`,
    );
  const combined = combineMeasurements(
    perPhoto,
    plan.nubs.filter((n) => n.kind === 'recipe').map((n) => n.index),
  );
  const accepted = [...acceptedSet(combined.nubs, issues, false)];
  if (acceptedRecipeCells(plan, new Set(accepted)) < minRecipeCells(plan))
    throw new Error(
      `capture set ${id}: too few colour cells read; photograph the card again`,
    );
  const readings = armInputs(plan, perPhoto, new Set(accepted), bases).map(
    (n) => ({
      index: n.index,
      rel: n.rel!,
      relSe: n.relSe!,
      photos: used.map((x) => x.name),
    }),
  );
  return { id, photos: used, perPhoto, accepted, readings };
}
