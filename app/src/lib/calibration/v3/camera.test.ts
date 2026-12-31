import { describe, expect, it } from 'vitest';
import { fitCamera, project } from './camera';
import { cameraUncertainty } from './registration';
import { maxSemiAxis, propagate2 } from '../guards';
import { warpPoint } from '../raw/lens';
import type { ClickPoint, V3 } from './types';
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

/** Exact clicks on the fit corners of a synthetic photo, each with click sigma `sigma` px. */
function weightedScene(view: 'F' | 'T', sigma: number) {
  const { cam, width, height } = sceneCamera(plan, view, { piece: 0 });
  const mk = (world: V3): ClickPoint => ({
    world,
    px: project(cam, world),
    sigma,
  });
  const unit = plan.units[plan.pieces[0].units[3]];
  return {
    principal: { x: width / 2, y: height / 2 },
    clicks: clickTargets(plan, view, 0).map(mk),
    checks: [mk([unit.x0, unit.y0, 10]), mk([unit.x0 + 10, unit.y0 + 8, 10])],
  };
}

describe('the camera covariance and the weighted fit', () => {
  it('the propagated corner uncertainty matches a Monte Carlo of the fit (within 25 %)', () => {
    const s = weightedScene('F', 1.5);
    const cam = fitCamera(s.clicks, { principal: s.principal });
    const unc = cameraUncertainty(cam, s.clicks);
    const unit = plan.units[plan.pieces[0].units[3]];
    const world: V3 = [unit.x0 + 5, unit.y0, 10];
    const an = maxSemiAxis(propagate2(unc.jacobian(world), unc.sigma));
    const u = rng(11);
    const g = () =>
      Math.sqrt(-2 * Math.log((u() + 1) / 2)) * Math.cos(Math.PI * u());
    const base = project(cam, world);
    const d: number[][] = [];
    for (let i = 0; i < 300; i++) {
      const pts = s.clicks.map((c) => {
        const q = project(cam, c.world);
        return { ...c, px: { x: q.x + g() * 1.5, y: q.y + g() * 1.5 } };
      });
      const q = project(fitCamera(pts, { principal: s.principal }), world);
      d.push([q.x - base.x, q.y - base.y]);
    }
    const sxx = d.reduce((a, v) => a + v[0] ** 2, 0) / d.length,
      syy = d.reduce((a, v) => a + v[1] ** 2, 0) / d.length,
      sxy = d.reduce((a, v) => a + v[0] * v[1], 0) / d.length;
    const mc = maxSemiAxis([
      [sxx, sxy],
      [sxy, syy],
    ]);
    expect(an / mc).toBeGreaterThan(0.75);
    expect(an / mc).toBeLessThan(1.25);
  });

  it('the fit is weighted: a click with a large sigma and a large error does not drag the camera', () => {
    const s = weightedScene('T', 0.3);
    const bad = s.clicks.map((c, i) =>
      i === 4 ? { ...c, px: { x: c.px.x + 25, y: c.px.y - 15 }, sigma: 40 } : c,
    );
    const weighted = fitCamera(bad, { principal: s.principal });
    const flat = fitCamera(
      bad.map((c) => ({ ...c, sigma: 1 })),
      { principal: s.principal },
    );
    const err = (cam: ReturnType<typeof fitCamera>) =>
      Math.max(
        ...s.checks.map((c) => {
          const q = project(cam, c.world);
          return Math.hypot(q.x - c.px.x, q.y - c.px.y);
        }),
      );
    expect(err(weighted)).toBeLessThan(0.5);
    expect(err(flat)).toBeGreaterThan(3 * err(weighted));
  });
});
