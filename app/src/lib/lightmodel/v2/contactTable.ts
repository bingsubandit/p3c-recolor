/**
 * A see-through layer in optical contact with an opaque ground, as printed on it (no air between): the colour seen is
 *   r0 + a rho / (1 - b rho)
 * for a ground of reflectance rho (the adding equation; Saunderson's correction is its case without a layer). r0: over
 * black; a: in through the layer and out again; b: what the layer and its surface send back to the ground. The three
 * come from adding-doubling at three reflectances.
 */
import type { RGB } from '../../color';
import { adValue } from './ad';
import {
  SLAB_NODES,
  slabIndex,
  slabInput,
  type SlabOptics,
  slabThickness,
} from './slabTable';

export interface ContactTable {
  /** SLAB_NODES x 3 (node, channel) */
  r0: Float32Array;
  a: Float32Array;
  b: Float32Array;
}

const over = (o: SlabOptics, mm: number, c: number, r: number) => {
  const i = slabInput(o, mm, c, 'r');
  return adValue({
    ...i,
    geometry: { ...i.geometry, backing: { kind: 'lambert', r } },
  }).value;
};

export function contactAt(o: SlabOptics, mm: number, c: number) {
  const d = Math.max(mm, 1e-9);
  const r0 = over(o, d, c, 0);
  const one = over(o, d, c, 1) - r0;
  const half = over(o, d, c, 0.5) - r0;
  // one = a / (1 - b), half = a / (2 - b)
  const b = one > 1e-9 ? Math.max(0, (one - 2 * half) / (one - half)) : 0;
  return { r0, a: one * (1 - b), b };
}

export function computeContactTable(o: SlabOptics): ContactTable {
  const t: ContactTable = {
    r0: new Float32Array(SLAB_NODES * 3),
    a: new Float32Array(SLAB_NODES * 3),
    b: new Float32Array(SLAB_NODES * 3),
  };
  for (let k = 0; k < SLAB_NODES; k++)
    for (let c = 0; c < 3; c++) {
      const v = contactAt(o, slabThickness(k), c);
      t.r0[k * 3 + c] = v.r0;
      t.a[k * 3 + c] = v.a;
      t.b[k * 3 + c] = v.b;
    }
  return t;
}

/** The three at any thickness, linear between the nodes. */
export function contactLookup(t: ContactTable, mm: number) {
  const x = slabIndex(mm);
  const k = Math.min(SLAB_NODES - 2, Math.floor(x));
  const f = x - k;
  const at = (v: Float32Array) =>
    [0, 1, 2].map(
      (c) => v[k * 3 + c] * (1 - f) + v[(k + 1) * 3 + c] * f,
    ) as RGB;
  return { r0: at(t.r0), a: at(t.a), b: at(t.b) };
}
