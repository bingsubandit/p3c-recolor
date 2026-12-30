// The one source of a transparent part's colours: the slider, the swatch and the match read the same numbers.
// A mix is a uniform sheet of its volume-weighted optics (recipeSlabOptics), its R and T from the sheet table,
// seen as the peeled view draws a solid part (seeThroughSolid.ts), over the white of the predictions and over
// black.
import * as Cal from './calibration/store';
import { genericShared } from './genericOptics';
import { BACK_W } from './lightmodel/v2/opacity';
import { recipeSlabOptics } from './lightmodel/v2/slabTable';
import {
  seeRow,
  sheetPercent,
  type SheetOf,
  type SheetPair,
} from './onestep/seeMatch';
import { spoolOptics } from './lightmodel/v2/spoolTint';
import { PRINT_TOLERANCE_DE } from './matchLevel';
import { toDisplayLin } from './optimizer';
import { autoThickness, FALLBACK_THICKNESS_MM } from './seeThrough';
import { partChord, solidSwatch } from './seeThroughSolid';
import type { Group, SeeMatch } from './palette';
import { coveringOptics, quickOptics } from './previewOptics';
import { recipeKey } from './recipeKey';
import { localIds, type PlacedObject } from './scene/scene';
import { hexToLab, hexToLin, type RGB } from './color';
import * as Sets from './sets';
import type { SetFilament } from './filaments';

type Optics = Parameters<typeof recipeSlabOptics>[1];

/** The pairs of the mixes of one light model and filament set; each mix is worked out once. */
export function sheetOfOptics(
  optics: Optics,
  filaments: readonly SetFilament[],
  /** the reflectance behind for `white` */
  behindWhite: number = BACK_W,
): SheetOf {
  const known = new Map<string, SheetPair>();
  return (recipe, mm, chordMm) => {
    const key = `${recipeKey(recipe)}@${mm}/${chordMm}`;
    let pair = known.get(key);
    if (!pair) {
      const o = recipeSlabOptics(recipe, optics, filaments, genericShared().ri);
      // an open shell has no chord: its sides are those of a wide wall
      const chord = chordMm > 0 ? chordMm : 2 * mm;
      const seen = (behind: number): RGB =>
        toDisplayLin(
          solidSwatch(o, mm, chord, behind).map((v) =>
            Math.min(1, Math.max(0, v)),
          ) as RGB,
        );
      pair = { white: seen(behindWhite), black: seen(0) };
      known.set(key, pair);
    }
    return pair;
  };
}

let current: { model: unknown; set: unknown; sheet: SheetOf } | undefined;

/** The sheet of the active set in the light model the preview uses. */
export function currentSheet(): SheetOf {
  const set = Sets.activeSet();
  const model = Cal.currentCalibration() ? Cal.currentModel() : null;
  if (current?.set !== set || current.model !== model)
    current = {
      set,
      model,
      sheet: sheetOfOptics(
        model ? coveringOptics(model, set) : quickOptics(set),
        set.filaments,
      ),
    };
  return current.sheet;
}

/**
 * Thickness and mean chord of a group's part, as modelled: of the first object that has it (a transparent
 * colour belongs to one object).
 */
export function partOfGroup(
  objects: readonly Pick<PlacedObject, 'source' | 'colours'>[],
  g: Pick<Group, 'members'>,
): { mm: number; chord: number } {
  for (const o of objects) {
    const members = localIds(o.colours, g.members);
    if (!members.length) continue;
    const model = o.source.loaded;
    return {
      mm: autoThickness(model, members)?.mm ?? FALLBACK_THICKNESS_MM,
      chord: partChord(model, members),
    };
  }
  return { mm: FALLBACK_THICKNESS_MM, chord: 0 };
}

export const seeMatchOf = (
  objects: readonly Pick<PlacedObject, 'source' | 'colours'>[],
): SeeMatch => ({
  sheet: (recipe, mm, chord) => currentSheet()(recipe, mm, chord),
  of: (g) => partOfGroup(objects, g),
});

/** Reached transparency of a mix at a part, whole percent. */
export const reachedPercent = (pair: SheetPair): number =>
  Math.round(sheetPercent(pair));

/**
 * Whether a transparent filament in the wanted colour would give a part visibly closer than `now`, its present
 * mix (the same distance as the match, against a sheet of that spool alone).
 */
export function tintGetsCloser(
  target: string,
  percent: number,
  mm: number,
  chord: number,
  now: SheetPair,
): boolean {
  const spool = sheetOfOptics(
    { filaments: [spoolOptics({ hex: target })] },
    [],
  )({ slots: [1], ratios: [1] }, mm, chord);
  const [mine, tinted] = seeRow(
    hexToLab(target),
    hexToLin(target),
    percent,
    [now, spool],
    { lo: 0, hi: 100 },
  ).d;
  return tinted < mine - PRINT_TOLERANCE_DE;
}
