// Backing chains and print geometry: what lies behind a recipe region, resolved from the print settings.
//
//  surface | interior            | chain
//  wall    | mirror              | mirror at depth wallLoops * lineWidth (v1 behaviour)
//  wall    | cavity, infill 0    | cavity (gap = partThickness - 2 depth, default 8 mm), far wall of the same
//          |                     | recipe, then escape
//  wall    | cavity, infill > 0  | infill (EXPERIMENTAL until a print checks it), the far wall as a solid infill layer, escape
//  top     | any                 | top shell (the region itself), cavity or infill, bottom shell, then the bed
//
// Planar approximation (see kernel.ts): the side walls of a tower are ignored. A top over a mirror interior has
// no meaning, so tops always use the physical chain.
//
// Assumption, unverified until a print checks it: Bambu prints the infill of a mixed slot with the same sub-layer
// pattern as the walls, so the infill and the far wall use the recipe of the surface.
import type {
  Backing,
  InteriorModel,
  ModelV2,
  ObsGeometry,
  PrintGeometry,
  RecipeRef,
  ZCore,
} from './types';

/** Default cavity gap, mm, when the part thickness is unknown. */
export const DEFAULT_CAVITY_GAP = 8;
/** Prior reflectance of the bed or paper under a top-down slab (plan 2.5). */
export const BED_REFLECTANCE = 0.9;
/** Default extrusion width, mm. */
export const LINE_WIDTH = 0.42;
export const DEFAULT_TOP_SHELL_LAYERS = 5;
export const DEFAULT_BOTTOM_SHELL_LAYERS = 3;

/** Print geometry implied by a model's table-bake defaults (0 % infill, v3-style towers). */
export function modelPrintGeometry(m: ModelV2): PrintGeometry {
  return {
    wallLoops: m.depth / LINE_WIDTH,
    lineWidth: LINE_WIDTH,
    infillDensity: 0,
    topShellLayers: DEFAULT_TOP_SHELL_LAYERS,
    bottomShellLayers: DEFAULT_BOTTOM_SHELL_LAYERS,
    layer: m.layer,
  };
}

/** Wall (or top shell) depth of a print geometry, mm. */
export const wallDepth = (g: PrintGeometry): number =>
  g.wallLoops * g.lineWidth;
export const topDepth = (g: PrintGeometry): number =>
  g.topShellLayers * g.layer;

/** Default part thickness for the enclosure backing, mm (a 20 mm part). */
export const DEFAULT_PART_THICKNESS = 20;

/**
 * The enclosure backing of a top (see enclosure.ts): the space under the top shell between the shell and the
 * bottom shell as a diffuse box. Height = thickness - top shell - bottom shell, thickness = `partThickness` or 20 mm,
 * footprint = `partWidth` or the thickness (a cube). Walls and the bottom shell take the recipe of the surface and
 * the infill its filament, as in `backingFor`.
 */
export function enclosureBackingFor(
  geom: PrintGeometry,
  recipe: RecipeRef,
  bedR: number = BED_REFLECTANCE,
): Backing {
  const T = geom.partThickness ?? DEFAULT_PART_THICKNESS;
  const bottom = geom.bottomShellLayers * geom.layer;
  return {
    kind: 'enclosure',
    recipe,
    size: geom.partWidth ?? T,
    height: Math.max(0, T - topDepth(geom) - bottom),
    wallDepth: wallDepth(geom),
    bottomDepth: bottom,
    density: geom.infillDensity,
    lineWidth: geom.lineWidth,
    then: { kind: 'lambert', r: bedR },
  };
}

export function backingFor(
  geom: PrintGeometry,
  face: 'wall' | 'top',
  recipe: RecipeRef,
  interior: InteriorModel,
  bedR: number = BED_REFLECTANCE,
): Backing {
  const bed: Backing = { kind: 'lambert', r: bedR };
  if (face === 'wall') {
    if (interior.kind === 'mirror') return { kind: 'mirror' };
    const d = wallDepth(geom);
    if (geom.infillDensity > 0) {
      const gap =
        geom.partThickness !== undefined
          ? Math.max(0, geom.partThickness - 2 * d)
          : DEFAULT_CAVITY_GAP;
      return {
        kind: 'infill',
        density: geom.infillDensity,
        recipe,
        thickness: gap,
        then: {
          kind: 'infill',
          density: 1,
          recipe,
          thickness: d,
          then: { kind: 'escape' },
        },
      };
    }
    return {
      kind: 'cavity',
      gap:
        geom.partThickness !== undefined
          ? Math.max(0, geom.partThickness - 2 * d)
          : DEFAULT_CAVITY_GAP,
      farWall: { recipe, depth: d },
      then: { kind: 'escape' },
    };
  }
  const top = topDepth(geom);
  const bottom = geom.bottomShellLayers * geom.layer;
  const gap =
    geom.partThickness !== undefined
      ? Math.max(0, geom.partThickness - top - bottom)
      : DEFAULT_CAVITY_GAP;
  if (geom.infillDensity > 0)
    return {
      kind: 'infill',
      density: geom.infillDensity,
      recipe,
      thickness: gap,
      then: {
        kind: 'infill',
        density: 1,
        recipe,
        thickness: bottom,
        then: bed,
      },
    };
  return {
    kind: 'cavity',
    gap,
    farWall: { recipe, depth: bottom },
    then: bed,
  };
}

/**
 * Observation geometry of a table bake: a wall at angle `angle` (degrees to horizontal) or a flat top, from
 * the print geometry (default: the model's own defaults). No camera tilt, no sample window.
 */
export function bakeGeometry(
  m: ModelV2,
  recipe: RecipeRef,
  angle: number | 'top',
  pg: PrintGeometry = modelPrintGeometry(m),
): ObsGeometry {
  if (angle === 'top')
    return {
      mode: 'top',
      theta: 0,
      psi: 0,
      depth: topDepth(pg),
      layer: pg.layer,
      backing: backingFor(pg, 'top', recipe, m.interior),
    };
  return {
    mode: 'face',
    theta: angle,
    psi: 0,
    depth: wallDepth(pg),
    layer: pg.layer,
    backing: backingFor(pg, 'wall', recipe, m.interior),
  };
}

function walk(b: Backing, out: RecipeRef[]): void {
  for (let guard = 0; guard < 32; guard++) {
    if (b.kind === 'cavity') out.push(b.farWall.recipe);
    else if (b.kind === 'infill') out.push(b.recipe);
    if (b.kind === 'enclosure') {
      out.push(b.recipe);
      b = b.then;
      continue;
    }
    if (
      b.kind === 'mirror' ||
      b.kind === 'escape' ||
      b.kind === 'lambert' ||
      b.kind === 'diffuser'
    )
      return;
    b = b.then;
  }
}

/** All recipes referenced by far walls and infill in a geometry's backings (including windows and ZCores). */
export function farRecipes(geom: ObsGeometry): RecipeRef[] {
  const out: RecipeRef[] = [];
  const bs: Backing[] = [];
  const b = geom.backing;
  if ('zSplit' in b) bs.push((b as ZCore).below, (b as ZCore).above);
  else bs.push(b);
  const w = geom.window;
  if (w && 'xEdge' in w) bs.push(w.left, w.right);
  for (const x of bs) walk(x, out);
  return out;
}

const sameRecipe = (a: RecipeRef, b: RecipeRef) =>
  a.comps.length === b.comps.length &&
  a.comps.every((c, i) => c === b.comps[i] && a.ratios[i] === b.ratios[i]);

/**
 * The single recipe behind the near wall, or undefined. The kernel resolves every cavity far wall and
 * infill region with one stack, so a geometry that names two different recipes is rejected.
 */
export function farRecipe(geom: ObsGeometry): RecipeRef | undefined {
  const all = farRecipes(geom);
  for (const r of all)
    if (!sameRecipe(r, all[0]))
      throw new Error(
        'backing chain names two different far-wall recipes; the kernel supports one',
      );
  return all[0];
}
