// Where the objects of the open project lie: the same places the export gives them (lib/threemf/exportCore.ts).
import type { LoadedModel } from '../types';
import {
  boxOf,
  placeObjects,
  plateCount,
  plateOrigin,
  plateSettings,
  type Step,
} from './position';
import { isShare } from './share';

export interface PlacedBox {
  plate: number;
  /** added to the object's own coordinates to put it there (plate origin included), mm */
  dx: number;
  dy: number;
  /** its box where it lies: min and max corner */
  lo: [number, number, number];
  hi: [number, number, number];
}

export interface Layout {
  /** by object, in list order; only as far as the models are known (an object depends on those before it) */
  objects: PlacedBox[];
  /** origin of every plate, relative to the first one's */
  plates: [number, number][];
}

const boxes = new WeakMap<Float32Array, ReturnType<typeof boxOf>>();
const zMins = new WeakMap<Float32Array, number>();

function boxAt(positions: Float32Array) {
  let b = boxes.get(positions);
  if (!b) {
    boxes.set(positions, (b = boxOf(positions)));
    let z = Infinity;
    for (let i = 2; i < positions.length; i += 3)
      if (positions[i] < z) z = positions[i];
    zMins.set(positions, Number.isFinite(z) ? z : 0);
  }
  return { ...b, z: zMins.get(positions)! };
}

// the last layout's steps: models become known one by one, and each time the same list is placed again
let last: { bed: string; steps: Step[] } = { bed: '', steps: [] };

const NONE: Layout = { objects: [], plates: [[0, 0]] };

/**
 * The layout of a project of several objects: `models` as they lie (turned), undefined while one is not known yet;
 * `settings` the printer template's project settings. One whole model keeps its place in its file: no layout.
 */
export function layoutOf(
  models: readonly (LoadedModel | undefined | null)[],
  settings: Record<string, unknown>,
): Layout {
  if (models.length < 2 && !(models[0] && isShare(models[0]))) return NONE;
  const known: ReturnType<typeof boxAt>[] = [];
  for (const m of models) {
    if (!m) break;
    known.push(boxAt(m.positions));
  }
  if (!known.length) return NONE;
  const bed = plateSettings(settings);
  const key = JSON.stringify(bed);
  if (last.bed !== key) last = { bed: key, steps: [] };
  const places = placeObjects(known, bed, last.steps);
  const n = plateCount(places);
  const plates = Array.from({ length: n }, (_, i) => plateOrigin(i, n, bed));
  return {
    plates,
    objects: places.map((p, i) => {
      const b = known[i];
      const [ox, oy] = plates[p.plate];
      const x = ox + p.x,
        y = oy + p.y;
      return {
        plate: p.plate,
        dx: x - b.x,
        dy: y - b.y,
        lo: [x, y, b.z],
        hi: [x + b.w, y + b.d, b.z + b.h],
      };
    }),
  };
}
