// Print V of project/research/black-physics-plan.md (section 5.2): the orientation pair. Two row pieces (V1 fit,
// V2 held out), each on its own K base with its own K and W reference pins. Every unit (one recipe) has, side by
// side, three vertical skin columns of 1, 2 and 3 loops (0.42, 0.84, 1.26 mm) over a core that is K in its lower and
// W in its upper half, and behind it a flat strip: a bare column and tiles of 0.4, 0.8 and 1.2 mm over a K|W split
// base (the plate v3 wedge geometry). Same recipe, thickness and backing in two orientations.
// Coordinates are plate coordinates in mm (the generator's 256 mm frame; `origin` moves them to bed coordinates):
// x along the row, y backwards from the front, z up. Nothing here needs a model or a kernel.
import type { Recipe } from '../../types';
import { rowOffsets, pinColours, type PinColour } from '../v3/pins';
import { GEOM as V3GEOM, MAX_PIECE_MM } from '../v3/plate';
import { WEDGE_FAR, WEDGE_NEAR } from '../v3/wedge';

export const C = 1,
  M = 2,
  Y = 3,
  K = 4,
  W = 5;

/** Constants of print V, mm. */
export const VGEOM = {
  /** Skin columns per unit: loops of 0.42 mm. */
  LOOPS: [1, 2, 3],
  LINE_WIDTH: 0.42,
  /** Width of a skin column and of a tile; unit = 3 columns. */
  COL: 6,
  UD: 8,
  /** K core z 1 to 6, W core z 6 to 11 (one face shows both backings). */
  Z0: 1,
  Z_SPLIT: 6,
  Z_TOP: 11,
  /** Face windows: 2 mm tall, 1.5 mm from the K|W split and from the ends. */
  WIN_K: [2.5, 4.5] as [number, number],
  WIN_W: [7.5, 9.5] as [number, number],
  /** Face window width, mm (middle of a 6 mm column) and tile window width (middle third). */
  WIN_FACE_W: 3,
  WIN_TILE_W: 2,
  /** Tiles: bare column then these thicknesses; tile size in x, strip depth, strip base thickness. */
  TILES: [0, 0.4, 0.8, 1.2],
  SD: 12,
  SBASE: 1.2,
  BASE_Z: 1,
  /** Front margin of the base before the faces, gap behind the faces before the strip, base margin beside the end pins. */
  FRONT: 3,
  GAP: 2,
  MARGIN_X: V3GEOM.BASE_MARGIN,
  PINW_K: V3GEOM.PINW_K,
  PINW_W: V3GEOM.PINW_W,
  /** Distance between the pieces' fronts. */
  PIECE_PITCH_Y: 31,
  BASE_Y0: 8,
  BED_FRAME: V3GEOM.BED_FRAME,
  TOWER_XY: V3GEOM.TOWER_XY,
  TOWER_SIZE: V3GEOM.TOWER_SIZE,
} as const;

export type Split = 'fit' | 'heldout';

export interface VUnitSpec {
  index: number;
  label: string;
  recipe: Recipe;
  /** Mixed-slot number (or the physical slot for a solo) the recipe prints with. */
  slot: number;
  piece: number;
  /** Fit or held out, by the rule of plan 5.0: single-filament units and white-partner K mixes fit; the rest held out. */
  split: Split;
  /** Left edge of the unit (face columns) and of its strip group, mm. */
  x0: number;
  xTile0: number;
  /** Front face y of the unit, mm. */
  y0: number;
  /** Front y of the strip (K half), mm. */
  yStrip: number;
  /** Why it is in that split. */
  why: string;
}

export interface VPinSpec {
  /** Global pin index, numbered across pieces. */
  index: number;
  piece: number;
  colour: PinColour;
  x0: number;
  w: number;
}

export interface VPieceSpec {
  id: 'V1' | 'V2';
  split: Split;
  units: number[];
  pins: number[];
  /** The K base (face region) and the strip (K and W halves, extended by the base margin); one rectangle outline. */
  base: { x0: number; x1: number; y0: number; y1: number };
  /** Left edge of the first pin (row start), mm. */
  rowX0: number;
  rowLength: number;
}

export interface BlackVPlan {
  version: 'V';
  units: VUnitSpec[];
  pins: VPinSpec[];
  pieces: VPieceSpec[];
  refK: number;
  refW: number;
  skinMm: number[];
  origin: { x: number; y: number };
  wipeTower: { x: number; y: number };
}

const R = (...p: [number, number][]): Recipe => {
  const s = [...p].sort((a, b) => a[0] - b[0]);
  return { slots: s.map((x) => x[0]), ratios: s.map((x) => x[1] / 100) };
};

const SLOT_LABEL: Record<number, string> = {
  1: 'C',
  2: 'M',
  3: 'Y',
  4: 'K',
  5: 'W',
};
export const labelOf = (r: Recipe): string =>
  r.slots
    .map(
      (s, i) =>
        SLOT_LABEL[s] +
        (r.slots.length > 1 ? String(Math.round(r.ratios[i] * 100)) : ''),
    )
    .join('');

interface UnitDef {
  recipe: Recipe;
  piece: number;
  split: Split;
  why: string;
}

/** Plan 5.2: V1 (fit) C, Y, W solos and K10 W90; V2 (held out) K10 C90, K10 Y90, C10 W90. */
export const V_UNITS: UnitDef[] = [
  {
    recipe: R([C, 100]),
    piece: 0,
    split: 'fit',
    why: 'single-filament unit (C optics)',
  },
  {
    recipe: R([Y, 100]),
    piece: 0,
    split: 'fit',
    why: 'single-filament unit (Y optics)',
  },
  {
    recipe: R([W, 100]),
    piece: 0,
    split: 'fit',
    why: 'single-filament unit (W optics)',
  },
  {
    recipe: R([K, 10], [W, 90]),
    piece: 0,
    split: 'fit',
    why: 'K mix with a white partner (fixes d)',
  },
  {
    recipe: R([C, 90], [K, 10]),
    piece: 1,
    split: 'heldout',
    why: 'K in a translucent coloured partner (the asymmetry)',
  },
  {
    recipe: R([K, 10], [Y, 90]),
    piece: 1,
    split: 'heldout',
    why: 'K in a second translucent partner',
  },
  {
    recipe: R([C, 10], [W, 90]),
    piece: 1,
    split: 'heldout',
    why: 'non-black minority, white partner',
  },
];

const colWidths = (): { K: number; W: number } => ({
  K: VGEOM.PINW_K,
  W: VGEOM.PINW_W,
});

/** Plan of print V. `origin` is the bed frame offset (P3C: 0, 0). */
export function planBlackV(origin = { x: 0, y: 0 }): BlackVPlan {
  const g = VGEOM;
  const pw = colWidths();
  const dims = { pinwK: pw.K, pinwW: pw.W, uw: g.COL * g.LOOPS.length };
  const units: VUnitSpec[] = [];
  const pins: VPinSpec[] = [];
  const pieces: VPieceSpec[] = [];
  let mixed = 5;
  const slotOf = new Map<string, number>();
  for (let p = 0; p < 2; p++) {
    const defs = V_UNITS.filter((u) => u.piece === p);
    const off = rowOffsets(dims, 'alternate', defs.length);
    const rowX0 = (g.BED_FRAME - off.length) / 2;
    const by0 = g.BASE_Y0 + p * g.PIECE_PITCH_Y;
    const y0 = by0 + g.FRONT;
    const yStrip = y0 + g.UD + g.GAP;
    const idx: number[] = [];
    defs.forEach((d, j) => {
      const i = units.length;
      idx.push(i);
      const key = JSON.stringify(d.recipe);
      let slot: number;
      if (d.recipe.slots.length === 1) slot = d.recipe.slots[0];
      else {
        if (!slotOf.has(key)) slotOf.set(key, ++mixed);
        slot = slotOf.get(key)!;
      }
      units.push({
        index: i,
        label: labelOf(d.recipe),
        recipe: d.recipe,
        slot,
        piece: p,
        split: d.split,
        x0: rowX0 + off.units[j],
        xTile0: rowX0 + j * g.COL * g.TILES.length,
        y0,
        yStrip,
        why: d.why,
      });
    });
    const cols = pinColours('alternate', defs.length);
    const pinIdx: number[] = [];
    off.pins.forEach((pn, j) => {
      pinIdx.push(pins.length);
      pins.push({
        index: pins.length,
        piece: p,
        colour: cols[j],
        x0: rowX0 + pn.x,
        w: pn.w,
      });
    });
    pieces.push({
      id: p === 0 ? 'V1' : 'V2',
      split: p === 0 ? 'fit' : 'heldout',
      units: idx,
      pins: pinIdx,
      base: {
        x0: rowX0 - g.MARGIN_X,
        x1: rowX0 + off.length + g.MARGIN_X,
        y0: by0,
        y1: yStrip + g.SD,
      },
      rowX0,
      rowLength: off.length,
    });
  }
  return {
    version: 'V',
    units,
    pins,
    pieces,
    refK: K,
    refW: W,
    skinMm: g.LOOPS.map((n) => +(n * g.LINE_WIDTH).toFixed(2)),
    origin,
    wipeTower: { x: g.TOWER_XY[0], y: g.TOWER_XY[1] },
  };
}

/** Longest x or y extent of a piece, mm (checklist: at most 130). */
export const pieceExtent = (p: VPieceSpec): number =>
  Math.max(p.base.x1 - p.base.x0, p.base.y1 - p.base.y0);
export { MAX_PIECE_MM };

// ---- readout windows ---------------------------------------------------------------------------------------------

export type V3d = [number, number, number];

export interface VWindow {
  id: string;
  piece: number;
  photo: 'F' | 'T';
  /** skin: vertical skin column; tile: flat tile; pin: K or W reference pin (face); bare: the bare K or W half of a strip group. */
  feature: 'skin' | 'tile' | 'pin' | 'bare';
  unit?: number;
  /** Loops of a skin column, or tile thickness index (0 = bare). */
  loops?: number;
  tileIndex?: number;
  /** Recipe thickness over the backing, mm (skin 0.42 x loops, tile t, 0 for refs). */
  depthMm?: number;
  /** Backing behind the recipe: the K or W core / half base. For pins and bare halves, the colour of the reference. */
  backing: 'K' | 'W';
  stat: 'median' | 'p30';
  widthMm: number;
  corners3dMm: [V3d, V3d, V3d, V3d];
  refs?: { k: string; w: string };
  split: Split | 'reference';
}

const r2 = (v: number) => +v.toFixed(2);
const vert = (
  x0: number,
  x1: number,
  y: number,
  z0: number,
  z1: number,
): [V3d, V3d, V3d, V3d] => [
  [x0, y, z0],
  [x1, y, z0],
  [x1, y, z1],
  [x0, y, z1],
];
const flat = (
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z: number,
): [V3d, V3d, V3d, V3d] => [
  [x0, y0, z],
  [x1, y0, z],
  [x1, y1, z],
  [x0, y1, z],
];
const fixCorners = (c: [V3d, V3d, V3d, V3d]) =>
  c.map((p) => p.map(r2) as V3d) as [V3d, V3d, V3d, V3d];

export const pinId = (band: 'Low' | 'Mid', pin: number) =>
  `F:pin${band}:${pin}`;
export const bareId = (half: 'K' | 'W', unit: number) =>
  `T:bare${half}:${unit}`;
export const skinId = (unit: number, loops: number, core: 'K' | 'W') =>
  `F:skin${core}:${unit}:${loops}`;
export const tileId = (unit: number, ti: number, half: 'K' | 'W') =>
  `T:tile${half}:${unit}:${ti}`;

/** Every readout window of the plan, in mm (plate coordinates), with its local K and W references. */
export function blackVWindows(plan: BlackVPlan): VWindow[] {
  const g = VGEOM;
  const out: VWindow[] = [];
  plan.pieces.forEach((pc, pi) => {
    const front = plan.units[pc.units[0]].y0;
    const yStrip = plan.units[pc.units[0]].yStrip;
    // face reference pins, both bands
    for (const k of pc.pins) {
      const p = plan.pins[k];
      const wmm = Math.min(3, p.w - 1);
      const cx = p.x0 + p.w / 2;
      for (const band of ['Low', 'Mid'] as const) {
        const [z0, z1] = band === 'Low' ? g.WIN_K : g.WIN_W;
        out.push({
          id: pinId(band, k),
          piece: pi,
          photo: 'F',
          feature: 'pin',
          backing: p.colour,
          stat: 'median',
          widthMm: wmm,
          corners3dMm: fixCorners(
            vert(cx - wmm / 2, cx + wmm / 2, front, z0, z1),
          ),
          split: 'reference',
        });
      }
    }
    for (const ui of pc.units) {
      const u = plan.units[ui];
      const left = plan.pins[pc.pins[u.index - pc.units[0]]];
      const right = plan.pins[pc.pins[u.index - pc.units[0] + 1]];
      const kPin = left.colour === 'K' ? left : right;
      const wPin = left.colour === 'W' ? left : right;
      g.LOOPS.forEach((n, c) => {
        const cx = u.x0 + c * g.COL + g.COL / 2;
        for (const core of ['K', 'W'] as const) {
          const [z0, z1] = core === 'K' ? g.WIN_K : g.WIN_W;
          const band = core === 'K' ? 'Low' : 'Mid';
          out.push({
            id: skinId(ui, n, core),
            piece: pi,
            photo: 'F',
            feature: 'skin',
            unit: ui,
            loops: n,
            depthMm: r2(n * g.LINE_WIDTH),
            backing: core,
            stat: 'median',
            widthMm: g.WIN_FACE_W,
            corners3dMm: fixCorners(
              vert(cx - g.WIN_FACE_W / 2, cx + g.WIN_FACE_W / 2, u.y0, z0, z1),
            ),
            refs: { k: pinId(band, kPin.index), w: pinId(band, wPin.index) },
            split: u.split,
          });
        }
      });
      // strip group: bare K and W halves, then tiles
      const edge = yStrip + g.SD / 2;
      g.TILES.forEach((t, ti) => {
        const x0 = u.xTile0 + ti * g.COL + g.COL / 3;
        const x1 = u.xTile0 + ti * g.COL + (2 * g.COL) / 3;
        const z = g.SBASE + t;
        for (const half of ['K', 'W'] as const) {
          const ya = half === 'K' ? edge - WEDGE_FAR : edge + WEDGE_NEAR;
          const yb = half === 'K' ? edge - WEDGE_NEAR : edge + WEDGE_FAR;
          const corners = fixCorners(flat(x0, x1, ya, yb, z));
          if (ti === 0)
            out.push({
              id: bareId(half, ui),
              piece: pi,
              photo: 'T',
              feature: 'bare',
              unit: ui,
              tileIndex: 0,
              depthMm: 0,
              backing: half,
              stat: 'p30',
              widthMm: g.WIN_TILE_W,
              corners3dMm: corners,
              split: 'reference',
            });
          else
            out.push({
              id: tileId(ui, ti, half),
              piece: pi,
              photo: 'T',
              feature: 'tile',
              unit: ui,
              tileIndex: ti,
              depthMm: t,
              backing: half,
              stat: 'p30',
              widthMm: g.WIN_TILE_W,
              corners3dMm: corners,
              refs: { k: bareId('K', ui), w: bareId('W', ui) },
              split: u.split,
            });
        }
      });
    }
  });
  return out;
}
