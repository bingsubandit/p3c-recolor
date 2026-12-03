// Geometry of the v3 calibration plate: closed prisms (polygon extruded between two levels, ear-clipped
// caps) assembled into named parts, a port of the geometry section of calplate_v3_make.py. Plate
// coordinates are the generator's (256 mm bed frame); `origin` moves them to bed coordinates.
import { slotLabel } from '../../optimizer';
import type { PlateGeometry, PlateV3Plan, V3 } from './types';

export type Mesh = { V: V3[]; F: [number, number, number][] };

/** One printable part: solid (20 shell layers) or tower (3 walls, 0 % infill, shells 5). */
export interface PlatePart {
  name: string;
  /** Paint state = source extruder of the plan's assignments. */
  state: number;
  kind: 'solid' | 'tower';
  V: V3[];
  F: [number, number, number][];
}

type P2 = [number, number];

const cross = (o: P2, a: P2, b: P2) =>
  (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Ear clipping of a counter-clockwise simple polygon: index triples. */
export function earClip(poly: P2[]): [number, number, number][] {
  const idx = poly.map((_, i) => i);
  const inside = (p: P2, a: P2, b: P2, c: P2) =>
    cross(a, b, p) >= -1e-12 &&
    cross(b, c, p) >= -1e-12 &&
    cross(c, a, p) >= -1e-12;
  const tris: [number, number, number][] = [];
  while (idx.length > 3) {
    let clipped = false;
    for (let k = 0; k < idx.length; k++) {
      const i0 = idx[(k + idx.length - 1) % idx.length],
        i1 = idx[k],
        i2 = idx[(k + 1) % idx.length];
      const a = poly[i0],
        b = poly[i1],
        c = poly[i2];
      if (cross(a, b, c) <= 1e-12) continue;
      if (
        idx.some(
          (j) => j !== i0 && j !== i1 && j !== i2 && inside(poly[j], a, b, c),
        )
      )
        continue;
      tris.push([i0, i1, i2]);
      idx.splice(k, 1);
      clipped = true;
      break;
    }
    if (!clipped) throw new Error('ear clip failed');
  }
  tris.push([idx[0], idx[1], idx[2]]);
  return tris;
}

/** Extrude a simple 2D polygon between w0 and w1; mapper(u, v, w) -> xyz. Outward normals. */
export function prism(
  polyIn: P2[],
  w0: number,
  w1: number,
  mapper: (u: number, v: number, w: number) => V3,
): Mesh {
  const n = polyIn.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = polyIn[i],
      b = polyIn[(i + 1) % n];
    area += a[0] * b[1] - b[0] * a[1];
  }
  const poly = area < 0 ? [...polyIn].reverse() : polyIn;
  const V: V3[] = [
    ...poly.map(([u, v]) => mapper(u, v, w0)),
    ...poly.map(([u, v]) => mapper(u, v, w1)),
  ];
  let F: [number, number, number][] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    F.push([i, j, n + j], [i, n + j, n + i]);
  }
  for (const [a, b, c] of earClip(poly)) {
    F.push([n + a, n + b, n + c], [a, c, b]);
  }
  let vol = 0;
  for (const [a, b, c] of F) {
    const p = V[a],
      q = V[b],
      r = V[c];
    vol +=
      p[0] * (q[1] * r[2] - q[2] * r[1]) -
      p[1] * (q[0] * r[2] - q[2] * r[0]) +
      p[2] * (q[0] * r[1] - q[1] * r[0]);
  }
  if (vol < 0) F = F.map(([a, b, c]) => [a, c, b]);
  return { V, F };
}

export const box = (
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
): Mesh =>
  prism(
    [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    z0,
    z1,
    (u, v, w) => [u, v, w],
  );

/** Source extruder (paint state) printing a physical slot: units use their own index + 1. */
export const physState = (slot: number): number => 100 + slot;

/**
 * Every part of the plate in generator order: row base, per unit (K core, skin/K, W core, skin/W, tower),
 * pins, strip bases, wedge tiles. Vertices are in bed coordinates (plan.geometry.origin applied).
 */
export function buildPlateParts(plan: PlateV3Plan): PlatePart[] {
  const g = plan.geometry;
  const { x: ox, y: oy } = g.origin;
  const parts: PlatePart[] = [];
  const add = (
    name: string,
    state: number,
    m: Mesh,
    kind: PlatePart['kind'] = 'solid',
  ) =>
    parts.push({
      name,
      state,
      kind,
      V: m.V.map(([x, y, z]) => [x + ox, y + oy, z] as V3),
      F: m.F,
    });
  const half = g.uw / 2;
  const kS = physState(plan.refK),
    wS = physState(plan.refW);
  add(
    'Row base K',
    kS,
    box(g.rowBase.x0, g.rowBase.y0, 0, g.rowBase.x1, g.rowBase.y1, 1.0),
  );
  const uy0 = UNIT_Y0;
  plan.units.forEach((u, i) => {
    const x0 = u.x0,
      y0 = uy0,
      tag = `U${String(i + 1).padStart(2, '0')} ${u.label}`;
    const own = i + 1;
    for (const [core, za, zb, cs] of [
      ['K core', g.zK0, g.zK1, kS],
      ['W core', g.zK1, g.zW1, wS],
    ] as const) {
      // stepped core: the left column reaches the front face (bare reference), the right sits behind the skin
      const poly: P2[] = [
        [x0, y0],
        [x0 + half, y0],
        [x0 + half, y0 + plan.skin],
        [x0 + g.uw, y0 + plan.skin],
        [x0 + g.uw, y0 + g.ud],
        [x0, y0 + g.ud],
      ];
      add(
        `${tag} ${core}`,
        cs,
        prism(poly, za, zb, (a, b, c) => [a, b, c]),
      );
      add(
        `${tag} skin/${core[0]}`,
        own,
        box(x0 + half, y0, za, x0 + g.uw, y0 + plan.skin, zb),
      );
    }
    // tower: profile in (y, z): vertical face, 45 degree front roof, flat top; extruded along x
    const prof: P2[] = [
      [y0, g.zW1],
      [y0 + g.ud, g.zW1],
      [y0 + g.ud, g.zTop],
      [y0 + 4, g.zTop],
      [y0, g.zRF],
    ];
    add(
      `${tag} tower`,
      own,
      prism(prof, x0, x0 + g.uw, (u2, v, w) => [w, u2, v]),
      'tower',
    );
  });
  const rx0 = plan.units.length
    ? plan.units[0].x0 - g.pinw
    : g.rowBase.x0 + 2.25;
  for (let k = 0; k <= plan.units.length; k++)
    add(
      `Pin ${String(k).padStart(2, '0')}`,
      wS,
      box(
        rx0 + k * g.pitch,
        uy0 + 2,
        1.0,
        rx0 + k * g.pitch + g.pinw,
        uy0 + g.ud,
        g.zTop,
      ),
    );
  // wedge strip rows: base half K (front) / half W (back), tiles per group
  const rows = Math.max(0, ...plan.wedge.map((w) => w.row)) + 1;
  for (let r = 0; r < rows; r++) {
    const gs = plan.wedge.filter((w) => w.row === r);
    if (!gs.length) continue;
    const sy0 = g.stripBase.y0 + r * STRIP_ROW_PITCH;
    const sx0 = gs[0].x0,
      sx1 = gs[gs.length - 1].x0 + g.tile * g.steps;
    const suffix = r ? ` row ${r + 1}` : '';
    add(
      `Strip base K (front)${suffix}`,
      kS,
      box(sx0, sy0, 0, sx1, sy0 + g.sd / 2, g.sbase),
    );
    add(
      `Strip base W (back)${suffix}`,
      wS,
      box(sx0, sy0 + g.sd / 2, 0, sx1, sy0 + g.sd, g.sbase),
    );
  }
  for (const w of plan.wedge) {
    const sy0 = g.stripBase.y0 + w.row * STRIP_ROW_PITCH;
    w.tiles.forEach((t, ti) => {
      if (!t) return;
      add(
        `Wedge ${slotLabel(w.slot)} ${t.toFixed(1)}mm`,
        physState(w.slot),
        box(
          w.x0 + ti * g.tile,
          sy0,
          g.sbase,
          w.x0 + (ti + 1) * g.tile,
          sy0 + g.sd,
          g.sbase + t,
        ),
      );
    });
  }
  return parts;
}

/** Front face of the units (plate y, mm). */
export const UNIT_Y0 = 14;

/** Distance between strip rows (the second row is the reserved ladder area, y 64 to 80). */
export const STRIP_ROW_PITCH = 20;

export const partBounds = (p: Pick<PlatePart, 'V'>) => {
  const lo: V3 = [Infinity, Infinity, Infinity],
    hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const v of p.V)
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], v[k]);
      hi[k] = Math.max(hi[k], v[k]);
    }
  return { lo, hi };
};

export type { PlateGeometry };
