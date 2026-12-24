// Closed meshes of the 3C see-through plate: rectilinear solids from a cell predicate (boards with flush inlaid outlines
// and numbers, the mask with windows), so inlay and board never overlap.
import {
  BOARD_SIZE,
  INLAY_T,
  MASK_SIZE,
  OUTLINE_GAP,
  OUTLINE_W,
  PLACE_ORIGINS,
  TILE_MM,
  WINDOWS,
  WINDOW_MM,
} from './s3cPlate';

export interface Mesh {
  v: [number, number, number][];
  t: [number, number, number][];
}
export interface Box2 {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const uniq = (v: number[]) =>
  [...new Set(v.map((x) => Math.round(x * 1000) / 1000))].sort((a, b) => a - b);

/**
 * The boundary of the union of the cells of the grid xs x ys x zs for which `solid` holds (tested at the cell centre),
 * outward wound, with shared vertices.
 */
export function cellsMesh(
  xs: number[],
  ys: number[],
  zs: number[],
  solid: (x: number, y: number, z: number) => boolean,
): Mesh {
  const axes = [uniq(xs), uniq(ys), uniq(zs)];
  const [nx, ny, nz] = axes.map((a) => a.length - 1);
  const mid = (a: number, i: number) => (axes[a][i] + axes[a][i + 1]) / 2;
  const full = new Uint8Array(nx * ny * nz);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++)
      for (let k = 0; k < nz; k++)
        full[(i * ny + j) * nz + k] = solid(mid(0, i), mid(1, j), mid(2, k))
          ? 1
          : 0;
  const at = (i: number, j: number, k: number) =>
    i >= 0 && j >= 0 && k >= 0 && i < nx && j < ny && k < nz
      ? full[(i * ny + j) * nz + k]
      : 0;
  const mesh: Mesh = { v: [], t: [] };
  const ids = new Map<string, number>();
  const vid = (p: number[]) => {
    const key = p.join(',');
    let n = ids.get(key);
    if (n === undefined) {
      n = mesh.v.length;
      mesh.v.push([axes[0][p[0]], axes[1][p[1]], axes[2][p[2]]]);
      ids.set(key, n);
    }
    return n;
  };
  const cell = [0, 0, 0];
  for (cell[0] = 0; cell[0] < nx; cell[0]++)
    for (cell[1] = 0; cell[1] < ny; cell[1]++)
      for (cell[2] = 0; cell[2] < nz; cell[2]++) {
        if (!at(cell[0], cell[1], cell[2])) continue;
        for (let a = 0; a < 3; a++)
          for (const side of [0, 1]) {
            const nb = [...cell];
            nb[a] += side ? 1 : -1;
            if (at(nb[0], nb[1], nb[2])) continue;
            const b = (a + 1) % 3;
            const c = (a + 2) % 3;
            const quad = [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ].map(([db, dc]) => {
              const p = [...cell];
              p[a] += side;
              p[b] += db;
              p[c] += dc;
              return vid(p);
            });
            if (!side) quad.reverse();
            mesh.t.push(
              [quad[0], quad[1], quad[2]],
              [quad[0], quad[2], quad[3]],
            );
          }
      }
  return mesh;
}

const inBox = (b: Box2, x: number, y: number) =>
  x > b.x0 && x < b.x1 && y > b.y0 && y < b.y1;

/** Seven-segment digits (segments overlap at their ends, so the union has no corner-only contacts). */
const SEGMENTS = [
  'abcdef',
  'bc',
  'abged',
  'abgcd',
  'fgbc',
  'afgcd',
  'afgedc',
  'abc',
  'abcdefg',
  'abcdfg',
];
export const DIGIT = { w: 2, h: 4, s: 0.5, space: 0.5 };
export function numberBoxes(n: number, x: number, y: number): Box2[] {
  const { w, h, s, space } = DIGIT;
  const seg: Record<string, [number, number, number, number]> = {
    a: [0, h - s, w, h],
    g: [0, h / 2 - s / 2, w, h / 2 + s / 2],
    d: [0, 0, w, s],
    f: [0, h / 2 - s / 2, s, h],
    b: [w - s, h / 2 - s / 2, w, h],
    e: [0, 0, s, h / 2 + s / 2],
    c: [w - s, 0, w, h / 2 + s / 2],
  };
  return [...String(n)].flatMap((d, i) =>
    [...SEGMENTS[Number(d)]].map((k) => {
      const [a, b, c, e] = seg[k];
      const dx = x + i * (w + space);
      return { x0: dx + a, y0: y + b, x1: dx + c, y1: y + e };
    }),
  );
}
export const numberWidth = (n: number) =>
  String(n).length * (DIGIT.w + DIGIT.space) - DIGIT.space;

/** Inlaid shapes of a board: outlines of its six places and their numbers (first .. first + 5). */
export function boardInlay(first: number): Box2[] {
  return PLACE_ORIGINS.flatMap(([x, y], i) => {
    const o = OUTLINE_GAP + OUTLINE_W;
    const [x0, y0, x1, y1] = [x - o, y - o, x + TILE_MM + o, y + TILE_MM + o];
    const n = first + i;
    return [
      { x0, y0, x1, y1: y0 + OUTLINE_W },
      { x0, y0: y1 - OUTLINE_W, x1, y1 },
      { x0, y0, x1: x0 + OUTLINE_W, y1 },
      { x0: x1 - OUTLINE_W, y0, x1, y1 },
      // below the outline, centred
      ...numberBoxes(
        n,
        x + TILE_MM / 2 - numberWidth(n) / 2,
        y0 - DIGIT.h - 0.6,
      ),
    ];
  });
}

/** Numbers left of each mask window (the empty window too). */
export function maskInlay(): Box2[] {
  return WINDOWS.flatMap(([x, y], i) =>
    numberBoxes(
      i + 1,
      x - TILE_MM / 2 - 0.8 - numberWidth(i + 1),
      y - DIGIT.h / 2,
    ),
  );
}

const windowBoxes = (): Box2[] =>
  WINDOWS.map(([x, y]) => ({
    x0: x - WINDOW_MM / 2,
    y0: y - WINDOW_MM / 2,
    x1: x + WINDOW_MM / 2,
    y1: y + WINDOW_MM / 2,
  }));

/** A plate of thickness t with flush inlays (top INLAY_T) and, for the mask, through windows: its two bodies. */
export function inlaidPlate(
  size: [number, number],
  t: number,
  inlay: Box2[],
  holes: Box2[],
): { body: Mesh; inlay: Mesh } {
  const all = [...inlay, ...holes];
  const xs = [0, size[0], ...all.flatMap((b) => [b.x0, b.x1])];
  const ys = [0, size[1], ...all.flatMap((b) => [b.y0, b.y1])];
  const zs = [0, t - INLAY_T, t];
  const hole = (x: number, y: number) => holes.some((b) => inBox(b, x, y));
  const inked = (x: number, y: number, z: number) =>
    z > t - INLAY_T && inlay.some((b) => inBox(b, x, y));
  return {
    body: cellsMesh(xs, ys, zs, (x, y, z) => !hole(x, y) && !inked(x, y, z)),
    inlay: cellsMesh(xs, ys, zs, (x, y, z) => !hole(x, y) && inked(x, y, z)),
  };
}

export const boardPlate = (first: number, t: number) =>
  inlaidPlate(BOARD_SIZE, t, boardInlay(first), []);
export const maskPlate = (t: number) =>
  inlaidPlate(MASK_SIZE, t, maskInlay(), windowBoxes());

export function boxMesh(x: number, y: number, z0: number, z1: number): Mesh {
  return cellsMesh([0, x], [0, y], [z0, z1], () => true);
}
