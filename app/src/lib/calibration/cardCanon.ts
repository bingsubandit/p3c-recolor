// The calibration card's cell design in MATERIAL space (Dec 15). The design depends only on the set of
// materials and their properties (colour, role, material type, identity), never on which slot holds which
// material: the materials are put in a canonical order (`canonicalOrder`), the design is made over that order
// ("virtual slots" 1..n), and only then mapped to the physical slots. Spatial rearrangement for tool changes
// (`arrangeRows`) happens afterwards and moves cells, it does not change them.
//
// Versions. `CARD_DESIGN_SLOT_V1` is the design of the Dec 13 card (`planCardSlotV1` in card.ts: the cells were
// chosen by slot number, the CMYKW list only when dark was in slot 4 and white in slot 5). It stays decodable
// for photos of cards that were printed with it. `CARD_DESIGN_MATERIAL_V2` is this file.
import { hexToLab } from '../color';
import { filamentId } from './library';
import { recipeKey } from '../optimizer';
import { recipeSameMaterial } from '../materials';
import type { SetFilament } from '../filaments';
import type { Recipe } from '../types';
import {
  GENERIC_BLACK_FRACTIONS,
  mix,
  pair,
  pct,
  rec,
  solo,
  type Item,
} from './print';

export const CARD_DESIGN_SLOT_V1 = 'card-slot-v1';
export const CARD_DESIGN_MATERIAL_V2 = 'card-material-v2';

/** Most colour cells on the card (CARD.maxCells; repeated here so this file does not import card.ts). */
const MAX_CELLS = 16;

/**
 * The 16 cells of the CMYKW design as [virtual slot, percent] parts, virtual slots C1 M2 Y3 K4 W5. The list is
 * owned by card.ts (`CARD_MIXES`); it is passed in so that there is one copy.
 */
export type MixList = readonly (readonly (readonly [number, number])[])[];

/**
 * Hue key that puts three unrelated colours in a fixed order: CIELAB hue angle, counted from 200 degrees, so that
 * cyan (about 230) comes before magenta (about 335) before yellow (about 100, i.e. 260 after the rotation). The
 * rotation is only a labelling convention: it makes the standard CMY set keep the labels C1 M2 Y3 of the Dec 12
 * design; any other rotation would be as valid and give the same design up to a relabelling.
 */
export function hueKey(hex: string): number {
  const [, a, b] = hexToLab(hex);
  const h = (Math.atan2(b, a) * 180) / Math.PI;
  return (((h - 200) % 360) + 360) % 360;
}

export interface DesignInput {
  /** the filaments the card is made for (any slot order) */
  filaments: readonly SetFilament[];
  /** slot of the opaque dark reference filament, if one is available */
  dark?: number;
  /** slot of the white reference filament, if one is available */
  white?: number;
}

export interface CanonicalDesign {
  /** design version id */
  design: typeof CARD_DESIGN_MATERIAL_V2;
  /** physical slots in canonical order: colours by hue then identity, then dark, then white */
  order: number[];
  /** every feasible candidate in order of importance, after the material compatibility filter, before the cell limit */
  candidates: Item[];
  /** the cells kept after the cell limit (the card's colour cells, in design order) */
  cells: Item[];
}

/** Canonical order of the colour (non dark, non white) filaments: hue key, then identity. Independent of the slots. */
export function canonicalOrder(colours: readonly SetFilament[]): SetFilament[] {
  return [...colours].sort((x, y) => {
    const d = hueKey(x.hex) - hueKey(y.hex);
    if (d !== 0) return d;
    const ix = filamentId(x),
      iy = filamentId(y);
    return ix < iy ? -1 : ix > iy ? 1 : 0;
  });
}

/** Round-robin (circle method) order of the pairs of 0..n-1: each round has every index at most once. */
export function roundRobinPairs(n: number): [number, number][] {
  const m = n % 2 ? n + 1 : n;
  const idx = Array.from({ length: m }, (_, i) => i);
  const out: [number, number][] = [];
  for (let r = 0; r < m - 1; r++) {
    for (let i = 0; i < m / 2; i++) {
      const a = idx[i],
        b = idx[m - 1 - i];
      if (a < n && b < n) out.push(a < b ? [a, b] : [b, a]);
    }
    idx.splice(1, 0, idx.pop()!);
  }
  return out;
}

/**
 * Cells for a set that is not the CMYKW shape, over virtual slots (colours 1..m, dark m+1, white next):
 * all candidates in order of importance (black + white, each colour with black at 15 %, with white at 40 %, pairs
 * of colours in round-robin order, each colour with white at 70 %, black + white at the other black fractions),
 * every component at least 15 %. `feasible` is the material compatibility filter and acts BEFORE the cell limit.
 */
function genericCandidates(
  m: number,
  vDark: number | undefined,
  vWhite: number | undefined,
): Item[] {
  const colours = Array.from({ length: m }, (_, i) => i + 1);
  const out: Item[] = [];
  const k0 = GENERIC_BLACK_FRACTIONS[0];
  if (vDark !== undefined && vWhite !== undefined)
    out.push({ recipe: mix(vDark, k0, vWhite), role: 'black-mix' });
  if (vDark !== undefined)
    for (const c of colours)
      out.push({ recipe: mix(vDark, k0, c), role: 'black-mix' });
  if (vWhite !== undefined)
    for (const c of colours)
      out.push({ recipe: mix(c, 0.4, vWhite), role: 'white-mix' });
  for (const [i, j] of roundRobinPairs(m))
    out.push({ recipe: pair(colours[i], colours[j], 0.5), role: 'pair' });
  if (vWhite !== undefined)
    for (const c of colours)
      out.push({ recipe: mix(c, 0.7, vWhite), role: 'white-mix' });
  if (vDark !== undefined && vWhite !== undefined)
    for (const k of GENERIC_BLACK_FRACTIONS.slice(1))
      out.push({ recipe: mix(vDark, k, vWhite), role: 'black-mix' });
  return out;
}

/**
 * Cell limit with balanced coverage. Every coloured solo is kept first (it pins the albedo of its filament:
 * `fitCore` inverts the albedo from the pure patch). Then candidates are added one at a time, the one that covers
 * the most filaments that have no mixture cell yet (ties: earlier in the importance order), until the limit. That
 * is the greedy rule for the max-min coverage of the mixture counts; it keeps every filament in at least one
 * mixture whenever the limit allows, which a plain truncation of the list does not (an eight-colour set had 7, 2,
 * 2, 1, 1, 1, 1, 1 mixtures per material). Returns the kept items in their original order.
 */
export function limitCells(
  solos: readonly Item[],
  mixes: readonly Item[],
  limit: number,
): Item[] {
  const keptSolos = solos.slice(0, limit);
  const room = limit - keptSolos.length;
  if (mixes.length <= room) return [...keptSolos, ...mixes];
  const count = new Map<number, number>();
  const chosen = new Set<number>();
  for (let n = 0; n < room; n++) {
    let best = -1,
      bestScore = -1;
    mixes.forEach((it, i) => {
      if (chosen.has(i)) return;
      const score = it.recipe.slots.filter((s) => !count.get(s)).length;
      if (score > bestScore) [best, bestScore] = [i, score];
    });
    chosen.add(best);
    for (const s of mixes[best].recipe.slots)
      count.set(s, (count.get(s) ?? 0) + 1);
  }
  return [...keptSolos, ...mixes.filter((_, i) => chosen.has(i))];
}

/**
 * The cells of the card for these filaments, as recipes over the PHYSICAL slots, a function of the set of
 * materials only. `cmykw` is the CMYKW design list (`CARD_MIXES`).
 */
export function canonicalDesign(
  input: DesignInput,
  cmykw: MixList,
): CanonicalDesign {
  const { filaments, dark, white } = input;
  const darkF = filaments.find((f) => f.slot === dark);
  const whiteF = filaments.find((f) => f.slot === white);
  const colours = canonicalOrder(
    filaments.filter((f) => f.slot !== dark && f.slot !== white),
  );
  const order = [
    ...colours.map((f) => f.slot),
    ...(darkF ? [darkF.slot] : []),
    ...(whiteF ? [whiteF.slot] : []),
  ];
  const m = colours.length;
  const vDark = darkF ? m + 1 : undefined;
  const vWhite = whiteF ? m + 1 + (darkF ? 1 : 0) : undefined;
  const phys = (v: number) => order[v - 1];
  const toPhysical = (it: Item): Item => {
    const parts = it.recipe.slots
      .map((v, i) => [phys(v), it.recipe.ratios[i]] as const)
      .sort((a, b) => a[0] - b[0]);
    const recipe: Recipe = rec(
      parts.map((p) => p[0]),
      parts.map((p) => p[1]),
    );
    return { ...it, recipe };
  };
  const ok = (it: Item) =>
    recipeSameMaterial(
      filaments.length ? filaments : undefined,
      it.recipe.slots.map((s) => filaments.findIndex((f) => f.slot === s) + 1),
    );
  // the CMYKW list applies to exactly three colours with a dark and a white filament
  const isCmykw = m === 3 && darkF !== undefined && whiteF !== undefined;
  let candidates: Item[];
  let cells: Item[];
  if (isCmykw) {
    candidates = cmykw
      .map((p) =>
        toPhysical(pct(...p.map((x) => [x[0], x[1]] as [number, number]))),
      )
      .filter(ok);
    cells = candidates;
  } else {
    const soloV = Array.from({ length: m }, (_, i) => solo(i + 1));
    const mixV = genericCandidates(m, vDark, vWhite);
    const soloP = soloV.map(toPhysical).filter(ok);
    const mixP = mixV.map(toPhysical).filter(ok);
    const seen = new Set<string>();
    const dedupe = (items: Item[]) =>
      items.filter((it) => {
        const k = recipeKey(it.recipe);
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    const s = dedupe(soloP),
      x = dedupe(mixP);
    candidates = [...s, ...x];
    cells = limitCells(s, x, MAX_CELLS);
  }
  return {
    design: CARD_DESIGN_MATERIAL_V2,
    order,
    candidates,
    cells,
  };
}
