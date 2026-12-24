// Stage 3C see-through test, one PLA plate: the layout, the single source for the plate generator
// (sims/s3c_plate_export.sim.ts), the photo readout, the synthetic photos and the forward model. No colour value.
// Registration: project/test-prints/s3c-seethrough/REGISTRATION.md. All lengths mm.

export type PieceMat =
  'clear' | 'blue' | 'orange' | 'cyan10' | 'cyan40' | 'white10';
export type Family = 'pure' | 'mixture' | 'reported';
export interface Piece {
  /** number on the boards and on the mask window */
  n: number;
  id: string;
  mat: PieceMat;
  /** thickness as laid flat (for mixtures: base plus body) */
  t: number;
  role: 'fit' | 'held-out' | 'reported';
  family: Family;
  /** footprint laid flat */
  size: [number, number];
  standing?: boolean;
}

/** Height of the Clear layer under a mixture: the slicer does not split the first layer of a mixed filament. */
export const BASE_MM = 0.2;
/** Height of the mixed body of a mixture tile. */
export const MIX_MM = 2;
export const TILE_MM = 20;

const piece = (
  n: number,
  id: string,
  mat: PieceMat,
  t: number,
  role: Piece['role'],
  extra: Partial<Piece> = {},
): Piece => ({
  n,
  id,
  mat,
  t,
  role,
  family:
    mat === 'clear' || mat === 'blue' || mat === 'orange' ? 'pure' : 'mixture',
  size: [TILE_MM, TILE_MM],
  ...extra,
});

export const PIECES: readonly Piece[] = [
  piece(1, 'clear-1', 'clear', 1, 'fit'),
  piece(2, 'clear-3', 'clear', 3, 'held-out'),
  piece(3, 'clear-6', 'clear', 6, 'fit'),
  piece(4, 'blue-1', 'blue', 1, 'fit'),
  piece(5, 'blue-2', 'blue', 2, 'held-out'),
  piece(6, 'blue-4', 'blue', 4, 'fit'),
  piece(7, 'orange-2', 'orange', 2, 'held-out'),
  piece(8, 'cyan10', 'cyan10', BASE_MM + MIX_MM, 'held-out'),
  piece(9, 'cyan40', 'cyan40', BASE_MM + MIX_MM, 'held-out'),
  piece(10, 'white10', 'white10', BASE_MM + MIX_MM, 'held-out'),
  // printed standing on its 22 x 3 mm edge, laid flat for photos; wider than a tile so it cannot be confused with tile 2
  piece(11, 'clear-standing-3', 'clear', 3, 'reported', {
    family: 'reported',
    size: [22, TILE_MM],
    standing: true,
  }),
];

/** Mixtures: share of the colour; the rest is Clear. */
export const MIXES: Record<
  string,
  { colour: 'cyan' | 'white'; share: number }
> = {
  cyan10: { colour: 'cyan', share: 0.1 },
  cyan40: { colour: 'cyan', share: 0.4 },
  white10: { colour: 'white', share: 0.1 },
};

/** Physical slot of each spool. */
export const SLOTS = {
  cyan: 1,
  orange: 2,
  blue: 3,
  black: 4,
  white: 5,
  clear: 6,
} as const;

export const BOARD_SIZE: [number, number] = [100, 60];
export const BOARD_K_T = 0.8;
export const BOARD_W_T = 1.2;
export const INLAY_T = 0.2;
/** Lower-left corner of the six tile places of a board (board frame: x right, y up), in reading order. */
export const PLACE_ORIGINS: [number, number][] = [
  [6, 35],
  [40, 35],
  [74, 35],
  [6, 7],
  [40, 7],
  [74, 7],
];
/** Outline around a place: clear distance to the tile and line width. */
export const OUTLINE_GAP = 1;
export const OUTLINE_W = 0.6;
/** Centres of the bare board windows used as references (board frame): in the two free columns between places. */
export const BOARD_REFS: [number, number][] = [
  [33, 45],
  [67, 45],
  [33, 17],
  [67, 17],
];
/** Side of every measured window, mm (tiles, board references). */
export const MEASURE_MM = 8;

export const MASK_SIZE: [number, number] = [112, 84];
export const MASK_T = 0.8;
export const WINDOW_MM = 12;
export const WINDOW_PITCH = 26;
const WIN_X = [0, 1, 2, 3].map((i) => 17 + i * WINDOW_PITCH);
const WIN_Y = [2, 1, 0].map((i) => 16 + i * WINDOW_PITCH);
/** Window centres in the mask frame (x right, y up), window 1 top left, in reading order; window 12 stays empty. */
export const WINDOWS: [number, number][] = WIN_Y.flatMap((y) =>
  WIN_X.map((x): [number, number] => [x, y]),
);
export const OPEN_WINDOW = 12;
/** Solid mask between four windows, clear of tiles and numbers: the veiling glare patches. */
export const BLOCKED: [number, number][] = [0, 1].flatMap((j) =>
  [0, 1, 2].map((i): [number, number] => [
    WIN_X[i] + WINDOW_PITCH / 2,
    WIN_Y[j] - WINDOW_PITCH / 2,
  ]),
);
export const BLOCKED_MM = 4;

/** Piece centres on the print bed, relative to the bed centre; numbered in reading order. */
export function bedSpot(n: number): [number, number] {
  const i = n - 1;
  return [20 + (i % 4) * 27, 96 - Math.floor(i / 4) * 27];
}
export const BED_MASK: [number, number] = [-60, 70];
export const BED_BOARD_K: [number, number] = [-57, -6];
export const BED_BOARD_W: [number, number] = [57, -6];

/**
 * Which tile lies on which board place in a front-lit photo. Layout A: tiles 1 to 6 on black places 1 to 6 and
 * tiles 7 to 11 on white places 7 to 11. Layout B: the two groups swap boards.
 */
export function boardPlacement(
  layout: 'A' | 'B',
): { board: 'K' | 'W'; place: number; tile: number }[] {
  return PIECES.map((p) => {
    const first = p.n <= 6;
    const board = first === (layout === 'A') ? 'K' : 'W';
    return { board, place: (p.n - 1) % 6, tile: p.n };
  });
}
