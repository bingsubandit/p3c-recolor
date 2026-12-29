// The swatch of a solid see-through part, by the rule the peeled view draws it with (lib/peelLight.ts): each face is
// lit by what stands before it (the light on the front, what is behind on the back) and, unlike an endless sheet, the
// body also lets light out through its sides (mean chord 4 V / S), lit by what is around. Shown only: matching and the
// recipe table do not use it.
import type { RGB } from './color';
import { composeLit, type LightCrossing, type LightRow } from './peelLight';
import { shellsOf } from './peelParts';
import type { LoadedModel } from './types';

const WHITE: RGB = [1, 1, 1];

/**
 * Seen straight through `mm` of a part with mean chord `chord`, in even white light (radiance 1 on its front and
 * sides), before a background of reflectance `behind` that does not touch it (so `behind` is what lights its back).
 */
export function solidSwatch(
  row: LightRow,
  mm: number,
  chord: number,
  behind: number,
): RGB {
  const face = (dist: number, front: boolean): LightCrossing => ({
    dist,
    part: 0,
    front,
    cos: 1,
    light: front ? WHITE : [behind, behind, behind],
  });
  const got = composeLit(
    [face(0, true), face(mm, false)],
    [{ solid: true, closed: true, row, chord }],
    // wall and infill are of walled parts only
    { wall: 0, infill: 0, around: WHITE },
  );
  return got.color.map((c, i) => c + got.through[i] * behind) as RGB;
}

const chords = new WeakMap<LoadedModel, Map<string, number>>();

/** 4 V / S of the closed shells the extruders in `members` paint, mm; 0 when there is none. */
export function partChord(
  model: LoadedModel,
  members: readonly number[],
): number {
  let of = chords.get(model);
  if (!of) chords.set(model, (of = new Map()));
  const key = members.join(',');
  let chord = of.get(key);
  if (chord === undefined) {
    const shells = shellsOf(model);
    const own = new Set<number>();
    model.states.forEach((e, t) => {
      if (members.includes(e || model.usedExtruders[0])) own.add(shells.of[t]);
    });
    const closed = [...own].filter((k) => shells.closed[k]);
    chord = closed.length
      ? closed.reduce(
          (sum, k) => sum + (4 * shells.volume[k]) / shells.area[k],
          0,
        ) / closed.length
      : 0;
    of.set(key, chord);
  }
  return chord;
}
