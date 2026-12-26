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
import { CARD_DESIGN_SLOT_V1 } from '../calibration/cardCanon';
import { rec, type Item } from '../calibration/print';
import { recipePlanFor, type FilamentSet } from '../filaments';
import { minFractionAt, DEFAULT_LAYER_HEIGHT_MM } from '../optimizer';
import {
  mulberry32,
  recipeKey,
  readingsOf,
  type CardReading,
  type ListedRecipe,
} from './calibratedArm';
import { draw } from './evalCardList';
import {
  intakePhoto,
  type Decoder,
  type IntakePiece,
  type PhotoReading,
} from './intake';
import { memoryCache, sha256Hex } from './registrationCache';
import type { Region } from './registry';
import { buildTargetsV2 } from './targetsV2';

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
  readings: CardReading[];
}

/**
 * One capture set of the calibration card as fit input: the photos read by the app's card pipeline and combined by the
 * frozen targets rule, as job 1's capture sets were. A cell that no accepted photo reads is left out of the fit (the
 * coverage rule then sees it as rejected); a set without an accepted photo throws.
 */
export function captureCard(
  id: string,
  plan: CardPlan,
  photos: { name: string; bytes: Uint8Array }[],
  decode?: Decoder,
): CardCapture {
  const planSha = sha256Hex(serializeCardPlan(plan));
  const piece = cardPiece(`card-${id}`, plan, planSha, 'fit');
  const cache = memoryCache();
  const read: PhotoReading[] = photos.map((p) =>
    intakePhoto(
      piece,
      { name: p.name, storedSha256: sha256Hex(p.bytes) },
      p.bytes,
      { plan, cache, decode },
    ),
  );
  const ok = read.filter((r) => r.status === 'accepted');
  if (!ok.length)
    throw new Error(
      `capture set ${id}: no accepted photo (${read.map((r) => r.reasons.join(' ')).join('; ')})`,
    );
  const { targets } = buildTargetsV2(piece, read);
  return {
    id,
    photos: ok.map((r) => ({ name: r.photo, sha256: r.storedSha256 })),
    readings: readingsOf(
      targets,
      ok.map((r) => r.photo),
    ),
  };
}
