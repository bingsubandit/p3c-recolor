// Pins of the v3 plate: positions, colours and neighbours. Pins stand in the gaps between the units and at both ends
// of a row piece; they carry the unit's outer profile (flush wall, 45 degree roof, flat top) in solid K (opaque
// black) or W, so every unit has a black and a white reference of the same height and orientation beside it.
// Pins are numbered across the plate (piece.pinFirst + local index).
import type { PinLayout, PlateV3Plan } from './types';

export type PinColour = 'K' | 'W';

export const pinsPerGap = (layout: PinLayout): number =>
  layout === 'pairs' ? 2 : 1;

/**
 * Colour of every pin of a row piece with n units, left to right. 'alternate': W K W K ..., the left end white
 * (with n + 1 pins, an even count for the usual odd n, so the right end is black: both end units still see both
 * colours). 'pairs': K W in every gap, so a unit has a white pin adjacent on its left and a black one on its right.
 */
export function pinColours(layout: PinLayout, n: number): PinColour[] {
  const out: PinColour[] = [];
  for (let g = 0; g <= n; g++)
    if (layout === 'pairs') out.push('K', 'W');
    else out.push(g % 2 === 0 ? 'W' : 'K');
  return out;
}

export interface PinPlace {
  piece: number;
  /** Index within the piece. */
  local: number;
  colour: PinColour;
  /** Left edge, mm (plate coordinates). */
  x0: number;
  /** Front face y of the units of the piece. */
  y0: number;
}

/** Where pin k (global index) stands. */
export function pinPlace(plan: PlateV3Plan, k: number): PinPlace {
  const g = plan.geometry;
  const ppg = pinsPerGap(g.pinLayout);
  for (let p = 0; p < plan.pieces.length; p++) {
    const pc = plan.pieces[p];
    if (pc.kind !== 'row' || k < pc.pinFirst || k >= pc.pinFirst + pc.pinCount)
      continue;
    const local = k - pc.pinFirst;
    const first = plan.units[pc.units[0]];
    const gap = Math.floor(local / ppg);
    return {
      piece: p,
      local,
      colour: pinColours(g.pinLayout, pc.units.length)[local],
      x0: first.x0 - ppg * g.pinw + gap * g.pitch + (local % ppg) * g.pinw,
      y0: first.y0,
    };
  }
  throw new Error(`No pin ${k}`);
}

/** Global indices of the pins of a piece, left to right. */
export const piecePins = (plan: PlateV3Plan, piece: number): number[] => {
  const pc = plan.pieces[piece];
  return Array.from({ length: pc.pinCount }, (_, j) => pc.pinFirst + j);
};

/** The pins adjacent to unit i: the nearest pin on its left and on its right (global indices). */
export function adjacentPins(
  plan: PlateV3Plan,
  i: number,
): { left: number; right: number } {
  const g = plan.geometry;
  const ppg = pinsPerGap(g.pinLayout);
  const pc = plan.pieces[plan.units[i].piece];
  const local = pc.units.indexOf(i);
  return {
    left: pc.pinFirst + local * ppg + ppg - 1,
    right: pc.pinFirst + (local + 1) * ppg,
  };
}

/** True when the K-core half of unit i is its left half (the half next to the black pin). */
export function kOnLeft(plan: PlateV3Plan, i: number): boolean {
  return pinPlace(plan, adjacentPins(plan, i).left).colour === 'K';
}

/** x range of the K and W core halves of unit i (offsets from its left edge): [x0, x1]. */
export function coreHalves(
  plan: PlateV3Plan,
  i: number,
): { K: [number, number]; W: [number, number] } {
  const u = plan.units[i];
  const g = plan.geometry;
  const h = g.uw / 2;
  const left: [number, number] = [u.x0, u.x0 + h];
  const right: [number, number] = [u.x0 + h, u.x0 + g.uw];
  return kOnLeft(plan, i) ? { K: left, W: right } : { K: right, W: left };
}
