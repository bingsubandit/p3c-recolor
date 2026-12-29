// The shells of a model as the peel pairs them: one per part id, closed or not, and which way it is wound.
import { isClosedMesh } from './threemf/load';
import type { LoadedModel } from './types';

export interface Shells {
  /** shell index per triangle */
  of: Uint32Array;
  closed: boolean[];
  /** a closed shell wound inwards: its front faces are the exits */
  inward: boolean[];
  /** volume and surface of a closed shell, mm3 and mm2; 0 when open */
  volume: number[];
  area: number[];
}

const cache = new WeakMap<Float32Array, Shells>();

export function shellsOf(
  model: Pick<LoadedModel, 'positions' | 'partIds'>,
): Shells {
  const hit = cache.get(model.positions);
  if (hit) return hit;
  const p = model.positions;
  const n = p.length / 9;
  const of = new Uint32Array(n);
  const index = new Map<number, number>();
  const tris: number[][] = [];
  for (let i = 0; i < n; i++) {
    const id = model.partIds?.[i] ?? 0;
    let k = index.get(id);
    if (k === undefined) {
      k = tris.length;
      index.set(id, k);
      tris.push([]);
    }
    of[i] = k;
    tris[k].push(i);
  }
  const closed: boolean[] = [];
  const inward: boolean[] = [];
  const volumes: number[] = [];
  const areas: number[] = [];
  for (const list of tris) {
    const verts = new Float64Array(list.length * 9);
    list.forEach((t, k) => verts.set(p.subarray(t * 9, t * 9 + 9), k * 9));
    const whole = isClosedMesh({
      verts,
      tris: Int32Array.from({ length: list.length * 3 }, (_, k) => k),
    } as Parameters<typeof isClosedMesh>[0]);
    closed.push(whole);
    // signed volume about the first corner: negative when the normals point in
    let volume = 0;
    // twice the surface
    let area = 0;
    for (let t = 0; whole && t < list.length; t++) {
      const [a, b, c] = [0, 3, 6].map((o) =>
        [0, 1, 2].map((k) => verts[t * 9 + o + k] - verts[k]),
      );
      area += Math.hypot(
        (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
      );
      volume +=
        a[0] * (b[1] * c[2] - b[2] * c[1]) +
        a[1] * (b[2] * c[0] - b[0] * c[2]) +
        a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    inward.push(volume < 0);
    // `volume` is six times the body's, `area` twice its surface
    volumes.push(Math.abs(volume) / 6);
    areas.push(area / 2);
  }
  const out = { of, closed, inward, volume: volumes, area: areas };
  cache.set(model.positions, out);
  return out;
}
