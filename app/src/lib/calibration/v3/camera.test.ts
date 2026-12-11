import { describe, expect, it } from 'vitest';
import { fitCamera, project } from './camera';
import { warpPoint } from '../raw/lens';
import type { V3 } from './types';
import { clickTargets } from './layout';
import { layoutBoxes } from './layout';
import { cmykwPlan, exactClicks, sceneCamera } from './synth';

const plan = cmykwPlan();

// deterministic uniform noise in [-1, 1]
function rng(seed: number) {
  let s = seed;
  return () =>
    (((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296) * 2 - 1;
}

describe('fitCamera', () => {
  const cases = (['F', 'T'] as const).flatMap((photo) =>
    plan.pieces.flatMap((p, piece) =>
      p.photos.includes(photo) ? [{ photo, piece, id: p.id }] : [],
    ),
  );
  for (const { photo, piece, id } of cases) {
    it(`recovers the projection from exact clicks (${photo}, piece ${id})`, () => {
      const { cam } = sceneCamera(plan, photo, { piece });
      const fit = fitCamera(exactClicks(plan, photo, cam, piece));
      expect(fit.rmsPx).toBeLessThan(0.05);
      // every box corner projects within 0.05 px of the true camera
      for (const b of layoutBoxes(plan, photo, undefined, piece))
        for (const c of b.corners3d) {
          const a = project(cam, c),
            f = project(fit, c);
          expect(Math.hypot(a.x - f.x, a.y - f.y)).toBeLessThan(0.05);
        }
    });

    it(`keeps box centres steady under 1 px click noise (${photo}, piece ${id})`, () => {
      const { cam, width, height } = sceneCamera(plan, photo, { piece });
      const exact = exactClicks(plan, photo, cam, piece);
      const boxes = layoutBoxes(plan, photo, undefined, piece);
      const noise = rng(photo === 'F' ? 7 : 11);
      let worst = 0,
        sum2 = 0,
        n = 0;
      for (let trial = 0; trial < 30; trial++) {
        const fit = fitCamera(
          exact.map((c) => ({
            world: c.world,
            px: { x: c.px.x + noise(), y: c.px.y + noise() },
          })),
          { principal: { x: width / 2, y: height / 2 } },
        );
        for (const b of boxes) {
          const m = b.corners3d.reduce<V3>(
            (s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4],
            [0, 0, 0],
          );
          const q = project(fit, m);
          const t = project(cam, m);
          // image displacement in plate mm: divide by the px per mm of the true camera along x
          const e1 = project(cam, [m[0] + 1, m[1], m[2]]);
          const err =
            Math.hypot(q.x - t.x, q.y - t.y) /
            Math.hypot(e1.x - t.x, e1.y - t.y);
          worst = Math.max(worst, err);
          sum2 += err * err;
          n++;
        }
      }
      // every click moved by up to 1 px per axis; a piece is at most 130 mm, so one px is about 0.05 mm here
      expect(Math.sqrt(sum2 / n)).toBeLessThan(0.5);
      expect(worst).toBeLessThan(photo === 'F' ? 1.5 : 0.5);
    });
  }

  it('the pinhole constraint reproduces exact clicks too', () => {
    const { cam, width, height } = sceneCamera(plan, 'F');
    const fit = fitCamera(exactClicks(plan, 'F', cam), {
      principal: { x: width / 2, y: height / 2 },
    });
    expect(fit.rmsPx).toBeLessThan(0.05);
  });

  it('needs six points', () => {
    expect(() =>
      fitCamera(exactClicks(plan, 'F', sceneCamera(plan, 'F').cam).slice(0, 5)),
    ).toThrow();
  });

  it('asks for 6 clicks in F and in T, for every piece', () => {
    for (const { photo, piece } of cases)
      expect(clickTargets(plan, photo, piece)).toHaveLength(6);
  });
});

describe('fitCamera with a DNG lens warp', () => {
  const lens = {
    kind: 'rectilinear' as const,
    planes: [
      {
        kr: [1.01, -0.06, 0.01, 0] as [number, number, number, number],
        kt: [0.002, -0.001] as [number, number],
      },
    ],
    cx: 1210,
    cy: 890,
    m: 1500,
  };

  it('project is the pinhole point put through the warp; without a lens it is unchanged', () => {
    const { cam } = sceneCamera(plan, 'F', { piece: 0 });
    const p: V3 = [10, 20, 3];
    const a = project(cam, p);
    const b = project({ ...cam, lens }, p);
    const w = warpPoint(lens, a.x, a.y);
    expect([b.x, b.y]).toEqual([w.x, w.y]);
    expect(b.x).not.toBeCloseTo(a.x, 1);
    expect(project({ ...cam, lens: undefined }, p)).toEqual(a);
  });

  it('recovers the pinhole from clicks on warped pixels', () => {
    const { cam } = sceneCamera(plan, 'F', { piece: 0 });
    const warped = { ...cam, lens };
    const clicks = exactClicks(plan, 'F', warped, 0);
    const naive = fitCamera(clicks);
    const fit = fitCamera(clicks, { lens });
    expect(fit.rmsPx).toBeLessThan(0.05);
    expect(fit.rmsPx).toBeLessThan(naive.rmsPx);
    for (const b of layoutBoxes(plan, 'F', undefined, 0))
      for (const c of b.corners3d) {
        const a = project(warped, c),
          f = project(fit, c);
        expect(Math.hypot(a.x - f.x, a.y - f.y)).toBeLessThan(0.05);
      }
  });
});
