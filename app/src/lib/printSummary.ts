// Print summary data of the inspector that exists before the print estimates (step 3): how the filaments are
// shared over the coloured surface, and how many filament changes each layer needs. Both are estimates from
// the palette and the mesh, not a slicer's numbers; time, weight and layer count come with the estimates.
import type { Recipe } from './types';

export interface FilamentShare {
  slot: number;
  /** share of the coloured surface printed in this filament, 0..1 (sums to 1 over the slots) */
  share: number;
}

/**
 * Share of each filament over the model's surface: a colour of area share a printed as a mix with ratios r adds
 * a * r to each of its filaments. Surface, not volume: the weight in grams (step 3) replaces it.
 */
export function filamentShares(
  recipes: Record<number, Recipe>,
  areas: Record<number, number>,
): FilamentShare[] {
  const by = new Map<number, number>();
  let total = 0;
  for (const [k, a] of Object.entries(areas)) {
    const r = recipes[+k];
    if (!r || !(a > 0)) continue;
    r.slots.forEach((s, i) => {
      by.set(s, (by.get(s) ?? 0) + a * r.ratios[i]);
    });
    total += a;
  }
  if (!(total > 0)) return [];
  return [...by.entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([slot, v]) => ({ slot, share: v / total }));
}

export interface LayerSwitches {
  /** filament changes needed inside each layer, bottom layer first */
  perLayer: Uint16Array;
  total: number;
  /** mean over the layers */
  mean: number;
  max: number;
}

/**
 * Filament changes per layer, estimated from the mesh: a layer prints every filament of every colour that has a
 * triangle in its height range, and needs one change fewer than that many filaments. A lower bound: the change
 * between layers is not counted. `positions` is the render mesh (9 numbers per triangle, z up), `states` the
 * source extruder per triangle (0 = `fallback`), `recipes` the mix per extruder.
 */
export function switchesPerLayer(
  positions: Float32Array,
  states: ArrayLike<number>,
  fallback: number,
  recipes: Record<number, Recipe>,
  layerHeight: number,
): LayerSwitches {
  const n = states.length;
  const empty: LayerSwitches = {
    perLayer: new Uint16Array(0),
    total: 0,
    mean: 0,
    max: 0,
  };
  if (!n || !(layerHeight > 0)) return empty;
  let zmin = Infinity,
    zmax = -Infinity;
  for (let i = 0; i < n; i++) {
    const o = i * 9;
    for (let k = 2; k < 9; k += 3) {
      const z = positions[o + k];
      if (z < zmin) zmin = z;
      if (z > zmax) zmax = z;
    }
  }
  const layers = Math.max(1, Math.ceil((zmax - zmin) / layerHeight - 1e-6));
  // a mask per extruder: bit (slot - 1) for every filament of its mix (slots 1..32 as in Studio)
  const masks = new Map<number, number>();
  for (const [k, r] of Object.entries(recipes)) {
    let m = 0;
    for (const s of r.slots) if (s >= 1 && s <= 32) m |= 1 << (s - 1);
    masks.set(+k, m >>> 0);
  }
  const seen = new Uint32Array(layers);
  for (let i = 0; i < n; i++) {
    const m = masks.get(states[i] || fallback);
    if (!m) continue;
    const o = i * 9;
    const z0 = Math.min(positions[o + 2], positions[o + 5], positions[o + 8]);
    const z1 = Math.max(positions[o + 2], positions[o + 5], positions[o + 8]);
    const a = Math.max(0, Math.floor((z0 - zmin) / layerHeight + 1e-6));
    const b = Math.min(
      layers - 1,
      Math.max(a, Math.ceil((z1 - zmin) / layerHeight - 1e-6) - 1),
    );
    for (let l = a; l <= b; l++) seen[l] |= m;
  }
  const perLayer = new Uint16Array(layers);
  let total = 0,
    max = 0;
  for (let l = 0; l < layers; l++) {
    let v = seen[l],
      c = 0;
    while (v) {
      v &= v - 1;
      c++;
    }
    const s = Math.max(0, c - 1);
    perLayer[l] = s;
    total += s;
    if (s > max) max = s;
  }
  return { perLayer, total, mean: total / layers, max };
}
