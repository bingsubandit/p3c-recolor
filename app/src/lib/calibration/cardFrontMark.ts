// The word FRONT, so that the side to photograph cannot be mistaken (the two faces of the card look alike). A thin
// tab in front of the foot with raised letters, in the foot's filament: it lies wholly below the top of the foot, so
// seen from the front it hides no cell or strip and adds nothing the card detector reads; no supports.
import type { Soup } from '../strip';
import { CARD } from './cardGeometry';

/** 5 rows each; no two filled squares touch at a corner only (the mesh stays a closed manifold). */
const GLYPHS: readonly (readonly string[])[] = [
  ['XXX', 'X..', 'XXX', 'X..', 'X..'],
  ['XXXX', 'X..X', 'XXXX', 'X.X.', 'X.XX'],
  ['XXXX', 'X..X', 'X..X', 'X..X', 'XXXX'],
  ['X...X', 'XX..X', 'XXX.X', 'X.XXX', 'X..XX'],
  ['XXX', '.X.', '.X.', '.X.', '.X.'],
];

/** The letters on their grid, one square of margin and one between letters; row 0 is the far (upper) row. */
export function markGrid(): boolean[][] {
  return Array.from({ length: 7 }, (_, r) => [
    false,
    ...GLYPHS.flatMap((g) => [
      ...[...(g[r - 1] ?? '.'.repeat(g[0].length))].map((c) => c === 'X'),
      false,
    ]),
  ]);
}

/**
 * Adds the tab as one closed part: a height field on the grid (tab height, raised for the letters), its far edge on
 * the foot's front edge at `yFoot`, centred on x = `cx`.
 */
export function addFrontMark(
  s: Soup,
  cx: number,
  yFoot: number,
  state: number,
) {
  const grid = markGrid();
  const ny = grid.length,
    nx = grid[0].length;
  const q = CARD.markSquare;
  const x = (i: number) => cx + (i - nx / 2) * q;
  const y = (j: number) => yFoot - (ny - j) * q;
  // j counts away from the front, grid rows from the top of the letters
  const h = (i: number, j: number) =>
    i < 0 || j < 0 || i >= nx || j >= ny
      ? 0
      : CARD.markTab + (grid[ny - 1 - j][i] ? CARD.markLetter : 0);
  type P = [number, number, number];
  const quad = (a: P, b: P, c: P, d: P) => {
    s.add(a, b, c, state);
    s.add(a, c, d, state);
  };
  s.begin('front mark', state);
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const x0 = x(i),
        x1 = x(i + 1),
        y0 = y(j),
        y1 = y(j + 1);
      const z = h(i, j);
      quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]);
      quad([x0, y0, 0], [x0, y1, 0], [x1, y1, 0], [x1, y0, 0]);
      // a wall towards every lower neighbour, from its height to this one, facing it
      const sides: [number, number, P, P][] = [
        [i, j - 1, [x0, y0, 0], [x1, y0, 0]],
        [i + 1, j, [x1, y0, 0], [x1, y1, 0]],
        [i, j + 1, [x1, y1, 0], [x0, y1, 0]],
        [i - 1, j, [x0, y1, 0], [x0, y0, 0]],
      ];
      for (const [ni, nj, a, b] of sides) {
        const low = h(ni, nj);
        if (low < z)
          quad(
            [a[0], a[1], low],
            [b[0], b[1], low],
            [b[0], b[1], z],
            [a[0], a[1], z],
          );
      }
    }
}
