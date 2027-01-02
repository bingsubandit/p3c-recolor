// Every patch and every black or white strip section that a photo of the card did not give a reading for, with why
// in a few words. Read from what a calibration keeps of each photo (photos.ts ShotFacts), so the live photo step
// and a saved calibration say the same.
import type { CardPlan } from './card';
import {
  cardReadings,
  cellStrips,
  GUARD_TEXT,
  whiteWindowKeys,
  type CardMeasurement,
} from './cardMeasure';
import { WHITE_CLIPPED_TEXT } from './measure';
import { BESIDE_BRIGHT_TEXT, type ShotFacts } from './photos';

export type MissWhy =
  | 'covered'
  | 'glare'
  | 'shadow edge'
  | 'too bright'
  | 'corner position'
  | 'uneven light'
  | 'light from behind'
  | 'light or glare'
  | 'marked unusable'
  | 'back of card'
  | 'no colour'
  | 'photo not used'
  | 'not readable';

export interface SectionMiss {
  /** index in `plan.strips` */
  strip: number;
  /** row of cells the section stands beside */
  row: number;
  why: MissWhy;
}

export interface PhotoMisses {
  /** 1-based position among the photos */
  photo: number;
  /** cell (plan index) to why this photo has no reading of it */
  cells: Map<number, MissWhy>;
  sections: SectionMiss[];
}

export type PhotoFacts = Pick<
  ShotFacts,
  'photo' | 'verdicts' | 'issues' | 'measured' | 'error' | 'brightStrips'
>;

/** A reading the combination of the photos set aside (combine.ts); earlier builds did not keep the kind. */
export interface SetAside {
  cell: number;
  photo: number;
  kind?: 'back' | 'glare';
}

const GUARD_WHY: Record<string, MissWhy> = {
  g3: 'corner position',
  g4: 'shadow edge',
  g5: 'too bright',
};

/** Why a cell that something lies over has no reading. */
export const COVERED_TEXT = 'covered: something lies over this patch';

/** `m` without the cells the card finder saw to be covered: what is read there is not the card's. */
export function withoutCovered(
  m: CardMeasurement,
  plan: CardPlan,
  covered: readonly { row: number; col: number }[] | undefined,
): CardMeasurement {
  const hidden = new Set(
    recipeCells(plan)
      .filter((n) => covered?.some((c) => c.row === n.row && c.col === n.col))
      .map((n) => n.index),
  );
  if (!hidden.size) return m;
  const unreadable = new Map(m.unreadable);
  for (const i of hidden) unreadable.set(i, COVERED_TEXT);
  return {
    ...m,
    unreadable,
    nubs: m.nubs.filter((n) => !hidden.has(n.index)),
  };
}

function textWhy(text: string): MissWhy {
  if (text === COVERED_TEXT) return 'covered';
  for (const [key, guard] of Object.entries(GUARD_TEXT))
    if (text.startsWith(guard)) return GUARD_WHY[key];
  if (text === WHITE_CLIPPED_TEXT || text === BESIDE_BRIGHT_TEXT)
    return 'too bright';
  if (text.includes('unevenly lit')) return 'uneven light';
  if (text.includes('glare')) return 'glare';
  if (text.includes('marked as unusable')) return 'marked unusable';
  return 'not readable';
}

const recipeCells = (plan: CardPlan) =>
  plan.nubs.filter((n) => n.kind === 'recipe');

/** The sections of the reference strips that were read on no window of the row, or left out. */
function sectionMisses(
  plan: CardPlan,
  verdicts: Record<string, string>,
  clipped: readonly number[],
  brightBlack: readonly number[],
): SectionMiss[] {
  const cells = recipeCells(plan);
  const rows = [...new Set(cells.map((n) => n.row))];
  const keys = whiteWindowKeys(plan);
  const out: SectionMiss[] = [];
  /** a window left out for its place or an edge; G5 alone does not leave a strip window out */
  const failed = (key: string): MissWhy | undefined => {
    const v = verdicts[key];
    return v === 'g3' || v === 'g4' ? GUARD_WHY[v] : undefined;
  };
  plan.strips.forEach((s, strip) => {
    if (s.nub < 0) return;
    // a clipped white strip is reported per strip; the rows are those whose window failed the clipping test
    const bright = clipped.includes(strip)
      ? rows.filter(
          (row) => verdicts[keys.get(`${strip}:${row}`) ?? ''] === 'g5',
        )
      : [];
    for (const row of rows) {
      let why: MissWhy | undefined;
      if (s.kind === 'white') {
        why = failed(keys.get(`${strip}:${row}`) ?? '');
        if (clipped.includes(strip) && (bright.includes(row) || !bright.length))
          why ??= 'too bright';
      } else {
        why =
          failed(`s${strip}`) ??
          (brightBlack.includes(strip) ? 'too bright' : undefined);
        for (const n of cells)
          if (n.row === row && cellStrips(plan, n.col).k === s)
            why ??= failed(`k${n.index}`);
      }
      if (why) out.push({ strip, row, why });
    }
  });
  return out;
}

export function photoMisses(
  plan: CardPlan,
  facts: PhotoFacts,
  setAside: readonly SetAside[] = [],
): PhotoMisses {
  const m = facts.measured;
  const measured = m
    ? ({ ...m, unreadable: new Map(m.unreadable) } as CardMeasurement)
    : undefined;
  const has = (code: string) => facts.issues.some((i) => i.code === code);
  const readings =
    measured && !has('back-of-card') && !has('outline-off')
      ? cardReadings(measured, plan)
      : [];
  const read = new Set(readings.filter((n) => !n.warning).map((n) => n.index));
  const whole: MissWhy | undefined = readings.length
    ? undefined
    : has('back-of-card')
      ? 'back of card'
      : measured?.noColour
        ? 'no colour'
        : 'photo not used';
  const cells = new Map<number, MissWhy>();
  for (const n of recipeCells(plan)) {
    const dropped = setAside.find(
      (d) => d.cell === n.index && d.photo === facts.photo,
    );
    const why =
      whole ??
      (read.has(n.index)
        ? dropped &&
          (dropped.kind === 'back'
            ? 'light from behind'
            : (dropped.kind ?? 'light or glare'))
        : textWhy(measured!.unreadable.get(n.index) ?? ''));
    if (why) cells.set(n.index, why);
  }
  return {
    photo: facts.photo,
    cells,
    sections:
      measured && !whole
        ? sectionMisses(
            plan,
            facts.verdicts,
            measured.clippedStrips,
            facts.brightStrips ?? [],
          )
        : [],
  };
}

/** A photo that gave no reading at all (refused: its own message says why). */
export const notUsed = (p: PhotoMisses): boolean =>
  [...p.cells.values()].some(
    (why) =>
      why === 'photo not used' || why === 'back of card' || why === 'no colour',
  );

/** Is there anything to show: something unread, in some photo that was used? */
export const anyMiss = (photos: readonly PhotoMisses[]): boolean => {
  const used = photos.filter((p) => !notUsed(p));
  return (
    used.length > 0 &&
    (used.length < photos.length ||
      used.some((p) => p.cells.size > 0 || p.sections.length > 0))
  );
};

/** The misses of all photos together: what the calibration has to do without, and what another photo made up for. */
export function allMisses(
  plan: CardPlan,
  photos: readonly PhotoMisses[],
  /** cells the calibration uses */
  used: ReadonlySet<number>,
): {
  leftOut: number[];
  elsewhere: number[];
  sectionsOut: SectionMiss[];
  sectionsElsewhere: SectionMiss[];
} {
  const cells = recipeCells(plan).map((n) => n.index);
  const leftOut = cells.filter((i) => !used.has(i));
  const readers = photos.filter((p) => !notUsed(p));
  const elsewhere = cells.filter(
    (i) => used.has(i) && readers.some((p) => p.cells.has(i)),
  );
  const sections = new Map<string, SectionMiss[]>();
  for (const p of photos)
    for (const s of p.sections) {
      const key = `${s.strip}:${s.row}`;
      sections.set(key, [...(sections.get(key) ?? []), s]);
    }
  const sectionsOut: SectionMiss[] = [];
  const sectionsElsewhere: SectionMiss[] = [];
  for (const list of sections.values())
    (list.length >= readers.length ? sectionsOut : sectionsElsewhere).push(
      list[0],
    );
  return { leftOut, elsewhere, sectionsOut, sectionsElsewhere };
}

/** "white strip left of patch 5": a section is named by the patch of its row beside it. */
export function sectionName(plan: CardPlan, s: SectionMiss): string {
  const cells = recipeCells(plan).filter((n) => n.row === s.row);
  const strip = plan.strips[s.strip];
  const right = cells.find(
    (n) =>
      cellStrips(plan, n.col).k === strip ||
      cellStrips(plan, n.col).w === strip,
  );
  const name = `${strip.kind} strip`;
  if (!right) return name;
  const side = strip.u1 <= right.u0 ? 'left of' : 'right of';
  return `${name} ${side} ${right.index + 1}`;
}
