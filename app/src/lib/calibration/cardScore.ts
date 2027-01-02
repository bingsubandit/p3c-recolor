// The one score of a placement of the card in a photo: the likelihood of the edge features on the visible edges of
// the solid, against the same features being clutter. It is used to fit the pose, to compare places, ways up and
// layouts, and to say how sure the corners are.
//
// On one measurement line across an edge, with features at nu_j px from the model's edge and strengths z_j, the ratio
// of "the card is here" to "background" is
//
//   LR = q + (1 - q) / lambda * sum_j N(nu_j; 0, s^2) p_t(z_j) / p_c(z_j)
//
// q: the chance that the edge is not seen. Derivation: with n features of which at most one is the edge's, the density
// is q b(n) + (1 - q) b(n - 1) (1 / n) sum_j N(nu_j), b the clutter's; for Poisson clutter on a line of length L,
// b(n - 1) / b(n) = n / (lambda L), and dividing by b(n) / L^n gives LR. p_t: the strength of a card edge, log-uniform
// from the gate to full scale (the scale-free prior); p_c: the clutter's power law (cardEdges.ts). (Contour
// likelihood ratio: Blake and Isard, NeurIPS 1996; MacCormick and Blake, ICCV 1998.)
//
// q is unknown and is integrated out, uniform on 0 to 1, per kind of edge. The lines of one edge share its
// unevenness, so each physical edge counts as one observation (each of its n lines 1 / n). The black foot must read
// dark under the face.
import { CARD } from './cardGeometry';
import {
  cardClutter,
  EDGE_GATE,
  features,
  sample,
  solidEdges,
  type CardLayout,
  type Clutter,
  type EdgeKind,
  type Level,
  type Point3,
} from './cardEdges';
import {
  cameraCentre,
  LENS_AT,
  logCameraAbove,
  POSE_PARAMS,
  POSE_STEPS,
  posePoint,
  type Lens,
} from './cardPose';
import { invert } from './guards';

/**
 * Assumed sizes of how far an edge lies from the model's (standard deviations).
 *  - `edgeMm`: the unevenness of a printed edge, measured on development photos of cards (the renderer's EDGE_RMS).
 *  - `footEdgeMm`, the foot's front and ends: assumed; the contact shadow moves that edge by 0.1 to 0.7 mm on
 *    development scenes.
 *  - `px`: assumed localisation error of an edge feature in the picture.
 * (An object so that a sensitivity run can change them; nothing else does.)
 */
export const ASSUMED = { edgeMm: 0.25, footEdgeMm: 0.5, px: 0.5 };

/** The photo as the score reads it. */
export interface Photo {
  /** the finest level */
  lv: Level;
  lens: Lens;
  clutter: Clutter;
  /** of the full photo, px */
  width: number;
  height: number;
  /** smallest card the search looks for, as a fraction of the picture */
  minFraction: number;
}

/** A fitted placement of a layout. */
export interface Place {
  layout: CardLayout;
  /** pose and lens (cardPose.ts) */
  vec: number[];
  /** covariance of `vec`; undefined: not estimable */
  cov?: number[][];
  /**
   * ln of the evidence against background: score, the prior volume the fit keeps (Laplace) and the chance that the
   * camera is above the table
   */
  ev: number;
  /** share of the strips' measurement lines with a feature that is more likely the edge than clutter */
  seen: number;
  /** RMS offset of those features from the model's edges, card mm */
  residualMm: number;
}

interface Observation {
  kind: EdgeKind | 'dark';
  /** measurement lines of this edge */
  n: number;
  /** where the line crosses the card, mm */
  u: number;
  v: number;
  /** (1 / lambda) sum_j N p_t / p_c */
  S: number;
  /** the features' mean offset, weighted by their part of S, and the spread s, px */
  mean: number;
  s: number;
  /** derivative of the line's place along its normal by each pose parameter, in units of s */
  J: number[];
}

/** px of the level per mm of card, along the card's top edge */
function pxPerMm(layout: CardLayout, vec: number[], k: number): number {
  const point = posePoint(vec, k);
  const a = point(0, 0, 0),
    b = point(layout.width, 0, 0);
  return a && b ? Math.hypot(b.x - a.x, b.y - a.y) / layout.width : NaN;
}

/** Edges that are seen against the surroundings: their clutter is the photo's, not the card's own. */
const OUTLINE: readonly EdgeKind[] = ['end', 'top', 'front', 'side'];

/**
 * The observations of the solid's edges under `vec`. `extraMm` widens the spread while a fit is far from its end, and
 * then takes a third of the lines.
 */
function observe(
  photo: Photo,
  layout: CardLayout,
  vec: number[],
  clutter: Clutter,
  extraMm: number,
  jacobian: boolean,
): Observation[] {
  const { lv } = photo,
    { w, h } = lv.luma;
  const point = posePoint(vec, lv.k);
  const moved = jacobian
    ? POSE_STEPS.map((step, j) => {
        const v = vec.slice();
        v[j] += step;
        return posePoint(v, lv.k);
      })
    : [];
  const out: Observation[] = [];
  for (const edge of solidEdges(layout, vec)) {
    const A = point(...edge.a),
      B = point(...edge.b);
    if (!A || !B) continue;
    const L = Math.hypot(B.x - A.x, B.y - A.y);
    if (L < 3) continue;
    // lines at least 3 px apart: closer ones see the same blurred pixels
    let n = Math.max(2, Math.min(edge.n, Math.round(L / 3)));
    if (extraMm > 0) n = Math.max(2, Math.ceil(n / 3));
    let nx = -(B.y - A.y) / L,
      ny = (B.x - A.x) / L;
    const mid = edge.a.map((x, i) => (x + edge.b[i]) / 2) as Point3;
    const M = point(...mid),
      T = point(...(mid.map((x, i) => x + 0.5 * edge.to[i]) as Point3));
    if (!M || !T) continue;
    // px per mm across the edge, along its normal turned to where `sign` is read
    let across = 2 * ((T.x - M.x) * nx + (T.y - M.y) * ny);
    if (across < 0) {
      nx = -nx;
      ny = -ny;
      across = -across;
    }
    // the foot's edges are never narrower than their own spread
    const mm = Math.max(
      Math.hypot(ASSUMED.edgeMm, extraMm),
      edge.kind === 'front' || edge.kind === 'side' ? ASSUMED.footEdgeMm : 0,
    );
    const s = Math.hypot(mm * Math.max(across, 1e-3), ASSUMED.px);
    // four spreads: a feature farther off adds under 1e-3 of one at the edge
    const R = Math.max(4 * s, 3);
    const own = OUTLINE.includes(edge.kind)
      ? (clutter.photo ?? clutter)
      : edge.to[1] && clutter.alongV
        ? clutter.alongV
        : clutter;
    const signed = edge.sign ? 1 : 0;
    const lambda = own.lambda[signed],
      alpha = own.alpha[signed];
    for (let i = 0; i < n; i++) {
      const q = edge.a.map(
        (x, j) => x + ((edge.b[j] - x) * (i + 0.5)) / n,
      ) as Point3;
      const p = point(...q);
      let S = 0,
        mean = 0;
      if (p && p.x > 1 && p.y > 1 && p.x < w - 1 && p.y < h - 1)
        for (const f of features(lv, p.x, p.y, nx, ny, R, edge.sign)) {
          // p_t / p_c of ln(z / gate): uniform over `range` against exponential with rate alpha
          const strength =
            1 / clutter.range / (alpha * (f.z / EDGE_GATE) ** -alpha);
          const r =
            (strength * Math.exp(-(f.t ** 2) / (2 * s * s))) /
            (Math.sqrt(2 * Math.PI) * s * lambda);
          S += r;
          mean += r * f.t;
        }
      const J = moved.map((move, j) => {
        const m = move(...q);
        return p && m
          ? ((m.x - p.x) * nx + (m.y - p.y) * ny) / POSE_STEPS[j] / s
          : 0;
      });
      out.push({
        kind: edge.kind,
        n,
        u: q[0],
        v: q[1],
        S,
        mean: S > 0 ? mean / S : 0,
        s,
        J,
      });
    }
  }
  return out;
}

/**
 * The black foot: a point of it reads nearer the black strips' level than the white ones'. Beside no foot a point is
 * dark or not as likely (stated assumption: the cloth of the photo instruction is dark), so a dark one counts 2 and a
 * bright one 0. Seen from below the face's plane the ledge is hidden.
 */
function footDark(lv: Level, layout: CardLayout, vec: number[]): Observation[] {
  const point = posePoint(vec, lv.k),
    { w, h } = lv.luma,
    { height: H, strips } = layout;
  const at = (u: number, v: number, depth: number) => {
    const p = point(u, v, depth);
    return p && p.x > 1 && p.y > 1 && p.x < w - 1 && p.y < h - 1
      ? sample(lv.luma, p.x, p.y)
      : undefined;
  };
  const level = { black: [] as number[], white: [] as number[] };
  for (const s of strips)
    for (const f of [0.25, 0.4, 0.55, 0.7]) {
      const x = at((s.u0 + s.u1) / 2, H * f, 0);
      if (x !== undefined) level[s.kind].push(x);
    }
  if (!level.black.length || !level.white.length) return [];
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  const mid = (mean(level.black) + mean(level.white)) / 2;
  const above = cameraCentre(vec)[1] < H;
  const columns = strips.flatMap((s, i) => {
    const next = strips[i + 1];
    return [(s.u0 + s.u1) / 2, ...(next ? [(s.u1 + next.u0) / 2] : [])];
  });
  return columns.flatMap((u) => {
    const seen = [
      above ? at(u, H, -CARD.footFront / 2) : undefined,
      at(u, H + CARD.footThickness / 2, -CARD.footFront),
    ].filter((y) => y !== undefined);
    return seen.map((y) => ({
      kind: 'dark' as const,
      n: seen.length,
      u,
      v: H,
      S: y < mid ? 2 : 0,
      mean: 0,
      s: 1,
      J: [],
    }));
  });
}

/** Midpoints of the rule q is integrated by. */
const Q = Array.from({ length: 40 }, (_, i) => (i + 0.5) / 40);

/** Per kind of edge: the log likelihood ratio with q integrated out, and q's posterior mean. */
function byKind(observations: Observation[]) {
  const groups = new Map<Observation['kind'], Observation[]>();
  for (const o of observations) {
    const g = groups.get(o.kind);
    if (g) g.push(o);
    else groups.set(o.kind, [o]);
  }
  const out = new Map<Observation['kind'], { ll: number; q: number }>();
  for (const [kind, os] of groups) {
    const l = Q.map((q) =>
      os.reduce((sum, o) => sum + Math.log(q + (1 - q) * o.S) / o.n, 0),
    );
    const most = Math.max(...l),
      weights = l.map((x) => Math.exp(x - most)),
      total = weights.reduce((a, b) => a + b, 0);
    out.set(kind, {
      ll: most + Math.log(total / Q.length),
      q: weights.reduce((a, b, i) => a + b * Q[i], 0) / total,
    });
  }
  return out;
}

const lensPrior = (lens: Lens, vec: number[]) =>
  lens.mean.reduce(
    (sum, m, i) => sum - ((vec[LENS_AT + i] - m) / lens.sigma[i]) ** 2 / 2,
    0,
  );

const corners3 = ({ width, height }: CardLayout): Point3[] => [
  [0, 0, 0],
  [width, 0, 0],
  [width, height, 0],
  [0, height, 0],
];

/**
 * The score of the pose `vec`: the log likelihood ratio of all edges and the foot, plus the lens's log prior. The
 * clutter is the placement's own (cardEdges.ts `cardClutter`) unless `fixed` gives one: places compared across
 * layouts take the same.
 */
export function cardScore(
  photo: Photo,
  layout: CardLayout,
  vec: number[],
  fixed?: Clutter,
): { total: number; seen: number; residualMm: number } {
  const clutter = fixed ?? cardClutter(photo.lv, layout, vec, photo.clutter);
  const lines = observe(photo, layout, vec, clutter, 0, false);
  const kinds = byKind([...lines, ...footDark(photo.lv, layout, vec)]);
  let total = lensPrior(photo.lens, vec);
  for (const { ll } of kinds.values()) total += ll;
  const point = posePoint(vec, 1);
  // a corner behind the camera: no such card
  if (!corners3(layout).every((c) => point(...c))) total -= 1e3;
  const strips = lines.filter((o) => o.kind === 'b');
  const found = strips.filter((o) => o.S > 1);
  const ms =
    found.reduce((a, o) => a + o.mean ** 2, 0) / Math.max(1, found.length);
  return {
    total,
    seen: strips.length ? found.length / strips.length : 0,
    residualMm: Math.sqrt(ms) / pxPerMm(layout, vec, photo.lv.k),
  };
}

// ---- fit -----------------------------------------------------------------------------------------------

/** The face's own edges, which a fit may be given first: the solid's then cannot pull it away from a near seed. */
const FACE: readonly Observation['kind'][] = [
  'b',
  'end',
  'row',
  'foot',
  'cellfoot',
];

/** Spread added to the edges', mm, narrowed in turn (graduated non-convexity). */
const ANNEAL_MM = [0.8, 0.4, 0.2, 0];
const ITERATIONS = 15;
/** No corner moves by more in one step, mm: less than the narrowest strip, so no step jumps to the next edge. */
const STEP_MM = 2;

export interface FitOptions {
  /** take the face's own edges first, the solid's when the spread is narrow */
  faceFirst?: boolean;
  anneal?: number[];
  /** one clutter throughout (for places compared across layouts) */
  clutter?: Clutter;
}

/**
 * EM on the score (the features' parts are the latent variables) as Gauss-Newton steps on pose and lens, annealed.
 * Of the iterates at the final spread the best-scoring one is kept, so a step that lowers the score is not taken.
 */
export function refinePose(
  photo: Photo,
  layout: CardLayout,
  vec0: number[],
  { faceFirst = false, anneal = ANNEAL_MM, clutter }: FitOptions = {},
): { vec: number[]; cov?: number[][] } {
  const N = POSE_PARAMS,
    { lens, lv } = photo;
  let own = clutter ?? photo.clutter;
  let vec = vec0.slice(),
    cov: number[][] | undefined;
  let best: { score: number; vec: number[]; cov: number[][] } | undefined;
  for (const extra of anneal)
    for (let it = 0; it < ITERATIONS; it++) {
      if (!it && !clutter && !extra)
        own = cardClutter(lv, layout, vec, photo.clutter);
      let lines = observe(photo, layout, vec, own, extra, true);
      if (faceFirst && extra >= 0.4)
        lines = lines.filter((o) => FACE.includes(o.kind));
      const kinds = byKind(lines);
      let score = lensPrior(lens, vec);
      for (const { ll } of kinds.values()) score += ll;
      const A = Array.from({ length: N }, () => new Array<number>(N).fill(0)),
        b = new Array<number>(N).fill(0);
      for (const o of lines) {
        const q = kinds.get(o.kind)!.q;
        // the chance that one of the line's features is the edge
        const w = ((1 - q) * o.S) / (q + (1 - q) * o.S) / o.n;
        if (!(w > 0)) continue;
        for (let i = 0; i < N; i++) {
          b[i] += (w * o.J[i] * o.mean) / o.s;
          for (let j = 0; j < N; j++) A[i][j] += w * o.J[i] * o.J[j];
        }
      }
      for (let i = 0; i < 3; i++) {
        const at = LENS_AT + i,
          precision = 1 / lens.sigma[i] ** 2;
        A[at][at] += precision;
        b[at] += precision * (lens.mean[i] - vec[at]);
      }
      // inverted with a unit diagonal: the parameters' units differ by orders of magnitude
      const scale = A.map((r, i) => Math.sqrt(r[i]) || 1);
      const inverse = invert(
        A.map((r, i) =>
          r.map((x, j) => x / scale[i] / scale[j] + (i === j ? 1e-9 : 0)),
        ),
      );
      if (!inverse) break;
      cov = inverse.map((r, i) => r.map((x, j) => x / scale[i] / scale[j]));
      if (!extra && (!best || score > best.score)) best = { score, vec, cov };
      const step = cov.map((r) => r.reduce((sum, x, j) => sum + x * b[j], 0));
      const mm = pxPerMm(layout, vec, lv.k),
        from = posePoint(vec, lv.k),
        to = posePoint(
          vec.map((x, i) => x + step[i]),
          lv.k,
        );
      if (!Number.isFinite(mm)) break;
      let most = 0;
      for (const c of corners3(layout)) {
        const p = from(...c),
          q = to(...c);
        most = Math.max(
          most,
          p && q ? Math.hypot(p.x - q.x, p.y - q.y) / mm : Infinity,
        );
      }
      const f = Math.min(1, STEP_MM / most);
      vec = vec.map((x, i) => x + step[i] * f);
      if (most < (extra ? 0.03 : 0.005)) break;
    }
  return best ? { vec: best.vec, cov: best.cov } : { vec, cov };
}

/**
 * ln of the prior volume the fit keeps (Laplace): the pose's prior density at `vec` times (2 pi)^(6/2) and the root
 * of the determinant of the pose's covariance. Prior: any rotation (Haar measure), the card's place uniform in the
 * picture, its distance log-uniform down to the smallest card searched. The lens's Gaussian prior is in the score, its
 * normalisation here.
 */
function logVolume(photo: Photo, vec: number[], cov: number[][]): number {
  const M = cov.map((r) => r.slice()),
    n = M.length,
    scale = M.map((r, i) => Math.sqrt(r[i]));
  let logDet = 0;
  for (let i = 0; i < n; i++) {
    logDet += 2 * Math.log(scale[i]);
    for (let j = 0; j < n; j++) M[i][j] /= scale[i] * scale[j];
  }
  for (let i = 0; i < n; i++) {
    const d = Math.max(M[i][i], 1e-12);
    logDet += Math.log(d);
    for (let r = i + 1; r < n; r++) {
      const f = M[r][i] / d;
      for (let k = i; k < n; k++) M[r][k] -= f * M[i][k];
    }
  }
  const angle = Math.hypot(vec[0], vec[1], vec[2]),
    f = Math.exp(vec[LENS_AT]),
    distance = vec[5];
  const rotation =
    (angle < 1e-3 ? 1 : (2 * (1 - Math.cos(angle))) / angle ** 2) /
    (8 * Math.PI ** 2);
  const translation =
    f ** 2 /
    (distance ** 2 * photo.width * photo.height) /
    (distance * Math.log(1 / photo.minFraction));
  return (
    Math.log(rotation) +
    Math.log(translation) +
    3 * Math.log(2 * Math.PI) +
    logDet / 2 -
    photo.lens.sigma.reduce((sum, s) => sum + Math.log(s), 0)
  );
}

/** `vec0` fitted to the photo, with its evidence. */
export function fitPlace(
  photo: Photo,
  layout: CardLayout,
  vec0: number[],
  options: FitOptions = {},
): Place {
  const { vec, cov } = refinePose(photo, layout, vec0, options);
  const { total, seen, residualMm } = cardScore(
    photo,
    layout,
    vec,
    options.clutter,
  );
  const ev = cov
    ? total +
      logVolume(photo, vec, cov) +
      logCameraAbove(vec, cov, layout.height)
    : -Infinity;
  return {
    layout,
    vec,
    cov,
    ev: Number.isFinite(ev) ? ev : -1e4,
    seen,
    residualMm,
  };
}

// ---- how sure ------------------------------------------------------------------------------------------

/** Draws of the Monte Carlo of `shareWithin`: a standard error of 0.01 at a share of 0.95. */
const DRAWS = 400;

/**
 * Share of the fit's Gaussian (mean `vec`, covariance `cov`) with all four face corners within `tolMm` of the
 * reported ones. Monte Carlo with fixed draws, so a photo reads the same every time.
 */
export function shareWithin(
  { layout, vec, cov }: Pick<Place, 'layout' | 'vec' | 'cov'>,
  tolMm: number,
): number {
  if (!cov) return 0;
  const corners = corners3(layout),
    point = posePoint(vec, 1),
    at = corners.map((c) => point(...c));
  const mm = pxPerMm(layout, vec, 1);
  if (at.some((p) => !p) || !Number.isFinite(mm)) return 0;
  // derivative of each corner (mm of card in the picture) by each parameter
  const J = POSE_STEPS.map((step, j) => {
    const v = vec.slice();
    v[j] += step;
    const moved = posePoint(v, 1);
    return corners.flatMap((c, i) => {
      const p = at[i]!,
        q = moved(...c) ?? p;
      return [(q.x - p.x) / step / mm, (q.y - p.y) / step / mm];
    });
  });
  // Cholesky factor of the correlation matrix
  const N = vec.length,
    scale = cov.map((r, i) => Math.sqrt(r[i])),
    L = Array.from({ length: N }, () => new Array<number>(N).fill(0));
  for (let i = 0; i < N; i++)
    for (let j = 0; j <= i; j++) {
      let s = cov[i][j] / scale[i] / scale[j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      L[i][j] = i === j ? Math.sqrt(Math.max(s, 1e-12)) : s / L[j][j];
    }
  let seed = 12345,
    inside = 0;
  const uniform = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  const normal = () =>
    Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform());
  for (let t = 0; t < DRAWS; t++) {
    const z = Array.from({ length: N }, normal),
      d = L.map((r, i) => scale[i] * r.reduce((s, x, j) => s + x * z[j], 0));
    const all = [0, 1, 2, 3].every((c) => {
      let x = 0,
        y = 0;
      for (let j = 0; j < N; j++) {
        x += J[j][2 * c] * d[j];
        y += J[j][2 * c + 1] * d[j];
      }
      return Math.hypot(x, y) <= tolMm;
    });
    if (all) inside++;
  }
  return inside / DRAWS;
}

/**
 * ln odds, per cell [row][column], that the cell is seen rather than covered, from the lines of its own sides (a
 * covered side reads as clutter). One observation per side. A cell covered only in part reads as seen.
 */
export function cellOdds(
  photo: Photo,
  { layout, vec }: Pick<Place, 'layout' | 'vec'>,
): number[][] {
  const clutter = cardClutter(photo.lv, layout, vec, photo.clutter);
  const lines = observe(photo, layout, vec, clutter, 0, false),
    kinds = byKind(lines);
  const rows = layout.rows ?? 1,
    h = layout.height / rows,
    { strips } = layout;
  const side = (of: (o: Observation) => boolean) => {
    const own = lines.filter(of);
    if (!own.length) return 0;
    return (
      own.reduce((sum, o) => {
        const q = kinds.get(o.kind)!.q;
        return sum + Math.log(q + (1 - q) * o.S);
      }, 0) / own.length
    );
  };
  return Array.from({ length: rows }, (_, r) =>
    strips.slice(0, -1).map((s, c) => {
      const u0 = s.u1,
        u1 = strips[c + 1].u0,
        v0 = r * h,
        v1 = v0 + h;
      const beside = (u: number) =>
        side((o) => o.kind === 'b' && o.u === u && o.v > v0 && o.v < v1);
      const between = (kind: EdgeKind) =>
        side(
          (o) =>
            o.kind === kind &&
            o.u > u0 &&
            o.u < u1 &&
            (kind !== 'row' ||
              Math.abs(o.v - v0) < 1e-6 ||
              Math.abs(o.v - v1) < 1e-6),
        );
      return (
        beside(u0) +
        beside(u1) +
        between('row') +
        (r === rows - 1 ? between('cellfoot') : 0)
      );
    }),
  );
}

/** The card with `left` more columns at its left and `right` at its right (negative: fewer), and its origin's move. */
export function resized(
  layout: CardLayout,
  left: number,
  right: number,
): { layout: CardLayout; du: number } | undefined {
  let strips = layout.strips.map((s) => ({ ...s }));
  const gap = strips[1].u0 - strips[0].u1;
  const width = { black: 0, white: 0 };
  for (const s of strips) width[s.kind] = s.u1 - s.u0;
  // the strips alternate
  const next = (k: 'black' | 'white') => (k === 'black' ? 'white' : 'black');
  for (let i = 0; i < left; i++) {
    const kind = next(strips[0].kind),
      u1 = strips[0].u0 - gap;
    strips.unshift({ kind, u0: u1 - width[kind], u1 });
  }
  for (let i = 0; i < right; i++) {
    const last = strips[strips.length - 1],
      kind = next(last.kind),
      u0 = last.u1 + gap;
    strips.push({ kind, u0, u1: u0 + width[kind] });
  }
  if (left < 0) strips = strips.slice(-left);
  if (right < 0) strips = strips.slice(0, right);
  if (strips.length < 2) return undefined;
  const du = strips[0].u0;
  strips = strips.map((s) => ({ ...s, u0: s.u0 - du, u1: s.u1 - du }));
  return {
    layout: { ...layout, strips, width: strips[strips.length - 1].u1 },
    du,
  };
}
