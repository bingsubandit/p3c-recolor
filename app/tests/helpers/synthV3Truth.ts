// Truth colours for the synthetic v3 photos (WS6). For every surface of the plate this module states, on its own
// (it does NOT import the WS5 feature table), which recipe and which ObsGeometry the surface has, and asks a
// pluggable predictor for its linear colour. The predictor can be the WS2 kernel (`kernelPredictor`), the WS4
// model, or a fake for plumbing tests.
import type { RGB } from '../../src/lib/color';
import { layoutBoxes } from '../../src/lib/calibration/v3/layout';
import { pinPlace } from '../../src/lib/calibration/v3/pins';
import type { PlateV3Plan, V3 } from '../../src/lib/calibration/v3/types';
import { runKernel } from '../../src/lib/lightmodel/v2/kernel';
import type {
  Backing,
  KernelMaterials,
  KernelStack,
  ObsGeometry,
  RecipeRef,
} from '../../src/lib/lightmodel/v2/types';

/** Linear colour of a recipe seen through a geometry. */
export type Predictor = (recipe: RecipeRef, geometry: ObsGeometry) => RGB;

export interface TruthOpts {
  /** F camera elevation above the plate, degrees (default 15); used when `cameras.F` is not given. */
  elevF?: number;
  /** T camera elevation from the front horizontal, degrees (default 90, straight down); used without `cameras.T`. */
  elevT?: number;
  /**
   * Camera centres (plate mm). When given, every surface sees its photo's camera at the camera's elevation in the
   * surface's own cross-section plane (y, z), from the surface's sample-box centre.
   */
  cameras?: Partial<Record<'F' | 'T', V3>>;
  /** Reflectance of the paper under the plate (default 0.9). */
  paper?: number;
}

export interface Surface {
  recipe: RecipeRef;
  geometry: ObsGeometry;
}

const LAYER = 0.2;
/** Thickness of the K row base under the units, mm. */
const BASE = 1;
const solo = (slot: number): RecipeRef => ({ comps: [slot - 1], ratios: [1] });
const escape: Backing = { kind: 'escape' };

/** Surface ids of the renderer: layout box ids, except that pin boxes map to their pin face (F:pin:k). */
export const surfaceId = (boxId: string): string => {
  const [p, kind, k] = boxId.split(':');
  return kind === 'pinMid' || kind === 'pinLow' ? `${p}:pin:${k}` : boxId;
};

/**
 * Recipe and geometry of one painted surface, or undefined for ids with a fixed colour (background).
 * Ids: F:pin:k, F:skinK:i, F:skinW:i, F:wall:i, F:roofF:i, T:baseK:i, T:roofT:i, T:top:i,
 * T:pinTop:k, T:pinRoofT:k, F:pinRoofF:k, T:wedgeK|wedgeW:g:t, T:rowBase, T:stripBaseK, T:stripBaseW.
 */
export function truthSurface(
  plan: PlateV3Plan,
  id: string,
  o: TruthOpts = {},
): Surface | undefined {
  const g = plan.geometry;
  const elevF = o.elevF ?? 15,
    elevT = o.elevT ?? 90;
  const paper = o.paper ?? 0.9;
  const lambert: Backing = { kind: 'lambert', r: paper };
  const K = plan.refK - 1,
    W = plan.refW - 1;
  const [photo, kind, a, b] = id.split(':');
  const i = Number(a);
  const unit = plan.units[i];
  // pins are solid K or W (alternating, see pins.ts); a pin's id carries its global number
  const pinSolo = () =>
    solo(pinPlace(plan, i).colour === 'K' ? plan.refK : plan.refW);
  const elev =
    elevationOf(plan, photo as 'F' | 'T', id, o.cameras) ??
    (photo === 'F' ? elevF : elevT);
  const wallDepth = g.wallLoops * g.lineWidth;
  const face = (
    recipe: RecipeRef,
    theta: number,
    depth: number,
    backing: Backing,
  ): Surface => ({
    recipe,
    geometry: {
      mode: 'face',
      theta,
      // kernel face mode: camera direction cos(psi) n - sin(psi) t (t up the slope), so psi = (90 - theta) - e;
      // a vertical wall is symmetric under z -> -z, so its psi is folded to |e|
      psi: round2(
        theta >= 90 ? Math.abs(90 - theta - elev) : 90 - theta - elev,
      ),
      depth,
      layer: LAYER,
      backing,
    },
  });
  const top = (
    recipe: RecipeRef,
    depth: number,
    backing: Backing,
    window?: ObsGeometry['window'],
  ): Surface => ({
    recipe,
    geometry: {
      mode: 'top',
      theta: 0,
      // kernel top mode: positive psi leans the camera toward -x, the front (the K half of the wedge strip)
      psi: round2(90 - elev),
      depth,
      layer: LAYER,
      backing,
      ...(window ? { window } : {}),
    },
  });
  // the skins and the tower print the unit's recipe (unit.slot is a virtual mixed slot for mixtures)
  const unitRecipe = (): RecipeRef | undefined =>
    unit && {
      comps: unit.recipe.slots.map((s) => s - 1),
      ratios: [...unit.recipe.ratios],
    };
  // a hollow tower: the near wall, the 0 % infill cavity, the far wall
  const towerWall = (r: RecipeRef): Backing => ({
    kind: 'cavity',
    gap: g.ud - 2 * wallDepth,
    farWall: { recipe: r, depth: wallDepth },
    then: escape,
  });
  const towerTop = (r: RecipeRef): Backing => ({
    kind: 'cavity',
    gap: g.zTop - g.zW1 - 2 * g.steps * LAYER,
    farWall: { recipe: r, depth: g.steps * LAYER },
    then: { kind: 'solid', material: K, thickness: BASE, then: lambert },
  });
  switch (`${photo}:${kind}`) {
    case 'F:pin':
      return face(pinSolo(), 90, g.ud, escape);
    case 'F:pinRoofF':
    case 'T:pinRoofT':
      return face(pinSolo(), 45, g.ud, escape);
    case 'F:skinK':
      return (
        unit &&
        face(unitRecipe()!, 90, plan.skin, {
          kind: 'solid',
          material: K,
          thickness: g.ud - plan.skin,
          then: escape,
        })
      );
    case 'F:skinW':
      return (
        unit &&
        face(unitRecipe()!, 90, plan.skin, {
          kind: 'solid',
          material: W,
          thickness: g.ud - plan.skin,
          then: escape,
        })
      );
    case 'F:wall': {
      const r = unitRecipe();
      return r && face(r, 90, wallDepth, towerWall(r));
    }
    case 'F:roofF':
    case 'T:roofT': {
      const r = unitRecipe();
      return r && face(r, 45, wallDepth, towerWall(r));
    }
    case 'T:top': {
      const r = unitRecipe();
      return r && top(r, g.steps * LAYER, towerTop(r));
    }
    case 'T:baseK':
    case 'T:rowBase':
    case 'T:base':
      return top(solo(plan.refK), BASE, lambert);
    case 'T:pinTop':
      // a pin: solid K or W from the K base (z = BASE) to the top
      return top(pinSolo(), g.zTop - BASE, escape);
    case 'T:stripBaseK':
      return top(solo(plan.refK), g.sbase, lambert);
    case 'T:stripBaseW':
      return top(solo(plan.refW), g.sbase, lambert);
    case 'T:wedgeK':
    case 'T:wedgeW': {
      const grp = plan.wedge[Number(a)];
      const t = grp?.tiles[Number(b)];
      if (!grp || t === undefined) return undefined;
      const baseK: Backing = {
        kind: 'solid',
        material: K,
        thickness: g.sbase,
        then: lambert,
      };
      const baseW: Backing = {
        kind: 'solid',
        material: W,
        thickness: g.sbase,
        then: lambert,
      };
      const isK = kind === 'wedgeK';
      // x is the lateral coordinate across the K|W edge: K to the left, W to the right
      const [n, f] = [1.7, 4.0];
      const win = {
        x0: isK ? -f : n,
        x1: isK ? -n : f,
        xEdge: 0,
        left: baseK,
        right: baseW,
      };
      // tile 0 is the bare base: no recipe region over the half, which still sees the other half across the edge
      if (t === 0)
        return top(
          solo(isK ? plan.refK : plan.refW),
          0,
          isK ? baseK : baseW,
          win,
        );
      return top(solo(grp.slot), t, isK ? baseK : baseW, win);
    }
  }
  return undefined;
}

const round2 = (v: number): number => Math.round(v * 100) / 100 + 0;
const boxCache = new WeakMap<
  PlateV3Plan,
  Partial<Record<'F' | 'T', ReturnType<typeof layoutBoxes>>>
>();

/**
 * Elevation (degrees from the front horizontal; above 90 when the camera is behind) of a camera centre seen from a
 * surface, in the surface's cross-section plane. Undefined without a camera.
 */
function elevationOf(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  id: string,
  cameras: TruthOpts['cameras'],
): number | undefined {
  const c = cameras?.[photo];
  if (!c) return undefined;
  const [, kind, k] = id.split(':');
  const boxId = kind === 'pin' ? `${photo}:pinMid:${k}` : id;
  let boxes = boxCache.get(plan)?.[photo];
  if (!boxes) {
    boxes = layoutBoxes(plan, photo);
    boxCache.set(plan, { ...boxCache.get(plan), [photo]: boxes });
  }
  const box = boxes.find((b) => b.id === boxId);
  // surfaces with no sample box (bases): their centre at the top of the row base
  const p: [number, number] = box
    ? [
        box.corners3d.reduce((s, q) => s + q[1], 0) / 4,
        box.corners3d.reduce((s, q) => s + q[2], 0) / 4,
      ]
    : [(plan.pieces[0].base.y0 + plan.pieces[0].base.y1) / 2, BASE];
  return (Math.atan2(c[2] - p[1], p[0] - c[1]) * 180) / Math.PI;
}

/** Truth linear colour of every surface id the renderer paints, from a predictor. */
export function truthColours(
  plan: PlateV3Plan,
  predict: Predictor,
  o: TruthOpts = {},
): (id: string) => RGB | undefined {
  const cache = new Map<string, RGB | undefined>();
  return (id) => {
    if (!cache.has(id)) {
      const s = truthSurface(plan, id, o);
      cache.set(id, s && predict(s.recipe, s.geometry));
    }
    return cache.get(id);
  };
}

/** The readings measureV3 should return from a clean render: the truth colour of every layout box. */
export function truthReadings(
  plan: PlateV3Plan,
  photo: 'F' | 'T',
  colours: (id: string) => RGB | undefined,
  piece?: number,
): Map<string, RGB> {
  const out = new Map<string, RGB>();
  for (const b of layoutBoxes(plan, photo, undefined, piece)) {
    const c = colours(surfaceId(b.id));
    if (c) out.set(b.id, c);
  }
  return out;
}

/** Memoise a predictor in a plain JSON object (so the predictions can be stored as a fixture). */
export function cachedPredictor(
  base: Predictor | undefined,
  store: Record<string, RGB>,
): Predictor & { misses: number } {
  const f = ((recipe: RecipeRef, geometry: ObsGeometry): RGB => {
    const key = JSON.stringify([recipe, geometry]);
    if (!store[key]) {
      if (!base) throw new Error(`no cached prediction for ${key}`);
      f.misses++;
      store[key] = base(recipe, geometry);
    }
    return store[key];
  }) as Predictor & { misses: number };
  f.misses = 0;
  return f;
}

export interface KernelFilament {
  mut: RGB;
  alb: RGB;
  g?: number;
}

/**
 * A predictor straight on the WS2 kernel, with no WS4 code: the sub-layers of a layer follow the recipe's
 * ratios in order, the backing chain refers to filament indices. Photons per channel, seeded per call.
 */
export function kernelPredictor(o: {
  filaments: KernelFilament[];
  ri: number;
  photons: number;
  seed?: number;
}): Predictor {
  const stackOf = (r: RecipeRef): KernelStack => {
    let z = 0;
    return {
      mat: Int32Array.from(r.comps),
      zend: Float64Array.from(r.ratios.map((x) => (z += x * LAYER))),
    };
  };
  return (recipe, geometry) => {
    const value = [0, 1, 2].map((ch) => {
      const materials: KernelMaterials = {
        mut: Float64Array.from(o.filaments.map((f) => f.mut[ch])),
        alb: Float64Array.from(o.filaments.map((f) => f.alb[ch])),
        g: Float64Array.from(o.filaments.map((f) => f.g ?? 0)),
      };
      const far = firstFarWall(geometry.backing);
      return runKernel({
        geometry,
        stack: stackOf(recipe),
        farStack: far ? stackOf(far) : undefined,
        materials,
        ri: o.ri,
        photons: o.photons,
        seed: (o.seed ?? 1) + ch,
      }).value;
    });
    return value as RGB;
  };
}

function firstFarWall(b: ObsGeometry['backing']): RecipeRef | undefined {
  let cur: Backing | undefined = 'zSplit' in b ? b.below : b;
  while (cur) {
    if (cur.kind === 'cavity') return cur.farWall.recipe;
    if (cur.kind === 'infill') return cur.recipe;
    cur = cur.kind === 'solid' ? cur.then : undefined;
  }
  return undefined;
}
