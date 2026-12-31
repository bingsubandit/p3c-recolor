import { describe, expect, it } from 'vitest';
import geomJson from './topsGeometry.json';
import type { Corners } from '../cardMeasure';
import { containmentZ } from '../guards';
import {
  pinWindow,
  unitWindows,
  type TopsGeometry,
  type V3,
  type WinRect,
} from './topsGeometry';
import {
  amendWindow,
  checkResection,
  fitFace,
  readCapture,
  VIEW_FACES,
  windowG3,
  type ViewId,
} from './topsReadout';
import {
  cameraSemiAxis,
  faceFromCamera,
  resect,
  resectionPoints,
  resectionU,
  RESECTION_N,
  RESECTION_POINTS,
} from './topsResection';
import { facePoint, projectCam, render, rng } from './topsSynth';
import {
  topsElements,
  topsViewCamera,
} from '../../../../tests/helpers/topsCamera';

const geom = geomJson as unknown as TopsGeometry;
const W = 1000,
  H = 750;
const VIEWS: ViewId[] = ['overhead', 'frontal', 'perp45'];
const SLOTS = [1, 2].flatMap((piece) =>
  VIEWS.map((view) => ({ piece, view, slot: `P${piece}_${view}` })),
);
const gauss = (rnd: () => number) =>
  Math.sqrt(-2 * Math.log(Math.max(1e-12, rnd()))) *
  Math.cos(2 * Math.PI * rnd());

function shot(piece: number, view: ViewId, sigma = 0, seed = 1) {
  const cam = topsViewCamera(geom, piece, view, W, H);
  const rnd = rng(seed);
  const points = resectionPoints(geom, `P${piece}_${view}`).map((p) => {
    const q = projectCam(cam, p.world);
    return {
      world: p.world,
      px: { x: q.x + sigma * gauss(rnd), y: q.y + sigma * gauss(rnd) },
    };
  });
  return { cam, points };
}
const image = { width: W, height: H };

describe('resection point table', () => {
  it('is 8 corners per slot at the coordinates of AMENDMENT4', () => {
    const at = (slot: string) =>
      resectionPoints(geom, slot).map((p) =>
        p.world.map((v) => +v.toFixed(1)).join(','),
      );
    expect(Object.keys(RESECTION_POINTS).sort()).toEqual(
      SLOTS.map((s) => s.slot).sort(),
    );
    expect(at('P1_overhead')).toEqual([
      '81.5,85.9,2.5',
      '81.5,80.9,7.5',
      '81.5,64,5',
      '107.5,70.9,7.5',
      '148.5,70.9,7.5',
      '174.5,80.9,7.5',
      '174.5,85.9,2.5',
      '174.5,64,5',
    ]);
    expect(at('P1_frontal')).toEqual([
      '81.5,64,1',
      '81.5,70.9,7.5',
      '99.5,64,5',
      '100.5,64,5',
      '155.5,64,5',
      '156.5,64,5',
      '174.5,64,1',
      '174.5,70.9,7.5',
    ]);
    expect(at('P1_perp45')).toEqual([
      '81.5,70.9,7.5',
      '81.5,85.9,2.5',
      '99.5,80.9,7.5',
      '100.5,80.9,7.5',
      '155.5,80.9,7.5',
      '156.5,80.9,7.5',
      '174.5,85.9,2.5',
      '174.5,70.9,7.5',
    ]);
    expect(at('P2_overhead')).toEqual([
      '93,113.9,5',
      '93,120.7,7.5',
      '93,130.7,7.5',
      '93,135.7,2.5',
      '137,120.7,7.5',
      '142,120.7,7.5',
      '167,113.9,5',
      '167,130.7,7.5',
    ]);
    expect(at('P2_frontal')).toEqual([
      '93,113.9,1',
      '93,113.9,5',
      '93,120.7,7.5',
      '118,113.9,1',
      '137,113.9,5',
      '160,113.9,1',
      '167,113.9,1',
      '167,120.7,7.5',
    ]);
    expect(at('P2_perp45')).toEqual([
      '93,120.7,7.5',
      '93,130.7,7.5',
      '93,135.7,2.5',
      '118,135.7,2.5',
      '142,130.7,7.5',
      '160,135.7,2.5',
      '167,120.7,7.5',
      '167,135.7,2.5',
    ]);
  });
  it('names corners of units and W pins only', () => {
    const kPins = new Set(
      geom.pins.filter((p) => p.material === 'K').map((p) => p.id),
    );
    for (const refs of Object.values(RESECTION_POINTS))
      for (const [el] of refs) expect(kPins.has(el)).toBe(false);
  });
});

describe('resect', () => {
  it('gives the true face corners from exact clicks, in every slot', () => {
    for (const { piece, view } of SLOTS) {
      const { cam, points } = shot(piece, view);
      const r = resect(piece, points, image);
      expect(r.s).toBeLessThan(1e-3);
      for (const e of topsElements(geom, piece))
        for (const face of VIEW_FACES[view]) {
          const got = faceFromCamera(r, e.faces[face])!.mean;
          e.faces[face].corners.forEach((c, i) => {
            const t = projectCam(cam, c);
            expect(Math.hypot(got[i].x - t.x, got[i].y - t.y)).toBeLessThan(
              0.01,
            );
          });
        }
    }
  });
  it('propagates the click noise into a corner as a Monte Carlo of the clicks does', () => {
    const face = geom.units.find((u) => u.id === 'P1U1')!.faces.top;
    const sigma = 0.5,
      n = 300;
    const { cam, points } = shot(1, 'overhead');
    const k = cameraSemiAxis(resect(1, points, image), face, 0, 0);
    const t = projectCam(cam, facePoint(face, 0, 0));
    let xx = 0,
      yy = 0,
      xy = 0;
    for (let i = 0; i < n; i++) {
      const r = resect(1, shot(1, 'overhead', sigma, 100 + i).points, image);
      const p = faceFromCamera(r, face)!.mean[0];
      xx += (p.x - t.x) ** 2 / n;
      yy += (p.y - t.y) ** 2 / n;
      xy += ((p.x - t.x) * (p.y - t.y)) / n;
    }
    const largest = Math.sqrt((xx + yy) / 2 + Math.hypot((xx - yy) / 2, xy));
    // 300 draws: the standard error of a standard deviation is about 4 %
    expect(largest / (sigma * k)).toBeGreaterThan(0.85);
    expect(largest / (sigma * k)).toBeLessThan(1.15);
  }, 60_000);
  it('refuses fewer than 8 points and points in one plane', () => {
    const { points } = shot(1, 'frontal');
    expect(() => resect(1, points.slice(0, RESECTION_N - 1), image)).toThrow(
      /8 clicked corners/,
    );
    const flat = points.map((p, i) => ({
      world: [p.world[0], 64 + 0 * i, p.world[2]] as V3,
      px: p.px,
    }));
    expect(() => resect(1, flat, image)).toThrow(/one plane/);
  });
});

describe('geometry check', () => {
  it('passes honest clicks and rejects a corner 3 mm out', () => {
    for (const { piece, view } of SLOTS) {
      const { cam, points } = shot(piece, view, 0.7, 5);
      expect(
        checkResection(geom, view, resect(piece, points, image)).pass,
      ).toBe(true);
      const w = points[2].world;
      const bad = points.map((p, i) =>
        i === 2
          ? { world: p.world, px: projectCam(cam, [w[0] + 3, w[1], w[2]]) }
          : p,
      );
      expect(checkResection(geom, view, resect(piece, bad, image)).pass).toBe(
        false,
      );
    }
  });
  it('rejects an overhead photo taken upside down', () => {
    for (const piece of [1, 2]) {
      const { cam, points } = shot(piece, 'overhead');
      const els = topsElements(geom, piece);
      const x0 = els[0].faces.wall.corners[0][0],
        x1 = els[els.length - 1].faces.wall.corners[1][0];
      const front = els[0].faces.wall.corners[0][1];
      // the corner seen where the target should be: mirrored along x and along the side profile
      const profile = [
        [0, 5],
        [6.8687, 7.5],
        [16.8687, 7.5],
        [21.8687, 2.5],
      ];
      const turned = points.map((p) => {
        const i = profile.findIndex(
          (l) => Math.abs(l[0] - (p.world[1] - front)) < 0.01,
        );
        const [dy, z] = profile[3 - i];
        const q = projectCam(cam, [x0 + x1 - p.world[0], front + dy, z]);
        return { world: p.world, px: { x: W - q.x, y: H - q.y } };
      });
      expect(
        checkResection(geom, 'overhead', resect(piece, turned, image)).pass,
      ).toBe(false);
    }
  });
});

describe('readCapture with a resection', () => {
  const own = {
    ...geom,
    units: geom.units.filter((u) => u.piece === 1),
    pins: geom.pins.filter((p) => p.piece === 1),
  };
  const cap = () => {
    const { cam, points } = shot(1, 'overhead', 0.7, 9);
    const img = render(
      own,
      cam,
      W,
      H,
      VIEW_FACES.overhead,
      {
        colour: (el) =>
          el.includes('K')
            ? [0.02, 0.02, 0.02]
            : el.includes('W') && !el.includes('U')
              ? [0.8, 0.8, 0.8]
              : [0.3, 0.2, 0.1],
      },
      1,
      rng(3),
    );
    return {
      id: 'c',
      view: 'overhead' as const,
      image: img,
      clicks: {},
      resection: [resect(1, points, image)],
    };
  };
  it('reads every window of the piece from 8 clicks, and none of the other piece', () => {
    const r = readCapture(geom, cap());
    for (const u of geom.units)
      for (const face of VIEW_FACES.overhead)
        for (const w of unitWindows(u, face)) {
          const got = r.windows.find((x) => x.id === w.id)!;
          if (u.piece === 1) expect(got.reasons).toEqual([]);
          else expect(got.reasons[0]).toBe('face not clicked');
        }
  });
  it('refuses a capture with both clicks and a resection', () => {
    const c = cap();
    const quad = faceFromCamera(c.resection[0], own.units[0].faces.top)!.mean;
    expect(() =>
      readCapture(geom, {
        ...c,
        clicks: { 'P1U1/top': { first: quad, repeat: quad } },
      }),
    ).toThrow(/never both/);
  });
});

describe('the amended window meets G3 as G3 computes it (AMENDMENT4)', () => {
  const pin = geom.pins.find((p) => p.id === 'P1K2')!;
  const face = pin.faces.slope45;
  const design = pinWindow(pin, 'slope45');
  const z = containmentZ(
    VIEW_FACES.perp45.reduce(
      (s, f) =>
        s +
        geom.pins.length +
        geom.units.reduce((t, u) => t + unitWindows(u, f).length, 0),
      0,
    ),
  );
  // the two photos of the first validation's rehearsal (synthetic) whose K pin failed G3 by under 0.0001 px; `edge` is
  // the across-width inset (mm) the iteration ended on then
  const failed: [number, [number, number][]][] = [
    [
      0.6354360644931131,
      [
        [897.526, 326.156],
        [926.743, 454.097],
        [759.868, 388.971],
        [749.803, 389.134],
        [232.335, 387.271],
        [224.269, 389.088],
        [55.491, 456.022],
        [84.788, 327.831],
      ],
    ],
    [
      0.7165365155116314,
      [
        [894.02, 329.28],
        [922.383, 456.877],
        [756.799, 388.395],
        [748.998, 391.771],
        [245.193, 392.161],
        [235.066, 391.915],
        [71.463, 456.097],
        [98.891, 331.433],
      ],
    ],
  ];
  it('closes both failed cases of the first validation by shrinking, without a tolerance', () => {
    for (const [edge, raw] of failed) {
      const r = resect(
        1,
        resectionPoints(geom, 'P1_perp45').map((p, i) => ({
          world: p.world,
          px: { x: raw[i][0], y: raw[i][1] },
        })),
        image,
      );
      const fit = faceFromCamera(r, face)!;
      const uOf = (w: WinRect) => resectionU(r, face, w);
      const before = { ...design, u0: edge, u1: face.uLen - edge };
      expect(windowG3(fit, before, uOf, z).pass).toBe(false);
      const a = amendWindow(fit, design, uOf, z, true)!;
      expect(windowG3(fit, a, uOf, z).pass).toBe(true);
      expect(a.u0).toBeGreaterThan(edge);
      expect(a.u0 - edge).toBeLessThan(1e-3);
    }
  });
  // a face seen obliquely: its far edge is 0.6 of the near one, so the scale changes along it
  const oblique: Corners = [
    { x: 100, y: 100 },
    { x: 130, y: 101 },
    { x: 124, y: 148 },
    { x: 106, y: 147 },
  ];
  const fit = fitFace(face.uLen, face.vLen, {
    first: oblique,
    repeat: oblique,
  })!;
  it('meets G3 on a face with constant u', () => {
    for (let u = 0.2; u < 2.5; u += 0.1) {
      const a = amendWindow(fit, design, () => u, z, true);
      if (a) expect(windowG3(fit, a, () => u, z).pass).toBe(true);
    }
    expect(amendWindow(fit, design, () => 1, z, true)).not.toBeNull();
  });
  it('is narrow when the face cannot hold the need', () => {
    expect(amendWindow(fit, design, () => 100, z, true)).toBeNull();
  });
});
