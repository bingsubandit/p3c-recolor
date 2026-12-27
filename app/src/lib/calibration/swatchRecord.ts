// The shape of a swatch reading (swatchPhotos.ts), apart from the reading code so that the setup file's schema can
// check one.
import type { RGB } from '../color';
import type { DroppedReading } from './combine';
import { SWATCH_BLOCK, type ShotFacts } from './photos';

export const SWATCH_READING_SCHEMA = 1;

/** A colour recorded from the photos: the correction's material recipe (corrections.ts `linkOf`) and value. */
export interface AppliedColour {
  recipe: string;
  lin: RGB;
}

export interface SwatchReading {
  schema: number;
  id: string;
  takenAt: string;
  /** stages.ts versions the values were read with */
  read?: number;
  combine?: number;
  /** the values of the black and white base that relative readings were scaled to */
  scale: { whiteBase?: RGB; blackBase?: RGB };
  /** `serializeSwatchPlan`: every card with its design name */
  plan: string;
  /** one per card of the plan, in its order */
  cards: {
    size: { width: number; height: number };
    shots: ShotFacts[];
    dropped: DroppedReading[];
  }[];
  applied: AppliedColour[];
}

/** The `block` part of the picture keys of card `card`. */
export const swatchBlock = (id: string, card: number): string =>
  `${SWATCH_BLOCK}${id}-${card}`;
export const blocksOf = (r: SwatchReading): string[] =>
  r.cards.map((_, k) => swatchBlock(r.id, k));

const isObj = (x: unknown): x is Record<string, unknown> =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** An untrusted value as a record this app reads, or null. */
export function parseSwatchReading(x: unknown): SwatchReading | null {
  const ok =
    isObj(x) &&
    x.schema === SWATCH_READING_SCHEMA &&
    typeof x.id === 'string' &&
    !x.id.includes('|') &&
    typeof x.takenAt === 'string' &&
    !x.takenAt.includes('|') &&
    isObj(x.scale) &&
    typeof x.plan === 'string' &&
    Array.isArray(x.cards) &&
    x.cards.every((c) => isObj(c) && isObj(c.size) && Array.isArray(c.shots)) &&
    Array.isArray(x.applied) &&
    x.applied.every(
      (a) =>
        isObj(a) &&
        typeof a.recipe === 'string' &&
        Array.isArray(a.lin) &&
        a.lin.length === 3,
    );
  return ok ? (x as unknown as SwatchReading) : null;
}
