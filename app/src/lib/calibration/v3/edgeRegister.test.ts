// Edge registration (set N Amendment 6(b)) on synthetic plate renders: flat grey per solid face, 1 px blur, noise,
// from a known camera. No set N photo is used; no colour is used by the code under test.
import { appendFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { chi2Upper, invert } from '../guards';
import { fitTargets } from './clicks';
import { layoutBoxes } from './layout';
import {
  cameraParametrisation,
  checkRegistration,
  plateSolids,
  type PlateSolid,
} from './registration';
import {
  START_SIGMAS,
  locationSd,
  type FitRow,
  type Observation,
  type Probe,
  adequacy,
  edgeProbes,
  edgeRegister,
  faceModel,
  glsCovariance,
  glsNormal,
  mainAxis,
  modelEdges,
  peakBiasBound,
  solidVertices,
  spdInverse,
  type EdgeRegistration,
} from './edgeRegister';
import { faceMap, hashGrey, renderFaces, seeded } from './edgeSynth';
import { cmykwPlan, lookAt, pieceFrame, sceneCamera } from './synth';
import { cameraCentre, project } from './camera';
import type { CameraModel, V3 } from './types';

/** Print to the console and, with EDGE_LOG=<file>, to that file (vitest drops some stdout of a long run). */
const log = (msg: string) => {
  console.log(msg);
  if (process.env.EDGE_LOG) appendFileSync(process.env.EDGE_LOG, msg + '\n');
};
const plan = cmykwPlan();
const PIECE = 1;
// square canvas: the T roll covers the full circle, the plate is framed to fit at any roll (the phone is held at any angle)
const W = 1200,
  H = 1200,
  F = 1950;
const principal = { x: W / 2, y: H / 2 };
const SIGMA_IMG = 2;
/**
 * Tilt of the hand-held T camera from straight above (0 to 15 degrees) and roll (uniform over the full circle: a phone
 * held at any angle; Amendment 8 (e)), hand click noise (px).
 */
const TILT0 = 0,
  TILTW = 15,
  ROLLW = 360;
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
    (view === 'T' ? ROLLW * r.u() : 6 * (r.u() - 0.5)) * (Math.PI / 180);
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
  const L = len * (0.95 + 0.1 * r.u()) * (view === 'T' ? 1.12 : 1);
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

/**
 * The estimator on a per-face generative model (Amendment 8 (a)): every printed face of every solid is offset by the
 * print tolerance (`printed()`, uniform over one layer height, as the image renders), an edge is where its two displaced
 * faces meet (its true image line, computed from the displaced solids, not from the estimator's face model), every probe
 * reads the signed distance to that line plus the peak bias of its edge (uniform +-b) plus the location noise of its
 * step (A = 40 grey levels, pixel noise SIGMA_IMG); the image is not read.
 */
function faceModelRun(s: Scene, seed: number): Run {
  const r = seeded(seed);
  const truth = handheld(s.view, r);
  const displaced = printed(s.solids, r.u, 0.2);
  const trueEdges = modelEdges(displaced);
  expect(trueEdges.length).toBe(modelEdges(s.solids).length);
  const b = peakBiasBound();
  const beta = new Map<number, number>();
  const A = 40;
  const sd = locationSd(SIGMA_IMG, A);
  const observe = (probes: Probe[], cam: CameraModel) =>
    probes.map((pr): Observation | undefined => {
      const te = trueEdges[pr.edge];
      const qa = project(truth, te.a),
        qb = project(truth, te.b);
      const L = Math.hypot(qb.x - qa.x, qb.y - qa.y);
      const m = { x: -(qb.y - qa.y) / L, y: (qb.x - qa.x) / L };
      const p0 = project(cam, pr.X);
      const c = m.x * qa.x + m.y * qa.y - (m.x * p0.x + m.y * p0.y);
      if (!beta.has(pr.edge)) beta.set(pr.edge, b * (2 * r.u() - 1));
      const e =
        c / (m.x * pr.n.x + m.y * pr.n.y) + beta.get(pr.edge)! + sd * r.n();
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
      { observe, pixelNoise: SIGMA_IMG },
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

/** Dense V = diag(d) + sum_a var_a l_a l_a^T of rows (for checking the Woodbury solution). */
function denseV(rows: FitRow[], effVar: number[]): number[][] {
  const n = rows.length;
  const V = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  rows.forEach((r, i) => {
    V[i][i] += r.d;
    rows.forEach((q, j) => {
      for (const [a, la] of r.re)
        for (const [c, lc] of q.re) if (a === c) V[i][j] += effVar[a] * la * lc;
    });
  });
  return V;
}

describe('peak bias, the main axis and the faces', () => {
  it('the detector peak bias bound b is a fraction of a pixel (closed grid over the phases, no data)', () => {
    const b = peakBiasBound();
    log(`peak bias bound b = ${b.toFixed(4)} px`);
    expect(b).toBeGreaterThan(0);
    expect(b).toBeLessThan(0.1);
    // a sharper step is read less accurately by the unchanged detector span than a blurrier one is not required, but
    // the bound never exceeds a quarter pixel (the half-pixel parabola's bias, `PEAK_SPAN_PX`)
    expect(peakBiasBound(1)).toBeLessThan(0.25);
  });

  it('the main axis is a one standard deviation step that moves the plate points more than any other', () => {
    const s = scene('T');
    const cam = handheld('T', seeded(5));
    const par = cameraParametrisation(cam);
    const r = seeded(9);
    // an arbitrary covariance with one ridge direction
    const L = Array.from({ length: 7 }, (_, i) =>
      Array.from({ length: 7 }, (__, j) =>
        j <= i ? (i === j ? 0.5 + r.u() : 0.3 * r.n()) : 0,
      ),
    );
    const sigma = L.map((a) =>
      L.map((b) => a.reduce((acc, v, k) => acc + v * b[k], 0)),
    );
    const d = mainAxis(par.jacobian, sigma, s.world);
    expect(quad(sigma, d)).toBeCloseTo(1, 8);
    const move = (v: number[]) =>
      s.world.reduce((acc, X) => {
        const J = par.jacobian(X);
        return (
          acc +
          [0, 1].reduce(
            (q, k) => q + J[k].reduce((m, c, i) => m + c * v[i], 0) ** 2,
            0,
          )
        );
      }, 0);
    for (let t = 0; t < 40; t++) {
      // a random one standard deviation step: v = L w with |w| = 1 has v^T Sigma^-1 v = 1
      const w = Array.from({ length: 7 }, () => r.n());
      const nw = Math.hypot(...w);
      const v = L.map((row) =>
        row.reduce((acc, c, k) => acc + (c * w[k]) / nw, 0),
      );
      expect(move(d)).toBeGreaterThanOrEqual(move(v) * (1 - 1e-9));
    }
  });

  it('an edge moves with each of its two faces: n_i . delta is the face offset of that face, 0 for the other', () => {
    const solids = plateSolids(plan, PIECE);
    const edges = modelEdges(solids);
    const fm = faceModel(solids, edges);
    expect(fm.nFaces).toBe(solids.reduce((a, p) => a + p.length, 0));
    let sloped = 0;
    for (const e of edges) {
      const planes = solids[e.solid];
      const [i1, i2] = e.planes;
      const [s1, s2] = fm.shift[e.id];
      const c = (i: number) =>
        planes[i].n[1] !== 0 && planes[i].n[2] !== 0 ? planes[i].n[1] : 1;
      sloped += c(i1) !== 1 || c(i2) !== 1 ? 1 : 0;
      const dot = (n: V3, v: V3) => n[0] * v[0] + n[1] * v[1] + n[2] * v[2];
      expect(dot(planes[i1].n, s1.v)).toBeCloseTo(c(i1), 9);
      expect(dot(planes[i2].n, s1.v)).toBeCloseTo(0, 9);
      expect(dot(planes[i2].n, s2.v)).toBeCloseTo(c(i2), 9);
      expect(dot(planes[i1].n, s2.v)).toBeCloseTo(0, 9);
    }
    expect(sloped).toBeGreaterThan(0); // the roof ridge and eave edges are in the piece
  });
});

describe('covariance', () => {
  const effRow = (
    r: { u: () => number; n: () => number },
    cluster: number,
    d: number,
    re: [number, number][] = [],
  ): FitRow => ({
    J: [1, ...Array.from({ length: 6 }, () => 0.3 * r.n())],
    e: 0,
    d,
    w: 1,
    cluster,
    re,
  });

  it('with no random effect the covariance is the card detector one, (J^T D^-1 J)^-1', () => {
    const r = seeded(3);
    const rows: FitRow[] = Array.from({ length: 60 }, (_, i) => ({
      J: Array.from({ length: 7 }, () => r.n()),
      e: 0,
      d: (0.2 + 0.3 * r.u()) ** 2,
      w: 1,
      cluster: i,
      re: [],
    }));
    const { sigma } = glsCovariance(rows, []);
    const A = Array.from({ length: 7 }, () => new Array<number>(7).fill(0));
    for (const q of rows)
      for (let a = 0; a < 7; a++)
        for (let b = 0; b < 7; b++) A[a][b] += (q.J[a] * q.J[b]) / q.d;
    const Ai = invert(A)!;
    for (let a = 0; a < 7; a++)
      for (let b = 0; b < 7; b++) expect(sigma[a][b]).toBeCloseTo(Ai[a][b], 8);
  });

  it('the Woodbury solution is the dense GLS one, with and without the Tukey weights', () => {
    const r = seeded(11);
    const effVar = [0.25, 0.1, 0.4, 0.05];
    const rows: FitRow[] = [];
    for (let i = 0; i < 40; i++) {
      const re: [number, number][] = [
        [i % 4, 1 + r.u()],
        [(i + 1) % 4, r.n()],
      ];
      const row = effRow(r, i % 5, 0.05 + 0.1 * r.u(), re);
      row.e = r.n();
      row.w = 0.3 + 0.7 * r.u();
      rows.push(row);
    }
    for (const weighted of [false, true]) {
      const V = denseV(
        rows.map((q) => ({ ...q, d: weighted ? q.d / q.w : q.d })),
        effVar,
      );
      const Vi = invert(V)!;
      const { A, b } = glsNormal(rows, effVar, weighted);
      for (let p = 0; p < 7; p++) {
        let sb = 0;
        for (let i = 0; i < rows.length; i++)
          for (let j = 0; j < rows.length; j++)
            sb += rows[i].J[p] * Vi[i][j] * rows[j].e;
        expect(b[p]).toBeCloseTo(sb, 8);
        for (let q = 0; q < 7; q++) {
          let sa = 0;
          for (let i = 0; i < rows.length; i++)
            for (let j = 0; j < rows.length; j++)
              sa += rows[i].J[p] * Vi[i][j] * rows[j].J[q];
          expect(A[p][q]).toBeCloseTo(sa, 8);
        }
      }
    }
  });

  it('errors shared within an edge widen the covariance (the independent one would not)', () => {
    const r = seeded(5);
    const rows: FitRow[] = [];
    const eff: number[] = [];
    for (let c = 0; c < 20; c++) {
      eff.push(0.25); // one effect per edge, sd 0.5
      for (let i = 0; i < 20; i++) rows.push(effRow(r, c, 1, [[c, 1]]));
    }
    const wide = glsCovariance(rows, eff).sigma;
    const indep = glsCovariance(
      rows.map((q) => ({ ...q, re: [] })),
      [],
    ).sigma;
    // independent: 1 / 400 for the first parameter; shared: about (0.25 + 1 / 20) / 20
    expect(wide[0][0] / indep[0][0]).toBeGreaterThan(5);
  });

  /** G clusters of n probes with the cluster's own J, e = shared effect + noise; rows share one face effect per cluster. */
  const clusters = (
    G: number,
    n: number,
    o: { shared: number; loc: number; mean?: number },
    seed = 21,
  ) => {
    const r = seeded(seed);
    const rows: FitRow[] = [];
    for (let c = 0; c < G; c++) {
      const J = [1, ...Array.from({ length: 6 }, () => 0.5 * r.n())];
      const shared = o.shared * r.n() + (o.mean ?? 0);
      for (let i = 0; i < n; i++)
        rows.push({
          J,
          e: shared + o.loc * r.n(),
          d: o.loc ** 2,
          w: 1,
          cluster: c,
          re: [[c, 1]],
        });
    }
    return { rows, eff: new Array<number>(G).fill(o.shared ** 2) };
  };

  it('the adequacy test needs 8 clusters and passes noise-sized means', () => {
    for (const [G, pass] of [
      [7, false],
      [8, true],
      [20, true],
    ] as const) {
      const { rows, eff } = clusters(G, 10, { shared: 0.1, loc: 0.1 });
      const small = rows.map((q) => ({ ...q, e: 0.001 * q.J[1] }));
      const { sigma } = glsCovariance(small, eff);
      expect(adequacy(small, eff, sigma).pass).toBe(pass);
    }
    const { rows, eff } = clusters(20, 10, { shared: 0.1, loc: 0.1 });
    const bad = rows.map((q) => ({ ...q, e: q.cluster % 2 ? 2 : -2 }));
    expect(adequacy(bad, eff, glsCovariance(bad, eff).sigma).pass).toBe(false);
  });

  it('G1 reduces to the earlier statistic, sum m_j^2 / (sigma_g^2 + loc / n_j) on G - 7 degrees, when the edges are independent', () => {
    // a GLS fit of a cluster-constant design: the probe-level fit is the fit on the edge means
    for (const G of [12, 25]) {
      const n = 8,
        loc = 0.2,
        sg = 0.35;
      const { rows: raw, eff } = clusters(G, n, { shared: sg, loc }, 40 + G);
      // the GLS fit of the rows (weights 1), then residuals at the fitted parameters
      const { A, b } = glsNormal(raw, eff, false);
      const Ai = invert(A)!;
      const u = Ai.map((row) => row.reduce((s, v, k) => s + v * b[k], 0));
      const rows = raw.map((q) => ({
        ...q,
        e: q.e - q.J.reduce((s, v, k) => s + v * u[k], 0),
      }));
      const { sigma } = glsCovariance(rows, eff);
      const g1 = adequacy(rows, eff, sigma);
      let old = 0;
      for (let c = 0; c < G; c++) {
        const l = rows.filter((q) => q.cluster === c);
        const m = l.reduce((s, q) => s + q.e, 0) / n;
        old += m ** 2 / (sg ** 2 + loc ** 2 / n);
      }
      expect(g1.dof).toBe(G - 7);
      expect(g1.chi2).toBeCloseTo(old, 6);
      expect(g1.limit).toBeCloseTo(chi2Upper(G - 7, 0.01), 9);
    }
  });

  it('spdInverse as a pseudo-inverse drops the null direction', () => {
    const M = [
      [1, 1],
      [1, 1],
    ];
    const { inv, rank } = spdInverse(M, 1e-12, true);
    expect(rank).toBe(1);
    expect(inv[0][0]).toBeCloseTo(0.25, 9);
    expect(inv[0][1]).toBeCloseTo(0.25, 9);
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
      log(
        `${view}: image renders, mean corner error ${c.initial.toFixed(2)} -> ${c.final.toFixed(2)} px, ${rs.filter((q) => q.fit.converged).length}/${N} converged, G1 pass ${rs.filter((q) => q.fit.g1.pass).length}/${N}`,
      );
      expect(c.final).toBeLessThan(c.initial / 3);
      expect(c.final).toBeLessThan(0.5);
      // a perfect print passes the adequacy test (its location noise is the only residual)
      expect(rs.filter((q) => q.fit.g1.pass).length).toBeGreaterThanOrEqual(
        N - 1,
      );
    }, 300_000);

    const N = 50;
    const bandCov = binomialLower(N, 0.95, 0.005);
    const bandG1 = binomialLower(N, 0.99, 0.005);
    /**
     * 2D containment (Amendment 8 (e)): every corner of the click targets lies within its 2D error ellipse at the level
     * that gives a 95 % family-wise containment over the corners (chi2_2 at 0.05 / corners).
     */
    const contained = (rs: Run[]) => {
      const lim = chi2Upper(2, 0.05 / s.world.length);
      return rs.filter(({ fit: f, truth }) =>
        s.world.every((X) => {
          const a = project(f.camera, X),
            b = project(truth, X);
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
          const Ci = invert(C)!;
          const e = [a.x - b.x, a.y - b.y];
          return (
            e[0] * (Ci[0][0] * e[0] + Ci[0][1] * e[1]) +
              e[1] * (Ci[1][0] * e[0] + Ci[1][1] * e[1]) <=
            lim
          );
        }),
      ).length;
    };
    /**
     * Accepted wrong solutions: a run that passes G1 and has a window that passes G3 although a corner of that window
     * is off by more than the inset G3 needed (z u + 2 px), against the true camera. Zero is the stop condition.
     */
    const wrongAccepted = (rs: Run[]) =>
      rs.filter(({ fit: f, truth }) => {
        if (!f.g1.pass) return false;
        const rep = checkRegistration(
          plan,
          {
            view,
            piece: PIECE,
            clicks: [],
            checks: [],
            camera: f.camera,
          },
          { uncertainty: f.uncertainty, g1: f.g1 },
        );
        const boxes = layoutBoxes(plan, view, f.camera, PIECE);
        return rep.g3.windows.some((w) => {
          if (!w.pass) return false;
          const box = boxes.find((q) => q.id === w.id)!;
          return box.corners3d.some((X) => {
            const a = project(f.camera, X),
              b = project(truth, X);
            return Math.hypot(a.x - b.x, a.y - b.y) > w.need;
          });
        });
      }).length;
    const report = (label: string, rs: Run[]) => {
      const cov = coverage(rs),
        cont = contained(rs),
        g1 = rs.filter((q) => q.fit.g1.pass).length,
        wrong = wrongAccepted(rs);
      const c = cornerStats(rs);
      const med = rs
        .map((q) => q.fit.g1.chi2 / Math.max(1, q.fit.g1.dof))
        .sort((x, y) => x - y)[rs.length >> 1];
      log(
        `${view} ${label}: coverage ${cov}/${N} (band ${bandCov}..${N}), 2D containment ${cont}/${N} (band ${bandCov}..${N}), G1 pass ${g1}/${N} (band ${bandG1}..${N}), accepted wrong ${wrong}/${N} (stop at > 0), runs won by a start other than the hand-click one ${rs.filter((q) => START_SIGMAS[q.fit.chosen] !== 0).length}, median chi2/dof ${med.toFixed(2)}, worst corner z2 ${c.worst.toFixed(1)}, mean corner error ${c.initial.toFixed(2)} -> ${c.final.toFixed(2)} px`,
      );
      return { cov, cont, g1, wrong };
    };
    /** The four stop conditions of Amendment 8 (e) on a set of runs. */
    const stopConditions = (label: string, get: () => Run[]) => {
      it('95% coverage of the 7-parameter Wald region lies in the binomial band', () => {
        expect(report(label, get()).cov).toBeGreaterThanOrEqual(bandCov);
      });
      it('2D corner containment lies in the binomial band', () => {
        expect(contained(get())).toBeGreaterThanOrEqual(bandCov);
      });
      it('G1 passes at the registered rate (0.99, binomial band)', () => {
        expect(
          get().filter((q) => q.fit.g1.pass).length,
        ).toBeGreaterThanOrEqual(bandG1);
      });
      it('no accepted (G1 and G3) solution has a window corner off by more than G3 needed (no wrong depth)', () => {
        expect(wrongAccepted(get())).toBe(0);
      });
    };

    describe('estimator on its own per-edge generative model (printed edge error + location noise), 50 seeds', () => {
      let runs: Run[] = [];
      beforeAll(() => {
        runs = Array.from({ length: N }, (_, i) => modelRun(s, 100 + i));
      }, 1_800_000);

      it('G1 adequacy passes at the registered rate (0.99, binomial band)', () => {
        const pass = runs.filter((q) => q.fit.g1.pass).length;
        const med = runs
          .map((q) => q.fit.g1.chi2 / q.fit.g1.dof)
          .sort((a, b) => a - b)[N >> 1];
        log(
          `${view}: per-edge model, G1 pass ${pass}/${N} (band ${bandG1}..${N}), median chi2/dof ${med.toFixed(2)}`,
        );
        expect(pass).toBeGreaterThanOrEqual(bandG1);
      });

      it('the fit has many edges to stand on', () => {
        for (const { fit: f } of runs.slice(0, 10)) {
          expect(f.G).toBeGreaterThan(20);
          expect(f.nInliers).toBeGreaterThan(300);
        }
      });

      // Amendment 6(b)6's cluster-robust covariance failed this test (3/50 and 15/50 at 95 %: an `it.fails`); the
      // covariance of Amendment 8 (b), (J^T V^-1 J)^-1 with the known V, is the one tested now.
      it('95% coverage of the 7-parameter covariance lies in the binomial band', () => {
        const covered = coverage(runs);
        log(
          `${view}: per-edge model, coverage ${covered}/${N} (band ${bandCov}..${N}), 2D containment ${contained(runs)}/${N}`,
        );
        expect(covered).toBeGreaterThanOrEqual(bandCov);
      });
    });

    describe('estimator on a per-face generative model with print tolerance (0.2 mm per face), 50 seeds', () => {
      let runs: Run[] = [];
      beforeAll(() => {
        runs = Array.from({ length: N }, (_, i) => faceModelRun(s, 700 + i));
      }, 1_800_000);
      stopConditions('per-face model', () => runs);
    });

    describe('image renders with print tolerance (0.2 mm per face), 50 seeds', () => {
      let runs: Run[] = [];
      beforeAll(() => {
        runs = Array.from({ length: N }, (_, i) => run(s, 900 + i));
      }, 3_600_000);
      stopConditions('image renders', () => runs);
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
