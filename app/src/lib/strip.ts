// Printable plate engine: a small printable plate with one round nub (cylinder wall + 45 degree cone) per distinct recipe of the
// current assignments (plus pure White and Black references), so the user can see what each mix really
// prints like. Built as one painted mesh and exported through the normal P3C pipeline, so the slot layout
// (pure -> physical slot, mixes -> 6, 7, ... in first-appearance order) matches the model export.
import { linToLab, type Lab } from './color';
import {
  assignmentFor,
  predictedLin,
  recipeKey,
  getRoles,
  table,
} from './optimizer';
import { linToHex } from './color';
import { encodePaint } from './threemf/paint';
import {
  exportP3C,
  planSlots,
  TEST_PRINT_PROJECT_OVERRIDES,
} from './threemf/export';
import { bedCenter } from './textured';
import type { TexturedRaw } from './textured/types';
import type { ColorAssignment, LoadedModel, Recipe } from './types';

export const STRIP = {
  /** Round nubs: vertical cylinder wall topped with a 45 degree cone. */
  nubDiameter: 12,
  wallHeight: 10,
  coneHeight: 6,
  segments: 64,
  pitch: 14,
  /** y distance between rows (stadium seating: each row further back stands on a taller plinth). */
  rowPitch: 14.5,
  perRow: 13,
  baseThickness: 1.5,
  /** Wall bottom of a row sits this much above the tip of the cone of the row in front (at 0 deg view). */
  tierClearance: 1,
  /** plinth top in front of / behind the nubs of its row */
  ledge: 1.5,
  plinthGap: 1,
  cornerRadius: 3,
  margin: 4,
  /** left-end marker post (black), distinguishes the first nub of every row */
  postWidth: 3,
  postGap: 2,
  /** black backdrop behind the back row so every row has the same dark surroundings */
  backdropThickness: 2,
  backdropGap: 1,
  /**
   * Banded nubs (calibration plate): a black band at the bottom (K), a white band above it (W), then the
   * colour wall and the cone. The wall is bandedWallHeight tall in total, bands included.
   */
  refBandK: 3,
  refBandW: 7,
  bandedWallHeight: 18,
  /** Light trap of a K reference nub (diameter of the openings, mm). */
  trapDiameter: 2.5,
} as const;

/** z distance between the wall bottoms of consecutive rows for a wall of the given height. */
export const tierStep = (wall: number = STRIP.wallHeight): number =>
  wall + STRIP.coneHeight + STRIP.tierClearance;
/** Tier step of the palette strip (plain nubs) / of the banded calibration plate. */
export const TIER_STEP = tierStep(STRIP.wallHeight);
export const TIER_STEP_BANDED = tierStep(STRIP.bandedWallHeight);
const POST_SPACE = STRIP.postWidth + STRIP.postGap;

export interface StripNub {
  index: number;
  row: number;
  col: number;
  kind: 'recipe' | 'white' | 'black';
  recipe: Recipe;
  key: string;
  /** Source colors (extruders) that use this recipe. */
  usedBy: number[];
  /** Filament slot in the strip project (and in a model export with the same assignments). */
  slot: number;
  /** Predicted (or corrected) color of the vertical face. */
  hex: string;
  lab: Lab;
  /** Center on the plate (before bed placement), mm. */
  x: number;
  y: number;
  /** z of the bottom of the vertical wall (the cone starts wallHeight above it). */
  z0: number;
}

/**
 * Per-nub black/white reference bands (heights in mm above the plinth top, from the bottom of the nub): K
 * 0..kHeight, W kHeight..kHeight+wHeight, then the nub's own colour. Part colours are paint-state numbers
 * (source extruders of plan.assignments).
 */
export interface StripBands {
  kHeight: number;
  wHeight: number;
  /** source extruder of the black / white filament */
  kState: number;
  wState: number;
}

/** One separately printed base of a strip plan: consecutive rows on their own plate. */
export interface StripPiece {
  firstRow: number;
  rows: number;
  /** center of the piece's base on the plate, mm */
  cx: number;
  cy: number;
  width: number;
  depth: number;
}

/** Gap between pieces on the bed, mm. */
export const PIECE_GAP = 6;
/** Pieces of at most this many mm (x and y): close-up photos, see docs/bambu-studio-notes.md. */
export const MAX_PIECE_MM = 130;
/** Most nubs per row on a piece no wider than maxWidth mm. */
export const nubsPerRow = (maxWidth: number): number =>
  Math.max(
    1,
    Math.floor(
      (maxWidth - STRIP.nubDiameter - POST_SPACE - 2 * STRIP.margin) /
        STRIP.pitch,
    ) + 1,
  );

/** The pieces of a plan (one piece with every row when the plan has none). */
export const piecesOf = (
  plan: Pick<StripPlan, 'pieces' | 'rows' | 'width' | 'depth'>,
): StripPiece[] =>
  plan.pieces ?? [
    {
      firstRow: 0,
      rows: plan.rows,
      cx: 0,
      cy: 0,
      width: plan.width,
      depth: plan.depth,
    },
  ];

export interface StripPlan {
  /** Height of the vertical wall of every nub, mm (default STRIP.wallHeight). */
  wallHeight?: number;
  /** Per-nub black/white bands; absent: every nub is one solid recipe (the palette strip, old plates). */
  bands?: StripBands;
  nubs: StripNub[];
  cols: number;
  rows: number;
  width: number;
  depth: number;
  /** Nubs per row; row 0 is the back (highest) row, the last row is in front. */
  rowLens: number[];
  /**
   * Separate bases (pieces), each a few consecutive rows with its own plinths, backdrop and posts; absent:
   * one piece holding every row. Row numbers stay global; width / depth are those of the whole layout.
   */
  pieces?: StripPiece[];
  /** Filament slot of the base / plinth (black, or the darkest available). */
  baseSlot: number;
  /**
   * Draw a left-end marker post on every row (default true). Not needed when every row starts with a
   * black and ends with a white reference nub: those already tell left from right.
   */
  endMarkers?: boolean;
  /** Black backdrop behind each piece's back row (default true; the user plate has none: plain base only). */
  backdrop?: boolean;
  /**
   * Light traps in the black reference nubs (not read by any fit): a 2.5 mm hole down the cone tip and a
   * 4-facet pyramid pit in the wall beside the measured column. Plain (unbanded) plans only.
   */
  lightTrap?: boolean;
  /** Extra object settings (model_settings.config keys) for the plan, e.g. the top surface pattern. */
  settings?: Record<string, string>;
  /** Assignments used for the export; sourceExtruder k+1 is nub k, the last one is the base. */
  assignments: ColorAssignment[];
}

/**
 * Grid positions (plate-centered) for rows of the given lengths; rows are left aligned on one column grid.
 * With rowsPerPiece the rows are split into pieces of that many rows, each its own base laid out like a
 * plate (centered, z restarting), the pieces stacked in y with PIECE_GAP between them.
 */
export function layoutRows(
  rowLens: number[],
  wallHeight: number = STRIP.wallHeight,
  rowsPerPiece?: number,
) {
  const tier = tierStep(wallHeight);
  const nPieces = rowsPerPiece ? Math.ceil(rowLens.length / rowsPerPiece) : 1;
  const per = rowsPerPiece ?? Math.max(1, rowLens.length);
  const pieces: StripPiece[] = [];
  for (let k = 0; k < nPieces; k++) {
    const lens = rowLens.slice(k * per, (k + 1) * per);
    const cols = Math.max(1, ...lens);
    pieces.push({
      firstRow: k * per,
      rows: lens.length,
      cx: 0,
      cy: 0,
      width:
        (cols - 1) * STRIP.pitch +
        STRIP.nubDiameter +
        POST_SPACE +
        2 * STRIP.margin,
      depth:
        (lens.length - 1) * STRIP.rowPitch +
        STRIP.nubDiameter +
        2 * STRIP.margin,
    });
  }
  const total =
    pieces.reduce((a, p) => a + p.depth, 0) + PIECE_GAP * (nPieces - 1);
  let top = total / 2; // pieces from the +y edge downwards
  for (const p of pieces) {
    p.cy = top - p.depth / 2;
    top -= p.depth + PIECE_GAP;
  }
  const pos: { row: number; col: number; x: number; y: number; z0: number }[] =
    [];
  rowLens.forEach((len, row) => {
    const pc = pieces[Math.floor(row / per)];
    const local = row - pc.firstRow;
    const cols = Math.max(
      1,
      ...rowLens.slice(pc.firstRow, pc.firstRow + pc.rows),
    );
    for (let col = 0; col < len; col++)
      pos.push({
        row,
        col,
        x: pc.cx + (col - (cols - 1) / 2) * STRIP.pitch + POST_SPACE / 2,
        y: pc.cy + ((pc.rows - 1) / 2 - local) * STRIP.rowPitch,
        z0: STRIP.baseThickness + (pc.rows - 1 - local) * tier,
      });
  });
  return {
    pos,
    cols: Math.max(1, ...rowLens),
    rows: rowLens.length,
    pieces,
    width: Math.max(...pieces.map((p) => p.width)),
    depth: total,
  };
}

/** Wall height of the plan's nubs. */
export const wallOf = (plan: Pick<StripPlan, 'wallHeight'>): number =>
  plan.wallHeight ?? STRIP.wallHeight;

/** Height above the plinth of the vertical middle of the colour wall: where the user clicks a banded nub. */
export const bandMarkerZ = (plan: StripPlan): number =>
  plan.bands
    ? (plan.bands.kHeight + plan.bands.wHeight + wallOf(plan)) / 2
    : wallOf(plan) / 2;

const solo = (slot: number): Recipe => ({ slots: [slot], ratios: [1] });

/** Slot that prints darkest in the active table: base plate / plinth when the set has no black. */
function darkestSlot(): number {
  let best = 1,
    bestL = Infinity;
  for (const f of table.filaments) {
    const L = linToLab(predictedLin(solo(f.slot), 90))[0];
    if (L < bestL) [best, bestL] = [f.slot, L];
  }
  return best;
}

export function planStrip(assignments: ColorAssignment[]): StripPlan {
  const sorted = [...assignments].sort(
    (a, b) => a.sourceExtruder - b.sourceExtruder,
  );
  const items: { recipe: Recipe; kind: StripNub['kind']; usedBy: number[] }[] =
    [];
  const seen = new Map<string, number>();
  for (const a of sorted) {
    const k = recipeKey(a.recipe);
    const at = seen.get(k);
    if (at === undefined) {
      seen.set(k, items.length);
      items.push({
        recipe: a.recipe,
        kind: 'recipe',
        usedBy: [a.sourceExtruder],
      });
    } else items[at].usedBy.push(a.sourceExtruder);
  }
  // references: the set's white and black filaments (CMYKW: W = 5, K = 4); sets without them have none
  const { white, dark } = getRoles();
  const black = dark[0];
  if (white !== undefined)
    items.push({ recipe: solo(white), kind: 'white', usedBy: [] });
  if (black !== undefined)
    items.push({ recipe: solo(black), kind: 'black', usedBy: [] });
  const baseSlot = black ?? darkestSlot();

  const n = items.length;
  const rowLens: number[] = [];
  for (let left = n; left > 0; left -= STRIP.perRow)
    rowLens.push(Math.min(STRIP.perRow, left));
  const lay = layoutRows(rowLens);
  const asg: ColorAssignment[] = items.map((it, i) =>
    assignmentFor(i + 1, it.recipe),
  );
  asg.push(assignmentFor(n + 1, solo(baseSlot))); // base plate / plinth
  const plan = planSlots(asg);
  const nubs: StripNub[] = items.map((it, i) => {
    const p = lay.pos[i]; // row-major, so index i is grid position i
    const lin = predictedLin(it.recipe, 90);
    return {
      index: i,
      row: p.row,
      col: p.col,
      kind: it.kind,
      recipe: it.recipe,
      key: recipeKey(it.recipe),
      usedBy: it.usedBy,
      slot: plan.map.get(i + 1)!,
      hex: linToHex(lin),
      lab: linToLab(lin),
      x: p.x,
      y: p.y,
      z0: p.z0,
    };
  });
  return {
    nubs,
    cols: lay.cols,
    rows: lay.rows,
    rowLens,
    baseSlot,
    assignments: asg,
    width: lay.width,
    depth: lay.depth,
  };
}

// ---- geometry --------------------------------------------------------------------------------------

type V3 = [number, number, number];
class Soup {
  verts: number[] = [];
  tris: number[] = [];
  states: number[] = [];
  /** Named solids in triangle order (only filled by banded plates, which export one 3mf part per solid). */
  parts: StripPart[] = [];
  /** Start a new part; the following triangles belong to it. */
  begin(name: string, state: number) {
    this.parts.push({ name, state, first: this.tris.length / 3, count: 0 });
  }
  add(a: V3, b: V3, c: V3, state: number) {
    const cur = this.parts[this.parts.length - 1];
    if (cur) cur.count++;
    const i = this.verts.length / 3;
    this.verts.push(...a, ...b, ...c);
    this.tris.push(i, i + 1, i + 2);
    this.states.push(state);
  }
}

/** Closed prism: polygon (CCW, in the xy plane) extruded from z0 to z1. */
function prismXY(
  s: Soup,
  poly: [number, number][],
  z0: number,
  z1: number,
  state: number,
) {
  const n = poly.length;
  let cx = 0,
    cy = 0;
  for (const [x, y] of poly) {
    cx += x / n;
    cy += y / n;
  }
  for (let i = 0; i < n; i++) {
    const [ax, ay] = poly[i],
      [bx, by] = poly[(i + 1) % n];
    s.add([cx, cy, z1], [ax, ay, z1], [bx, by, z1], state);
    s.add([cx, cy, z0], [bx, by, z0], [ax, ay, z0], state);
    s.add([ax, ay, z0], [bx, by, z0], [bx, by, z1], state);
    s.add([ax, ay, z0], [bx, by, z1], [ax, ay, z1], state);
  }
}

function roundedRect(
  w: number,
  d: number,
  r: number,
  seg = 8,
): [number, number][] {
  const out: [number, number][] = [];
  const corners: [number, number, number][] = [
    [w / 2 - r, d / 2 - r, 0],
    [-w / 2 + r, d / 2 - r, 90],
    [-w / 2 + r, -d / 2 + r, 180],
    [w / 2 - r, -d / 2 + r, 270],
  ];
  for (const [cx, cy, a0] of corners)
    for (let k = 0; k <= seg; k++) {
      const a = ((a0 + (90 * k) / seg) * Math.PI) / 180;
      out.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
    }
  return out;
}

/**
 * Round nub with two light traps (Maia, Dec 12; geometry of the T2 K pins adapted to the round nub):
 * (1) a 2.5 mm axial hole cut into the cone tip, 6.75 mm deep with a 1.2 mm conical floor (cylinder wall
 *     down to wall z 9.2, tip at 8.0 above z0);
 * (2) a pyramid pit in the cylinder wall, 4 facets (2.4 mm) wide and 2.5 mm tall, centred at 315 degrees
 *     (45 degrees right of the front, x = +4.2 mm), apex 2.5 mm from the axis. It lies at wall heights
 *     z0 + 3.75 .. 6.25, entirely outside the measured column (front +-24 degrees, wall heights 2 .. 8 mm
 *     are sampled), and below the axial hole, so the two never meet.
 * Every vertex of the wall stays on the 64-facet cylinder, so the faces away from the pits are the same
 * as an ordinary nub's.
 */
function roundNubTrap(
  s: Soup,
  cx: number,
  cy: number,
  z0: number,
  state: number,
  wallHeight: number = STRIP.wallHeight,
) {
  const r = STRIP.nubDiameter / 2,
    rh = STRIP.trapDiameter / 2,
    zw = z0 + wallHeight,
    zr = zw + (r - rh), // cone height where its radius is the hole radius
    zc = z0 + 9.2,
    tipZ = z0 + 8,
    n = STRIP.segments;
  const ang = (i: number) => (2 * Math.PI * i) / n;
  const at = (rad: number, i: number, z: number): V3 => [
    cx + rad * Math.cos(ang(i)),
    cy + rad * Math.sin(ang(i)),
    z,
  ];
  const mid = z0 + wallHeight / 2,
    hz0 = mid - rh,
    hz1 = mid + rh;
  const zs = [z0, hz0, hz1, zw];
  const centre = Math.round((n * 315) / 360); // vertex index of the pit centre
  const pit0 = centre - 2,
    pit1 = centre + 2; // pit spans vertices pit0..pit1
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    for (let b = 0; b < 3; b++) {
      if (b === 1 && i >= pit0 && i < pit1) continue; // the pit's mouth
      const a0 = at(r, i, zs[b]),
        a1 = at(r, j, zs[b]),
        b0 = at(r, i, zs[b + 1]),
        b1 = at(r, j, zs[b + 1]);
      s.add(a0, a1, b1, state);
      s.add(a0, b1, b0, state);
    }
    // cone ring from the wall top up to the hole radius
    const q0 = at(rh, i, zr),
      q1 = at(rh, j, zr),
      p0 = at(r, i, zw),
      p1 = at(r, j, zw);
    s.add(p0, p1, q1, state);
    s.add(p0, q1, q0, state);
    // hole wall, floor cone, bottom disk
    const c0 = at(rh, i, zc),
      c1 = at(rh, j, zc);
    s.add(c0, q1, c1, state);
    s.add(c0, q0, q1, state);
    s.add(c0, c1, [cx, cy, tipZ], state);
    s.add([cx, cy, z0], at(r, j, z0), at(r, i, z0), state);
  }
  // the pit: a fan from its apex to the mouth loop (bottom edge left to right, up, top edge back, down)
  const apex = at(2.5, centre, mid);
  const loop: V3[] = [];
  for (let i = pit0; i <= pit1; i++) loop.push(at(r, i, hz0));
  for (let i = pit1; i >= pit0; i--) loop.push(at(r, i, hz1));
  for (let k = 0; k < loop.length; k++)
    s.add(loop[k], loop[(k + 1) % loop.length], apex, state);
}

/** Closed cylinder band of the nub radius from za to zb, centered at (cx, cy). */
function roundBand(
  s: Soup,
  cx: number,
  cy: number,
  za: number,
  zb: number,
  state: number,
) {
  const r = STRIP.nubDiameter / 2,
    n = STRIP.segments;
  for (let i = 0; i < n; i++) {
    const a0 = (2 * Math.PI * i) / n,
      a1 = (2 * Math.PI * (i + 1)) / n;
    const x0 = cx + r * Math.cos(a0),
      y0 = cy + r * Math.sin(a0),
      x1 = cx + r * Math.cos(a1),
      y1 = cy + r * Math.sin(a1);
    s.add([x0, y0, za], [x1, y1, za], [x1, y1, zb], state);
    s.add([x0, y0, za], [x1, y1, zb], [x0, y0, zb], state);
    s.add([cx, cy, za], [x1, y1, za], [x0, y0, za], state);
    s.add([cx, cy, zb], [x0, y0, zb], [x1, y1, zb], state);
  }
}

/** Vertical cylinder wall (z0..z0+wallHeight) topped with a 45 degree cone, centered at (cx, cy). */
function roundNub(
  s: Soup,
  cx: number,
  cy: number,
  z0: number,
  state: number,
  wallHeight: number = STRIP.wallHeight,
  /** wall starts this far above z0 (the nub continues above bands printed as separate parts) */
  from = 0,
) {
  const r = STRIP.nubDiameter / 2,
    zw = z0 + wallHeight,
    zt = zw + STRIP.coneHeight,
    n = STRIP.segments;
  for (let i = 0; i < n; i++) {
    const a0 = (2 * Math.PI * i) / n,
      a1 = (2 * Math.PI * (i + 1)) / n;
    const x0 = cx + r * Math.cos(a0),
      y0 = cy + r * Math.sin(a0),
      x1 = cx + r * Math.cos(a1),
      y1 = cy + r * Math.sin(a1);
    const za = z0 + from;
    s.add([x0, y0, za], [x1, y1, za], [x1, y1, zw], state);
    s.add([x0, y0, za], [x1, y1, zw], [x0, y0, zw], state);
    s.add([x0, y0, zw], [x1, y1, zw], [cx, cy, zt], state);
    s.add([cx, cy, za], [x1, y1, za], [x0, y0, za], state);
  }
}

export interface StripPart {
  name: string;
  /** paint state = source extruder of plan.assignments */
  state: number;
  /** first triangle and triangle count in the mesh */
  first: number;
  count: number;
}

export interface NubPartBox {
  band: 'k' | 'w' | 'colour' | 'solid';
  /** source extruder (paint state) printing this part */
  state: number;
  /** mm above the plinth top (the nub's z0) */
  from: number;
  to: number;
  /** the part carries the nub's cone */
  cone: boolean;
}

/**
 * The stacked parts of one nub, bottom to top. A plain plan has one solid part (wall + cone). With bands:
 * K band, W band, colour wall + cone; the black reference nub stays solid black, the white one is a K band
 * under a white wall + cone.
 */
export function nubParts(plan: StripPlan, nub: StripNub): NubPartBox[] {
  const wall = wallOf(plan),
    top = wall + STRIP.coneHeight,
    own = nub.index + 1;
  const b = plan.bands;
  if (!b || nub.kind === 'black')
    return [{ band: 'solid', state: own, from: 0, to: top, cone: true }];
  const kTop = b.kHeight,
    wTop = b.kHeight + b.wHeight;
  const k: NubPartBox = {
    band: 'k',
    state: b.kState,
    from: 0,
    to: kTop,
    cone: false,
  };
  if (nub.kind === 'white')
    return [k, { band: 'solid', state: own, from: kTop, to: top, cone: true }];
  return [
    k,
    { band: 'w', state: b.wState, from: kTop, to: wTop, cone: false },
    { band: 'colour', state: own, from: wTop, to: top, cone: true },
  ];
}

export interface StripBox {
  kind: 'base' | 'plinth' | 'post' | 'backdrop' | 'nub';
  /** nub: plan index; others -1 */
  index: number;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

/**
 * Axis-aligned bounds of every solid of the strip (plate centered at the origin): base plate, one plinth
 * per raised row (stadium seating), a marker post at the left end of every row and one box per round nub.
 */
export function stripBoxes(plan: StripPlan): StripBox[] {
  const out: StripBox[] = [];
  const bt = STRIP.baseThickness,
    r = STRIP.nubDiameter / 2;
  for (const pc of piecesOf(plan)) {
    const hw = pc.width / 2,
      hd = pc.depth / 2,
      last = pc.firstRow + pc.rows - 1;
    out.push({
      kind: 'base',
      index: -1,
      x0: pc.cx - hw,
      x1: pc.cx + hw,
      y0: pc.cy - hd,
      y1: pc.cy + hd,
      z0: 0,
      z1: bt,
    });
    for (let row = pc.firstRow; row <= last; row++) {
      const mine = plan.nubs.filter((n) => n.row === row);
      if (!mine.length) continue;
      const y = mine[0].y,
        z0 = mine[0].z0;
      if (row < last)
        out.push({
          kind: 'plinth',
          index: -1,
          x0: pc.cx - hw + 1.5,
          x1: pc.cx + hw - 1.5,
          y0: y - r - STRIP.ledge,
          // touches the next (higher) plinth, or ends inside the plate edge for the top row
          y1:
            row === pc.firstRow
              ? y + r + STRIP.margin - 1.5
              : y + r + STRIP.plinthGap,
          z0: bt,
          z1: z0,
        });
      if (row === pc.firstRow && plan.backdrop !== false) {
        // backdrop: as tall as the back row's cone tips, standing on the back row's plinth
        const y0 = y + r + STRIP.backdropGap;
        out.push({
          kind: 'backdrop',
          index: -1,
          x0: pc.cx - hw + 1.5,
          x1: pc.cx + hw - 1.5,
          y0,
          y1: y0 + STRIP.backdropThickness,
          z0,
          z1: z0 + wallOf(plan) + STRIP.coneHeight,
        });
      }
      if (plan.endMarkers === false) continue;
      const left = Math.min(...mine.map((n) => n.x)) - r - STRIP.postGap;
      out.push({
        kind: 'post',
        index: -1,
        x0: left - STRIP.postWidth,
        x1: left,
        y0: y - r,
        y1: y + r,
        z0,
        z1: z0 + wallOf(plan),
      });
    }
  }
  for (const n of plan.nubs)
    out.push({
      kind: 'nub',
      index: n.index,
      x0: n.x - r,
      x1: n.x + r,
      y0: n.y - r,
      y1: n.y + r,
      z0: n.z0,
      z1: n.z0 + wallOf(plan) + STRIP.coneHeight,
    });
  return out;
}

export interface StripMesh {
  /** One entry per solid when the plan has bands (empty for a plain plan: one painted mesh). */
  parts: StripPart[];
  verts: Float32Array;
  tris: Uint32Array;
  states: Uint16Array;
  positions: Float32Array;
}

/** Strip geometry placed on the bed (centered at bedCenter unless `center` is given). Base state (plate, plinths, posts) = nubs.length + 1. */
export function buildStripMesh(
  plan: StripPlan,
  center: [number, number] = bedCenter(),
): StripMesh {
  const s = new Soup();
  const base = plan.nubs.length + 1;
  const [bx, by] = center;
  const banded = !!plan.bands;
  const wall = wallOf(plan);
  let plinths = 0;
  for (const b of stripBoxes(plan)) {
    if (b.kind === 'nub') {
      const n = plan.nubs[b.index];
      const cx = bx + n.x,
        cy = by + n.y;
      for (const p of nubParts(plan, n)) {
        if (banded)
          s.begin(
            p.band === 'solid' || p.band === 'colour'
              ? `nub ${n.index + 1}${p.band === 'colour' ? ' colour' : ''}`
              : `nub ${n.index + 1} ${p.band.toUpperCase()} band`,
            p.state,
          );
        if (plan.lightTrap && !banded && n.kind === 'black')
          roundNubTrap(s, cx, cy, n.z0, p.state, wall);
        else if (p.cone) roundNub(s, cx, cy, n.z0, p.state, wall, p.from);
        else roundBand(s, cx, cy, n.z0 + p.from, n.z0 + p.to, p.state);
      }
      continue;
    }
    if (banded)
      s.begin(
        b.kind === 'base'
          ? 'base plate'
          : b.kind === 'plinth'
            ? `plinth ${++plinths}`
            : b.kind,
        base,
      );
    if (b.kind === 'base')
      prismXY(
        s,
        roundedRect(b.x1 - b.x0, b.y1 - b.y0, STRIP.cornerRadius).map(
          ([x, y]) =>
            [x + bx + (b.x0 + b.x1) / 2, y + by + (b.y0 + b.y1) / 2] as [
              number,
              number,
            ],
        ),
        b.z0,
        b.z1,
        base,
      );
    else
      prismXY(
        s,
        [
          [b.x0 + bx, b.y0 + by],
          [b.x1 + bx, b.y0 + by],
          [b.x1 + bx, b.y1 + by],
          [b.x0 + bx, b.y1 + by],
        ],
        b.z0,
        b.z1,
        base,
      );
  }
  const verts = Float32Array.from(s.verts);
  const tris = Uint32Array.from(s.tris);
  const positions = new Float32Array(tris.length * 3);
  tris.forEach((v, i) =>
    positions.set(verts.subarray(v * 3, v * 3 + 3), i * 3),
  );
  return {
    parts: s.parts,
    verts,
    tris,
    states: Uint16Array.from(s.states),
    positions,
  };
}

/**
 * Object and part settings written into model_settings.config of a banded plate. Bambu merges the sparse
 * infill of touching parts and prints it with one filament (see docs/bambu-studio-notes.md), which would
 * smear the thin black and white bands; with this many shell layers every band is solid shell in its own
 * filament. Object and part metadata travel with the model, unlike project settings.
 */
export const BANDED_SETTINGS = {
  top_shell_layers: '20',
  bottom_shell_layers: '20',
  sparse_infill_density: '100%',
  sparse_infill_pattern: 'zig-zag',
} as const;

/** Settings of an unbanded strip (palette strip, old plates): solid, like every nub of a calibration print. */
export const PLAIN_STRIP_SETTINGS = {
  sparse_infill_density: '100%',
  sparse_infill_pattern: 'zig-zag',
} as const;

export interface StripResult {
  bytes: Uint8Array;
  plan: StripPlan;
  model: LoadedModel;
}

/** Build the 3mf for any strip plan (used by the calibration print as well). */
export async function buildStripFromPlan(
  plan: StripPlan,
): Promise<StripResult> {
  const mesh = buildStripMesh(plan);
  const base = plan.nubs.length + 1;
  const used = [...new Set(mesh.states)].sort((a, b) => a - b);
  const raw: TexturedRaw = {
    kind: 'textured',
    verts: mesh.verts,
    tris: mesh.tris,
    nSource: base,
    paint: Array.from(mesh.states, (st) => encodePaint({ state: st })),
    dominantState: base,
    ...(plan.bands
      ? { parts: mesh.parts, settings: { ...BANDED_SETTINGS } }
      : { settings: { ...PLAIN_STRIP_SETTINGS, ...plan.settings } }),
  };
  const model: LoadedModel = {
    positions: mesh.positions,
    states: mesh.states,
    usedExtruders: used,
    sourcePalette: plan.assignments.map((a) => a.previewHex),
    raw,
  };
  const bytes = await exportP3C(model, plan.assignments, {
    projectOverrides: { ...TEST_PRINT_PROJECT_OVERRIDES },
  });
  return { bytes, plan, model };
}
