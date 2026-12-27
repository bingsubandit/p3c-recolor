// The user calibration card: ONE upright flat wall facing the camera, 2 rows of colour cells
// separated by vertical black and white reference strips (K | cell | W | cell | K ...), so every cell has a
// black strip on one side and a white strip on the other at its own height. Each cell is printed like a real
// model: the process walls and the default sparse infill of its own mix behind the face (no solid block),
// each cell its own part. Fitted by the frozen v1 fit (fit.ts), which receives the same observations as for
// the nub plate: the 90 degree wall colour per recipe, K and W from their strips.
//
// Geometry (mm): cell face 10 x 10, depth 6; black strips 3 wide, white strips 6 wide; the wall stands on a
// plain black foot (slim card: 16 cells in 2 rows of 8, 119 x 20 mm). Coordinates of the card face: u to
// the right from the left edge, v DOWN from the top.
import { linToHex, linToLab } from '../color';
import {
  assignmentFor,
  getRoles,
  predictedLin,
  recipeKey,
  recipeText,
  slotName,
} from '../optimizer';
import { Soup, prismXY, MAX_PIECE_MM } from '../strip';
import {
  exportP3C,
  planSlots,
  TEST_PRINT_PROJECT_OVERRIDES,
} from '../threemf/export';
import { encodePaint } from '../threemf/paint';
import { bedCenter } from '../textured';
import type { TexturedRaw } from '../textured/types';
import type { ColorAssignment, LoadedModel, Recipe } from '../types';
import { getActiveFilamentSet, getActivePrinter } from '../printers';
import { recipeSameMaterial } from '../materials';
import {
  CARD_BACKING,
  PHOTO_COUNT,
  PHOTO_PROTOCOL,
  GLARE_NOTE,
  EXPOSURE_NOTE,
  FRONT_NOTE,
} from './photoText';
import {
  CARD_DESIGN_MATERIAL_V2,
  CARD_DESIGN_SLOT_V1,
  canonicalDesign,
} from './cardCanon';
import { BUILTIN_SET } from '../filaments';
import { filamentId } from './library';
import {
  activeSlots,
  darkest,
  GENERIC_BLACK_FRACTIONS,
  isCmykwShape,
  mix,
  pair,
  pct,
  solo,
  type Item,
} from './print';

import JSZip from 'jszip';
import { CARD } from './cardGeometry';
import { cardSizes, NEWER_CARD } from './cardDesigns';
import { addFrontMark } from './cardFrontMark';

export { CARD };

/** gap between two cards on one plate, mm */
export const CARD_GAP = 8;

/** Every component of a mix on the card is at least this (the minimum sub-layer rule, optimizer.ts MIN_SUBLAYER_MM). */
export const CARD_MIN_FRACTION = 0.15;

/**
 * The 16 colour cells of the built-in CMYKW set, as [slot, percent] parts (C1 M2 Y3 K4 W5): the three solos
 * and thirteen mixes, every component at least 15 %. The first 12 are the first design, the last four the next
 * greedy picks of the 16-cell design. Design: gamut-weighted A-optimal (candidate mixes on a 5 % grid with every component >= 15 %, the design that minimises
 * the A-optimal variance of the optics parameters with the gamut-weighted, per-class measurement noise).
 * ONE constant: swap it to change the card. The grid arrangement (rows sharing filaments) is made by
 * `arrangeRows`.
 */
export const CARD_MIXES: [number, number][][] = [
  [[1, 100]],
  [[2, 100]],
  [[3, 100]],
  [
    [1, 35],
    [2, 35],
    [3, 30],
  ],
  [
    [4, 15],
    [5, 85],
  ],
  [
    [2, 35],
    [3, 50],
    [4, 15],
  ],
  [
    [1, 85],
    [4, 15],
  ],
  [
    [2, 15],
    [3, 15],
    [5, 70],
  ],
  [
    [1, 15],
    [2, 70],
    [3, 15],
  ],
  [
    [3, 85],
    [4, 15],
  ],
  [
    [1, 50],
    [2, 35],
    [3, 15],
  ],
  [
    [1, 15],
    [2, 20],
    [3, 65],
  ],
  [
    [2, 85],
    [4, 15],
  ],
  [
    [4, 45],
    [5, 55],
  ],
  [
    [1, 25],
    [2, 35],
    [5, 40],
  ],
  [
    [1, 60],
    [2, 25],
    [3, 15],
  ],
];

/**
 * Cells for any other filament set (a precomputed design for the built-in sets comes later): the same rule as
 * the card list. References K and W are the strips; the cells are every coloured solo, then feasible mixes in
 * order of importance (black + white, each colour with black at 15 %, with white, pairs of colours, then with
 * white again), every component >= 15 %, cut at `CARD.maxCells` (16) cells.
 */
export function cardGenericCells(
  available: number[],
  dark: number | undefined,
  white: number | undefined,
): Item[] {
  const colored = available.filter((s) => s !== dark && s !== white);
  const out: Item[] = colored.map((s) => solo(s));
  const add = (it: Item) => out.push(it);
  const k0 = GENERIC_BLACK_FRACTIONS[0];
  if (dark !== undefined && white !== undefined)
    add({ recipe: mix(dark, k0, white), role: 'black-mix' });
  if (dark !== undefined)
    for (const c of colored)
      add({ recipe: mix(dark, k0, c), role: 'black-mix' });
  if (white !== undefined)
    for (const c of colored)
      add({ recipe: mix(c, 0.4, white), role: 'white-mix' });
  for (let i = 0; i < colored.length; i++)
    for (let j = i + 1; j < colored.length; j++)
      add({ recipe: pair(colored[i], colored[j], 0.5), role: 'pair' });
  if (white !== undefined)
    for (const c of colored)
      add({ recipe: mix(c, 0.7, white), role: 'white-mix' });
  if (dark !== undefined && white !== undefined)
    for (const k of GENERIC_BLACK_FRACTIONS.slice(1))
      add({ recipe: mix(dark, k, white), role: 'black-mix' });
  const seen = new Set<string>();
  return out
    .filter((it) => {
      const k = recipeKey(it.recipe);
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .slice(0, CARD.maxCells);
}

/**
 * Two rows that share filaments (fewer tool changes in a layer: a layer passes through one row only): split the
 * cells by whether they use one slot s, the one whose "without" group is closest to half; the group without s
 * fills row 1 (extras and a short group spill into row 2). Order inside a row keeps the list order.
 */
export function arrangeRows(
  items: Item[],
  minCols: number = CARD.minCols,
): { rows: Item[][]; cols: number } {
  const n = items.length;
  const cols = Math.max(minCols, Math.ceil(n / CARD.rows));
  // no more cells than one row holds at the minimum width: one row, so no row is left empty
  if (minCols > 1 && n <= minCols) return { rows: [items], cols };
  const slots = [...new Set(items.flatMap((it) => it.recipe.slots))];
  let best: { s: number; d: number } | undefined;
  for (const s of slots) {
    const without = items.filter((it) => !it.recipe.slots.includes(s)).length;
    const d = Math.abs(without - cols);
    if (!best || d < best.d) best = { s, d };
  }
  const row1: Item[] = [];
  const row2: Item[] = [];
  for (const it of items)
    (best && !it.recipe.slots.includes(best.s) && row1.length < cols
      ? row1
      : row2
    ).push(it);
  // a short row 1 takes the first cells of row 2 (keep row 2 within `cols`)
  while (row1.length < cols && row2.length > n - cols && row2.length > 0)
    row1.push(row2.shift()!);
  return { rows: [row1, row2], cols };
}

/**
 * Any number of rows (the project swatch): the rows share filaments like `arrangeRows`, by recursive
 * bisection. The top half of the rows (floor(rows / 2)) takes the cells without the slot s whose "without" group
 * is closest to the top half's capacity (the rest, and a short top, fill from the other group), then each half is
 * arranged the same way. Every row but the last is full (at most `cols` cells); the last may be short.
 */
export function arrangeGrid(
  items: Item[],
  nRows: number,
  cols: number,
): Item[][] {
  if (nRows <= 1) return [items];
  const top = Math.floor(nRows / 2);
  const cap = top * cols;
  const slots = [...new Set(items.flatMap((it) => it.recipe.slots))];
  let best: { s: number; d: number } | undefined;
  for (const s of slots) {
    const without = items.filter((it) => !it.recipe.slots.includes(s)).length;
    const d = Math.abs(without - cap);
    if (!best || d < best.d) best = { s, d };
  }
  const without = best
    ? items.filter((it) => !it.recipe.slots.includes(best!.s))
    : [];
  const withS = best
    ? items.filter((it) => it.recipe.slots.includes(best!.s))
    : items;
  const a = without.slice(0, cap);
  const b = [...withS, ...without.slice(cap)];
  while (a.length < cap && b.length) a.push(b.shift()!);
  return [...arrangeGrid(a, top, cols), ...arrangeGrid(b, nRows - top, cols)];
}

export interface CardNub {
  index: number;
  /** 0 / 1 for a colour cell, -1 for the K and W reference strips */
  row: number;
  col: number;
  kind: 'recipe' | 'black' | 'white';
  recipe: Recipe;
  key: string;
  usedBy: number[];
  /** filament slot of the plan's own export */
  slot: number;
  hex: string;
  lab: ReturnType<typeof linToLab>;
  label: string;
  role: 'solo' | 'white-mix' | 'black-mix' | 'pair' | 'ref';
  /** cell on the card face, mm (u from the left, v from the top); references: 0 */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
}

export interface CardStrip {
  kind: 'black' | 'white';
  u0: number;
  u1: number;
  /** plan nub (K or W reference) whose filament the strip prints, or -1: printed in the base filament and not read */
  nub: number;
}

export interface CardPlan {
  /** colour cells first (row 1 left to right, then row 2), then the black and white reference nubs */
  nubs: CardNub[];
  /** number of colour cells */
  cells: number;
  cols: number;
  rows: number;
  /** card face size, mm */
  width: number;
  height: number;
  /** foot size on the bed, mm */
  footWidth: number;
  footDepth: number;
  strips: CardStrip[];
  /** empty positions of a short last row (printed in the base filament, not measured) */
  blanks: { u0: number; u1: number; v0: number; v1: number }[];
  /** plan indices of the K / W reference nubs (absent: the set has none; paper must be marked) */
  refs: { black?: number; white?: number };
  available: number[];
  baseSlot: number;
  assignments: ColorAssignment[];
  /** unused here; present so the dialog treats every plan alike */
  mixedBudget?: { wanted: number; kept: number; limit: number };
  /**
   * Design version (`CARD_DESIGN_SLOT_V1`: the first card, cells chosen by slot; `CARD_DESIGN_MATERIAL_V2`: cells
   * chosen in material space, cardCanon.ts) and the id of this exact plan (`cardPlanId`: a hash of the design
   * version, the layout and every cell and reference recipe). A photo is read against the plan with the id of the
   * card that was printed (cardPlanStore.ts).
   */
  design: string;
  planId: string;
  /** the filaments the plan was made for: slot and identity (library.ts `filamentId`) */
  materials: { slot: number; id: string; name: string }[];
  /** candidates after the material compatibility filter and before the cell limit (the coverage report's first stage) */
  candidates?: Recipe[];
}

/** cyrb53: a small stable 53-bit string hash (not cryptographic; it names a plan, it does not secure it). */
export function hash53(str: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed,
    h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0))
    .toString(16)
    .padStart(14, '0');
}

/** Id of a plan: the design version, the layout and every nub (recipe, row, column, filament slot) and strip. */
export function cardPlanId(
  p: Pick<
    CardPlan,
    'design' | 'cols' | 'rows' | 'cells' | 'nubs' | 'strips' | 'baseSlot'
  >,
): string {
  return hash53(
    JSON.stringify([
      p.design,
      p.cols,
      p.rows,
      p.cells,
      p.baseSlot,
      p.nubs.map((n) => [n.key, n.row, n.col, n.slot, n.kind]),
      p.strips.map((t) => [t.kind, t.nub]),
    ]),
  );
}

/**
 * Plan the card for the given filaments (default: all of the active set). The design is made in material space
 * (`CARD_DESIGN_MATERIAL_V2`, cardCanon.ts): it depends on the set of materials, not on their slots. Pass
 * `design: CARD_DESIGN_SLOT_V1` for the plan of a card printed with the first design (see `planCardSlotV1`).
 */
export function planCard(
  available: number[] = activeSlots(),
  design: string = CARD_DESIGN_MATERIAL_V2,
): CardPlan {
  if (design === CARD_DESIGN_SLOT_V1) return planCardSlotV1(available);
  const all = activeSlots();
  const av = [...new Set(available)]
    .filter((s) => all.includes(s))
    .sort((a, b) => a - b);
  const roles = getRoles();
  const kSlot = roles.dark.find((s) => av.includes(s));
  const wSlot =
    roles.white !== undefined && av.includes(roles.white)
      ? roles.white
      : undefined;
  const fs = (getActiveFilamentSet() ?? BUILTIN_SET).filaments.filter((f) =>
    av.includes(f.slot),
  );
  const canon = canonicalDesign(
    { filaments: fs, dark: kSlot, white: wSlot },
    CARD_MIXES,
  );
  if (!av.length || !canon.cells.length)
    throw new Error('Calibration needs at least one usable filament');
  const { rows, cols } = arrangeRows(canon.cells);
  return planCardGrid(av, rows, cols, {
    design: CARD_DESIGN_MATERIAL_V2,
    candidates: canon.candidates.map((c) => c.recipe),
  });
}

/**
 * The first design (`CARD_DESIGN_SLOT_V1`): the cells were chosen by slot number (the CMYKW list only for dark in
 * slot 4 and white in slot 5, `isCmykwShape`), the generic list cut at 16 before the material filter. Kept
 * unchanged so that a photo of a card printed with it is read against the cells that were printed.
 */
export function planCardSlotV1(available: number[] = activeSlots()): CardPlan {
  const all = activeSlots();
  const av = [...new Set(available)]
    .filter((s) => all.includes(s))
    .sort((a, b) => a - b);
  const roles = getRoles();
  const kSlot = roles.dark.find((s) => av.includes(s));
  const wSlot =
    roles.white !== undefined && av.includes(roles.white)
      ? roles.white
      : undefined;
  const planned: Item[] = isCmykwShape(all)
    ? CARD_MIXES.map((m) => pct(...m)).filter((it) =>
        it.recipe.slots.every((s) => av.includes(s)),
      )
    : cardGenericCells(av, kSlot, wSlot);
  const inner = planned.filter((it) =>
    recipeSameMaterial(getActiveFilamentSet()?.filaments, it.recipe.slots),
  );
  if (!av.length || !inner.length)
    throw new Error('Calibration needs at least one usable filament');
  // the first design's arrangement, one column included: its cards are already printed
  const { rows, cols } = arrangeRows(inner, 1);
  return planCardGrid(av, rows, cols, { design: CARD_DESIGN_SLOT_V1 });
}

/**
 * The card for given rows of cells (`rows[r]` left to right, at most `cols` each; a short row leaves blanks).
 * The user card is two such rows; a project swatch card has 1 to 3 (`swatch.ts`).
 */
export function planCardGrid(
  av: number[],
  rows: (Item | null)[][],
  cols: number,
  meta: { design?: string; candidates?: Recipe[] } = {},
): CardPlan {
  const roles = getRoles();
  const kSlot = roles.dark.find((s) => av.includes(s));
  const wSlot =
    roles.white !== undefined && av.includes(roles.white)
      ? roles.white
      : undefined;
  // a null entry is a blank at its position (printed in the base filament, never a nub, never measured)
  const cellItems = rows.flat().filter((x): x is Item => x !== null);
  // a swatch card (swatch.ts) is made by the caller from the palette: its own design id
  const design = meta.design ?? 'swatch-grid-v1';
  const size = cardSizes(design);
  const hasK = kSlot !== undefined,
    hasW = wSlot !== undefined;
  const items: Item[] = [...cellItems];
  const refs: CardPlan['refs'] = {};
  if (hasK) {
    refs.black = items.length;
    items.push(solo(kSlot!, 'ref'));
  }
  if (hasW) {
    refs.white = items.length;
    items.push(solo(wSlot!, 'ref'));
  }
  const baseSlot = darkest(av, kSlot);
  const asg = items.map((it, i) => assignmentFor(i + 1, it.recipe));
  asg.push(assignmentFor(items.length + 1, { slots: [baseSlot], ratios: [1] }));
  const slots = planSlots(asg);
  // strips: even index black, odd white; cols + 1 of them, left to right
  const strips: CardStrip[] = [];
  let u = 0;
  for (let i = 0; i <= cols; i++) {
    const black = i % 2 === 0;
    const w = black ? size.kStripW : size.wStripW;
    const ref = black ? refs.black : refs.white;
    strips.push({
      kind: black ? 'black' : 'white',
      u0: u,
      u1: u + w,
      nub: ref ?? -1,
    });
    u += w + (i < cols ? size.cellW : 0);
  }
  const width = u;
  const nRows = rows.length;
  const height = nRows * size.cellH;
  const rowOf: number[] = [],
    colOf: number[] = [];
  rows.forEach((row, r) =>
    row.forEach((x, c) => {
      if (!x) return;
      rowOf.push(r);
      colOf.push(c);
    }),
  );
  const nubs: CardNub[] = items.map((it, i) => {
    const isCell = i < cellItems.length;
    const lin = predictedLin(it.recipe, 90);
    const r = isCell ? rowOf[i] : -1;
    const c = isCell ? colOf[i] : 0;
    const left = isCell ? strips[c].u1 : 0;
    const solo1 = it.recipe.slots.length === 1 ? it.recipe.slots[0] : 0;
    return {
      index: i,
      row: r,
      col: c,
      kind: isCell
        ? 'recipe'
        : solo1 === wSlot && i === refs.white
          ? 'white'
          : 'black',
      recipe: it.recipe,
      key: recipeKey(it.recipe),
      usedBy: [],
      slot: slots.map.get(i + 1)!,
      hex: linToHex(lin),
      lab: linToLab(lin),
      label: recipeText(it.recipe),
      role: it.role,
      u0: left,
      u1: isCell ? left + size.cellW : 0,
      v0: isCell ? r * size.cellH : 0,
      v1: isCell ? (r + 1) * size.cellH : 0,
    };
  });
  const blanks: CardPlan['blanks'] = [];
  rows.forEach((row, r) => {
    for (let c = 0; c < cols; c++) {
      if (row[c]) continue;
      blanks.push({
        u0: strips[c].u1,
        u1: strips[c].u1 + size.cellW,
        v0: r * size.cellH,
        v1: (r + 1) * size.cellH,
      });
    }
  });
  const setFs = (getActiveFilamentSet() ?? BUILTIN_SET).filaments;
  const plan: CardPlan = {
    nubs,
    cells: cellItems.length,
    cols,
    rows: nRows,
    width,
    height,
    footWidth: width + 2 * size.footSide,
    footDepth: size.footFront + size.depth + size.footBack,
    strips,
    blanks,
    refs,
    available: av,
    baseSlot,
    assignments: asg,
    design,
    planId: '',
    materials: av.map((s) => {
      const f = setFs.find((x) => x.slot === s);
      return {
        slot: s,
        id: f ? filamentId(f) : `slot:${s}`,
        name: f?.name ?? `Filament ${s}`,
      };
    }),
    ...(meta.candidates ? { candidates: meta.candidates } : {}),
  };
  plan.planId = cardPlanId(plan);
  return plan;
}

/** The filament a blank cell, the foot and the short rows print in: the darkest of the available slots. */
export const cardBaseSlot = (av: number[]): number => {
  const roles = getRoles();
  return darkest(
    av,
    roles.dark.find((s) => av.includes(s)),
  );
};

/** Centre of a cell on the card face, mm. */
export const cellCentre = (n: Pick<CardNub, 'u0' | 'u1' | 'v0' | 'v1'>) => ({
  u: (n.u0 + n.u1) / 2,
  v: (n.v0 + n.v1) / 2,
});

/** The card is one photo: nothing wider or deeper than a piece of a test print. */
export const cardWithinLimit = (p: CardPlan): boolean =>
  p.footWidth <= MAX_PIECE_MM && p.footDepth <= MAX_PIECE_MM;

// ---- mesh and 3MF ---------------------------------------------------------------------------------

/** Where a card stands in a multi-card print: plan nub i prints as state `offset + i + 1`; the foot and blanks as `base`. */
export interface CardStates {
  offset: number;
  base: number;
}

/**
 * Adds the parts of one card to a soup (one 3MF part each, own filament): foot, one box per strip, one per cell,
 * one per blank. The wall stands on the foot; its face is at y = centre - depth / 2 (front, facing -y, the front
 * of the printer).
 */
export function addCardParts(
  s: Soup,
  plan: CardPlan,
  center: [number, number],
  st: CardStates,
  frontMark = false,
) {
  const [bx, by] = center;
  const base = st.base;
  const size = cardSizes(plan.design);
  const T = size.footThickness;
  const yFace = by - size.depth / 2;
  const yBack = by + size.depth / 2;
  const x0 = bx - plan.width / 2;
  const box = (
    name: string,
    state: number,
    ax: number,
    bxx: number,
    z0: number,
    z1: number,
  ) => {
    s.begin(name, state);
    prismXY(
      s,
      [
        [ax, yFace],
        [bxx, yFace],
        [bxx, yBack],
        [ax, yBack],
      ],
      z0,
      z1,
      state,
    );
  };
  s.begin(`foot ${plan.design} ${plan.planId}`, base);
  prismXY(
    s,
    [
      [bx - plan.footWidth / 2, yFace - size.footFront],
      [bx + plan.footWidth / 2, yFace - size.footFront],
      [bx + plan.footWidth / 2, yBack + size.footBack],
      [bx - plan.footWidth / 2, yBack + size.footBack],
    ],
    0,
    T,
    base,
  );
  const zTop = T + plan.height;
  plan.strips.forEach((sp, i) =>
    box(
      `${sp.kind === 'black' ? 'K' : 'W'} strip ${i + 1}`,
      sp.nub >= 0 ? st.offset + sp.nub + 1 : base,
      x0 + sp.u0,
      x0 + sp.u1,
      T,
      zTop,
    ),
  );
  for (const n of plan.nubs.slice(0, plan.cells))
    box(
      `cell ${n.index + 1} ${n.label}`,
      st.offset + n.index + 1,
      x0 + n.u0,
      x0 + n.u1,
      zTop - n.v1,
      zTop - n.v0,
    );
  plan.blanks.forEach((b, i) =>
    box(`blank ${i + 1}`, base, x0 + b.u0, x0 + b.u1, zTop - b.v1, zTop - b.v0),
  );
  // last, so every other part is as without it
  if (frontMark) addFrontMark(s, bx, yFace - size.footFront, base, size);
}

/** The soup as the arrays the exporter takes. */
export function soupMesh(s: Soup) {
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

export function buildCardMesh(
  plan: CardPlan,
  center: [number, number] = bedCenter(),
  frontMark = false,
) {
  const s = new Soup();
  addCardParts(
    s,
    plan,
    center,
    { offset: 0, base: plan.nubs.length + 1 },
    frontMark,
  );
  return soupMesh(s);
}

/**
 * Object settings of the card: none. Walls, sparse infill and shells are the process defaults (0.20mm CMYK:
 * 3 walls, 5 % infill), so a cell's face sees the same kind of interior as a printed model.
 */
export const CARD_SETTINGS: Record<string, string> = {};

/**
 * One or several cards on one plate (the swatch has up to 3, side by side front to back, each its own foot).
 * `frontMark`: the front tab of the cards a user prints and of the final evaluation plate (benchmark/finalPlate.ts).
 */
export async function buildCardsPrint(
  plans: CardPlan[],
  { frontMark = false }: { frontMark?: boolean } = {},
) {
  const [bx, by] = bedCenter();
  const pitch = plans[0].footDepth + CARD_GAP;
  const s = new Soup();
  const total = plans.reduce((a, p) => a + p.nubs.length, 0);
  const base = total + 1;
  let offset = 0;
  const asg: ColorAssignment[] = [];
  plans.forEach((plan, k) => {
    const cy = by + (k - (plans.length - 1) / 2) * pitch;
    addCardParts(s, plan, [bx, cy], { offset, base }, frontMark);
    plan.nubs.forEach((n, i) =>
      asg.push(assignmentFor(offset + i + 1, n.recipe)),
    );
    offset += plan.nubs.length;
  });
  asg.push(assignmentFor(base, { slots: [plans[0].baseSlot], ratios: [1] }));
  const mesh = soupMesh(s);
  const used = [...new Set(mesh.states)].sort((a, b) => a - b);
  const raw: TexturedRaw = {
    kind: 'textured',
    verts: mesh.verts,
    tris: mesh.tris,
    nSource: base,
    paint: Array.from(mesh.states, (st) => encodePaint({ state: st })),
    dominantState: base,
    parts: mesh.parts,
    settings: { ...CARD_SETTINGS },
  };
  const model: LoadedModel = {
    positions: mesh.positions,
    states: mesh.states,
    usedExtruders: used,
    sourcePalette: asg.map((a) => a.previewHex),
    raw,
  };
  const bytes = await exportP3C(model, asg, {
    projectOverrides: { ...TEST_PRINT_PROJECT_OVERRIDES },
  });
  return { bytes, model, assignments: asg };
}

/** Name of the plan file inside the card 3MF (an extra Metadata file: the printed card is unchanged). */
export const CARD_PLAN_FILE = 'Metadata/p3c_card_plan.json';

export async function buildCardPrint(plan: CardPlan = planCard()) {
  const built = await buildCardsPrint([plan], { frontMark: true });
  // the plan travels with the file: a card exported here can be photographed on another device
  const bytes = await withPlanFile(
    built.bytes,
    CARD_PLAN_FILE,
    serializeCardPlan(plan),
  );
  return { bytes, plan, model: built.model };
}

/** The 3MF with a plan file added. */
export async function withPlanFile(
  threeMf: Uint8Array,
  path: string,
  text: string,
): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(threeMf);
  zip.file(path, text);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/** Version of the plan text; a reader refuses a newer one. */
export const CARD_PLAN_VERSION = 1;

/** Name of the fenced block in the legend (and of the file in the 3MF) that carries the whole plan. */
export const CARD_PLAN_FENCE = 'p3c-card-plan';

/**
 * The plan as text another device can rebuild it from: the design, the id, the filaments, the layout and every cell
 * (recipe, role, label). The legend and the exported 3MF carry it (cardPlanStore.ts reads it back).
 */
export function serializeCardPlan(plan: CardPlan): string {
  const rows: unknown[][] = Array.from({ length: plan.rows }, () => []);
  for (const n of plan.nubs.slice(0, plan.cells))
    rows[n.row].push({
      slots: n.recipe.slots,
      ratios: n.recipe.ratios,
      role: n.role,
      label: n.label,
      // only a cell after an interior blank carries its column (a plan without one serialises as before)
      ...(n.col !== rows[n.row].length ? { col: n.col } : {}),
    });
  return JSON.stringify({
    format: CARD_PLAN_FENCE,
    version: CARD_PLAN_VERSION,
    design: plan.design,
    planId: plan.planId,
    available: plan.available,
    materials: plan.materials,
    cols: plan.cols,
    rows,
  });
}

/**
 * Rebuild a plan from `serializeCardPlan` text. Throws, in plain words, when the text is not a plan or when the
 * rebuilt plan does not have the stored id (the active set's black and white differ from the card's).
 */
export function rebuildCardPlan(text: string): CardPlan {
  let o: {
    format?: string;
    version?: number;
    design?: string;
    planId?: string;
    available?: number[];
    materials?: CardPlan['materials'];
    cols?: number;
    rows?: {
      slots: number[];
      ratios: number[];
      role: Item['role'];
      label?: string;
      col?: number;
    }[][];
  };
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error('This file does not hold a card plan.');
  }
  if (o?.format === CARD_PLAN_FENCE && (o.version ?? 1) > CARD_PLAN_VERSION)
    throw new Error(NEWER_CARD);
  // no file without a design name was written; one would be of the first design
  if (o?.format === CARD_PLAN_FENCE) o.design ??= CARD_DESIGN_SLOT_V1;
  if (
    o?.format !== CARD_PLAN_FENCE ||
    typeof o.design !== 'string' ||
    typeof o.planId !== 'string' ||
    !Array.isArray(o.available) ||
    !Array.isArray(o.rows) ||
    typeof o.cols !== 'number'
  )
    throw new Error('This file does not hold a card plan.');
  const rows: (Item | null)[][] = o.rows.map((r) => {
    const out: (Item | null)[] = [];
    for (const c of r) {
      while (c.col !== undefined && out.length < c.col) out.push(null); // an interior blank
      out.push({
        recipe: { slots: c.slots, ratios: c.ratios },
        role: c.role,
        ...(c.label ? { label: c.label } : {}),
      });
    }
    return out;
  });
  const plan = planCardGrid(o.available, rows, o.cols, { design: o.design });
  if (plan.planId !== o.planId)
    throw new Error(
      'Black or white filaments differ from the card. Set up the same filaments in the same slots, then import again.',
    );
  if (o.materials) plan.materials = o.materials;
  return plan;
}

export function cardLegendMarkdown(plan: CardPlan): string {
  const size = cardSizes(plan.design);
  const k = plan.refs.black !== undefined,
    w = plan.refs.white !== undefined;
  const kName = k
    ? slotName(plan.nubs[plan.refs.black!].recipe.slots[0])
    : 'black';
  const wName = w
    ? slotName(plan.nubs[plan.refs.white!].recipe.slots[0])
    : 'white';
  const lines = [
    `# ${getActivePrinter().builtin ? 'P3C' : getActivePrinter().name} calibration card`,
    '',
    `Plan: design ${plan.design}, id ${plan.planId}. Keep it: the app reads the photo against exactly this plan.`,
    '',
    `Filaments: ${plan.available.map((s) => slotName(s)).join(', ')}. One upright card, ${plan.width.toFixed(0)} mm wide and ${plan.height.toFixed(0)} mm tall (${plan.footWidth.toFixed(0)} x ${(plan.footDepth + size.tabDeep).toFixed(0)} mm on the bed with its black foot and small tab), ${plan.cells} colour cells in ${plan.rows} rows of ${plan.cols} (each ${size.cellW} x ${size.cellH} mm), separated by vertical strips: ${kName} (${size.kStripW} mm) and ${wName} (${size.wStripW} mm) alternate, so every cell has a black strip on one side and a white strip on the other at its own height.`,
    '',
    `Print it standing up, with your usual process (walls and infill as for a model: the cells are not solid, they have the same walls and sparse infill behind the face as your prints) and the same filaments as your models. Print with 3+ walls. Do not change the settings of the object.`,
    '',
    `${PHOTO_COUNT} Take each photo straight on from the front, the card filling most of the frame, in diffuse light with no lamp at the mirror angle. ${FRONT_NOTE} ${CARD_BACKING} ${PHOTO_PROTOCOL} ${EXPOSURE_NOTE} ${GLARE_NOTE}`,
    '',
    `In the app click the four OUTER corners of the card (top left, top right, bottom right, bottom left; the card without its foot). The app finds every cell and strip from the layout and reads each cell against the black and white strips beside it.`,
    '',
    `| # | Row, col | Recipe | Filament slot | Predicted hex |`,
    '|---|---|---|---|---|',
  ];
  for (const n of plan.nubs.slice(0, plan.cells)) {
    const slot =
      n.recipe.slots.length > 1
        ? `${n.slot} (mix ${n.recipe.slots.join('+')})`
        : String(n.slot);
    lines.push(
      `| ${n.index + 1} | ${n.row + 1}, ${n.col + 1} | ${n.label} | ${slot} | ${n.hex} |`,
    );
  }
  lines.push(
    '',
    `Card: ${plan.width.toFixed(0)} x ${plan.height.toFixed(0)} mm, ${plan.cells} cells.`,
    '',
    `The plan in full, for "Import card plan" in the app on another device (do not edit):`,
    '',
    '```' + CARD_PLAN_FENCE,
    serializeCardPlan(plan),
    '```',
    '',
  );
  return lines.join('\n');
}
