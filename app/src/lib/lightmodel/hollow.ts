// A recipe printed as a hollow see-through part on a vertical wall: front wall, air, the same wall behind, then a
// backing (project/research/transparent-preview-2026-12.md, section 1c). Uncalibrated: no print has tested it.
import type { engineObs } from './engine';

/** Free path between the two walls, mm. In a laterally infinite slab it has no effect. */
const GAP_MM = 8;

export const behindHollow = (
  o: ReturnType<typeof engineObs>,
  backR: number,
): ReturnType<typeof engineObs> => ({
  recipe: o.recipe,
  geom: {
    ...o.geom,
    backing: {
      kind: 'cavity',
      gap: GAP_MM,
      farWall: { recipe: o.recipe, depth: o.geom.depth },
      then: { kind: 'lambert', r: backR },
    },
  },
});
