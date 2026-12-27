// Where the objects of a project of several go (project/research/multi-object.md, "Position"): one pure function of
// their boxes in list order and the printer's settings. Neither plate nor place is stored. With one object it is not
// used: that object keeps its place in the file.
import towerSizes from '../towerSizes.json';

/** An object's size after its rotation, mm. */
export interface ObjectBox {
  w: number;
  d: number;
  h: number;
}

/** x0, y0, x1, y1 in the coordinates of one plate, mm. */
export type Rect = [number, number, number, number];

/** What of a printer's settings the places depend on. */
export interface PlateSettings {
  bed: Rect;
  exclude: Rect[];
  /** wipe_tower_x, wipe_tower_y */
  tower: [number, number];
}

/** Where an object's box starts: the plate and its corner of smallest x and y there. */
export interface Place {
  plate: number;
  x: number;
  y: number;
}

/** The template's brim_width is 5 mm: that much to the plate's edge and the tower, twice it between objects. */
export const EDGE_GAP = 5;
export const TOWER_GAP = 5;
export const OBJECT_GAP = 10;
const EPS = 1e-6;

const area = (points: unknown): Rect | undefined => {
  const p = (Array.isArray(points) ? points : []).map((s) =>
    String(s).split('x').map(Number),
  );
  if (!p.length) return undefined;
  const xs = p.map((q) => q[0]),
    ys = p.map((q) => q[1]);
  const r: Rect = [
    Math.min(...xs),
    Math.min(...ys),
    Math.max(...xs),
    Math.max(...ys),
  ];
  return r[2] > r[0] && r[3] > r[1] ? r : undefined;
};

/** From project settings (a printer template's). */
export function plateSettings(
  settings: Record<string, unknown>,
): PlateSettings {
  const bed = area(settings.printable_area) ?? [0, 0, 256, 256];
  const exclude = area(settings.bed_exclude_area);
  const first = (v: unknown, d: number) => {
    const n = Number(Array.isArray(v) ? v[0] : v);
    return Number.isFinite(n) ? n : d;
  };
  return {
    bed,
    exclude: exclude ? [exclude] : [],
    tower: [
      first(settings.wipe_tower_x, bed[0]),
      first(settings.wipe_tower_y, bed[1]),
    ],
  };
}

type Table = Record<string, Record<string, number[]>>;

/**
 * The room the prime tower of a plate may take, relative to wipe_tower_x/y: the union of all measured boxes (every
 * number of changes) at the next larger measured height, and at every lower one, so that it never shrinks as the
 * height grows. Past the largest measured height: that one (a lower bound).
 */
export function towerReserve(height: number): Rect {
  const out: Rect = [Infinity, Infinity, -Infinity, -Infinity];
  for (const byHeight of Object.values(towerSizes.box as unknown as Table)) {
    const heights = Object.keys(byHeight)
      .map(Number)
      .sort((a, b) => a - b);
    const top =
      heights.find((h) => h >= height - EPS) ?? heights[heights.length - 1];
    for (const h of heights) {
      if (h > top) break;
      const b = byHeight[String(h)];
      out[0] = Math.min(out[0], b[0]);
      out[1] = Math.min(out[1], b[1]);
      out[2] = Math.max(out[2], b[2]);
      out[3] = Math.max(out[3], b[3]);
    }
  }
  return out;
}

/** The reserve of a plate whose tallest object is `height` high, in plate coordinates. */
export function towerRect(height: number, s: PlateSettings): Rect {
  const [x0, y0, x1, y1] = towerReserve(height);
  return [s.tower[0] + x0, s.tower[1] + y0, s.tower[0] + x1, s.tower[1] + y1];
}

/** Closer than `gap` in both directions. */
const near = (a: Rect, b: Rect, gap: number): boolean =>
  a[0] < b[2] + gap - EPS &&
  b[0] < a[2] + gap - EPS &&
  a[1] < b[3] + gap - EPS &&
  b[1] < a[3] + gap - EPS;

interface Plate {
  height: number;
  objects: Rect[];
  /** holds an object too big for it: takes no other */
  closed: boolean;
}

/** The free place closest to the back edge, then to the right one; undefined: none. */
function freePlace(
  box: ObjectBox,
  plate: Plate,
  s: PlateSettings,
): Rect | undefined {
  if (plate.closed) return undefined;
  const tower = towerRect(Math.max(plate.height, box.h), s);
  // the larger tower of a taller object may not reach what is there
  if (plate.objects.some((o) => near(o, tower, TOWER_GAP))) return undefined;
  const around: [Rect, number][] = [
    ...plate.objects.map((o): [Rect, number] => [o, OBJECT_GAP]),
    [tower, TOWER_GAP],
    ...s.exclude.map((r): [Rect, number] => [r, TOWER_GAP]),
  ];
  const lo = [s.bed[0] + EDGE_GAP, s.bed[1] + EDGE_GAP];
  const hi = [s.bed[2] - EDGE_GAP - box.w, s.bed[3] - EDGE_GAP - box.d];
  const candidates = (axis: 0 | 1, size: number): number[] =>
    [
      hi[axis],
      lo[axis],
      ...around.flatMap(([r, gap]) => [
        r[axis] - gap - size,
        r[axis + 2] + gap,
      ]),
    ]
      .filter((v) => v >= lo[axis] - EPS && v <= hi[axis] + EPS)
      .sort((a, b) => b - a);
  const xs = candidates(0, box.w);
  for (const y of candidates(1, box.d))
    for (const x of xs) {
      const r: Rect = [x, y, x + box.w, y + box.d];
      if (!around.some(([o, gap]) => near(r, o, gap))) return r;
    }
  return undefined;
}

/** The plates after an object was placed; kept to continue from it. */
export interface Step {
  box: ObjectBox;
  place: Place;
  plates: readonly Plate[];
}

function placeNext(
  box: ObjectBox,
  before: readonly Plate[],
  s: PlateSettings,
): Step {
  let at = -1,
    r: Rect | undefined;
  for (let p = 0; p < before.length && !r; p++)
    if ((r = freePlace(box, before[p], s))) at = p;
  let plate = before[at];
  if (!r) {
    at = before.length;
    plate = { height: 0, objects: [], closed: false };
    r = freePlace(box, plate, s);
    if (!r) {
      const x = (s.bed[0] + s.bed[2] - box.w) / 2,
        y = (s.bed[1] + s.bed[3] - box.d) / 2;
      r = [x, y, x + box.w, y + box.d];
      plate.closed = true;
    }
  }
  const plates = [...before];
  plates[at] = {
    height: Math.max(plate.height, box.h),
    objects: [...plate.objects, r],
    closed: plate.closed,
  };
  return { box, place: { plate: at, x: r[0], y: r[1] }, plates };
}

/**
 * A place for every object, in list order: the first plate with room, else a new one. An object depends only on those
 * before it. One too big for an empty plate with its tower gets a plate of its own, in the middle. `steps`: of an
 * earlier call with the same settings; the unchanged first part of the list is not placed again.
 */
export function placeObjects(
  boxes: readonly ObjectBox[],
  s: PlateSettings,
  steps: Step[] = [],
): Place[] {
  let same = 0;
  while (
    same < boxes.length &&
    same < steps.length &&
    steps[same].box.w === boxes[same].w &&
    steps[same].box.d === boxes[same].d &&
    steps[same].box.h === boxes[same].h
  )
    same++;
  steps.length = same;
  for (let i = same; i < boxes.length; i++)
    steps.push(placeNext(boxes[i], steps[i - 1]?.plates ?? [], s));
  return steps.map((step) => step.place);
}

export const plateCount = (places: readonly Place[]): number =>
  places.reduce((n, p) => Math.max(n, p.plate + 1), 0);

/** Where plate `i` of `n` lies in Bambu Studio's world: a grid of stride 1.2 bed sizes, rows downwards. */
export function plateOrigin(
  i: number,
  n: number,
  s: PlateSettings,
): [number, number] {
  const cols = Math.ceil(Math.sqrt(n));
  const width = s.bed[2] - s.bed[0],
    depth = s.bed[3] - s.bed[1];
  return [(i % cols) * width * 1.2, -Math.floor(i / cols) * depth * 1.2 + 0];
}

/** The box of positions (9 numbers per triangle, z up): its corner of smallest x and y, and its size. */
export function boxOf(
  positions: ArrayLike<number>,
): ObjectBox & { x: number; y: number } {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3)
    for (let j = 0; j < 3; j++) {
      const v = positions[i + j];
      if (v < lo[j]) lo[j] = v;
      if (v > hi[j]) hi[j] = v;
    }
  return Number.isFinite(lo[0])
    ? {
        x: lo[0],
        y: lo[1],
        w: hi[0] - lo[0],
        d: hi[1] - lo[1],
        h: hi[2] - lo[2],
      }
    : { x: 0, y: 0, w: 0, d: 0, h: 0 };
}
