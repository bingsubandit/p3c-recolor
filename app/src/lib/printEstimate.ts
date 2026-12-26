// Print estimates of an export: layers, filament changes, grams per filament and print time, from the model's
// mesh, the recipes and the printer template's process settings. Method and every constant: docs/print-estimates.md.
// Bambu Studio (AGPL) is used as a black box: its slices are the reference the constants were checked against, no
// code is taken from it. Pure and DOM-free: the numbers can be tested against committed slicer outputs.
import { TOP_MID, TOP_PAINT } from './topFaceRule';
import { recipeKey } from './recipeKey';
import type { Recipe } from './types';

/** Process and machine settings the estimate reads, from the printer template's project settings. */
export interface Process {
  layerHeight: number;
  firstLayerHeight: number;
  wallLoops: number;
  infillDensity: number;
  topLayers: number;
  bottomLayers: number;
  /** layers a painted top (bottom) face colours below (above) itself: `top_color_penetration_layers` */
  topColourLayers: number;
  bottomColourLayers: number;
  outerWidth: number;
  innerWidth: number;
  infillWidth: number;
  solidWidth: number;
  outerSpeed: number;
  innerSpeed: number;
  infillSpeed: number;
  solidSpeed: number;
  topSpeed: number;
  /** first layer: walls at `initial_layer_speed`, fills at `initial_layer_infill_speed`, line width `initial_layer_line_width` */
  firstSpeed: number;
  firstInfillSpeed: number;
  firstWidth: number;
  /** filament_max_volumetric_speed, mm3/s, per physical slot (index slot - 1) */
  maxFlow: number[];
  /** filament_density, g/cm3, per physical slot */
  density: number[];
  /** filament_flow_ratio per physical slot: the filament pushed per geometric volume */
  flowRatio: number[];
  /** `slow_down_layer_time`: layers that would print faster than this many seconds are slowed to it */
  minLayerTime: number;
  /** enable_mixed_color_sublayer: mixed slots print as one sub-layer per component */
  subLayers: boolean;
  flushIntoInfill: boolean;
  flushIntoObjects: boolean;
  primeTower: boolean;
}

type Settings = Record<string, unknown>;
const at = (v: unknown, i = 0): unknown =>
  Array.isArray(v) ? (v[i] ?? v[0]) : v;
const num = (s: Settings, k: string, d: number): number => {
  const x = parseFloat(String(at(s[k])));
  return Number.isFinite(x) ? x : d;
};
const list = (s: Settings, k: string, d: number): number[] => {
  const v = s[k];
  if (!Array.isArray(v) || !v.length) return [d];
  return v.map((x) => {
    const n = parseFloat(String(x));
    return Number.isFinite(n) ? n : d;
  });
};

/**
 * Process from project settings (the printer template's), overridden by object-level settings such as a test plate
 * writes (`wall_loops`, `sparse_infill_density` as "100%", shell layers). Missing keys fall back to the defaults of
 * the "0.20mm CMYK" process.
 */
export function processOf(
  settings: Settings,
  over: Record<string, string> = {},
): Process {
  const s: Settings = { ...settings, ...over };
  const dens = String(at(s.sparse_infill_density) ?? '5%');
  return {
    layerHeight: num(s, 'layer_height', 0.2),
    firstLayerHeight: num(s, 'initial_layer_print_height', 0.2),
    wallLoops: Math.round(num(s, 'wall_loops', 3)),
    infillDensity: Math.min(1, parseFloat(dens) / 100 || 0),
    topLayers: Math.round(num(s, 'top_shell_layers', 5)),
    bottomLayers: Math.round(num(s, 'bottom_shell_layers', 3)),
    topColourLayers: Math.round(num(s, 'top_color_penetration_layers', 5)),
    bottomColourLayers: Math.round(
      num(s, 'bottom_color_penetration_layers', 3),
    ),
    outerWidth: num(s, 'outer_wall_line_width', 0.42),
    innerWidth: num(s, 'inner_wall_line_width', 0.45),
    infillWidth: num(s, 'sparse_infill_line_width', 0.45),
    solidWidth: num(s, 'internal_solid_infill_line_width', 0.42),
    outerSpeed: num(s, 'outer_wall_speed', 60),
    innerSpeed: num(s, 'inner_wall_speed', 150),
    infillSpeed: num(s, 'sparse_infill_speed', 200),
    solidSpeed: num(s, 'internal_solid_infill_speed', 200),
    topSpeed: num(s, 'top_surface_speed', 150),
    firstSpeed: num(s, 'initial_layer_speed', 50),
    firstInfillSpeed: num(s, 'initial_layer_infill_speed', 105),
    firstWidth: num(s, 'initial_layer_line_width', 0.5),
    maxFlow: list(s, 'filament_max_volumetric_speed', 12),
    density: list(s, 'filament_density', 1.24),
    flowRatio: list(s, 'filament_flow_ratio', 1),
    minLayerTime: num(s, 'slow_down_layer_time', 8),
    subLayers: String(at(s.enable_mixed_color_sublayer)) === '1',
    flushIntoInfill: String(at(s.flush_into_infill)) === '1',
    flushIntoObjects: String(at(s.flush_into_objects)) === '1',
    primeTower: String(at(s.enable_prime_tower)) === '1',
  };
}

/** Cross-section of a line of `width` at layer height `h`: a rectangle with rounded ends (Slic3r flow model). */
export const lineSpacing = (width: number, h: number): number =>
  width - h * (1 - Math.PI / 4);

/** Layer count of a model: its height over the layer height (the first layer has the same height by default). */
export function layerCount(zmin: number, zmax: number, p: Process): number {
  const h = zmax - zmin;
  if (!(h > 0)) return 0;
  if (p.firstLayerHeight >= h - 1e-6) return 1;
  return (
    1 + Math.max(0, Math.ceil((h - p.firstLayerHeight) / p.layerHeight - 1e-6))
  );
}

export interface LayerGeometry {
  layers: number;
  zmin: number;
  /** slice height of layer l (its middle) */
  z: Float64Array;
  /** layer thickness */
  h: Float64Array;
  /** cross-section area of the whole model in each layer, mm2 */
  area: Float64Array;
  /** outline length per source extruder (colour) in each layer, mm */
  perimeter: Map<number, Float64Array>;
  /** area enclosed by the outlines of one extruder alone (only meaningful for closed parts) */
  ownArea: Map<number, Float64Array>;
  /** layers each extruder shows in: its outline, plus the layers a painted top or bottom face colours */
  present: Map<number, Uint8Array>;
  /** places where the outline changes from one colour to another, per layer, by extruder pair `a * JUNCTION_BASE + b` (a < b) */
  junctions: Map<number, Uint16Array>;
  /** the faces that may print in a top or middle mix (topFaceRule.ts), by TOP_KEY or MID_KEY + source extruder:
   * the layers their top colour takes (not in `present`) and its volume, mm3 */
  tops: Map<number, { layers: Uint8Array; volume: number }>;
}

/** `LayerFilaments` key of the top and of the middle mix of a source extruder (added to the extruder). */
const TOP_KEY = 1 << 20;
const MID_KEY = 2 << 20;

/** Top and middle mixes by key. */
const byBand = (
  top: Record<number, Recipe>,
  mid: Record<number, Recipe>,
): Record<number, Recipe> =>
  Object.fromEntries(
    (
      [
        [TOP_KEY, top],
        [MID_KEY, mid],
      ] as const
    ).flatMap(([key, of]) =>
      Object.entries(of).map(([e, r]) => [key + +e, r] as const),
    ),
  );

export const JUNCTION_BASE = 65536;

/**
 * Slices the mesh at the middle of every layer: area by Green's theorem over the cut segments (outward-oriented
 * triangles give counter-clockwise outlines), outline length per colour, and which colours show in each layer.
 * `positions` is the render mesh (9 numbers per triangle, z up), `states` the source extruder per triangle
 * (0 = `fallback`). Layer 0 is `firstLayerHeight` thick, the others `layerHeight`.
 */
export function sliceGeometry(
  positions: Float32Array,
  states: ArrayLike<number>,
  fallback: number,
  p: Process,
  topMask?: ArrayLike<number>,
): LayerGeometry {
  const n = states.length;
  let zmin = Infinity,
    zmax = -Infinity;
  for (let i = 0; i < n * 3; i++) {
    const z = positions[i * 3 + 2];
    if (z < zmin) zmin = z;
    if (z > zmax) zmax = z;
  }
  const layers = n ? layerCount(zmin, zmax, p) : 0;
  const top = (l: number) =>
    Math.min(zmin + p.firstLayerHeight + l * p.layerHeight, zmax);
  const z = new Float64Array(layers);
  const h = new Float64Array(layers);
  for (let l = 0; l < layers; l++) {
    const b = l === 0 ? zmin : top(l - 1);
    h[l] = Math.max(1e-6, top(l) - b);
    z[l] = (top(l) + b) / 2;
  }
  const layerAt = (v: number) =>
    v < zmin + p.firstLayerHeight
      ? 0
      : Math.min(
          layers - 1,
          1 + Math.floor((v - zmin - p.firstLayerHeight) / p.layerHeight),
        );
  const area = new Float64Array(layers);
  const perimeter = new Map<number, Float64Array>();
  const ownArea = new Map<number, Float64Array>();
  const present = new Map<number, Uint8Array>();
  const tops: LayerGeometry['tops'] = new Map();
  const get = <T>(m: Map<number, T>, e: number, make: () => T): T => {
    let a = m.get(e);
    if (!a) m.set(e, (a = make()));
    return a;
  };
  const flat = Math.cos(Math.PI / 6); // faces within 30 degrees of horizontal are top or bottom (standing rule)
  for (let t = 0; t < n; t++) {
    const o = t * 9;
    const e = states[t] || fallback;
    const [x0, y0, z0, x1, y1, z1, x2, y2, z2] = positions.subarray(o, o + 9);
    // normal (not normalised)
    const nx = (y1 - y0) * (z2 - z0) - (z1 - z0) * (y2 - y0);
    const ny = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
    const nz = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
    const len = Math.hypot(nx, ny, nz);
    if (!(len > 0)) continue;
    const lo = Math.min(z0, z1, z2),
      hi = Math.max(z0, z1, z2);
    const pres = get(present, e, () => new Uint8Array(layers));
    if (Math.abs(nz) / len >= flat) {
      const l0 = layerAt(lo);
      if (nz > 0) {
        let into = pres;
        const band = topMask?.[t];
        if (band === TOP_PAINT || band === TOP_MID) {
          const key = (band === TOP_PAINT ? TOP_KEY : MID_KEY) + e;
          const top = get(tops, key, () => ({
            layers: new Uint8Array(layers),
            volume: 0,
          }));
          // the projected area, N layers deep
          top.volume += (nz / 2) * p.topColourLayers * p.layerHeight;
          into = top.layers;
        }
        for (let l = Math.max(0, l0 - p.topColourLayers); l <= l0; l++)
          into[l] = 1;
      } else
        for (
          let l = l0;
          l <= Math.min(layers - 1, l0 + p.bottomColourLayers);
          l++
        )
          pres[l] = 1;
    }
    if (hi === lo) continue;
    const V = [x0, y0, z0, x1, y1, z1, x2, y2, z2];
    for (let l = layerAt(lo); l <= layerAt(hi) && l < layers; l++) {
      const zz = z[l];
      if (zz < lo || zz >= hi) continue;
      const pts: number[] = [];
      for (let k = 0; k < 3; k++) {
        const a = k * 3,
          b = ((k + 1) % 3) * 3;
        if (V[a + 2] < zz !== V[b + 2] < zz) {
          const f = (zz - V[a + 2]) / (V[b + 2] - V[a + 2]);
          pts.push(
            V[a] + f * (V[b] - V[a]),
            V[a + 1] + f * (V[b + 1] - V[a + 1]),
          );
        }
      }
      if (pts.length !== 4) continue;
      let [px, py, qx, qy] = pts;
      // counter-clockwise around the solid: the outward normal is on the right of the direction
      if ((qy - py) * nx - (qx - px) * ny < 0)
        [px, py, qx, qy] = [qx, qy, px, py];
      const g = 0.5 * (px * qy - qx * py);
      area[l] += g;
      get(perimeter, e, () => new Float64Array(layers))[l] += Math.hypot(
        qx - px,
        qy - py,
      );
      get(ownArea, e, () => new Float64Array(layers))[l] += g;
      pres[l] = 1;
    }
  }
  return {
    layers,
    zmin,
    z,
    h,
    area,
    perimeter,
    ownArea,
    present,
    tops,
    junctions: junctionCounts(positions, states, fallback, z, layers, layerAt),
  };
}

export interface LayerSwitches {
  /** filament changes needed to print each layer (including the change from the previous layer), bottom layer first */
  perLayer: Uint16Array;
  /** filament changes of the whole print (the first filament is loaded by the start G-code, not counted) */
  total: number;
  /** mean over the layers */
  mean: number;
  max: number;
  /** changes whose new filament is this physical slot */
  into: Map<number, number>;
}

/** The physical filaments of one layer and which of them may print first or last in it. */
export interface LayerFilaments {
  slots: number[];
  /** slots with no lower component of a mixed colour in the layer: they may print first */
  first: number[];
  /** slots with no higher component of a mixed colour in the layer: they may print last */
  last: number[];
}

/**
 * Layers each recipe shows in: by source extruder, and by the band keys for its top and middle mix (`banded`). Faces
 * without a mix of their own show in the wall recipe.
 */
function shownIn(
  g: LayerGeometry,
  banded: Record<number, Recipe>,
): Map<number, Uint8Array> {
  const out = new Map(g.present);
  for (const [k, { layers }] of g.tops) {
    if (banded[k]) out.set(k, layers);
    else {
      const e = k % TOP_KEY;
      out.set(
        e,
        out.get(e)!.map((v, l) => v | layers[l]),
      );
    }
  }
  return out;
}

/**
 * Physical filaments (slots) that print in each layer: the components of the recipe of every colour that shows.
 * With sub-layers a mixed colour prints its components bottom to top in ascending slot order, which fixes the
 * order of those filaments within the layer (see `switchesOf`).
 */
export function layerSlots(
  g: LayerGeometry,
  recipes: Record<number, Recipe>,
  subLayers = true,
  topRecipes: Record<number, Recipe> = {},
  midRecipes: Record<number, Recipe> = {},
): LayerFilaments[] {
  const out: LayerFilaments[] = [];
  const banded = byBand(topRecipes, midRecipes);
  const cols = [...shownIn(g, banded)].flatMap(([k, pres]) => {
    const r = k >= TOP_KEY ? banded[k] : recipes[k];
    return r ? [[r, pres] as const] : [];
  });
  for (let l = 0; l < g.layers; l++) {
    const slots = new Set<number>();
    const notFirst = new Set<number>();
    const notLast = new Set<number>();
    for (const [r, pres] of cols) {
      if (!pres[l]) continue;
      const comp = [...r.slots].sort((a, b) => a - b);
      comp.forEach((c, i) => {
        slots.add(c);
        if (subLayers && i > 0) notFirst.add(c);
        if (subLayers && i < comp.length - 1) notLast.add(c);
      });
    }
    const all = [...slots].sort((a, b) => a - b);
    out.push({
      slots: all,
      first: all.filter((x) => !notFirst.has(x)),
      last: all.filter((x) => !notLast.has(x)),
    });
  }
  return out;
}

/**
 * Filament changes from the filaments of each layer. A layer prints each of its filaments once (m filaments: m - 1
 * changes inside it) and starts with the filament the previous layer ended with when it may (no change then),
 * otherwise one more change. The order is free except for the components of a mixed colour (ascending slot), so
 * which filament ends a layer matters for the next one: the cheapest sequence is found by dynamic programming
 * over the layers (Studio picks the order that minimises its flush volume, which this stands in for).
 */
export function switchesOf(layers: readonly LayerFilaments[]): LayerSwitches {
  const n = layers.length;
  const perLayer = new Uint16Array(n);
  const into = new Map<number, number>();
  // best[l]: cost to have printed layers 0..l ending with a filament; from[l]: choice back-pointers
  type Cell = { cost: number; prev: number; first: number };
  const cells: Map<number, Cell>[] = [];
  let cur = new Map<number, Cell>([[0, { cost: 0, prev: 0, first: 0 }]]);
  for (let l = 0; l < n; l++) {
    const f = layers[l];
    const m = f.slots.length;
    if (m === 0) {
      cells.push(cur);
      continue;
    }
    const next = new Map<number, Cell>();
    for (const [p, c] of cur) {
      for (const last of f.last) {
        // first filament: the previous one when it may start the layer (and is not the last of a layer with 2+), else any
        const cont = p !== 0 && f.first.includes(p) && (p !== last || m === 1);
        const ok = f.first.some((x) => x !== last || m === 1);
        if (!ok) continue;
        const entry = p === 0 || cont ? 0 : 1;
        const cost = c.cost + (m - 1) + entry;
        const old = next.get(last);
        if (!old || cost < old.cost)
          next.set(last, {
            cost,
            prev: p,
            first: cont
              ? p
              : (f.first.find((x) => x !== last || m === 1) ?? last),
          });
      }
    }
    cells.push(next);
    cur = next;
  }
  // back-trace the cheapest path
  let end = 0,
    best = Infinity;
  for (const [k, c] of cur) if (c.cost < best) ((best = c.cost), (end = k));
  let total = 0,
    max = 0;
  for (let l = n - 1; l >= 0; l--) {
    const f = layers[l];
    if (f.slots.length === 0) continue;
    const c = cells[l].get(end)!;
    const entry = c.prev !== 0 && c.prev !== c.first ? 1 : 0;
    const k = f.slots.length - 1 + entry;
    perLayer[l] = k;
    total += k;
    if (k > max) max = k;
    // every filament but the first of the layer is changed into; the first only when the layer starts with a change
    for (const s of f.slots)
      if (s !== c.first) into.set(s, (into.get(s) ?? 0) + 1);
    if (entry) into.set(c.first, (into.get(c.first) ?? 0) + 1);
    end = c.prev;
  }
  return { perLayer, total, mean: n ? total / n : 0, max, into };
}

/**
 * Constants fitted on 16 Bambu Studio CLI slices (docs/print-estimates.md; `tests/fixtures/estimate_cli.json`): none
 * is a free-hand number, and each says where it comes from.
 */
export interface EstimateConstants {
  /** start G-code time Studio adds to the model's printing time: total minus model time, 435.0 s +- 0.5 in all 17 slices */
  prepareSeconds: number;
  /** multiplier of the extrusion time at the feed rates (accelerations, corners, seams, short lines), fitted */
  extrudeScale: number;
  /** seconds per filament change (nozzle swap, flush, tower wipe), fitted */
  changeSeconds: number;
  /** seconds per sub-layer pass (travel and retraction to the pass's regions), fitted */
  passSeconds: number;
  /** filament lost per change into a filament, mm3: the prime tower (19.6 mm3 per layer and slot in the slices), fitted */
  wasteMm3: number;
}

export const FIT: EstimateConstants = {
  prepareSeconds: 435,
  extrudeScale: 1.319,
  changeSeconds: 7.989,
  passSeconds: 0.774,
  wasteMm3: 20.2,
};

/**
 * Error of the estimates against the Studio CLI, leave-one-model-out over the 16 slices (median, 90th percentile,
 * worst): time 6.6, 17, 26 %; grams 2.1, 16, 17 %. The 90th percentile, rounded up to 5 %, is what a figure typed
 * from Studio may differ by before the app calls it unusual. The app shows one value (docs/print-estimates.md).
 */
export const ESTIMATE_ERROR = { time: 0.2, grams: 0.2 } as const;

export interface FilamentUse {
  /** physical slot (head) */
  slot: number;
  /** grams of filament printed into the model (walls, shells, infill) */
  modelGrams: number;
  /** grams lost to flushing and the prime tower */
  wasteGrams: number;
  grams: number;
}

export interface PrintEstimate {
  layers: number;
  switches: LayerSwitches;
  filaments: FilamentUse[];
  /** model grams, waste grams */
  modelGrams: number;
  wasteGrams: number;
  grams: number;
  /** extrusion time at nominal rates, s, and its total with layer minimum, changes and the start G-code, s */
  extrudeSeconds: number;
  /** extrusion time at nominal rates of each layer, s */
  layerSeconds: Float64Array;
  /** sub-layer passes of each layer: components of every colour that shows in it */
  layerPasses: Float64Array;
  seconds: number;
  /** volume of the model's walls, solid and sparse infill, mm3 */
  volumes: { wall: number; solid: number; infill: number };
}

export interface EstimateInput {
  positions: Float32Array;
  states: ArrayLike<number>;
  /** extruder of triangles with state 0 */
  fallback: number;
  /** mix per source extruder, slots of the filament set */
  recipes: Record<number, Recipe>;
  /** the top recipe of the extruders whose top faces are repainted (threemf/export.ts `topRecipesOf`) */
  topRecipes?: Record<number, Recipe>;
  /** the middle mix, likewise (`topRecipesOf(...).mids`) */
  midRecipes?: Record<number, Recipe>;
  /** `topFaceDecision` of `positions`; needed with `topRecipes` and `midRecipes` */
  topMask?: ArrayLike<number>;
  /** 'part' extruders are closed volumes of their own; the rest share the interior by their outline */
  groupKinds?: Record<number, 'part' | 'paint'>;
  process: Process;
  constants?: EstimateConstants;
}

/** Estimates grams per filament, layers, filament changes and print time of a model with these mixes. */
export function estimatePrint(inp: EstimateInput): PrintEstimate {
  return estimateFromGeometry(
    sliceGeometry(
      inp.positions,
      inp.states,
      inp.fallback,
      inp.process,
      inp.topMask,
    ),
    inp,
  );
}

/** What an estimate reads of one object besides its geometry. */
export type ObjectInput = Pick<
  EstimateInput,
  'recipes' | 'topRecipes' | 'midRecipes' | 'groupKinds' | 'process'
>;

/** One object layer by layer: what adds up over the objects of a plate. */
export interface ObjectLayers {
  layers: number;
  filaments: LayerFilaments[];
  /** extrusion time at nominal rates of each layer, s */
  seconds: Float64Array;
  /** sub-layer passes of each layer */
  passes: Float64Array;
  /** volume by the mix it prints in, mm3 */
  portions: [Recipe, number][];
  volumes: { wall: number; solid: number; infill: number };
}

export function objectLayers(g: LayerGeometry, inp: ObjectInput): ObjectLayers {
  const p = inp.process;
  const n = g.layers;
  // a top or middle mix equal to the wall recipe repaints nothing
  const repainted = (of: Record<number, Recipe> = {}) =>
    Object.fromEntries(
      Object.entries(of).filter(([e, s]) => {
        const r = inp.recipes[+e];
        return r && recipeKey(s) !== recipeKey(r);
      }),
    );
  const tops = repainted(inp.topRecipes);
  const mids = repainted(inp.midRecipes);
  const banded = byBand(tops, mids);
  const slots = layerSlots(g, inp.recipes, p.subLayers, tops, mids);
  const shown = shownIn(g, banded);
  const sOut = lineSpacing(p.outerWidth, p.layerHeight);
  const sIn = lineSpacing(p.innerWidth, p.layerHeight);
  const wallT = sOut + Math.max(0, p.wallLoops - 1) * sIn;
  const exts = [...g.perimeter.keys()];
  const vol = new Map<number, number>(); // mm3 per source extruder
  let vWall = 0,
    vSolid = 0,
    vInfill = 0;
  const layerSeconds = new Float64Array(n);
  const layerPasses = new Float64Array(n);
  for (let l = 0; l < n; l++) {
    const h = g.h[l];
    const A = g.area[l];
    let P = 0;
    for (const e of exts) P += g.perimeter.get(e)![l];
    const outline = Math.min(A, P * wallT);
    // walls along the borders between regions of different mixes inside the model: both regions print their own
    // walls there. A colour change on the outline runs inwards about the hydraulic radius 2A/P (a circle's radius).
    const iface = new Map<number, number>();
    const cuts: [number, number, number][] = [];
    let nCuts = 0;
    if (P > 0)
      for (const [pair, arr] of g.junctions) {
        if (!arr[l]) continue;
        const a = Math.floor(pair / JUNCTION_BASE),
          b = pair % JUNCTION_BASE;
        const ra = inp.recipes[a],
          rb = inp.recipes[b];
        if (!ra || !rb || recipeKey(ra) === recipeKey(rb)) continue;
        cuts.push([a, b, arr[l]]);
        nCuts += arr[l];
      }
    // a colour change on the outline runs inwards about the hydraulic radius 2A/P (a circle's radius), but no
    // further than the colour runs on the outline are long (P / number of changes): small patches stay shallow
    const depth = nCuts > 0 ? Math.min((2 * A) / P, P / nCuts) : 0;
    let ifaceLen = 0;
    for (const [a, b, j] of cuts) {
      const len = j * depth;
      ifaceLen += len;
      iface.set(a, (iface.get(a) ?? 0) + len / 2);
      iface.set(b, (iface.get(b) ?? 0) + len / 2);
    }
    const ifaceArea = Math.min(A - outline, ifaceLen * 2 * wallT);
    const band = outline + ifaceArea;
    const interior = A - band;
    let above = A,
      below = A;
    for (let j = 1; j <= p.topLayers; j++)
      above = Math.min(above, l + j < n ? g.area[l + j] : 0);
    for (let j = 1; j <= p.bottomLayers; j++)
      below = Math.min(below, l - j >= 0 ? g.area[l - j] : 0);
    const solid = Math.min(
      interior,
      Math.max(0, A - above + (A - below) - band),
    );
    const sparse = interior - solid;
    const wallV = band * h;
    const outerV = Math.min(outline * h, P * sOut * h);
    const solidV = solid * h;
    const infillV = sparse * p.infillDensity * h;
    vWall += wallV;
    vSolid += solidV;
    vInfill += infillV;
    // owners of the interior: closed parts by their own area, painted surfaces by their outline
    let ownShare = 0;
    const share = new Map<number, number>();
    for (const e of exts)
      if (inp.groupKinds?.[e] === 'part' && interior > 0) {
        const s = Math.min(
          1 - ownShare,
          Math.max(0, g.ownArea.get(e)![l] - g.perimeter.get(e)![l] * wallT) /
            interior,
        );
        share.set(e, s);
        ownShare += s;
      }
    let Ppaint = 0;
    for (const e of exts) if (!share.has(e)) Ppaint += g.perimeter.get(e)![l];
    const first = l === 0;
    // Each component of a mixed colour is its own sub-layer pass over the same paths: it takes the time the
    // paths need at their feed rate, or the flow limit for its share of the volume, whichever is longer.
    let t = 0;
    for (const e of exts) {
      const pe = g.perimeter.get(e)![l];
      const sh =
        share.get(e) ?? (Ppaint > 0 ? ((1 - ownShare) * pe) / Ppaint : 0);
      const wallE =
        (P > 0 ? outline * h * (pe / P) : 0) +
        (ifaceLen > 0 ? ifaceArea * h * ((iface.get(e) ?? 0) / ifaceLen) : 0);
      const outerE = P > 0 ? outerV * (pe / P) : 0;
      vol.set(e, (vol.get(e) ?? 0) + wallE + sh * (solidV + infillV));
      const r = inp.recipes[e];
      if (!r) continue;
      const passes = first
        ? [{ ratio: 1, cap: p.maxFlow[r.slots[0] - 1] ?? p.maxFlow[0] }]
        : r.slots.map((sl, i) => ({
            ratio: r.ratios[i],
            cap: p.maxFlow[sl - 1] ?? p.maxFlow[0],
          }));
      const kinds: [number, number, number, number][] = [
        [
          outerE,
          first ? p.firstSpeed : p.outerSpeed,
          first ? p.firstWidth : p.outerWidth,
          0,
        ],
        [
          wallE - outerE,
          first ? p.firstSpeed : p.innerSpeed,
          first ? p.firstWidth : p.innerWidth,
          0,
        ],
        [
          sh * solidV,
          first ? p.firstInfillSpeed : p.solidSpeed,
          first ? p.firstWidth : p.solidWidth,
          0,
        ],
        [
          sh * infillV,
          first ? p.firstInfillSpeed : p.infillSpeed,
          first ? p.firstWidth : p.infillWidth,
          0,
        ],
      ];
      for (const { ratio, cap } of passes)
        for (const [v, speed, width] of kinds) {
          if (!(v > 0)) continue;
          const atSpeed = speed * lineSpacing(width, h) * h; // mm3/s of a full-thickness line at its feed rate
          t += Math.max(v / atSpeed, (ratio * v) / cap);
        }
    }
    layerSeconds[l] = t;
    for (const [k, pres] of shown) {
      const r = k >= TOP_KEY ? banded[k] : inp.recipes[k];
      if (pres[l] && r) layerPasses[l] += first ? 1 : r.slots.length;
    }
  }
  const portions: [Recipe, number][] = [];
  for (const [e, v] of vol) {
    const r = inp.recipes[e];
    if (!r) continue;
    let rest = v;
    for (const k of [TOP_KEY + e, MID_KEY + e]) {
      const s = banded[k];
      const top = s ? Math.min(rest, g.tops.get(k)?.volume ?? 0) : 0;
      if (top > 0) portions.push([s, top]);
      rest -= top;
    }
    portions.push([r, rest]);
  }
  return {
    layers: n,
    filaments: slots,
    seconds: layerSeconds,
    passes: layerPasses,
    portions,
    volumes: { wall: vWall, solid: vSolid, infill: vInfill },
  };
}

/** The filaments of one layer of a plate: the union over its objects, with the order every mixed colour asks for. */
function joinFilaments(parts: readonly LayerFilaments[]): LayerFilaments {
  if (parts.length === 1) return parts[0];
  const slots = [...new Set(parts.flatMap((f) => f.slots))].sort(
    (a, b) => a - b,
  );
  const free = (key: 'first' | 'last') =>
    slots.filter((x) =>
      parts.every((f) => !f.slots.includes(x) || f[key].includes(x)),
    );
  return { slots, first: free('first'), last: free('last') };
}

/**
 * The estimate of a print over plates, as designed (project/research/multi-object.md, "Estimate"): per plate and layer
 * the objects' seconds add, the minimum layer time applies once, and filament changes are counted from the union of
 * their filaments; each plate is a print of its own with its own start and tower. `layers`, `layerSeconds`,
 * `layerPasses` and `switches.perLayer` run through the plates one after the other.
 */
export function estimatePlates(
  plates: readonly (readonly ObjectLayers[])[],
  p: Process,
  c: EstimateConstants = FIT,
): PrintEstimate {
  const counts = plates.map((on) =>
    on.reduce((n, o) => Math.max(n, o.layers), 0),
  );
  const layers = counts.reduce((a, b) => a + b, 0);
  const layerSeconds = new Float64Array(layers);
  const layerPasses = new Float64Array(layers);
  const perLayer = new Uint16Array(layers);
  const into = new Map<number, number>();
  let total = 0,
    max = 0,
    seconds = 0,
    tExtrude = 0,
    from = 0;
  plates.forEach((on, k) => {
    const n = counts[k];
    const filaments: LayerFilaments[] = [];
    let tLayerSum = 0,
      passTotal = 0;
    for (let l = 0; l < n; l++) {
      const here = on.filter((o) => l < o.layers);
      let t = 0,
        passes = 0;
      for (const o of here) {
        t += o.seconds[l];
        passes += o.passes[l];
      }
      filaments.push(joinFilaments(here.map((o) => o.filaments[l])));
      layerSeconds[from + l] = t;
      layerPasses[from + l] = passes;
      tExtrude += t;
      tLayerSum += Math.max(c.extrudeScale * t, p.minLayerTime);
      passTotal += passes;
    }
    const sw = switchesOf(filaments);
    perLayer.set(sw.perLayer, from);
    for (const [slot, v] of sw.into) into.set(slot, (into.get(slot) ?? 0) + v);
    total += sw.total;
    max = Math.max(max, sw.max);
    seconds +=
      c.prepareSeconds +
      tLayerSum +
      sw.total * c.changeSeconds +
      passTotal * c.passSeconds;
    from += n;
  });
  const sw: LayerSwitches = {
    perLayer,
    total,
    mean: layers ? total / layers : 0,
    max,
    into,
  };
  // grams per physical slot
  const grams = new Map<number, number>();
  const dens = (slot: number) => p.density[slot - 1] ?? p.density[0] ?? 1.24;
  const flowOf = (slot: number) => p.flowRatio[slot - 1] ?? p.flowRatio[0] ?? 1;
  const objects = plates.flat();
  for (const [r, v] of objects.flatMap((o) => o.portions)) {
    r.slots.forEach((slot, i) => {
      grams.set(
        slot,
        (grams.get(slot) ?? 0) +
          (v * r.ratios[i] * flowOf(slot) * dens(slot)) / 1000,
      );
    });
  }
  const slots = new Set<number>([...grams.keys(), ...sw.into.keys()]);
  const filaments: FilamentUse[] = [...slots]
    .sort((a, b) => a - b)
    .map((slot) => {
      const modelGrams = grams.get(slot) ?? 0;
      const wasteGrams =
        ((sw.into.get(slot) ?? 0) * c.wasteMm3 * dens(slot)) / 1000;
      return { slot, modelGrams, wasteGrams, grams: modelGrams + wasteGrams };
    });
  const modelGrams = filaments.reduce((a, f) => a + f.modelGrams, 0);
  const wasteGrams = filaments.reduce((a, f) => a + f.wasteGrams, 0);
  const volume = (k: 'wall' | 'solid' | 'infill') =>
    objects.reduce((a, o) => a + o.volumes[k], 0);
  return {
    layers,
    switches: sw,
    filaments,
    modelGrams,
    wasteGrams,
    grams: modelGrams + wasteGrams,
    extrudeSeconds: tExtrude,
    layerSeconds,
    layerPasses,
    seconds,
    volumes: {
      wall: volume('wall'),
      solid: volume('solid'),
      infill: volume('infill'),
    },
  };
}

/**
 * The estimate from a sliced model: slicing is the slow part and does not depend on the mixes, so a caller that
 * changes recipes slices once (`sliceGeometry`) and calls this for every change.
 */
export function estimateFromGeometry(
  g: LayerGeometry,
  inp: ObjectInput & Pick<EstimateInput, 'constants'>,
): PrintEstimate {
  return estimatePlates([[objectLayers(g, inp)]], inp.process, inp.constants);
}

/**
 * Colour changes along the outline: every mesh edge shared by triangles of two different colours that crosses the
 * slice plane of a layer is one junction in that layer, counted for the pair of colours.
 */
function junctionCounts(
  positions: Float32Array,
  states: ArrayLike<number>,
  fallback: number,
  z: Float64Array,
  layers: number,
  layerAt: (v: number) => number,
): Map<number, Uint16Array> {
  const out = new Map<number, Uint16Array>();
  const n = states.length;
  let multi = false;
  for (let t = 1; t < n && !multi; t++)
    if (states[t] !== states[0]) multi = true;
  if (!multi) return out;
  const vkey = (o: number) =>
    `${Math.round(positions[o] * 1000)},${Math.round(positions[o + 1] * 1000)},${Math.round(positions[o + 2] * 1000)}`;
  const seen = new Map<string, number>();
  for (let t = 0; t < n; t++) {
    const e = states[t] || fallback;
    const o = t * 9;
    const k = [vkey(o), vkey(o + 3), vkey(o + 6)];
    for (let i = 0; i < 3; i++) {
      const a = k[i],
        b = k[(i + 1) % 3];
      const key = a < b ? `${a}|${b}` : `${b}|${a}`;
      const other = seen.get(key);
      if (other === undefined) {
        seen.set(key, e);
        continue;
      }
      seen.delete(key);
      if (other === e) continue;
      const za = positions[o + i * 3 + 2],
        zb = positions[o + ((i + 1) % 3) * 3 + 2];
      const lo = Math.min(za, zb),
        hi = Math.max(za, zb);
      const pair = Math.min(e, other) * JUNCTION_BASE + Math.max(e, other);
      let arr = out.get(pair);
      if (!arr) out.set(pair, (arr = new Uint16Array(layers)));
      for (let l = layerAt(lo); l <= layerAt(hi) && l < layers; l++)
        if (z[l] >= lo && z[l] < hi) arr[l]++;
    }
  }
  return out;
}
