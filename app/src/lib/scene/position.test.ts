import { describe, expect, it } from 'vitest';
import p3c from '../../assets/p3c_project_settings.json';
import {
  EDGE_GAP,
  OBJECT_GAP,
  TOWER_GAP,
  placeObjects,
  plateCount,
  plateOrigin,
  plateSettings,
  towerRect,
  towerReserve,
  type ObjectBox,
  type PlateSettings,
  type Rect,
} from './position';

const S = plateSettings(p3c as unknown as Record<string, unknown>);

/** distance between two rectangles, the larger of the two directions */
const apart = (a: Rect, b: Rect) =>
  Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]);

/** mulberry32 */
const random =
  (seed: number) =>
  () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

function check(boxes: ObjectBox[], s: PlateSettings) {
  const places = placeObjects(boxes, s);
  const rects = places.map(
    (p, i): Rect => [p.x, p.y, p.x + boxes[i].w, p.y + boxes[i].d],
  );
  for (let p = 0; p < plateCount(places); p++) {
    const on = places.flatMap((q, i) => (q.plate === p ? [i] : []));
    expect(on.length).toBeGreaterThan(0);
    const tower = towerRect(Math.max(...on.map((i) => boxes[i].h)), s);
    // an object too big for a plate with its tower is alone on it, in the middle
    const big = on.filter((i) => {
      const r = rects[i];
      return (
        r[0] < s.bed[0] + EDGE_GAP - 1e-6 ||
        r[1] < s.bed[1] + EDGE_GAP - 1e-6 ||
        r[2] > s.bed[2] - EDGE_GAP + 1e-6 ||
        r[3] > s.bed[3] - EDGE_GAP + 1e-6 ||
        apart(r, tower) < TOWER_GAP - 1e-6
      );
    });
    if (big.length) {
      expect(on).toHaveLength(1);
      const r = rects[on[0]];
      expect((r[0] + r[2]) / 2).toBeCloseTo((s.bed[0] + s.bed[2]) / 2);
      expect((r[1] + r[3]) / 2).toBeCloseTo((s.bed[1] + s.bed[3]) / 2);
      continue;
    }
    for (const i of on)
      for (const j of on)
        if (i < j)
          expect(apart(rects[i], rects[j])).toBeGreaterThanOrEqual(
            OBJECT_GAP - 1e-6,
          );
  }
  return places;
}

describe('position of several objects', () => {
  it('property: apart, clear of each plate tower, on its plate, and adding never moves another', () => {
    const next = random(1);
    const size = (lo: number, hi: number) => lo + next() * (hi - lo);
    let plates = 0;
    for (let run = 0; run < 500; run++) {
      const boxes = Array.from({ length: 2 + Math.floor(next() * 7) }, () => ({
        w: size(run % 10 ? 30 : 5, run % 10 ? 120 : 270),
        d: size(run % 10 ? 30 : 5, run % 10 ? 120 : 270),
        h: size(10, run % 7 ? 200 : 290),
      }));
      const places = check(boxes, S);
      plates += plateCount(places);
      for (let n = 1; n < boxes.length; n++)
        expect(placeObjects(boxes.slice(0, n), S)).toEqual(places.slice(0, n));
    }
    expect(plates).toBeGreaterThan(500);
  });

  it('starts at the back right, the corner opposite the tower, then goes left', () => {
    const cube = { w: 20, d: 20, h: 20 };
    expect(placeObjects([cube, cube], S)).toEqual([
      { plate: 0, x: 231, y: 231 },
      { plate: 0, x: 201, y: 231 },
    ]);
  });

  it('a taller object that would grow the tower into another goes to the next plate', () => {
    const low = towerRect(10, S);
    const tall = towerRect(250, S);
    expect(tall[2]).toBeGreaterThan(low[2] + 20);
    // the first fills the plate but for the room of the low tower and a strip at the back
    const places = placeObjects(
      [
        { w: 246 - low[2] - TOWER_GAP, d: 180, h: 10 },
        { w: 20, d: 20, h: 250 },
      ],
      S,
    );
    expect(places.map((p) => p.plate)).toEqual([0, 1]);
  });

  it('the reserve never shrinks with height and holds every measured box', () => {
    let before = towerReserve(1);
    for (let h = 2; h <= 300; h++) {
      const r = towerReserve(h);
      expect(r[0]).toBeLessThanOrEqual(before[0]);
      expect(r[1]).toBeLessThanOrEqual(before[1]);
      expect(r[2]).toBeGreaterThanOrEqual(before[2]);
      expect(r[3]).toBeGreaterThanOrEqual(before[3]);
      before = r;
    }
  });

  it('keeps off the excluded area of a bed', () => {
    const s: PlateSettings = {
      bed: [0, 0, 256, 256],
      exclude: [[200, 200, 256, 256]],
      tower: [15, 15],
    };
    const [p] = placeObjects([{ w: 30, d: 30, h: 30 }], s);
    expect(
      apart([p.x, p.y, p.x + 30, p.y + 30], s.exclude[0]),
    ).toBeGreaterThanOrEqual(TOWER_GAP);
  });

  it('plates lie as in Bambu Studio', () => {
    expect([0, 1, 2].map((i) => plateOrigin(i, 3, S))).toEqual([
      [0, 0],
      [307.2, 0],
      [0, -307.2],
    ]);
    expect(plateOrigin(0, 1, S)).toEqual([0, 0]);
  });
});
