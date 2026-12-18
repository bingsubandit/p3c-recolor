// Registration guards G1 to G3 (set N Amendment 5) on synthetic geometry: no photo and no colour are used.
import { describe, expect, it } from 'vitest';
import { clickSigma } from './clicks';
import {
  cameraUncertainty,
  checkRegistration,
  hidden,
  plateSolids,
  registerPhoto,
} from './registration';
import { fitCamera, project } from './camera';
import { checkTargets, fitTargets } from './clicks';
import { cmykwPlan, sceneCamera } from './synth';
import { measureV3Guarded, RegistrationRefused } from './measure';
import { maxSemiAxis, propagate2, SNAPPED_CLICK_SIGMA_PX } from '../guards';
import type { ClickPoint, V3 } from './types';

const plan = cmykwPlan();

/** A small deterministic generator of normal noise. */
function noise(seed: number) {
  let a = seed >>> 0 || 1;
  const u = () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return (a + 0.5) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}

/** Exact clicks and checks of a synthetic photo, each moved by `jitter` px of noise and given click sigma `sigma`. */
function scene(
  view: 'F' | 'T',
  piece: number,
  o: { sigma: number; jitter?: number; seed?: number; checks?: V3[] } = {
    sigma: SNAPPED_CLICK_SIGMA_PX,
  },
) {
  const { cam, width, height } = sceneCamera(plan, view, { piece });
  const g = noise(o.seed ?? 3);
  const mk = (world: V3): ClickPoint => {
    const p = project(cam, world);
    const j = o.jitter ?? 0;
    return {
      world,
      px: { x: p.x + g() * j, y: p.y + g() * j },
      sigma: o.sigma,
    };
  };
  return {
    width,
    height,
    principal: { x: width / 2, y: height / 2 },
    clicks: fitTargets(plan, view, piece).map(mk),
    checks: (o.checks ?? checkTargets(plan, view, piece)).map(mk),
  };
}

describe('G1 to G3 on exact synthetic clicks', () => {
  for (const [view, piece] of [
    ['F', 0],
    ['F', 1],
    ['T', 0],
    ['T', 1],
    ['T', 2],
  ] as const)
    it(`a clean photo of ${plan.pieces[piece].id} ${view} is accepted`, () => {
      // the wedge piece's registered second check (the base's far end, x1) stands at the foot of the thickest tile of
      // the last group, where the tile hides it from every camera that looks down at it (see the next test): the
      // synthetic photo of C uses the bare first tile of the last group instead
      const pc = plan.pieces[piece];
      const checks =
        pc.kind === 'wedge'
          ? ([
              [pc.base.x0, (pc.base.y0 + pc.base.y1) / 2, plan.geometry.sbase],
              [
                plan.wedge[3].x0 + 3,
                (pc.base.y0 + pc.base.y1) / 2,
                plan.geometry.sbase,
              ],
            ] as V3[])
          : undefined;
      const s = scene(view, piece, { sigma: 0.3, jitter: 0.15, checks });
      const r = registerPhoto(plan, { view, piece, ...s });
      expect(r.reasons).toEqual([]);
      expect(r.g1.pass).toBe(true);
      expect(r.g2.pass).toBe(true);
      expect(r.g2.checks.every((c) => c.visible)).toBe(true);
      expect(r.g3.pass).toBe(true);
      expect(r.accepted).toBe(true);
      // one test per window of the photo, z from the Bonferroni split over 4 corners of N windows
      expect(r.g3.windows).toHaveLength(r.g3.nWindows);
      expect(r.g3.z).toBeGreaterThan(3);
    });

  it('G1: one click 12 px off, with a 0.3 px sigma, fails the chi-square', () => {
    const s = scene('F', 0, { sigma: 0.3, jitter: 0.15 });
    s.clicks[3] = {
      ...s.clicks[3],
      px: { x: s.clicks[3].px.x + 12, y: s.clicks[3].px.y },
    };
    const r = registerPhoto(plan, { view: 'F', piece: 0, ...s });
    expect(r.g1.pass).toBe(false);
    expect(r.g1.chi2).toBeGreaterThan(r.g1.limit);
    expect(r.accepted).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/disagree with the plate geometry/);
  });

  it('G1 has 2n - 7 degrees of freedom and accepts honest noise (sigma = the real noise)', () => {
    let pass = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = scene('F', 0, { sigma: 1.5, jitter: 1.5, seed });
      const r = registerPhoto(plan, { view: 'F', piece: 0, ...s });
      expect(r.g1.dof).toBe(5);
      if (r.g1.pass) pass++;
    }
    // chi2_0.99: about 99 % pass
    expect(pass).toBeGreaterThanOrEqual(28);
  });

  it('G2: a held-out check that lands 15 px off fails, however precise the fit', () => {
    const s = scene('T', 0, { sigma: 0.3, jitter: 0.1 });
    s.checks[1] = {
      ...s.checks[1],
      px: { x: s.checks[1].px.x + 15, y: s.checks[1].px.y },
    };
    const r = registerPhoto(plan, { view: 'T', piece: 0, ...s });
    expect(r.g1.pass).toBe(true);
    expect(r.g2.checks[1].pass).toBe(false);
    expect(r.g2.pass).toBe(false);
    expect(r.accepted).toBe(false);
  });

  it('G2: a check hidden from the camera is invalid and must be replaced, not passed', () => {
    // the base's back corners, seen from the front (F): the unit and its pins stand in front of them
    const g = plan.geometry;
    const pc = plan.pieces[0];
    const back: V3[] = [
      [pc.base.x0 + 20, pc.base.y1, 1],
      [pc.base.x1 - 20, pc.base.y1, 1],
    ];
    const s = scene('F', 0, { sigma: 0.3, jitter: 0.1, checks: back });
    const r = registerPhoto(plan, { view: 'F', piece: 0, ...s });
    expect(r.g2.checks.every((c) => !c.visible)).toBe(true);
    expect(r.g2.pass).toBe(false);
    expect(r.accepted).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/hidden from the camera/);
    expect(g.zTop).toBeGreaterThan(1);
  });

  it('the ray test: a corner on the front is visible, a point behind the units from the front is hidden', () => {
    const { cam } = sceneCamera(plan, 'F', { piece: 0 });
    const c = project(cam, [0, 0, 0]);
    expect(Number.isFinite(c.x)).toBe(true);
    const solids = plateSolids(plan, 0);
    const pc = plan.pieces[0];
    const from: V3 = [(pc.base.x0 + pc.base.x1) / 2, pc.base.y0 - 200, 40];
    expect(hidden(solids, from, [pc.base.x0 + 20, pc.base.y0, 1])).toBe(false);
    expect(hidden(solids, from, [pc.base.x0 + 20, pc.base.y1, 1])).toBe(true);
    // the top of a unit seen from above: visible
    const u = plan.units[pc.units[0]];
    const top: V3 = [u.x0 + 4, u.y0 + 6, plan.geometry.zTop];
    expect(hidden(solids, [top[0], top[1], 100], top)).toBe(false);
  });

  it("G2: the wedge strip's registered far check corner is hidden by the last, thickest tile (found by the ray test)", () => {
    const s = scene('T', 2, { sigma: 0.3, jitter: 0.1 });
    const r = registerPhoto(plan, { view: 'T', piece: 2, ...s });
    expect(r.g2.checks.map((c) => c.visible)).toEqual([true, false]);
    expect(r.accepted).toBe(false);
  });

  it('G3: exact clicks that are too uncertain (8 px sigma) put the boxes off their patches', () => {
    const s = scene('T', 0, { sigma: 8, jitter: 0 });
    const r = registerPhoto(plan, { view: 'T', piece: 0, ...s });
    expect(r.g1.pass).toBe(true);
    expect(r.g3.pass).toBe(false);
    expect(r.g3.windows.filter((w) => !w.pass).length).toBeGreaterThan(0);
    expect(r.accepted).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/not safely inside their patch/);
  });

  it('G3 is per cell: a failed window fails that cell only, the photo stays registered (set N Amendment 8)', () => {
    const s = scene('T', 0, { sigma: 8, jitter: 0 });
    const r = registerPhoto(plan, { view: 'T', piece: 0, ...s });
    const failed = r.g3.windows.filter((w) => !w.pass).length;
    expect(failed).toBeGreaterThan(0);
    expect(r.g3.windows.filter((w) => w.pass).length).toBeGreaterThan(0);
    expect(r.g1.pass && r.g2.pass).toBe(true);
    expect(r.registered).toBe(true);
    expect(r.accepted).toBe(false);
  });

  it('G3: the same exact clicks with a 0.3 px sigma put every window inside, with margin', () => {
    const s = scene('T', 0, { sigma: 0.3, jitter: 0 });
    const r = registerPhoto(plan, { view: 'T', piece: 0, ...s });
    expect(r.g3.pass).toBe(true);
    for (const w of r.g3.windows)
      expect(w.inset).toBeGreaterThanOrEqual(w.need);
  });

  it('G3: Sigma is scaled by chi2 / dof when the fit is worse than its sigmas claim', () => {
    const s = scene('F', 0, { sigma: 0.3, jitter: 1.5, seed: 5 });
    const r = registerPhoto(plan, { view: 'F', piece: 0, ...s });
    expect(r.g1.chi2 / r.g1.dof).toBeGreaterThan(1);
    expect(r.g3.scale).toBeCloseTo(r.g1.chi2 / r.g1.dof, 6);
  });
});

describe('the camera covariance and the weighted fit', () => {
  it('the propagated corner uncertainty matches a Monte Carlo of the fit (within 25 %)', () => {
    const s = scene('F', 0, { sigma: 1.5, jitter: 0 });
    const cam = fitCamera(s.clicks, { principal: s.principal });
    const unc = cameraUncertainty(cam, s.clicks);
    const X = plan.units[plan.pieces[0].units[3]];
    const world: V3 = [X.x0 + 5, X.y0, 10];
    const an = maxSemiAxis(propagate2(unc.jacobian(world), unc.sigma));
    const g = noise(11);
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
    const s = scene('T', 0, { sigma: 0.3, jitter: 0 });
    const bad = s.clicks.map((c, i) =>
      i === 4 ? { ...c, px: { x: c.px.x + 25, y: c.px.y - 15 }, sigma: 40 } : c,
    );
    const weighted = fitCamera(bad, { principal: s.principal });
    const flat = fitCamera(
      bad.map((c) => ({ ...c, sigma: 1 })),
      { principal: s.principal },
    );
    const truth = scene('T', 0, { sigma: 0.3, jitter: 0 }).checks;
    const err = (cam: ReturnType<typeof fitCamera>) =>
      Math.max(
        ...truth.map((c) => {
          const q = project(cam, c.world);
          return Math.hypot(q.x - c.px.x, q.y - c.px.y);
        }),
      );
    expect(err(weighted)).toBeLessThan(0.5);
    expect(err(flat)).toBeGreaterThan(3 * err(weighted));
  });

  it('click sigmas follow the status: snapped 0.3, hand 1.5', () => {
    expect(clickSigma('snapped')).toBe(0.3);
    expect(clickSigma('unsnapped')).toBe(1.5);
    expect(clickSigma('manual')).toBe(1.5);
  });
});

describe('measureV3Guarded refuses to measure', () => {
  it('throws RegistrationRefused when a guard fails, before any pixel is read', () => {
    const s = scene('F', 0, { sigma: 0.3, jitter: 0.1 });
    s.clicks[2] = {
      ...s.clicks[2],
      px: { x: s.clicks[2].px.x + 20, y: s.clicks[2].px.y },
    };
    const image = {
      width: s.width,
      height: s.height,
      data: new Uint8ClampedArray(0),
    };
    let err: unknown;
    try {
      measureV3Guarded(plan, {
        id: 'F',
        piece: 0,
        image,
        clicks: s.clicks,
        checks: s.checks,
      });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RegistrationRefused);
    expect((err as RegistrationRefused).report.g1.pass).toBe(false);
    // no checks at all: G2 cannot pass either
    const s2 = scene('F', 0, { sigma: 0.3, jitter: 0.1 });
    expect(() =>
      measureV3Guarded(plan, { id: 'F', piece: 0, image, clicks: s2.clicks }),
    ).toThrow(/held-out check|registration was not accepted/);
  });

  it('checkRegistration works on a given camera (the sim path)', () => {
    const s = scene('F', 1, { sigma: 0.3, jitter: 0.1 });
    const camera = fitCamera(s.clicks, { principal: s.principal });
    const r = checkRegistration(plan, {
      view: 'F',
      piece: 1,
      clicks: s.clicks,
      checks: s.checks,
      camera,
    });
    expect(r.accepted).toBe(true);
  });
});
