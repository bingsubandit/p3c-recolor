// Stage 3B tops print: the world-space geometry of every measured face and the measurement windows on it.
// Frozen with the readout (project/test-prints/s3b-tops/READOUT-FREEZE.md). Design: project/research/s3b-tops-design-2026-12-17.md §5.
//
// The geometry is derived from the job layout (project/research/s3b-tops/job_layout_draft.json, written by
// s3b_job_make.py) by `deriveTopsGeometry`; `topsGeometry.json` is its committed output (app/scripts/tops_geometry.ts).
// Pins are not in the layout: s3b_job_make.py puts the sequence K U W U K U W U K (cut after the last unit) on every
// piece, GAP 1 mm, K 3 mm and W 6 mm wide, MARGIN 4 mm to the base edge. deriveTopsGeometry rebuilds them from the
// unit positions and checks them against the piece extents.
import type { RGB } from '../../color';

export type FaceKind = 'wall' | 'slope20' | 'top' | 'slope45';
export const FACE_KINDS: FaceKind[] = ['wall', 'slope20', 'top', 'slope45'];
export type V3 = [number, number, number];

/** A planar measured face: its four corners in world mm and its in-plane size. Corner order: (u,v) = (0,0), (uLen,0), (uLen,vLen), (0,vLen); u runs along +x, v up the face. */
export interface FaceGeom {
  corners: [V3, V3, V3, V3];
  uLen: number;
  vLen: number;
}
export type FaceSet = Record<FaceKind, FaceGeom>;

export interface UnitGeom {
  id: string;
  label: string;
  piece: number;
  unit: number;
  thin: boolean;
  /** in-plane u (mm from the unit's left edge) of the A|B split */
  uSplit: number;
  faces: FaceSet;
  /** ids of the K and W pin beside this unit, the references at every angle */
  pinK: string;
  pinW: string;
}
export interface PinGeom {
  id: string;
  piece: number;
  material: 'K' | 'W';
  faces: FaceSet;
}
export interface TopsGeometry {
  format: 'p3c-s3b-tops-geometry';
  baseZ: number;
  units: UnitGeom[];
  pins: PinGeom[];
}

// Constants of s3b_job_make.py (layout geometry that the layout file does not carry).
export const BASE_Z = 1.0;
export const PIN_WIDTH = { K: 3.0, W: 6.0 } as const;
export const PIN_GAP = 1.0;
export const PIECE_MARGIN = 4.0;

interface LayoutUnit {
  piece: number;
  unit: number;
  label: string;
  thin: boolean;
  x0: number;
  xm: number;
  x1: number;
  y0: number;
}
export interface Layout {
  units: LayoutUnit[];
  pieces: { piece: number; x0: number; x1: number }[];
  profile: [number, number][];
}

function faces(
  x0: number,
  x1: number,
  y0: number,
  p: [number, number][],
): FaceSet {
  // profile: (0,0) (DEPTH,0) (DEPTH,HB) (YS+YT,H1) (YS,H1) (0,H0)
  const [, , , pb, pc, pd] = p;
  const seg = (a: [number, number], b: [number, number]): FaceGeom => {
    const P = (x: number, s: [number, number]): V3 => [
      x,
      y0 + s[0],
      BASE_Z + s[1],
    ];
    return {
      corners: [P(x0, a), P(x1, a), P(x1, b), P(x0, b)],
      uLen: x1 - x0,
      vLen: Math.hypot(b[0] - a[0], b[1] - a[1]),
    };
  };
  return {
    wall: seg([0, 0], pd),
    slope20: seg(pd, pc),
    top: seg(pc, pb),
    slope45: seg(pb, p[2]),
  };
}

export function deriveTopsGeometry(layout: Layout): TopsGeometry {
  const units: UnitGeom[] = [];
  const pins: PinGeom[] = [];
  const p = layout.profile;
  for (const piece of layout.pieces) {
    const us = layout.units.filter((u) => u.piece === piece.piece);
    const y0 = us[0].y0;
    // pin j is K for even j, W for odd j; pin j lies before unit j (the last pin after the last unit)
    const mk = (j: number, x0: number, x1: number): PinGeom => {
      const material = j % 2 === 0 ? 'K' : 'W';
      if (Math.abs(x1 - x0 - PIN_WIDTH[material]) > 1e-9)
        throw new Error(`pin ${j} of piece ${piece.piece} has the wrong width`);
      return {
        id: `P${piece.piece}${material}${j}`,
        piece: piece.piece,
        material,
        faces: faces(x0, x1, y0, p),
      };
    };
    const own: PinGeom[] = [];
    us.forEach((u, i) => {
      const w = PIN_WIDTH[i % 2 === 0 ? 'K' : 'W'];
      own.push(mk(i, u.x0 - PIN_GAP - w, u.x0 - PIN_GAP));
    });
    const last = us[us.length - 1];
    own.push(
      mk(
        us.length,
        last.x1 + PIN_GAP,
        last.x1 + PIN_GAP + PIN_WIDTH[us.length % 2 === 0 ? 'K' : 'W'],
      ),
    );
    const end = own[own.length - 1].faces.wall.corners[1][0];
    if (Math.abs(end + PIECE_MARGIN - piece.x1) > 1e-9)
      throw new Error(`piece ${piece.piece}: pins do not end at the base edge`);
    pins.push(...own);
    us.forEach((u, i) => {
      const a = own[i],
        b = own[i + 1];
      units.push({
        id: `P${u.piece}U${u.unit}`,
        label: u.label,
        piece: u.piece,
        unit: u.unit,
        thin: u.thin,
        uSplit: u.xm - u.x0,
        faces: faces(u.x0, u.x1, u.y0, p),
        pinK: a.material === 'K' ? a.id : b.id,
        pinW: a.material === 'W' ? a.id : b.id,
      });
    });
  }
  return { format: 'p3c-s3b-tops-geometry', baseZ: BASE_Z, units, pins };
}

// ---- windows ----------------------------------------------------------------------------------------------------

/** Window inset from every face edge and from the A|B split (mm, in the face plane): design :162. */
export const INSET_MM = 3;
/** Wall window, mm above the base (z, up the wall face): design :162. */
export const WALL_Z_MM: [number, number] = [1, 3];
/** W's light-diffusion (lateral transport) length, mm: the design's value (:233), set by the lead as the W pin's lateral inset. */
export const W_TRANSPORT_MM = 2;

/**
 * Black's fitted optics: mu_t and single-scattering albedo per channel (r, g, b), g = 0, from the Dec 3 joint wall and
 * top-down wedge fit, `mut[3]` and `albedo[3]` of app/tests/fixtures/historical/model_cone.json (the same table whose
 * white gives the "diffusion length about 2 to 3 mm" of project/research/deterministic-rte-nonflat.md).
 */
export const BLACK_MUT: RGB = [
  21.29064, 24.471999999999998, 16.981440000000003,
];
export const BLACK_ALBEDO: RGB = [
  0.27113623146012256, 0.2770029730540884, 0.3033583374269488,
];

/**
 * Transport (diffusion) length 1 / sigma_eff of a medium, mm. Diffusion theory: sigma_eff = sqrt(3 mu_a (mu_a + mu_s'))
 * with mu_a = mu_t (1 - albedo) and mu_s' = mu_t albedo (1 - g), g = 0 here, so mu_a + mu_s' = mu_t.
 */
export function transportLength(mut: number, albedo: number, g = 0): number {
  const mua = mut * (1 - albedo);
  const mus1 = mut * albedo * (1 - g);
  return 1 / Math.sqrt(3 * mua * (mua + mus1));
}

/** K's transport length: the longest of the three channels (the conservative one), mm. */
export const K_TRANSPORT_MM = Math.max(
  ...BLACK_MUT.map((m, c) => transportLength(m, BLACK_ALBEDO[c])),
);

export interface WinRect {
  /** `${element}/${face}/${half}`; half is A, B (tops and 20 degree slopes), AB (across both halves) or P (a pin) */
  id: string;
  element: string;
  face: FaceKind;
  half: 'A' | 'B' | 'AB' | 'P';
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

function vRange(face: FaceKind, f: FaceGeom): [number, number] {
  return face === 'wall' ? WALL_Z_MM : [INSET_MM, f.vLen - INSET_MM];
}
function check(w: WinRect): WinRect {
  if (!(w.u1 > w.u0) || !(w.v1 > w.v0))
    throw new Error(
      `window ${w.id} has no area (${w.u0}..${w.u1} x ${w.v0}..${w.v1})`,
    );
  return w;
}

/** Windows of a unit face: halves for the top and the 20 degree slope; across both halves for the wall and the 45 degree face. */
export function unitWindows(u: UnitGeom, face: FaceKind): WinRect[] {
  const f = u.faces[face];
  const [v0, v1] = vRange(face, f);
  const mk = (half: WinRect['half'], u0: number, u1: number) =>
    check({
      id: `${u.id}/${face}/${half}`,
      element: u.id,
      face,
      half,
      u0,
      u1,
      v0,
      v1,
    });
  if (face === 'top' || face === 'slope20')
    return [
      mk('A', INSET_MM, u.uSplit - INSET_MM),
      mk('B', u.uSplit + INSET_MM, f.uLen - INSET_MM),
    ];
  return [mk('AB', INSET_MM, f.uLen - INSET_MM)];
}

/** Window of a pin face: the unit's inset along the pin length (same v range, so the same angle and place), the pin's own lateral transport length across its width. */
export function pinWindow(
  p: PinGeom,
  face: FaceKind,
  lateral: { K: number; W: number } = { K: K_TRANSPORT_MM, W: W_TRANSPORT_MM },
): WinRect {
  const f = p.faces[face];
  const [v0, v1] = vRange(face, f);
  const L = lateral[p.material];
  return check({
    id: `${p.id}/${face}/P`,
    element: p.id,
    face,
    half: 'P',
    u0: L,
    u1: f.uLen - L,
    v0,
    v1,
  });
}
