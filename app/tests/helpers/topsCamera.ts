// Test scene of the stage 3B tops geometry: the elements of one piece and a camera of one of its views.
import type { V3 } from '../../src/lib/calibration/v3/types';
import type { TopsGeometry } from '../../src/lib/calibration/tops/topsGeometry';
import type { ViewId } from '../../src/lib/calibration/tops/topsReadout';
import { lookAt, type Cam } from '../../src/lib/calibration/tops/topsSynth';

export interface TopsElement {
  id: string;
  /** 'unit' or a pin material */
  kind: 'unit' | 'K' | 'W';
  label?: string;
  faces: TopsGeometry['units'][number]['faces'];
  x0: number;
}

/** Every unit and pin of one piece, left to right as seen from the front (increasing x). */
export function topsElements(geom: TopsGeometry, piece: number): TopsElement[] {
  return [
    ...geom.units
      .filter((u) => u.piece === piece)
      .map((u) => ({
        id: u.id,
        kind: 'unit' as const,
        label: u.label,
        faces: u.faces,
        x0: u.faces.wall.corners[0][0],
      })),
    ...geom.pins
      .filter((p) => p.piece === piece)
      .map((p) => ({
        id: p.id,
        kind: p.material,
        faces: p.faces,
        x0: p.faces.wall.corners[0][0],
      })),
  ].sort((a, b) => a.x0 - b.x0);
}

/** Extent of one piece's faces in world mm. */
function pieceBox(geom: TopsGeometry, piece: number) {
  const lo: V3 = [Infinity, Infinity, Infinity],
    hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const e of topsElements(geom, piece))
    for (const f of Object.values(e.faces))
      for (const c of f.corners)
        for (let k = 0; k < 3; k++) {
          lo[k] = Math.min(lo[k], c[k]);
          hi[k] = Math.max(hi[k], c[k]);
        }
  return { lo, hi };
}

/**
 * A camera of one view of a piece: overhead looks down from in front of the wall (wall side at the bottom of the
 * image), frontal looks at the wall from the front, perp45 looks along the normal of the 45 degree face from behind.
 * The piece fills about 90 % of the image width.
 */
export function topsViewCamera(
  geom: TopsGeometry,
  piece: number,
  view: ViewId,
  w: number,
  h: number,
): Cam {
  const { lo, hi } = pieceBox(geom, piece);
  const c: V3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const width = hi[0] - lo[0];
  const f = 0.9 * w; // focal length in px
  const dist = (f * width) / (0.9 * w);
  if (view === 'overhead')
    return lookAt(
      [c[0], c[1] - dist * 0.12, c[2] + dist],
      c,
      [0, 1, 0],
      f,
      w,
      h,
    );
  if (view === 'frontal')
    return lookAt([c[0], lo[1] - dist, c[2]], c, [0, 0, 1], f, w, h);
  const s = Math.SQRT1_2;
  return lookAt(
    [c[0], c[1] + dist * s, c[2] + dist * s],
    c,
    [0, 0, 1],
    f,
    w,
    h,
  );
}
