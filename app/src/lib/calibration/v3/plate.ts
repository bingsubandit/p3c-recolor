// Calibration plate v3: constants, recipe selection and unit plan, and the 3mf build (port of
// calplate_v3_make.py, generalised to any filament set by roles). CMYKW gives geometry A': 16 units in two pieces of 8.
import { hexToLab, hexToLin, linToHex } from '../../color';
import { chooseReferencePair } from '../referenceContrast';
import {
  assignmentFor,
  getRoles,
  predictedLin,
  recipeKey,
  slotLabel,
  table,
  type Roles,
} from '../../optimizer';
import { getActiveFilamentSet, getActivePrinter } from '../../printers';
import { recipeSameMaterial } from '../../materials';
import { CALIBRATION_MAX_MIXED_SLOTS } from '../../printers/slots';
import { getActiveBed } from '../../printers';
import type { Box } from '../../printers/catalogue';
import type { TexturedRaw } from '../../textured/types';
import { encodePaint } from '../../threemf/paint';
import {
  exportP3C,
  planSlots,
  TEST_PRINT_PROJECT_OVERRIDES,
} from '../../threemf/export';
import type { ColorAssignment, LoadedModel, Recipe } from '../../types';
import {
  BASE_THICK,
  PIECE_PITCH_Y,
  STRIP_ROW_PITCH,
  UNIT_Y0,
  buildPlateParts,
  partBounds,
  physState,
  type PlatePart,
} from './mesh';
import { rowOffsets } from './pins';
import type {
  PieceSpec,
  PinLayout,
  PlateGeometry,
  PlateV3Plan,
  UnitSpec,
  WedgeGroup,
} from './types';

/** Plain wording when the set leaves nothing to calibrate (a single filament, or no mix that can be printed). */
export const NO_MIX_MESSAGE =
  'Add at least a second filament to calibrate mixes.';

/** Constants of the generator, in mm. */

export const GEOM = {
  UW: 10.5,
  UD: 8,
  /** Width of a black pin (opaque, so narrow) and of a white pin: white is translucent sideways (TD about 5 mm), so 6 mm (geometry A', Dec 4). */
  PINW_K: 3.0,
  PINW_W: 6.0,
  /** Lower section z 1 to 5: the K and W cores side by side; the 3-wall face is z 5 to 9, the roof 9 to 13. */
  Z_K0: 1,
  Z_K1: 5,
  Z_W1: 5,
  Z_RF: 9,
  Z_TOP: 13,
  TILE: 6,
  SD: 16,
  SBASE: 1.2,
  LINE_WIDTH: 0.42,
  WALL_LOOPS: 3,
  BED_FRAME: 256,
  STRIP_Y0: 64,
  /** Base margin beside the end pins; pieces are photographed close up, so none may be longer than MAX_PIECE_MM. */
  BASE_MARGIN: 0.6,
  /** Base depth of a row piece; the first piece's base starts at y 8. */
  BASE_D: 22,
  BASE_Y0: 8,
  TOWER_XY: [98, 120] as [number, number],
  TOWER_SIZE: 60,
} as const;
/** Longest piece (x or y extent) that can be photographed close up, mm (docs/bambu-studio-notes.md checklist). */
export const MAX_PIECE_MM = 130;
/** Row pieces the bed has room for (the strip and the prime tower take the rest). */
export const MAX_ROW_PIECES = 2;
export const WEDGE_STEPS = [0, 0.2, 0.4, 0.8, 1.6];
/** Wedge groups per strip row (40 mm each). */
export const GROUPS_PER_ROW = 4;
/** Mixed slots of a printer (Bambu Studio: up to 24). */
export { CALIBRATION_MAX_MIXED_SLOTS };

export interface PlanV3 extends PlateV3Plan {
  /** Prime tower corner in plate coordinates (add geometry.origin for bed coordinates). */
  wipeTower: { x: number; y: number };
  mixedCount: number;
}

export interface PlanV3Options {
  only?: number[];
  skin?: 0.42 | 0.84;
  /** Most units in all (default: what fits the pieces). */
  units?: number;
  /** Pins between the units: 'alternate' (one K or W pin per gap, default) or 'pairs' (a K and a W pin per gap). */
  pinLayout?: PinLayout;
  /** Width of every pin, mm (overrides pinwK and pinwW). */
  pinw?: number;
  /** Width of a black / a white pin, mm (default GEOM.PINW_K / PINW_W). */
  pinwK?: number;
  pinwW?: number;
  /** Units per row piece (default: as many as keep the base within MAX_PIECE_MM). */
  unitsPerPiece?: number;
  /** Slot roles override (default: the active table's). */
  roles?: Roles;
  /** Bed width, mm (default: the usable width of the active printer's bed). */
  bedX?: number;
}

type Parts = [number, number][]; // [slot, percent]
const R = (...p: [number, number][]): Recipe => {
  const s = [...p].sort((a, b) => a[0] - b[0]);
  return { slots: s.map((x) => x[0]), ratios: s.map((x) => x[1] / 100) };
};

/** The 16 mixed and non-reference solo units of geometry A' (design f of plate-v3-unit-design.md minus M95K5 and Y95K5) (CMYKW: C=1 M=2 Y=3 K=4 W=5), in plate order. */
const C = 1,
  M = 2,
  Y = 3,
  K = 4,
  W = 5;
const LEGEND_UNITS: Parts[] = [
  [[C, 100]],
  [
    [C, 95],
    [K, 5],
  ],
  [[M, 100]],
  [
    [M, 80],
    [K, 20],
  ],
  [[Y, 100]],
  [
    [Y, 80],
    [K, 20],
  ],
  [
    [K, 10],
    [W, 90],
  ],
  [
    [K, 40],
    [W, 60],
  ],
  [
    [C, 40],
    [K, 10],
    [W, 50],
  ],
  [
    [M, 40],
    [Y, 10],
    [W, 50],
  ],
  [
    [C, 25],
    [Y, 25],
    [W, 50],
  ],
  [
    [Y, 30],
    [W, 70],
  ],
  [
    [M, 5],
    [W, 95],
  ],
  [
    [C, 25],
    [M, 25],
    [Y, 50],
  ],
  [
    [C, 20],
    [M, 60],
    [Y, 20],
  ],
  [
    [C, 25],
    [M, 75],
  ],
];

/** Short label of a recipe: slot labels with percents (none for a solo), e.g. C95K5. */
export const recipeLabel = (r: Recipe): string =>
  r.slots
    .map(
      (s, i) =>
        slotLabel(s) +
        (r.slots.length > 1 ? String(Math.round(r.ratios[i] * 100)) : ''),
    )
    .join('');

const hexOf = (slot: number): string =>
  table.filaments?.find((f) => f.slot === slot)?.hex ?? '#808080';
const lightness = (slot: number): number => hexToLab(hexOf(slot))[0];

/** Predicted hex of a recipe; a hex mix of the filaments when the table has no entry for it. */
function previewFor(recipe: Recipe): string {
  try {
    return linToHex(predictedLin(recipe, 90));
  } catch {
    const rgb = [0, 1, 2].map((c) =>
      recipe.slots.reduce(
        (a, s, i) =>
          a +
          parseInt(hexOf(s).slice(1 + 2 * c, 3 + 2 * c), 16) * recipe.ratios[i],
        0,
      ),
    );
    return (
      '#' +
      rgb
        .map((v) => Math.round(v).toString(16).padStart(2, '0'))
        .join('')
        .toUpperCase()
    );
  }
}

interface Selected {
  recipes: Recipe[];
  dark?: number;
  white?: number;
  refK: number;
  refW: number;
  refTranslucent: boolean;
}

/** Role-based recipe selection (priority order, truncated by the caller); CMYKW returns the legend list. */
export function selectRecipes(av: number[], roles: Roles): Selected {
  const dark = roles.dark.find((s) => av.includes(s));
  const white =
    roles.white !== undefined && av.includes(roles.white)
      ? roles.white
      : undefined;
  const cols = av.filter((s) => s !== dark && s !== white);
  // references: opaque dark if any, else the darkest filament (translucent as far as we know); white role, else lightest
  const byL = [...av].sort((a, b) => lightness(a) - lightness(b));
  // keep the lightness pick whenever it has enough linear-light contrast (a real black and white always
  // does); otherwise the pair with the largest minimum per-channel contrast (referenceContrast.ts)
  const defK = dark ?? byL[0];
  const defW = white ?? byL[byL.length - 1];
  const picked = chooseReferencePair(
    av.map((s) => hexToLin(hexOf(s))),
    av.indexOf(defK),
    av.indexOf(defW),
    dark !== undefined,
    white !== undefined,
  );
  const refK = av[picked.k];
  const refW = av[picked.w];
  const refTranslucent = dark === undefined;
  const cmykw =
    av.join() === '1,2,3,4,5' &&
    dark === K &&
    white === W &&
    roles.dark.length === 1;
  if (cmykw)
    return {
      recipes: LEGEND_UNITS.map((p) => R(...p)),
      dark,
      white,
      refK,
      refW,
      refTranslucent,
    };

  const out: Recipe[] = [];
  const seen = new Set<string>();
  const push = (...p: [number, number][]) => {
    if (p.some((x) => x[0] === undefined)) return;
    const r = R(...p);
    const k = recipeKey(r);
    if (!seen.has(k)) {
      seen.add(k);
      out.push(r);
    }
  };
  const n = cols.length;
  // 1. solos of all filaments
  for (const s of [
    ...cols,
    ...(white !== undefined ? [white] : []),
    ...(dark !== undefined ? [dark] : []),
  ])
    push([s, 100]);
  if (dark !== undefined) {
    // 2. dark in each colour at 5 and 20 %
    for (const c of cols)
      for (const p of [5, 20]) push([c, 100 - p], [dark, p]);
    // 3. dark in white at 10 and 40 %
    if (white !== undefined)
      for (const p of [10, 40]) push([dark, p], [white, 100 - p]);
    // 4. one colour + dark + white
    if (white !== undefined && n) push([cols[0], 40], [dark, 10], [white, 50]);
  }
  if (white !== undefined) {
    // 5. tints
    for (let i = 1; i <= n && n >= 2; i++)
      if (cols[i % n] !== cols[(i + 1) % n])
        push([cols[i % n], 40], [cols[(i + 1) % n], 10], [white, 50]);
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++)
        push([cols[i], 25], [cols[j], 25], [white, 50]);
    for (let i = 0; i < n; i++) push([cols[(i + 1) % n], 5], [white, 95]);
  }
  // 6. colour pairs and triples, cycling through the combinations
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++) {
      for (let k = j + 1; k < n; k++) {
        push([cols[i], 25], [cols[j], 25], [cols[k], 50]);
        push([cols[i], 20], [cols[j], 60], [cols[k], 20]);
      }
      push([cols[i], 25], [cols[j], 75]);
    }
  return { recipes: out, dark, white, refK, refW, refTranslucent };
}

/**
 * Bed coordinates of the generator's frame origin. The layout is drawn in a BED_FRAME mm frame centred on the bed
 * centre (the P3C: origin 0, 0). On a bed whose usable box is smaller or off-centre the frame is shifted the least
 * that puts the layout (pieces, strips and prime tower, in frame coordinates) inside the usable box, which already
 * excludes the bed_exclude_area boxes.
 */
export function frameOrigin(usable: Box): { x: number; y: number } {
  const half = GEOM.BED_FRAME / 2;
  const cx = (usable[0] + usable[2]) / 2,
    cy = (usable[1] + usable[3]) / 2;
  const ext = {
    x: [half - MAX_PIECE_MM / 2, half + MAX_PIECE_MM / 2],
    y: [GEOM.BASE_Y0, GEOM.TOWER_XY[1] + GEOM.TOWER_SIZE],
  };
  const fit = (ideal: number, lo: number, hi: number, e: number[]) => {
    const a = lo - e[0],
      b = hi - e[1];
    if (a > b + 1e-9)
      throw new Error('The plate does not fit the usable area of this bed');
    return Math.min(Math.max(ideal, a), b);
  };
  return {
    x: fit(cx - half, usable[0], usable[2], ext.x),
    y: fit(cy - half, usable[1], usable[3], ext.y),
  };
}

/** Plan the plate for the given filaments (1-based slots, default all of the active set). */
export function planCalibrationV3(
  available?: number[],
  opts: PlanV3Options = {},
): PlanV3 {
  const all = table.filaments?.length
    ? table.filaments.map((f) => f.slot)
    : [1, 2, 3, 4, 5];
  const av = [...new Set(available ?? all)].sort((a, b) => a - b);
  if (!av.length)
    throw new Error('Calibration needs at least one usable filament');
  const roles = opts.roles ?? getRoles();
  const sel = selectRecipes(av, roles);
  // a mix across materials is never baked, so it is not printed are not printed
  const setFs = getActiveFilamentSet()?.filaments;
  sel.recipes = sel.recipes.filter((r) => recipeSameMaterial(setFs, r.slots));
  const printer = getActivePrinter();
  const bed = getActiveBed();
  const bedX = opts.bedX ?? bed.size[0];
  const layout: PinLayout = opts.pinLayout ?? 'alternate';
  const pinwK = opts.pinwK ?? opts.pinw ?? GEOM.PINW_K;
  const pinwW = opts.pinwW ?? opts.pinw ?? GEOM.PINW_W;
  const pinw = pinwK;
  const dims = { pinwK, pinwW, uw: GEOM.UW };
  const skin = opts.skin ?? 0.42;
  // units per piece: the base (row + margins) stays within what can be photographed close up and within the bed
  const limit = Math.min(MAX_PIECE_MM, bedX - 8);
  let fit = 1;
  while (
    rowOffsets(dims, layout, fit + 1).length + 2 * GEOM.BASE_MARGIN <=
    limit + 1e-9
  )
    fit++;
  const perPiece = Math.max(1, opts.unitsPerPiece ?? fit);

  let recipes = sel.recipes;
  if (opts.only) {
    const only = opts.only;
    recipes = recipes.filter((r) => r.slots.some((s) => only.includes(s)));
  }
  // the references are the pins, so the reference solos (the bare W and K units of the earlier plate) are left out;
  // the other recipes are dealt out in order
  const refSlots = [...new Set([sel.refW, sel.refK])];
  const isRef = (r: Recipe) =>
    r.slots.length === 1 && refSlots.includes(r.slots[0]);
  const others: Recipe[] = [];
  let mixed = 0;
  for (const r of recipes) {
    if (isRef(r)) continue;
    if (r.slots.length > Math.max(1, printer.maxMixComponents)) continue;
    if (r.slots.length > 1) {
      if (mixed >= CALIBRATION_MAX_MIXED_SLOTS) continue;
      mixed++;
    }
    others.push(r);
  }
  const room = perPiece;
  const total = opts.units ?? Infinity;
  const maxOthers = Math.min(others.length, MAX_ROW_PIECES * room, total);
  if (!others.length) throw new Error(NO_MIX_MESSAGE);
  const dealt = others.slice(0, maxOthers);
  const nPieces = Math.max(
    1,
    Math.min(MAX_ROW_PIECES, Math.ceil(dealt.length / Math.max(1, room))),
  );
  const chunk = Math.ceil(dealt.length / nPieces) || 0;
  const rows: Recipe[][] = [];
  for (let p = 0; p < nPieces; p++)
    rows.push(dealt.slice(p * chunk, (p + 1) * chunk));
  const kept = rows.flat();
  if (!kept.length) throw new Error(NO_MIX_MESSAGE);

  const origin = frameOrigin(bed.usable);

  // wedge: every filament except the K-reference filament, 4 groups per strip row
  const wslots = av.filter((s) => s !== sel.refK).slice(0, GROUPS_PER_ROW * 2);
  const wedge: WedgeGroup[] = [];
  const gw = GEOM.TILE * WEDGE_STEPS.length;
  wslots.forEach((slot, i) => {
    const row = Math.floor(i / GROUPS_PER_ROW);
    const inRow = Math.min(
      GROUPS_PER_ROW,
      wslots.length - row * GROUPS_PER_ROW,
    );
    const sx0 = (GEOM.BED_FRAME - inRow * gw) / 2;
    wedge.push({
      slot,
      x0: sx0 + (i % GROUPS_PER_ROW) * gw,
      row,
      tiles: [...WEDGE_STEPS],
    });
  });
  const row0 = wedge.filter((w) => w.row === 0);
  const sx0 = row0[0].x0;
  const stripBase = {
    x0: sx0,
    x1: sx0 + row0.length * gw,
    y0: GEOM.STRIP_Y0,
    y1: GEOM.STRIP_Y0 + GEOM.SD,
  };
  const geometry: PlateGeometry = {
    uw: GEOM.UW,
    ud: GEOM.UD,
    pitch: GEOM.UW + (pinwK + pinwW) / (layout === 'pairs' ? 1 : 2),
    pinw,
    pinwK,
    pinwW,
    zK0: GEOM.Z_K0,
    zK1: GEOM.Z_K1,
    zW1: GEOM.Z_W1,
    zRF: GEOM.Z_RF,
    zTop: GEOM.Z_TOP,
    tile: GEOM.TILE,
    sd: GEOM.SD,
    sbase: GEOM.SBASE,
    steps: WEDGE_STEPS.length,
    lineWidth: GEOM.LINE_WIDTH,
    wallLoops: GEOM.WALL_LOOPS,
    pinLayout: layout,
    stripBase,
    origin,
  };

  // source extruders: unit i -> i + 1; physical slot s -> 100 + s (references, pins, bases, wedge tiles)
  const assignments: ColorAssignment[] = kept.map((r, i) =>
    assignmentFor2(i + 1, r),
  );
  const physUsed = new Set<number>([sel.refK, sel.refW, ...wslots]);
  for (const s of [...physUsed].sort((a, b) => a - b))
    assignments.push(assignmentFor2(physState(s), { slots: [s], ratios: [1] }));
  const slots = planSlots(assignments, printer.physicalSlots);
  const units: UnitSpec[] = [];
  const pieces: PieceSpec[] = [];
  let pinFirst = 0;
  rows.forEach((rs, p) => {
    const off = rowOffsets(dims, layout, rs.length);
    const rowL = off.length;
    const rx0 = (GEOM.BED_FRAME - rowL) / 2;
    const by0 = GEOM.BASE_Y0 + p * PIECE_PITCH_Y;
    const idx: number[] = [];
    rs.forEach((r, j) => {
      const i = units.length;
      idx.push(i);
      units.push({
        index: i,
        label: recipeLabel(r),
        recipe: r,
        slot: slots.map.get(i + 1)!,
        x0: rx0 + off.units[j],
        y0: by0 + 6,
        piece: p,
      });
    });
    pieces.push({
      id: String.fromCharCode(65 + p),
      kind: 'row',
      units: idx,
      pinFirst,
      pinCount: off.pins.length,
      photos: ['F', 'T'],
      base: {
        x0: rx0 - GEOM.BASE_MARGIN,
        x1: rx0 + rowL + GEOM.BASE_MARGIN,
        y0: by0,
        y1: by0 + GEOM.BASE_D,
      },
    });
    pinFirst += off.pins.length;
  });
  pieces.push({
    id: String.fromCharCode(65 + rows.length),
    kind: 'wedge',
    units: [],
    pinFirst,
    pinCount: 0,
    photos: ['T'],
    base: stripBase,
  });
  return {
    version: 3,
    units,
    pieces,
    wedge,
    refK: sel.refK,
    refW: sel.refW,
    refTranslucent: sel.refTranslucent,
    skin,
    geometry,
    assignments,
    available: av,
    ...(opts.only ? { only: [...opts.only] } : {}),
    wipeTower: { x: GEOM.TOWER_XY[0], y: GEOM.TOWER_XY[1] },
    mixedCount: slots.mixed.length,
  };
}

function assignmentFor2(source: number, recipe: Recipe): ColorAssignment {
  try {
    return assignmentFor(source, recipe);
  } catch {
    return { sourceExtruder: source, recipe, previewHex: previewFor(recipe) };
  }
}

/** Settings on the object (everything inherits them unless a part sets its own). */
export const OBJECT_SETTINGS: Record<string, string> = {
  layer_height: '0.2',
  top_shell_layers: '20',
  bottom_shell_layers: '20',
  top_shell_thickness: '0',
  bottom_shell_thickness: '0',
  sparse_infill_density: '100%',
  sparse_infill_pattern: 'zig-zag',
};
export const SOLID_SETTINGS: Record<string, string> = {
  top_shell_layers: '20',
  bottom_shell_layers: '20',
  sparse_infill_density: '100%',
  sparse_infill_pattern: 'zig-zag',
};
export const TOWER_SETTINGS: Record<string, string> = {
  wall_loops: '3',
  sparse_infill_density: '0%',
  top_shell_layers: '5',
  bottom_shell_layers: '5',
};

/** Fail loudly when the prime tower would overlap a part or leave the bed. */
export function checkTower(plan: PlanV3, parts: PlatePart[]): void {
  const { x: ox, y: oy } = plan.geometry.origin;
  const x0 = plan.wipeTower.x + ox,
    y0 = plan.wipeTower.y + oy,
    s = GEOM.TOWER_SIZE;
  const [ux0, uy0, ux1, uy1] = getActiveBed().usable;
  if (x0 < ux0 || y0 < uy0 || x0 + s > ux1 || y0 + s > uy1)
    throw new Error('Prime tower does not fit on the bed');
  for (const p of parts) {
    const { lo, hi } = partBounds(p);
    if (lo[0] < x0 + s && hi[0] > x0 && lo[1] < y0 + s && hi[1] > y0)
      throw new Error(`Prime tower overlaps part "${p.name}"`);
  }
}

export interface PlateV3Result {
  bytes: Uint8Array;
  plan: PlateV3Plan;
  model: LoadedModel;
  parts: PlatePart[];
}

/** Build the plate as a P3C project 3mf: one object of separate parts with per-part settings. */
export async function buildCalibrationPrintV3(
  plan: PlateV3Plan,
): Promise<PlateV3Result> {
  const p = plan as PlanV3;
  const wipe = p.wipeTower ?? { x: GEOM.TOWER_XY[0], y: GEOM.TOWER_XY[1] };
  const parts = buildPlateParts(plan);
  checkTower({ ...p, wipeTower: wipe }, parts);

  const vOut: number[] = [];
  const tOut: number[] = [];
  const states: number[] = [];
  const rawParts: NonNullable<TexturedRaw['parts']> = [];
  for (const part of parts) {
    const base = vOut.length / 3;
    for (const v of part.V) vOut.push(...v);
    rawParts.push({
      name: part.name,
      state: part.state,
      first: tOut.length / 3,
      count: part.F.length,
      settings: part.kind === 'tower' ? TOWER_SETTINGS : SOLID_SETTINGS,
    });
    for (const f of part.F) {
      tOut.push(base + f[0], base + f[1], base + f[2]);
      states.push(part.state);
    }
  }
  const verts = Float32Array.from(vOut);
  const tris = Uint32Array.from(tOut);
  const positions = new Float32Array(tris.length * 3);
  tris.forEach((v, i) =>
    positions.set(verts.subarray(v * 3, v * 3 + 3), i * 3),
  );
  const dominant = physState(plan.refW);
  const raw: TexturedRaw = {
    kind: 'textured',
    verts,
    tris,
    nSource: Math.max(...states),
    paint: states.map((st) => encodePaint({ state: st })),
    dominantState: dominant,
    parts: rawParts,
    settings: { ...OBJECT_SETTINGS },
  };
  const model: LoadedModel = {
    positions,
    states: Uint16Array.from(states),
    usedExtruders: [...new Set(states)].sort((a, b) => a - b),
    sourcePalette: plan.assignments.map((a) => a.previewHex),
    raw,
  };
  const { x: ox, y: oy } = plan.geometry.origin;
  const bytes = await exportP3C(model, plan.assignments, {
    projectOverrides: {
      ...TEST_PRINT_PROJECT_OVERRIDES,
      enable_mixed_color_sublayer: '1',
      enable_prime_tower: '1',
      wipe_tower_x: [(wipe.x + ox).toString()],
      wipe_tower_y: [(wipe.y + oy).toString()],
    },
  });
  return { bytes, plan, model, parts };
}

export { UNIT_Y0, STRIP_ROW_PITCH, PIECE_PITCH_Y, BASE_THICK };
