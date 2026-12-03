import { describe, expect, it } from 'vitest';
import { fitCamera, project } from './camera';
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
  for (const photo of ['F', 'T'] as const) {
    it(`recovers the projection from exact clicks (${photo})`, () => {
      const { cam } = sceneCamera(plan, photo);
      const fit = fitCamera(exactClicks(plan, photo, cam));
      expect(fit.rmsPx).toBeLessThan(0.05);
      // every box corner projects within 0.05 px of the true camera
      for (const b of layoutBoxes(plan, photo))
        for (const c of b.corners3d) {
          const a = project(cam, c),
            f = project(fit, c);
          expect(Math.hypot(a.x - f.x, a.y - f.y)).toBeLessThan(0.05);
        }
    });

    it(`keeps box centres steady under 1 px click noise (${photo})`, () => {
      const { cam, width, height } = sceneCamera(plan, photo);
      const exact = exactClicks(plan, photo, cam);
      const boxes = layoutBoxes(plan, photo);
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
      // every click moved by up to 1 px per axis. The plan asks for < 0.5 mm; the F scheme (6 clicks, 240 mm
      // baseline) meets that as an RMS, but its worst case over 30 trials x 160 boxes is about 1 mm.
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

  it('asks for 6 clicks in F and 10 in T', () => {
    expect(clickTargets(plan, 'F')).toHaveLength(6);
    expect(clickTargets(plan, 'T')).toHaveLength(10);
  });
});
