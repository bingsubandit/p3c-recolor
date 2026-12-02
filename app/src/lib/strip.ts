// "Project palette strip": a small printable plate with one roof-shaped nub per distinct recipe of the
// current assignments (plus pure White and Black references), so the user can see what each mix really
// prints like. Built as one painted mesh and exported through the normal P3C pipeline, so the slot layout
// (pure -> physical slot, mixes -> 6, 7, ... in first-appearance order) matches the model export.
import { linToLab, type Lab } from './color';
import {
  assignmentFor,
  predictedLin,
  recipeKey,
  recipeText,
} from './optimizer';
import { linToHex } from './color';
import { encodePaint } from './threemf/paint';
import { exportP3C, planSlots } from './threemf/export';
import { bedCenter } from './textured';
import type { TexturedRaw } from './textured/types';
import type { ColorAssignment, LoadedModel, Recipe } from './types';

export const STRIP = {
  nubWidth: 8,
  nubDepth: 6,
  pitch: 11,
  rowPitch: 10,
  perRow: 13,
  baseThickness: 1,
  cornerRadius: 3,
  margin: 3,
  faceHeight: 3,
} as const;

/** Nub profile in (y, z) with z measured from the plate bottom (base is z 0..1; vertical faces are z 1..4; ridge at 7). */
const PROFILE: [number, number][] = [
  [-3, 0],
  [3, 0],
  [3, 4],
  [0, 7],
  [-3, 4],
];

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
}

export interface StripPlan {
  nubs: StripNub[];
  cols: number;
  rows: number;
  width: number;
  depth: number;
  /** Assignments used for the export; sourceExtruder k+1 is nub k, the last one is the white base. */
  assignments: ColorAssignment[];
}

const WHITE: Recipe = { slots: [5], ratios: [1] };
const BLACK: Recipe = { slots: [4], ratios: [1] };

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
  items.push(
    { recipe: WHITE, kind: 'white', usedBy: [] },
    { recipe: BLACK, kind: 'black', usedBy: [] },
  );

  const n = items.length;
  const cols = Math.min(n, STRIP.perRow);
  const rows = Math.ceil(n / STRIP.perRow);
  const asg: ColorAssignment[] = items.map((it, i) =>
    assignmentFor(i + 1, it.recipe),
  );
  asg.push(assignmentFor(n + 1, WHITE)); // base plate
  const plan = planSlots(asg);
  const nubs: StripNub[] = items.map((it, i) => {
    const row = Math.floor(i / STRIP.perRow),
      col = i % STRIP.perRow;
    const lin = predictedLin(it.recipe, 90);
    return {
      index: i,
      row,
      col,
      kind: it.kind,
      recipe: it.recipe,
      key: recipeKey(it.recipe),
      usedBy: it.usedBy,
      slot: plan.map.get(i + 1)!,
      hex: linToHex(lin),
      lab: linToLab(lin),
      // first row at the back so that reading order is left->right, back->front when viewed from the front
      x: (col - (cols - 1) / 2) * STRIP.pitch,
      y: ((rows - 1) / 2 - row) * STRIP.rowPitch,
    };
  });
  return {
    nubs,
    cols,
    rows,
    assignments: asg,
    width: (cols - 1) * STRIP.pitch + STRIP.nubWidth + 2 * STRIP.margin,
    depth: (rows - 1) * STRIP.rowPitch + STRIP.nubDepth + 2 * STRIP.margin,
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

/** Roof-shaped nub centered at (cx, cy); profile extruded along x. */
function nub(s: Soup, cx: number, cy: number, state: number) {
  const hw = STRIP.nubWidth / 2;
  const P = (x: number, [y, z]: [number, number]): V3 => [cx + x, cy + y, z];
  const n = PROFILE.length;
  for (let i = 1; i < n - 1; i++) {
    s.add(P(hw, PROFILE[0]), P(hw, PROFILE[i]), P(hw, PROFILE[i + 1]), state);
    s.add(
      P(-hw, PROFILE[0]),
      P(-hw, PROFILE[i + 1]),
      P(-hw, PROFILE[i]),
      state,
    );
  }
  for (let i = 0; i < n; i++) {
    const a = PROFILE[i],
      b = PROFILE[(i + 1) % n];
    s.add(P(-hw, a), P(-hw, b), P(hw, b), state);
    s.add(P(-hw, a), P(hw, b), P(hw, a), state);
  }
}

export interface StripMesh {
  verts: Float32Array;
  tris: Uint32Array;
  states: Uint16Array;
  positions: Float32Array;
}

/** Strip geometry placed on the bed (centered at bedCenter unless `center` is given). Base state = nubs.length + 1. */
export function buildStripMesh(
  plan: StripPlan,
  center: [number, number] = bedCenter(),
): StripMesh {
  const s = new Soup();
  const base = plan.nubs.length + 1;
  const [bx, by] = center;
  prismXY(
    s,
    roundedRect(plan.width, plan.depth, STRIP.cornerRadius).map(([x, y]) =>
      [x + bx, y + by] as [number, number],
    ),
    0,
    STRIP.baseThickness,
    base,
  );
  for (const nb of plan.nubs) nub(s, bx + nb.x, by + nb.y, nb.index + 1);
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
const slotNames = ['', 'C', 'M', 'Y', 'K', 'W'];

export function stripLegendMarkdown(plan: StripPlan, name = 'model'): string {
  const lines = [
    `# Palette strip for ${name}`,
    '',
    'Nubs run left to right, then row by row (first row at the back when the strip faces you). Colors are the predicted print color of the vertical face (corrected where an observed color was entered).',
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
        ? `${n.slot} (mix ${n.recipe.slots.map((s) => slotNames[s]).join('+')})`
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
