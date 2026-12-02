// "Project palette strip": a small printable plate with one round nub (cylinder wall + 45 degree cone) per distinct recipe of the
// current assignments (plus pure White and Black references), so the user can see what each mix really
// prints like. Built as one painted mesh and exported through the normal P3C pipeline, so the slot layout
// (pure -> physical slot, mixes -> 6, 7, ... in first-appearance order) matches the model export.
import { linToLab, type Lab } from './color';
import {
  assignmentFor,
  predictedLin,
  recipeKey,
  getRoles,
  recipeText,
  slotLabel,
  table,
} from './optimizer';
import { linToHex } from './color';
import { encodePaint } from './threemf/paint';
import { exportP3C, planSlots } from './threemf/export';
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
} as const;

/** z distance between the wall bottoms of consecutive rows. */
export const TIER_STEP =
  STRIP.wallHeight + STRIP.coneHeight + STRIP.tierClearance;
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

export interface StripPlan {
  nubs: StripNub[];
  cols: number;
  rows: number;
  width: number;
  depth: number;
  /** Nubs per row; row 0 is the back (highest) row, the last row is in front. */
  rowLens: number[];
  /** Filament slot of the base / plinth (black, or the darkest available). */
  baseSlot: number;
  /**
   * Draw a left-end marker post on every row (default true). Not needed when every row starts with a
   * black and ends with a white reference nub: those already tell left from right.
   */
  endMarkers?: boolean;
  /** Assignments used for the export; sourceExtruder k+1 is nub k, the last one is the base. */
  assignments: ColorAssignment[];
}

/** Grid positions (plate-centered) for rows of the given lengths; rows are left aligned on one column grid. */
export function layoutRows(rowLens: number[]) {
  const rows = rowLens.length;
  const cols = Math.max(1, ...rowLens);
  const pos: { row: number; col: number; x: number; y: number; z0: number }[] =
    [];
  rowLens.forEach((len, row) => {
    for (let col = 0; col < len; col++)
      pos.push({
        row,
        col,
        x: (col - (cols - 1) / 2) * STRIP.pitch + POST_SPACE / 2,
        y: ((rows - 1) / 2 - row) * STRIP.rowPitch,
        z0: STRIP.baseThickness + (rows - 1 - row) * TIER_STEP,
      });
  });
  return {
    pos,
    cols,
    rows,
    width:
      (cols - 1) * STRIP.pitch +
      STRIP.nubDiameter +
      POST_SPACE +
      2 * STRIP.margin,
    depth: (rows - 1) * STRIP.rowPitch + STRIP.nubDiameter + 2 * STRIP.margin,
  };
}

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
  add(a: V3, b: V3, c: V3, state: number) {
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

/** Vertical cylinder wall (z0..z0+wallHeight) topped with a 45 degree cone, centered at (cx, cy). */
function roundNub(s: Soup, cx: number, cy: number, z0: number, state: number) {
  const r = STRIP.nubDiameter / 2,
    zw = z0 + STRIP.wallHeight,
    zt = zw + STRIP.coneHeight,
    n = STRIP.segments;
  for (let i = 0; i < n; i++) {
    const a0 = (2 * Math.PI * i) / n,
      a1 = (2 * Math.PI * (i + 1)) / n;
    const x0 = cx + r * Math.cos(a0),
      y0 = cy + r * Math.sin(a0),
      x1 = cx + r * Math.cos(a1),
      y1 = cy + r * Math.sin(a1);
    s.add([x0, y0, z0], [x1, y1, z0], [x1, y1, zw], state);
    s.add([x0, y0, z0], [x1, y1, zw], [x0, y0, zw], state);
    s.add([x0, y0, zw], [x1, y1, zw], [cx, cy, zt], state);
    s.add([cx, cy, z0], [x1, y1, z0], [x0, y0, z0], state);
  }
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
    r = STRIP.nubDiameter / 2,
    hw = plan.width / 2,
    hd = plan.depth / 2;
  out.push({
    kind: 'base',
    index: -1,
    x0: -hw,
    x1: hw,
    y0: -hd,
    y1: hd,
    z0: 0,
    z1: bt,
  });
  for (let row = 0; row < plan.rows; row++) {
    const mine = plan.nubs.filter((n) => n.row === row);
    if (!mine.length) continue;
    const y = mine[0].y,
      z0 = mine[0].z0;
    if (row < plan.rows - 1)
      out.push({
        kind: 'plinth',
        index: -1,
        x0: -hw + 1.5,
        x1: hw - 1.5,
        y0: y - r - STRIP.ledge,
        // touches the next (higher) plinth, or ends inside the plate edge for the top row
        y1: row === 0 ? y + r + STRIP.margin - 1.5 : y + r + STRIP.plinthGap,
        z0: bt,
        z1: z0,
      });
    if (row === 0) {
      // backdrop: as tall as the back row's cone tips, standing on the back row's plinth
      const y0 = y + r + STRIP.backdropGap;
      out.push({
        kind: 'backdrop',
        index: -1,
        x0: -hw + 1.5,
        x1: hw - 1.5,
        y0,
        y1: y0 + STRIP.backdropThickness,
        z0,
        z1: z0 + STRIP.wallHeight + STRIP.coneHeight,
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
      z1: z0 + STRIP.wallHeight,
    });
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
      z1: n.z0 + STRIP.wallHeight + STRIP.coneHeight,
    });
  return out;
}

export interface StripMesh {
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
  for (const b of stripBoxes(plan)) {
    if (b.kind === 'nub') {
      const n = plan.nubs[b.index];
      roundNub(s, bx + n.x, by + n.y, n.z0, n.index + 1);
    } else if (b.kind === 'base')
      prismXY(
        s,
        roundedRect(plan.width, plan.depth, STRIP.cornerRadius).map(([x, y]) =>
          [x + bx, y + by] as [number, number],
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
  return { verts, tris, states: Uint16Array.from(s.states), positions };
}

export interface StripResult {
  bytes: Uint8Array;
  plan: StripPlan;
  model: LoadedModel;
}

/** Build the strip 3mf (P3C project) for the given model assignments. */
export async function buildStrip(
  assignments: ColorAssignment[],
): Promise<StripResult> {
  return buildStripFromPlan(planStrip(assignments));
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
  };
  const model: LoadedModel = {
    positions: mesh.positions,
    states: mesh.states,
    usedExtruders: used,
    sourcePalette: plan.assignments.map((a) => a.previewHex),
    raw,
  };
  const bytes = await exportP3C(model, plan.assignments);
  return { bytes, plan, model };
}

const fmtLab = (l: Lab) => l.map((v) => v.toFixed(1)).join(', ');

export function stripLegendMarkdown(plan: StripPlan, name = 'model'): string {
  const lines = [
    `# Palette strip for ${name}`,
    '',
    'Nubs run left to right, then row by row (row 1 is the back, raised row; row 2 is in front; a small black post marks the left end of each row). Colors are the predicted print color of the vertical face (corrected where an observed color was entered).',
    '',
    '| # | Row, col | Recipe | Filament slot | Hex | Lab | Used by model colors |',
    '|---|---|---|---|---|---|---|',
  ];
  for (const n of plan.nubs) {
    const label =
      n.kind === 'white'
        ? 'White reference'
        : n.kind === 'black'
          ? 'Black reference'
          : recipeText(n.recipe);
    const slot =
      n.recipe.slots.length > 1
        ? `${n.slot} (mix ${n.recipe.slots.map((s) => slotLabel(s)).join('+')})`
        : String(n.slot);
    lines.push(
      `| ${n.index + 1} | ${n.row + 1}, ${n.col + 1} | ${label} | ${slot} | ${n.hex} | ${fmtLab(n.lab)} | ${n.usedBy.length ? n.usedBy.map((e) => '#' + e).join(' ') : '-'} |`,
    );
  }
  lines.push(
    '',
    `Plate: ${plan.width.toFixed(0)} x ${plan.depth.toFixed(0)} mm, ${plan.nubs.length} nubs.`,
    '',
  );
  return lines.join('\n');
}
