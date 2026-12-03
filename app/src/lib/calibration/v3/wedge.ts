// Wedge strip boxes (WS3): per group and tile, one box over the K half and one over the W half of the base.
import type { FeatureBox, PlateV3Plan, V3 } from './types';

/** Distance between the first and the second strip row (the reserved ladder area starts 20 mm behind). */
export const WEDGE_ROW_PITCH = 20;
/** The sampled strip of a half: this far from the K|W edge, mm. */
export const WEDGE_NEAR = 1.7;
export const WEDGE_FAR = 4.0;

export const wedgeId = (half: 'K' | 'W', group: number, tile: number): string =>
  `T:wedge${half}:${group}:${tile}`;

/** Front-left y of a group's strip (plate coordinates). */
export const wedgeY0 = (plan: PlateV3Plan, row: number): number =>
  plan.geometry.stripBase.y0 + row * WEDGE_ROW_PITCH;

/**
 * The wedge boxes: for every group g and tile index t, the K half and the W half, in the overhead photo. The
 * box is the middle third of the tile in x, 1.7 to 4.0 mm from the K|W edge, on the tile's top at
 * z = base + thickness. References are the bare tile (index 0) of the same group; statistic p30.
 */
export function wedgeBoxes(plan: PlateV3Plan): FeatureBox[] {
  const g = plan.geometry;
  const out: FeatureBox[] = [];
  plan.wedge.forEach((grp, gi) => {
    const y0 = wedgeY0(plan, grp.row);
    const edge = y0 + g.sd / 2;
    grp.tiles.forEach((t, ti) => {
      const x0 = grp.x0 + ti * g.tile + g.tile / 3;
      const x1 = grp.x0 + ti * g.tile + (2 * g.tile) / 3;
      const z = g.sbase + t;
      for (const half of ['K', 'W'] as const) {
        const ya = half === 'K' ? edge - WEDGE_FAR : edge + WEDGE_NEAR;
        const yb = half === 'K' ? edge - WEDGE_NEAR : edge + WEDGE_FAR;
        const corners: [V3, V3, V3, V3] = [
          [x0, ya, z],
          [x1, ya, z],
          [x1, yb, z],
          [x0, yb, z],
        ];
        out.push({
          feature: half === 'K' ? 'wedgeK' : 'wedgeW',
          group: gi,
          tile: ti,
          photo: 'T',
          corners3d: corners,
          stat: 'p30',
          refs: { k: wedgeId('K', gi, 0), w: wedgeId('W', gi, 0) },
        });
      }
    });
  });
  return out;
}
