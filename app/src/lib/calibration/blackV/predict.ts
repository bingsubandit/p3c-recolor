// Kernel geometry of every readout window of print V: the same geometries as calibration/v3/observations.ts builds
// for plate v3 (skin over a solid core, wedge tile over the K|W half base, solid pins), at the nominal level camera.
import type {
  Backing,
  ObsGeometry,
  RecipeRef,
} from '../../lightmodel/v2/types';
import { PAPER_R, PLATE_LAYER } from '../v3/observations';
import { WEDGE_FAR, WEDGE_NEAR } from '../v3/wedge';
import { VGEOM, type BlackVPlan, type VWindow } from './plan';

const solo = (slot: number): RecipeRef => ({ comps: [slot - 1], ratios: [1] });

export interface WindowKernel {
  recipe: RecipeRef;
  geometry: ObsGeometry;
}

const halfBacking = (slot: number): Backing => ({
  kind: 'solid',
  material: slot - 1,
  thickness: VGEOM.SBASE,
  then: { kind: 'lambert', r: PAPER_R },
});

/**
 * The recipe and the geometry the kernel predicts for a window. Camera: level and square (psi 0), the nominal camera
 * of the print instructions.
 */
export function windowKernel(plan: BlackVPlan, w: VWindow): WindowKernel {
  const g = VGEOM;
  const coreSlot = w.backing === 'K' ? plan.refK : plan.refW;
  if (w.feature === 'pin')
    return {
      recipe: solo(coreSlot),
      geometry: {
        mode: 'face',
        theta: 90,
        psi: 0,
        depth: g.UD,
        layer: PLATE_LAYER,
        backing: { kind: 'escape' },
      },
    };
  if (w.feature === 'skin') {
    const u = plan.units[w.unit!];
    const depth = w.depthMm!;
    return {
      recipe: {
        comps: u.recipe.slots.map((s) => s - 1),
        ratios: [...u.recipe.ratios],
      },
      geometry: {
        mode: 'face',
        theta: 90,
        psi: 0,
        depth,
        layer: PLATE_LAYER,
        backing: {
          kind: 'solid',
          material: coreSlot - 1,
          thickness: g.UD - depth,
          then: { kind: 'escape' },
        },
      },
    };
  }
  // tile or bare half: a wedge window over the K|W split base, relative to the K|W edge
  const [x0, x1] =
    w.backing === 'K' ? [-WEDGE_FAR, -WEDGE_NEAR] : [WEDGE_NEAR, WEDGE_FAR];
  const recipe =
    w.feature === 'bare'
      ? solo(coreSlot)
      : {
          comps: plan.units[w.unit!].recipe.slots.map((s) => s - 1),
          ratios: [...plan.units[w.unit!].recipe.ratios],
        };
  return {
    recipe,
    geometry: {
      mode: 'top',
      theta: 0,
      psi: 0,
      depth: w.depthMm ?? 0,
      layer: PLATE_LAYER,
      backing: halfBacking(coreSlot),
      window: {
        x0,
        x1,
        xEdge: 0,
        left: halfBacking(plan.refK),
        right: halfBacking(plan.refW),
      },
    },
  };
}

/** Stable key of a (recipe, geometry) pair: windows with equal keys share one prediction. */
export const kernelKey = (k: WindowKernel): string =>
  JSON.stringify([k.recipe, k.geometry]);
