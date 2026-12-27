// Whether objects of one file fit together there, so that printed apart they are not what the file shows
// (project/tracker.md U.19). Seen from above: two footprints within one nozzle width of each other. An object whose
// footprint keeps that distance from another's can be lifted past it: it is not stacked on, set into or through it.
import { isShare } from './share';
import type { PlacedObject } from './scene';
import { boxOf } from './position';

/**
 * Cells of this size are compared with their neighbours. Two points closer than one cell lie in the same or
 * neighbouring cells, so every pair closer than 0.4 mm is found; points of neighbouring cells are at most two cell
 * diagonals apart, so none further than 0.8 * sqrt(2) = 1.13 mm is.
 */
const CELL = 0.4;

interface Footprint {
  /** first cell in x and y, and the number of cells */
  i: number;
  j: number;
  w: number;
  d: number;
  cells: Uint8Array;
}

const footprints = new WeakMap<Float32Array, Footprint>();
const bounds = new WeakMap<Float32Array, ReturnType<typeof boxOf>>();

function boundsOf(p: Float32Array) {
  let b = bounds.get(p);
  if (!b) bounds.set(p, (b = boxOf(p)));
  return b;
}

/** The cells the triangles seen from above reach into; a triangle on edge is a segment and counts too. */
function footprintOf(p: Float32Array): Footprint {
  let f = footprints.get(p);
  if (f) return f;
  const b = boundsOf(p);
  const i = Math.floor(b.x / CELL),
    j = Math.floor(b.y / CELL);
  const w = Math.floor((b.x + b.w) / CELL) - i + 1,
    d = Math.floor((b.y + b.d) / CELL) - j + 1;
  const cells = new Uint8Array(w * d);
  for (let t = 0; t < p.length; t += 9) {
    const y0 = Math.min(p[t + 1], p[t + 4], p[t + 7]),
      y1 = Math.max(p[t + 1], p[t + 4], p[t + 7]);
    for (let r = Math.floor(y0 / CELL); r <= Math.floor(y1 / CELL); r++) {
      // the triangle cut to this row of cells is convex: it reaches every cell between its ends in x
      const lo = r * CELL,
        hi = lo + CELL;
      let x0 = Infinity,
        x1 = -Infinity;
      for (let k = 0; k < 9; k += 3) {
        const ax = p[t + k],
          ay = p[t + k + 1],
          bx = p[t + ((k + 3) % 9)],
          by = p[t + ((k + 4) % 9)];
        if (ay >= lo && ay <= hi) {
          x0 = Math.min(x0, ax);
          x1 = Math.max(x1, ax);
        }
        for (const y of [lo, hi])
          if (ay < y !== by < y) {
            const x = ax + ((bx - ax) * (y - ay)) / (by - ay);
            x0 = Math.min(x0, x);
            x1 = Math.max(x1, x);
          }
      }
      if (x1 < x0) continue;
      const row = (r - j) * w - i;
      cells.fill(
        1,
        row + Math.floor(x0 / CELL),
        row + Math.floor(x1 / CELL) + 1,
      );
    }
  }
  footprints.set(p, (f = { i, j, w, d, cells }));
  return f;
}

const known = new WeakMap<Float32Array, WeakMap<Float32Array, boolean>>();

function compare(a: Float32Array, b: Float32Array): boolean {
  const p = boundsOf(a),
    q = boundsOf(b);
  // boxes first: footprints further apart than the reach of the cells cannot meet
  if (
    p.x > q.x + q.w + 3 * CELL ||
    q.x > p.x + p.w + 3 * CELL ||
    p.y > q.y + q.d + 3 * CELL ||
    q.y > p.y + p.d + 3 * CELL
  )
    return false;
  const f = footprintOf(a),
    g = footprintOf(b);
  // the cells of f that are a neighbour of g's box
  const i0 = Math.max(f.i, g.i - 1),
    i1 = Math.min(f.i + f.w, g.i + g.w + 1),
    j0 = Math.max(f.j, g.j - 1),
    j1 = Math.min(f.j + f.d, g.j + g.d + 1);
  for (let j = j0; j < j1; j++)
    for (let i = i0; i < i1; i++) {
      if (!f.cells[(j - f.j) * f.w + i - f.i]) continue;
      for (let dj = -1; dj <= 1; dj++) {
        const y = j + dj - g.j;
        if (y < 0 || y >= g.d) continue;
        for (let di = -1; di <= 1; di++) {
          const x = i + di - g.i;
          if (x >= 0 && x < g.w && g.cells[y * g.w + x]) return true;
        }
      }
    }
  return false;
}

/** Whether the footprints of two sets of triangles (9 numbers each) come within a nozzle width of each other. */
export function touching(a: Float32Array, b: Float32Array): boolean {
  let of = known.get(a);
  if (!of) known.set(a, (of = new WeakMap()));
  let is = of.get(b);
  if (is === undefined) of.set(b, (is = compare(a, b)));
  return is;
}

/**
 * "Body and Inlay print apart": the objects split from one file that fit together there, while both are on the plate.
 * null: none. Places are the file's, so turning or moving an object changes nothing.
 */
export function apartNote(objects: readonly PlacedObject[]): string | null {
  const shares = objects.filter((o) => isShare(o.source.loaded));
  const hit = new Set<number>();
  for (let a = 0; a < shares.length; a++)
    for (let b = a + 1; b < shares.length; b++) {
      const s = shares[a].source,
        t = shares[b].source;
      // two shares of one item are one object twice, not two that fit together
      if (s.files !== t.files || s === t) continue;
      if (hit.has(a) && hit.has(b)) continue;
      if (touching(s.loaded.positions, t.loaded.positions)) {
        hit.add(a);
        hit.add(b);
      }
    }
  const names = [...hit].sort((a, b) => a - b).map((i) => shares[i].name);
  if (!names.length) return null;
  return names.length === 2
    ? `${names[0]} and ${names[1]} print apart`
    : `${names[0]}, ${names[1]} and ${names.length - 2} more print apart`;
}
