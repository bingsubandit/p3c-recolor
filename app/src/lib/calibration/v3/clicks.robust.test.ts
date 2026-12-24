// robustCheckTargets (set N Amendment 6(c)): replacement check corners from the plate model alone.
import { describe, expect, it } from 'vitest';
import { project } from './camera';
import { fitTargets, nominalCameras, robustCheckTargets } from './clicks';
import {
  chordMm,
  EDGE_VISIBLE_MM,
  checkRegistration,
  plateSolids,
} from './registration';
import { solidVertices } from './edgeRegister';
import { cmykwPlan, sceneCamera } from './synth';
import { fitCamera } from './camera';

const plan = cmykwPlan();

describe.each([
  ['F', 0],
  ['F', 1],
  ['T', 0],
  ['T', 1],
  ['F', 2],
  ['T', 2],
] as const)('robustCheckTargets %s view, piece %i', (view, piece) => {
  const t = robustCheckTargets(plan, view, piece);
  const solids = plateSolids(plan, piece);

  it('is deterministic and returns one corner each side of the fit corners along x', () => {
    expect(robustCheckTargets(plan, view, piece)).toEqual(t);
    expect(t.length).toBe(2);
    const fit = fitTargets(plan, view, piece);
    const cx = fit.reduce((s, p) => s + p[0], 0) / fit.length;
    expect(t[0][0]).toBeLessThan(cx);
    expect(t[1][0]).toBeGreaterThan(cx);
  });

  it('every check is visible from every nominal camera of the view (an independent ray test)', () => {
    const cams = nominalCameras(plan, view, piece);
    expect(cams.length).toBe(view === 'F' ? 30 : 48);
    for (const x of t)
      for (const c of cams)
        expect(chordMm(solids, c, x)).toBeLessThanOrEqual(EDGE_VISIBLE_MM);
  });

  it('is a vertex of the piece, and no robustly visible vertex on its side is farther from the centroid', () => {
    const fit = fitTargets(plan, view, piece);
    const cen = [0, 1, 2].map(
      (k) => fit.reduce((s, p) => s + p[k], 0) / fit.length,
    );
    const d = (p: number[]) =>
      Math.hypot(p[0] - cen[0], p[1] - cen[1], p[2] - cen[2]);
    const cams = nominalCameras(plan, view, piece);
    const all = solids.flatMap((p) => solidVertices(p).map((v) => v.x));
    for (const [k, x] of t.entries()) {
      expect(
        all.some((v) => v.every((q, i) => Math.abs(q - x[i]) < 1e-9)),
      ).toBe(true);
      for (const v of all)
        if (
          (k === 0 ? v[0] < cen[0] : v[0] > cen[0]) &&
          cams.every((c) => chordMm(solids, c, v) <= EDGE_VISIBLE_MM)
        )
          expect(d(v)).toBeLessThanOrEqual(d(x) + 1e-9);
    }
  });
});

describe('G2 with checks', () => {
  const principal = { x: 1200, y: 900 };
  const { cam } = sceneCamera(plan, 'F', { piece: 1 });
  cam.principal = principal;
  const fitPts = fitTargets(plan, 'F', 1).map((world) => ({
    world,
    px: project(cam, world),
    sigma: 0.3,
  }));
  const camera = fitCamera(fitPts, { principal });
  const mk = (worlds: number[][]) =>
    worlds.map((w) => ({
      world: w as [number, number, number],
      px: project(cam, w as [number, number, number]),
      sigma: 0.3,
    }));
  const pc = plan.pieces[1];

  it('a hidden check fails G2 (the base back corners are behind the row from a low camera)', () => {
    const hidden = mk([
      [pc.base.x0, pc.base.y1, 1],
      [pc.base.x1, pc.base.y1, 1],
    ]);
    const r = checkRegistration(plan, {
      view: 'F',
      piece: 1,
      clicks: fitPts,
      checks: hidden,
      camera,
    });
    expect(r.g2.checks.every((c) => !c.visible)).toBe(true);
    expect(r.g2.pass).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/hidden/);
  });

  it('the robust checks are valid and pass on an exact camera', () => {
    const r = checkRegistration(plan, {
      view: 'F',
      piece: 1,
      clicks: fitPts,
      checks: mk(robustCheckTargets(plan, 'F', 1)),
      camera,
    });
    expect(r.g2.checks.length).toBe(2);
    expect(r.g2.checks.every((c) => c.visible)).toBe(true);
    expect(r.g2.pass).toBe(true);
  });
});
