// Edge registration (set N Amendment 6(b)) on synthetic plate renders: flat grey per solid face, 1 px blur, noise,
// from a known camera. No set N photo is used; no colour is used by the code under test.
import { beforeAll, describe, expect, it } from 'vitest';
import { chi2Upper, invert } from '../guards';
import { fitTargets } from './clicks';
import {
  cameraParametrisation,
  plateSolids,
  type PlateSolid,
} from './registration';
import {
  locationSd,
  type Observation,
  type Probe,
  adequacy,
  edgeProbes,
  edgeRegister,
  modelEdges,
  sandwich,
  solidVertices,
  type EdgeRegistration,
  type Row,
} from './edgeRegister';
import { faceMap, hashGrey, renderFaces, seeded } from './edgeSynth';
import { cmykwPlan, lookAt, pieceFrame, sceneCamera } from './synth';
import { cameraCentre, project } from './camera';
import type { CameraModel, V3 } from './types';

const plan = cmykwPlan();
const PIECE = 1;
const W = 1200,
  H = 900,
  F = 1950;
const principal = { x: W / 2, y: H / 2 };
const SIGMA_IMG = 2;
/** Tilt of the hand-held T camera from straight above (0 to 9 degrees) and roll (+-3 degrees), hand click noise (px). */
const TILT0 = 0,
  TILTW = 9,
  ROLLW = 6;
const CLICK_SIGMA = 1.5;

/**
 * A hand-held camera for a piece: the nominal view of `sceneCamera` with a random tilt, azimuth, roll and distance, so
 * that the plate's edges are not axis-aligned in the image and their sub-pixel phases vary (an axis-aligned plate has
 * every edge of a row at one phase, and the detector's sub-pixel bias of up to 0.08 px is then the same for the row).
 */
function handheld(view: 'F' | 'T', r: { u: () => number }): CameraModel {
  const base = sceneCamera(plan, view, {
    width: W,
    height: H,
    f: F,
    piece: PIECE,
    yawDeg: view === 'F' ? 20 * (r.u() - 0.5) : 0,
  }).cam;
  const C = cameraCentre(base);
  const target = pieceFrame(plan, view, PIECE).target;
  const tilt = (view === 'T' ? TILT0 + TILTW * r.u() : 0) * (Math.PI / 180);
  const az = 2 * Math.PI * r.u();
  const roll =
    (view === 'T' ? ROLLW * (r.u() - 0.5) : 6 * (r.u() - 0.5)) *
    (Math.PI / 180);
  const d: V3 = [C[0] - target[0], C[1] - target[1], C[2] - target[2]];
  const len = Math.hypot(...d);
  const dir = d.map((v) => v / len) as V3;
  // Rodrigues: tilt the viewing direction about the horizontal axis at azimuth az
  const axis: V3 = [-Math.sin(az), Math.cos(az), 0];
  const kx: V3 = [
    axis[1] * dir[2] - axis[2] * dir[1],
    axis[2] * dir[0] - axis[0] * dir[2],
    axis[0] * dir[1] - axis[1] * dir[0],
  ];
  const ad = axis[0] * dir[0] + axis[1] * dir[1] + axis[2] * dir[2];
  const dir2 = dir.map(
    (v, i) =>
      v * Math.cos(tilt) +
      kx[i] * Math.sin(tilt) +
      axis[i] * ad * (1 - Math.cos(tilt)),
  );
  const L = len * (0.95 + 0.1 * r.u());
  const pos: V3 = [
    target[0] + L * dir2[0],
    target[1] + L * dir2[1],
    target[2] + L * dir2[2],
  ];
  const up: V3 =
    view === 'T'
      ? [Math.sin(roll), Math.cos(roll), 0]
      : [Math.sin(roll), 0, Math.cos(roll)];
  const cam = lookAt(pos, target, F, W, H, up);
  cam.principal = principal;
  return cam;
}

function scene(view: 'F' | 'T') {
  return {
    solids: plateSolids(plan, PIECE),
    world: fitTargets(plan, view, PIECE),
    view,
  };
}
type Scene = ReturnType<typeof scene>;

/**
 * The solids as printed: every face displaced along its own normal by a uniform error of one layer height (0.2 mm),
 * the model's tolerance; the sloped roof face is displaced along y (the printed position of the roof, so that its ridge
 * moves by that error and not by 1.4 times it).
 */
function printed(
  solids: PlateSolid[],
  u: () => number,
  tolMm: number,
): PlateSolid[] {
  return solids.map((planes) =>
    planes.map((p) => {
      const e = tolMm * (u() - 0.5);
      const sloped = p.n[1] !== 0 && p.n[2] !== 0;
      return { n: p.n, d: p.d + (sloped ? p.n[1] * e : e) };
    }),
  );
}

interface Run {
  fit: EdgeRegistration;
  truth: CameraModel;
}

function run(
  s: Scene,
  seed: number,
  o: {
    grey?: (solid: number, plane: number) => number;
    /** printed edge position error, one layer height by default (0 = a perfect print) */
    tolMm?: number;
    camera?: CameraModel;
  } = {},
): Run {
  const r = seeded(seed);
  const truth = o.camera ?? handheld(s.view, r);
  const grey = o.grey ?? ((a: number, b: number) => hashGrey(a, b));
  const tol = o.tolMm ?? 0.2;
  const fm = faceMap(
    tol > 0 ? printed(s.solids, r.u, tol) : s.solids,
    truth,
    W,
    H,
  );
  const img = renderFaces(fm, grey, { sigma: SIGMA_IMG, rng: r.n });
  const clicks = s.world.map((w) => {
    const p = project(truth, w);
    return {
      world: w,
      px: { x: p.x + CLICK_SIGMA * r.n(), y: p.y + CLICK_SIGMA * r.n() },
      sigma: CLICK_SIGMA,
    };
  });
  return {
    fit: edgeRegister(plan, img, { piece: PIECE, clicks, principal }),
    truth,
  };
}

/**
 * The estimator on its own generative model (Amendment 6(b) items 6 and 7): every model edge is printed off by a uniform
 * error of one layer height (a shift along its normal, in px at its scale), every probe sees it with the location noise
 * of its step (A = 40 grey levels, pixel noise 2); the image is not read.
 */
function modelRun(s: Scene, seed: number): Run {
  const r = seeded(seed);
  const truth = handheld(s.view, r);
  const edgeErr = new Map<number, number>();
  const shift = (edge: number) => {
    if (!edgeErr.has(edge)) edgeErr.set(edge, 0.2 * (r.u() - 0.5));
    return edgeErr.get(edge)!;
  };
  const A = 40;
  const sd = locationSd(SIGMA_IMG / Math.SQRT2 / Math.SQRT2, A);
  const observe = (probes: Probe[], cam: CameraModel) =>
    probes.map((pr): Observation | undefined => {
      const a = project(truth, pr.X),
        b = project(cam, pr.X);
      const e =
        (a.x - b.x) * pr.n.x +
        (a.y - b.y) * pr.n.y +
        shift(pr.edge) * pr.scale +
        sd * r.n();
      return Math.abs(e) > pr.R ? undefined : { edge: pr.edge, e, A, z: 10 };
    });
  const clicks = s.world.map((w) => {
    const p = project(truth, w);
    return {
      world: w,
      px: { x: p.x + CLICK_SIGMA * r.n(), y: p.y + CLICK_SIGMA * r.n() },
      sigma: CLICK_SIGMA,
    };
  });
  const dummy = { width: W, height: H, data: new Uint8Array(0) };
  return {
    fit: edgeRegister(
      plan,
      dummy,
      { piece: PIECE, clicks, principal },
      { observe },
    ),
    truth,
  };
}

/** The parameter vector u of the truth in the parametrisation of the fitted camera (Gauss-Newton on 40 plate points). */
function paramsOf(
  fitted: CameraModel,
  truth: CameraModel,
  pts: V3[],
): number[] {
  const par = cameraParametrisation(fitted);
  let u = new Array<number>(7).fill(0);
  for (let it = 0; it < 6; it++) {
    const A = Array.from({ length: 7 }, () => new Array<number>(7).fill(0));
    const b = new Array<number>(7).fill(0);
    const cam = par.at(u);
    for (const X of pts) {
      const J = par.jacobian(X);
      const t = project(truth, X),
        q = project(cam, X);
      const e = [t.x - q.x, t.y - q.y];
      for (let a = 0; a < 7; a++) {
        for (let k = 0; k < 2; k++) b[a] += J[k][a] * e[k];
        for (let c = 0; c < 7; c++)
          for (let k = 0; k < 2; k++) A[a][c] += J[k][a] * J[k][c];
      }
    }
    const Ai = invert(
      A.map((r) => r.map((v, i) => v + 1e-9 * (A[i][i] || 1))),
    )!;
    const d = Ai.map((r) => r.reduce((s, v, k) => s + v * b[k], 0));
    u = u.map((v, i) => v + d[i]);
  }
  return u;
}

const quad = (S: number[][], v: number[]) => {
  const Si = invert(S.map((r) => r.slice()))!;
  return v.reduce(
    (s, a, i) => s + a * Si[i].reduce((q, b, j) => q + b * v[j], 0),
    0,
  );
};

/** Smallest k with P(Binomial(n, p) < k) <= alpha: the lower edge of the two-sided band at 2 alpha. */
function binomialLower(n: number, p: number, alpha: number): number {
  let cdf = 0,
    c = Math.pow(1 - p, n);
  for (let k = 0; k <= n; k++) {
    if (cdf + c > alpha) return k;
    cdf += c;
    c = (c * (n - k) * p) / ((k + 1) * (1 - p));
  }
  return n;
}

describe('plate model edges', () => {
  it('a unit prism has the edges of a convex polyhedron (V - E + F = 2)', () => {
    const solids = plateSolids(plan, PIECE);
    const unit = solids[1];
    const V = solidVertices(unit).length;
    const E = modelEdges([unit]).length;
    expect(V - E + unit.length).toBe(2);
  });
});

describe('probes: visibility and drop rules', () => {
  const box = (
    x0: number,
    x1: number,
    y0: number,
    y1: number,
    z0: number,
    z1: number,
  ): PlateSolid => [
    { n: [1, 0, 0], d: x1 },
    { n: [-1, 0, 0], d: -x0 },
    { n: [0, 1, 0], d: y1 },
    { n: [0, -1, 0], d: -y0 },
    { n: [0, 0, 1], d: z1 },
    { n: [0, 0, -1], d: -z0 },
  ];
  const size = { width: 800, height: 600 };
  const camTop = (): CameraModel => {
    const c = lookAt([0, 0, 200], [0, 0, 0], 1000, 800, 600, [0, 1, 0]);
    c.principal = { x: 400, y: 300 };
    return c;
  };

  it('an edge hidden behind a taller part gives no probes', () => {
    // camera low in front: the back-bottom edge of the base slab is behind the slab and the wall in front of it
    const solids = [box(-40, 40, -20, 20, 0, 1), box(-20, 20, -10, 0, 1, 12)];
    const edges = modelEdges(solids);
    const cam = lookAt([0, -250, 60], [0, 0, 5], 1500, 800, 600);
    cam.principal = { x: 400, y: 300 };
    const { probes } = edgeProbes(solids, edges, cam, size, () => 1);
    const backBottom = edges.find(
      (e) =>
        e.solid === 0 &&
        e.a[1] === 20 &&
        e.b[1] === 20 &&
        e.a[2] === 0 &&
        e.b[2] === 0,
    )!;
    expect(backBottom).toBeTruthy();
    expect(probes.some((p) => p.edge === backBottom.id)).toBe(false);
    // and the front-top edge of the wall is seen
    const frontTop = edges.find(
      (e) =>
        e.solid === 1 &&
        e.a[1] === -10 &&
        e.b[1] === -10 &&
        e.a[2] === 12 &&
        e.b[2] === 12,
    )!;
    expect(probes.some((p) => p.edge === frontTop.id)).toBe(true);
  });

  it('rule (i): an edge of another solid within the window drops the probe', () => {
    // two 8 mm tall tiles 2 mm apart, seen from above and in front at 5 px/mm: the facing top edges are 10 px apart,
    // each is more than 10 px from the bottom edge of its own wall
    const tiles = [box(-30, -1, -10, 10, 0, 8), box(1, 30, -10, 10, 0, 8)];
    const oblique = lookAt([-110, -60, 190], [0, 0, 4], 1000, 800, 600);
    oblique.principal = { x: 400, y: 300 };
    const edges = modelEdges(tiles);
    const facing = (side: number) =>
      edges
        .filter(
          (e) =>
            e.a[0] === side && e.b[0] === side && e.a[2] === 8 && e.b[2] === 8,
        )
        .map((e) => e.id);
    const near = edgeProbes(tiles, edges, oblique, size, () => 0.5); // R = ceil(1.5 + 4.5) = 6 < 10 px
    const wide = edgeProbes(tiles, edges, oblique, size, () => 3); // R = 14 > 10 px
    const ids = [...facing(-1), ...facing(1)];
    expect(ids.length).toBe(2);
    expect(
      near.probes.filter((p) => ids.includes(p.edge)).length,
    ).toBeGreaterThan(5);
    expect(wide.probes.filter((p) => ids.includes(p.edge)).length).toBe(0);
    expect(wide.stats.crowded).toBeGreaterThan(0);
  });

  it('rule (ii): a probe whose window leaves the image is dropped', () => {
    const t = [box(-79, -60, -10, 10, 0, 1)]; // left edge near x = 0 px at 5 px/mm: 400 - 79*5 = 5 px
    const edges = modelEdges(t);
    const { probes, stats } = edgeProbes(t, edges, camTop(), size, () => 1);
    expect(stats.offImage).toBeGreaterThan(0);
    for (const p of probes) expect(p.p.x - p.R - 3).toBeGreaterThanOrEqual(0);
  });

  it('rule (iii): an edge shorter than one probe spacing has no probe', () => {
    const t = [box(-30, 30, -10, 10, 0, 1), box(0, 0.4, -0.2, 0.2, 1, 1.4)]; // 0.4 mm = 2 px edges
    const edges = modelEdges(t);
    const { probes, stats } = edgeProbes(t, edges, camTop(), size, () => 0.2);
    expect(stats.shortEdges).toBeGreaterThan(0);
    expect(probes.some((p) => edges[p.edge].solid === 1)).toBe(false);
  });
});

describe('covariance', () => {
  it('sandwich with one probe per cluster is s^2 (J^T W J)^-1 (times G / (G - 7))', () => {
    const r = seeded(3);
    const rows: Row[] = [];
    const s = 0.4;
    for (let i = 0; i < 60; i++) {
      const sig = 0.2 + 0.3 * r.u();
      const J = Array.from({ length: 7 }, () => r.n());
      // e_i^2 = s^2 sigma_i^2 exactly
      rows.push({
        J,
        e: (i % 2 ? 1 : -1) * s * sig,
        w: 1 / (sig * sig),
        cluster: i,
      });
    }
    const sw = sandwich(rows, 1)!;
    const A = Array.from({ length: 7 }, () => new Array<number>(7).fill(0));
    for (const q of rows)
      for (let a = 0; a < 7; a++)
        for (let b = 0; b < 7; b++) A[a][b] += q.w * q.J[a] * q.J[b];
    const Ai = invert(A)!;
    const k = (60 * s * s) / 53;
    for (let a = 0; a < 7; a++)
      for (let b = 0; b < 7; b++)
        expect(sw.robust![a][b]).toBeCloseTo(k * Ai[a][b], 8);
  });

  it('correlated errors within a cluster widen it (the classical s^2 (J^T W J)^-1 would not)', () => {
    const r = seeded(5);
    const rows: Row[] = [];
    for (let c = 0; c < 20; c++) {
      const shared = 0.5 * r.n();
      for (let i = 0; i < 20; i++) {
        const J = [1, ...Array.from({ length: 6 }, () => 0.3 * r.n())];
        rows.push({ J, e: shared + 0.05 * r.n(), w: 1, cluster: c });
      }
    }
    const sw = sandwich(rows)!;
    // classical: s^2 over 400 probes, about 0.25 / 400 for the first parameter; cluster-robust: 0.25 / 20
    expect(sw.robust![0][0] / sw.model[0][0]).toBeGreaterThan(5);
  });

  it('the adequacy test needs 8 clusters and passes noise-sized means', () => {
    const cl = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        edge: i,
        n: 10,
        mean: 0.01,
        locVar: 0.01,
        sigmaG: 0.1,
      }));
    expect(adequacy(cl(7)).pass).toBe(false);
    expect(adequacy(cl(8)).pass).toBe(true);
    const bad = cl(20).map((c) => ({ ...c, mean: 2 }));
    expect(adequacy(bad).pass).toBe(false);
  });
});

describe.each(['T', 'F'] as const)(
  'synthetic plate render, %s view',
  (view) => {
    const s = scene(view);
    const pts = [
      ...s.world,
      ...s.solids.flatMap((p) => solidVertices(p).map((v) => v.x)),
    ].slice(0, 60);
    const cornerStats = (rs: Run[]) => {
      let initial = 0,
        final = 0,
        worst = 0;
      for (const { fit: f, truth } of rs)
        for (const X of s.world) {
          const a = project(f.camera, X),
            b = project(truth, X),
            c = project(f.initial.camera, X);
          const J = f.uncertainty.jacobian(X);
          const S = f.uncertainty.sigma;
          const C = [0, 1].map((i) =>
            [0, 1].map((j) =>
              J[i].reduce(
                (acc, v, k) =>
                  acc + v * J[j].reduce((m, w, l) => m + w * S[k][l], 0),
                0,
              ),
            ),
          );
          const e = [a.x - b.x, a.y - b.y];
          const Ci = invert(C)!;
          worst = Math.max(
            worst,
            e[0] * (Ci[0][0] * e[0] + Ci[0][1] * e[1]) +
              e[1] * (Ci[1][0] * e[0] + Ci[1][1] * e[1]),
          );
          final += Math.hypot(...e);
          initial += Math.hypot(c.x - b.x, c.y - b.y);
        }
      const n = rs.length * s.world.length;
      return { initial: initial / n, final: final / n, worst };
    };
    const coverage = (rs: Run[]) =>
      rs.filter(
        ({ fit: f, truth }) =>
          quad(f.uncertainty.sigma, paramsOf(f.camera, truth, pts)) <=
          chi2Upper(7, 0.05),
      ).length;

    it('image renders (noise only): the corners are recovered to a fraction of a pixel from hand-click starts', () => {
      const N = 16;
      const rs = Array.from({ length: N }, (_, i) =>
        run(s, 300 + i, { tolMm: 0 }),
      );
      const c = cornerStats(rs);
      console.log(
        `${view}: image renders, mean corner error ${c.initial.toFixed(2)} -> ${c.final.toFixed(2)} px, ${rs.filter((q) => q.fit.converged).length}/${N} converged, G1 pass ${rs.filter((q) => q.fit.g1.pass).length}/${N}`,
      );
      expect(c.final).toBeLessThan(c.initial / 3);
      expect(c.final).toBeLessThan(0.5);
      // a perfect print passes the adequacy test (its location noise is the only residual)
      expect(rs.filter((q) => q.fit.g1.pass).length).toBeGreaterThanOrEqual(
        N - 1,
      );
    }, 300_000);

    describe('estimator on its own generative model (printed edge error + location noise), 50 seeds', () => {
      const N = 50;
      let runs: Run[] = [];
      beforeAll(() => {
        runs = Array.from({ length: N }, (_, i) => modelRun(s, 100 + i));
      }, 600_000);

      it('G1 adequacy passes at the registered rate (0.99, binomial band)', () => {
        const pass = runs.filter((q) => q.fit.g1.pass).length;
        const lo = binomialLower(N, 0.99, 0.005);
        const med = runs
          .map((q) => q.fit.g1.chi2 / q.fit.g1.dof)
          .sort((a, b) => a - b)[N >> 1];
        console.log(
          `${view}: G1 pass ${pass}/${N} (band ${lo}..${N}), median chi2/dof ${med.toFixed(2)}`,
        );
        expect(pass).toBeGreaterThanOrEqual(lo);
      });

      it('the fit has many edges to stand on', () => {
        for (const { fit: f } of runs.slice(0, 10)) {
          expect(f.G).toBeGreaterThan(20);
          expect(f.nInliers).toBeGreaterThan(300);
        }
      });

      // The registered cluster-robust covariance (Amendment 6(b)6: A^-1 B A^-1 G / (G - 7), edges as clusters) does NOT
      // reach its nominal coverage: measured here (and in a purely linear simulation of the same estimator, where the
      // true covariance covers 93 to 97 % and this one 34 to 38 %). Recorded as an expected failure until the lead decides
      // (report of step edgeRegister, open issue 1). When a covariance estimator that covers is registered this test
      // starts to pass, and vitest then reports the unexpected pass.
      it.fails(
        '95% coverage of the 7-parameter covariance lies in the binomial band (registered estimator)',
        () => {
          const covered = coverage(runs);
          const lo = binomialLower(N, 0.95, 0.005);
          const c = cornerStats(runs);
          console.log(
            `${view}: coverage ${covered}/${N} (band ${lo}..${N}), worst corner z2 ${c.worst.toFixed(0)} (3 sigma 11.8)`,
          );
          expect(covered).toBeGreaterThanOrEqual(lo);
          expect(c.worst).toBeLessThanOrEqual(11.83);
        },
      );
    });
  },
);

describe('no colour is used', () => {
  const s = scene('T');
  const cam = handheld('T', seeded(77));
  it('permuting the face grey levels gives the same camera (to the sub-pixel bias of the peak)', () => {
    const a = run(s, 11, { camera: cam, tolMm: 0 });
    const b = run(s, 11, {
      camera: cam,
      tolMm: 0,
      grey: (solid, plane) => hashGrey(solid, plane, 7),
    });
    for (const X of s.world) {
      const p = project(a.fit.camera, X),
        q = project(b.fit.camera, X),
        t = project(cam, X);
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(0.15);
      expect(Math.hypot(q.x - t.x, q.y - t.y)).toBeLessThan(0.3);
    }
  });
  it('inverting the image gives the same camera (the response is unsigned)', () => {
    const fm = faceMap(s.solids, cam, W, H);
    const img = renderFaces(fm, (a, b) => hashGrey(a, b), {
      sigma: 0,
      bg: 205,
    });
    const inv = renderFaces(fm, (a, b) => 255 - hashGrey(a, b), {
      sigma: 0,
      bg: 50,
    });
    const clicks = s.world.map((w) => ({
      world: w,
      px: project(cam, w),
      sigma: 0.5,
    }));
    const a = edgeRegister(plan, img, { piece: PIECE, clicks, principal });
    const b = edgeRegister(plan, inv, { piece: PIECE, clicks, principal });
    for (const X of s.world) {
      const p = project(a.camera, X),
        q = project(b.camera, X);
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeLessThan(0.15);
    }
  });
});
