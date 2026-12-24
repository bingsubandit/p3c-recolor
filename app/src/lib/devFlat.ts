// The flat top print's marking page (`?dev`): the plate for the photo marker, the drawing and the outlines shown on the
// photo for confirmation. The photo stays on this device.
import { BUILTIN_SET } from './filaments';
import type { PlateDescriptor, Slot } from './calibration/v3/clicks';
import { project } from './calibration/cardMeasure';
import type { ImageLike, Pt } from './calibration/measure';
import {
  FLAT_LAYOUT,
  FLAT_PLATE_NAME,
  FLAT_SLOT,
  checkOrientation,
  flatClickWorlds,
  narrowWindows,
  orientationCells,
  plateFit,
  roundsOf,
  toPlate,
  type Rect,
} from './calibration/tops/flatReadout';

export const FLAT_SLOT_DESC: Slot = {
  key: FLAT_SLOT,
  pieceId: FLAT_SLOT,
  piece: 1,
  view: 'T',
};

export const FLAT_PLATE: PlateDescriptor = {
  id: 'flat-tops',
  name: FLAT_PLATE_NAME,
  slots: [FLAT_SLOT_DESC],
  planar: true,
  targets: () => flatClickWorlds(),
  targetLabels: () => flatClickWorlds().map((_, i) => `corner ${(i % 4) + 1}`),
  checks: () => [],
  windows: () => [],
};

export const flatClicksName = (photo: string) =>
  `flat_${photo.replace(/\.[^.]*$/, '')}`;

// ---- the drawing ---------------------------------------------------------------------------------------------------

/** Indicative fill of a recipe: the mean of its filament colours (not a prediction). */
function mix(recipe: [number, number][]): string {
  const hex = (s: number) =>
    BUILTIN_SET.filaments.find((f) => f.slot === s)!.hex;
  const c = [1, 3, 5].map((i) =>
    Math.round(
      recipe.reduce(
        (sum, [s, r]) => sum + r * parseInt(hex(s).slice(i, i + 2), 16),
        0,
      ),
    ),
  );
  return `rgb(${c.join(',')})`;
}

export interface FlatDrawing {
  w: number;
  h: number;
  shapes: (Rect & { fill: string; black?: boolean })[];
  /** corners 1 to 4 in drawing coordinates (mm, y down) */
  corners: Pt[];
}

/** The plate from above turned by `turn` quarter turns clockwise, in drawing coordinates (mm, y down). */
export function flatDrawing(turn: number): FlatDrawing {
  const l = FLAT_LAYOUT;
  const [W, H] = l.size;
  const t = ((turn % 4) + 4) % 4;
  const at = (x: number, y: number): Pt => {
    const p = { x, y: H - y };
    if (t === 1) return { x: H - p.y, y: p.x };
    if (t === 2) return { x: W - p.x, y: H - p.y };
    if (t === 3) return { x: p.y, y: W - p.x };
    return p;
  };
  const rect = (r: Rect) => {
    const a = at(r.x0, r.y0),
      b = at(r.x1, r.y1);
    return {
      x0: Math.min(a.x, b.x),
      x1: Math.max(a.x, b.x),
      y0: Math.min(a.y, b.y),
      y1: Math.max(a.y, b.y),
    };
  };
  return {
    w: t % 2 ? H : W,
    h: t % 2 ? W : H,
    shapes: [
      ...l.white.map((r) => ({ ...rect(r), fill: '#fafafa' })),
      ...l.tiles.map((r) => ({ ...rect(r), fill: mix(r.recipe) })),
      ...orientationCells(l).map((r) => ({
        ...rect(r),
        fill: '#151515',
        black: true,
      })),
    ],
    corners: l.clicks.map(([x, y]) => at(x, y)),
  };
}

// ---- after the fourth click ----------------------------------------------------------------------------------------

/**
 * Which of the four cyclic numberings of one round passes the orientation check: the shift that makes its first corner
 * corner 1, or null when none or several do. The person may then start at any corner and go clockwise.
 */
export function flatNumbering(image: ImageLike, four: Pt[]): number | null {
  const passing = [0, 1, 2, 3].filter((k) => {
    const p = [0, 1, 2, 3].map((i) => four[(i + k) % 4]);
    return checkOrientation(image, roundsOf([...p, ...p])).pass;
  });
  return passing.length === 1 ? passing[0] : null;
}

/** The quarter turns of the drawing that match the photo: the direction there from corner 1 to corner 2. */
export const drawingTurn = (one: Pt, two: Pt) =>
  (Math.round(Math.atan2(two.y - one.y, two.x - one.x) / (Math.PI / 2)) + 4) %
  4;

// ---- after the eighth click ----------------------------------------------------------------------------------------

export interface FlatCheck {
  /** yellow outlines on the photo: tiles, white strips, and a cross on each black square */
  outlines: Pt[][];
  orientationOk: boolean;
  /** every window keeps area and meets G3 with these clicks */
  geometryOk: boolean;
}

export function flatCheck(image: ImageLike, clicks: Pt[]): FlatCheck | null {
  const rounds = roundsOf(clicks);
  const plate = plateFit(FLAT_LAYOUT, rounds);
  if (!plate) return null;
  const quad = (r: Rect) =>
    [
      [r.x0, r.y1],
      [r.x1, r.y1],
      [r.x1, r.y0],
      [r.x0, r.y0],
    ].map(([x, y]) => project(plate.H, ...toPlate(FLAT_LAYOUT, x, y)));
  return {
    outlines: [
      ...FLAT_LAYOUT.white.map(quad),
      ...FLAT_LAYOUT.tiles.map(quad),
      ...orientationCells(FLAT_LAYOUT).flatMap((c) => {
        const [a, b, d, e] = quad(c);
        return [quad(c), [a, d, d, a], [b, e, e, b]];
      }),
    ],
    orientationOk: checkOrientation(image, rounds).pass,
    geometryOk: narrowWindows(rounds).length === 0,
  };
}
