// The registered paper-strip rule of plate A' (predictions.md, "Erratum of 2026-12-06"): plate mm at z = 0, x from the centre
// of the first pin to the centre of the last pin, y from 8 to 14 mm in front of the base front edge, 8 cells, projected
// with the fitted camera; a cell within 2 mm of any piece's projected base outline is dropped. Moved unchanged out of
// plate_a_measure.sim.ts so that the set N registration reads the same strips.
import {
  fitCamera,
  project,
  unprojectToZ,
} from '../src/lib/calibration/v3/camera';
import { pinPlace } from '../src/lib/calibration/v3/pins';
import {
  PAPER_CLIP_MAX,
  type PaperCell,
} from '../src/lib/calibration/v3/paper';
import { quadPixels, statOf } from '../src/lib/calibration/v3/sample';
import { cmykwPlan } from '../src/lib/calibration/v3/synth';

const plan = cmykwPlan();

// ---- the paper-strip rule (erratum of Dec 6)
type P2 = [number, number];
const hull = (pts: P2[]): P2[] => {
  const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cr = (o: P2, a: P2, b: P2) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: P2[] = [],
    up: P2[] = [];
  for (const q of p) {
    while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0)
      lo.pop();
    lo.push(q);
  }
  for (const q of p.slice().reverse()) {
    while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], q) <= 0)
      up.pop();
    up.push(q);
  }
  return [...lo.slice(0, -1), ...up.slice(0, -1)];
};
const inConvex = (poly: P2[], q: P2): boolean =>
  poly.every((a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0;
  });
const segDist = (p: P2, a: P2, b: P2): number => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1];
  const t = Math.max(
    0,
    Math.min(
      1,
      ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1),
    ),
  );
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
/** distance between two convex polygons (CCW), 0 when they overlap */
function polyDist(a: P2[], b: P2[]): number {
  if (a.some((q) => inConvex(b, q)) || b.some((q) => inConvex(a, q))) return 0;
  let m = Infinity;
  for (const [u, v] of [
    [a, b],
    [b, a],
  ] as const)
    for (const q of u)
      for (let i = 0; i < v.length; i++)
        m = Math.min(m, segDist(q, v[i], v[(i + 1) % v.length]));
  // crossing edges without a vertex inside (a plus shape)
  const cross = (p1: P2, p2: P2, p3: P2, p4: P2) => {
    const d =
      (p2[0] - p1[0]) * (p4[1] - p3[1]) - (p2[1] - p1[1]) * (p4[0] - p3[0]);
    if (!d) return false;
    const t =
      ((p3[0] - p1[0]) * (p4[1] - p3[1]) - (p3[1] - p1[1]) * (p4[0] - p3[0])) /
      d;
    const u =
      ((p3[0] - p1[0]) * (p2[1] - p1[1]) - (p3[1] - p1[1]) * (p2[0] - p1[0])) /
      d;
    return t >= 0 && t <= 1 && u >= 0 && u <= 1;
  };
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < b.length; j++)
      if (cross(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length]))
        return 0;
  return m;
}
const PAPER_Y_NEAR = 8;
const PAPER_Y_FAR = 14;
const PAPER_CLEARANCE_MM = 2;

/** x of the first and last pin centre of a piece; the wedge piece has no pins: its base extent (68 to 188 mm, the pin range of A and B) */
function stripX(piece: number): [number, number] {
  const pc = plan.pieces[piece];
  if (!pc.pinCount) return [pc.base.x0, pc.base.x1];
  const a = pinPlace(plan, pc.pinFirst),
    b = pinPlace(plan, pc.pinFirst + pc.pinCount - 1);
  return [a.x0 + a.w / 2, b.x0 + b.w / 2];
}

export interface RuleCell {
  x: number;
  quad: [number, number][];
  dropped?: string;
  reading?: PaperCell['reading'];
}
export function ruleStrip(
  image: Parameters<typeof quadPixels>[0],
  piece: number,
  camera: ReturnType<typeof fitCamera>,
  cams: { piece: number; camera: ReturnType<typeof fitCamera> }[],
): RuleCell[] {
  const [xa, xb] = stripX(piece);
  const yF = plan.pieces[piece].base.y0;
  const toPlane = (p: { x: number; y: number }): P2 => {
    const w = unprojectToZ(camera, p, 0);
    return [w[0], w[1]];
  };
  // every piece's base footprint (z = 0) as seen through its own camera, in this piece's z = 0 plane, mm
  const outlines = cams.map((o) => {
    const b = plan.pieces[o.piece].base;
    const pts: P2[] = [];
    for (const [x, y] of [
      [b.x0, b.y0],
      [b.x1, b.y0],
      [b.x1, b.y1],
      [b.x0, b.y1],
    ])
      pts.push(toPlane(project(o.camera, [x, y, 0])));
    return { piece: o.piece, poly: hull(pts) };
  });
  const n = 8;
  const cells: RuleCell[] = [];
  for (let i = 0; i < n; i++) {
    const x0 = xa + ((xb - xa) * i) / n,
      x1 = xa + ((xb - xa) * (i + 1)) / n;
    const y0 = yF - PAPER_Y_FAR,
      y1 = yF - PAPER_Y_NEAR;
    const rect: P2[] = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
    const quad = rect.map(([x, y]) => {
      const p = project(camera, [x, y, 0]);
      return [p.x, p.y] as P2;
    });
    const cell: RuleCell = { x: (x0 + x1) / 2, quad };
    const near = outlines.find(
      (o) => polyDist(rect, o.poly) < PAPER_CLEARANCE_MM,
    );
    if (near)
      cell.dropped = `${polyDist(rect, near.poly).toFixed(1)} mm from the base of piece ${near.piece}`;
    else {
      const q = quad.map(([x, y]) => ({ x, y }));
      const px = quadPixels(image, q);
      if (!px.n) cell.dropped = 'no pixels';
      else {
        const st = statOf(px, 'median');
        if (st.clipFrac > PAPER_CLIP_MAX) cell.dropped = 'clipped';
        else
          cell.reading = {
            id: `paper:${i}`,
            lin: st.lin,
            n: st.n,
            clipFrac: st.clipFrac,
            crushFrac: st.crushFrac,
            spread: st.spread,
          };
      }
    }
    cells.push(cell);
  }
  return cells;
}
