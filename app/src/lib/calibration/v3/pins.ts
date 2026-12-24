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

/** Width of a pin of the given colour, mm. */
export const pinWidth = (
  g: { pinwK: number; pinwW: number },
  c: PinColour,
): number => (c === 'K' ? g.pinwK : g.pinwW);

export interface RowOffsets {
  /** Per pin: left edge from the left edge of the row's first pin, and width. */
  pins: { x: number; w: number; colour: PinColour }[];
  /** Left edge of every unit from the same origin. */
  units: number[];
  /** Length of the row (first pin edge to last pin edge). */
  length: number;
}

/** Positions along a row of n units: pins (widths by colour) in the gaps and at both ends, units between them. */
export function rowOffsets(
  g: { pinwK: number; pinwW: number; uw: number },
  layout: PinLayout,
  n: number,
): RowOffsets {
  const cols = pinColours(layout, n);
  const ppg = pinsPerGap(layout);
  const pins: RowOffsets['pins'] = [];
  const units: number[] = [];
  let x = 0;
  cols.forEach((c, k) => {
    const w = pinWidth(g, c);
    pins.push({ x, w, colour: c });
    x += w;
    // a unit follows the last pin of every gap except the final one
    if (k % ppg === ppg - 1 && k < cols.length - 1) {
      units.push(x);
      x += g.uw;
    }
  });
  return { pins, units, length: x };
}

export interface PinPlace {
  piece: number;
  /** Index within the piece. */
  local: number;
  colour: PinColour;
  /** Width of the pin, mm. */
  w: number;
  /** Left edge, mm (plate coordinates). */
  x0: number;
  /** Front face y of the units of the piece. */
  y0: number;
}

/** Where pin k (global index) stands. */
export function pinPlace(plan: PlateV3Plan, k: number): PinPlace {
  const g = plan.geometry;
  for (let p = 0; p < plan.pieces.length; p++) {
    const pc = plan.pieces[p];
    if (pc.kind !== 'row' || k < pc.pinFirst || k >= pc.pinFirst + pc.pinCount)
      continue;
    const local = k - pc.pinFirst;
    const first = plan.units[pc.units[0]];
    const off = rowOffsets(g, g.pinLayout, pc.units.length);
    const pin = off.pins[local];
    return {
      piece: p,
      local,
      colour: pin.colour,
      w: pin.w,
      x0: first.x0 - off.units[0] + pin.x,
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
