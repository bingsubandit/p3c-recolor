/**
 * How the peeled 3D view composes one ray (project/research/transparent-preview-2026-12.md, section 4): the crossings
 * of a ray front to back become a colour that adds in front of the background, and a transmittance of the background.
 * The shader of components/viewerPeel.ts does the same; this form is what tests and the scene simulation read.
 */
import type { RGB } from './color';
import { slabLookup, type SlabTable } from './lightmodel/v2/slabNodes';

/** One crossing of a surface. */
export interface PeelLayer {
  /** distance along the ray, mm */
  dist: number;
  part: number;
  /** the ray enters the part here */
  front: boolean;
  /** cosine between ray and face normal */
  cos: number;
  row: PeelRow;
  /** lighting of this face, 1 = faces the light */
  shade?: number;
}

export interface PeelRow {
  table: SlabTable;
  /** absorption of the recipe per channel, 1/mm: what the infill takes */
  mua: RGB;
  n: number;
  /** faded: another row is highlighted */
  dim?: boolean;
}

export interface PeelPart {
  /** 100 % infill: the whole path through it is one slab */
  solid: boolean;
  /** a closed shell: its entries and exits pair */
  closed: boolean;
}

export interface PeelPrint {
  /** wall depth, mm */
  wall: number;
  /** sparse infill density, 0..1 */
  infill: number;
}

/** Cosine of the refracted ray inside a surface of index n (n <= 1: no refraction). */
export const insideCos = (cos: number, n: number): number =>
  n > 1 ? Math.sqrt(1 - (1 - cos * cos) / (n * n)) : cos;

/** The other crossing of layer i's part: its exit after an entry, its entry before an exit; -1 without one. */
export function partner(
  layers: readonly PeelLayer[],
  i: number,
  closed: boolean,
): number {
  if (!closed) return -1;
  const l = layers[i];
  const step = l.front ? 1 : -1;
  for (let k = i + step; k >= 0 && k < layers.length; k += step)
    if (layers[k].part === l.part && layers[k].front !== l.front) return k;
  return -1;
}

/** The wall a crossing goes through, mm: the refracted slant of the wall, at most half the way to its partner. */
function wallPath(
  layers: readonly PeelLayer[],
  i: number,
  parts: readonly PeelPart[],
  print: PeelPrint,
): number {
  const l = layers[i];
  const slant = print.wall / insideCos(l.cos, l.row.n);
  const k = partner(layers, i, parts[l.part].closed);
  return k < 0 ? slant : Math.min(slant, Math.abs(layers[k].dist - l.dist) / 2);
}

/**
 * `color` adds in front of the background, `through` multiplies it (both per channel, `color` in reflectance units).
 * A walled part is wall, infill, wall; a solid part is one slab of the whole path, taken at its entry; an unpaired
 * crossing is a wall without infill. The medium between two crossings is that of the last entered part that is still
 * open (a part inside another replaces it, as when printed).
 */
export function composeRay(
  layers: readonly PeelLayer[],
  parts: readonly PeelPart[],
  print: PeelPrint,
  fade?: { to: RGB; share: number },
): { color: RGB; through: RGB } {
  const color: RGB = [0, 0, 0];
  const through: RGB = [1, 1, 1];
  layers.forEach((l, i) => {
    const part = parts[l.part];
    const k = partner(layers, i, part.closed);
    if (!(part.solid && k >= 0 && !l.front)) {
      const mm =
        part.solid && k >= 0
          ? layers[k].dist - l.dist
          : wallPath(layers, i, parts, print);
      const s = slabLookup(l.row.table, mm);
      // a highlighted row's others fade as the opaque regions do (equal to them where nothing passes)
      const f = l.row.dim && fade ? fade.share : 0;
      for (let c = 0; c < 3; c++) {
        const r = s.r[c] * (l.shade ?? 1);
        color[c] += through[c] * (f ? r * (1 - f) + fade!.to[c] * f : r);
        through[c] *= s.t[c] * (1 - f);
      }
    }
    if (i + 1 >= layers.length) return;
    for (let j = i; j >= 0; j--) {
      const e = layers[j];
      if (!e.front) continue;
      const out = partner(layers, j, parts[e.part].closed);
      if (out <= i) continue;
      if (parts[e.part].solid) return;
      const from = Math.max(l.dist, e.dist + wallPath(layers, j, parts, print));
      const to = Math.min(
        layers[i + 1].dist,
        layers[out].dist - wallPath(layers, out, parts, print),
      );
      if (to > from)
        for (let c = 0; c < 3; c++)
          through[c] *= Math.exp(-e.row.mua[c] * (to - from) * print.infill);
      return;
    }
  });
  return { color, through };
}
