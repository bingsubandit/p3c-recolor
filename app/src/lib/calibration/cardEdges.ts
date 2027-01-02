// What the card finder's score (cardScore.ts) looks at: the visible edges of the card as a solid, the edge features
// of the photo on a line across such an edge, and how often a line of the photo has a feature that is no edge of the
// card (the clutter).
import { CARD } from './cardGeometry';
import { cameraCentre, posePoint } from './cardPose';

export interface Gray {
  w: number;
  h: number;
  d: Float32Array;
}

export interface Level {
  /** colour planes (R, G, B), lightly blurred */
  g: Gray[];
  /**
   * the same planes in linear light, resampled and blurred in linear light (an optical blur and an area average
   * both mix radiances, not the gamma-encoded values), used to localise an edge
   */
  gl: Gray[];
  luma: Gray;
  /** level px per original px */
  k: number;
  /** photo-wide noise sigma of the edge difference at each baseline (levels of 0..255) */
  noise: number[];
}

/** The part of a card's plan the finder needs (a CardPlan satisfies it). */
export interface CardLayout {
  width: number;
  height: number;
  strips: { kind: 'black' | 'white'; u0: number; u1: number }[];
  /** rows of cells (a CardPlan has it; absent: one row) */
  rows?: number;
}

/** Edge-difference baselines, px: a sharp edge shows over one pixel, a defocused one over three. */
export const BASES = [1, 3];
/** An edge is a difference above 3 noise sigmas: noise alone passes it once in several hundred samples. */
export const EDGE_GATE = 3;

/** Bilinear sample; pixel centres at +0.5. */
export function sample(g: Gray, x: number, y: number): number {
  const fx = Math.min(g.w - 1, Math.max(0, x - 0.5)),
    fy = Math.min(g.h - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx),
    y0 = Math.floor(fy);
  const x1 = Math.min(g.w - 1, x0 + 1),
    y1 = Math.min(g.h - 1, y0 + 1);
  const ax = fx - x0,
    ay = fy - y0;
  const d = g.d,
    w = g.w;
  return (
    (d[y0 * w + x0] * (1 - ax) + d[y0 * w + x1] * ax) * (1 - ay) +
    (d[y1 * w + x0] * (1 - ax) + d[y1 * w + x1] * ax) * ay
  );
}

// ---- the solid's edges ---------------------------------------------------------------------------------

/** card mm: u along the face, v down it, w into the wall */
export type Point3 = [number, number, number];

/** Which part of the card an edge belongs to. Each kind has its own chance of not being seen. */
export type EdgeKind =
  /** a side of a strip inside the face */
  | 'b'
  /** the card's left or right end (its back edge where the cheek is in sight) */
  | 'end'
  /** a strip's side continued over the top face */
  | 'topedge'
  /** the silhouette's top */
  | 'top'
  /** the face's lower end at a white strip, and below a cell */
  | 'foot'
  | 'cellfoot'
  | 'row'
  /** the foot's front edge and its two ends */
  | 'front'
  | 'side';

export interface Edge {
  kind: EdgeKind;
  a: Point3;
  b: Point3;
  /** the direction across the edge in which `sign` is read */
  to: Point3;
  /** sign of dI along `to`; 0: either */
  sign: number;
  /** measurement lines along the edge, before the limit by its length in the picture */
  n: number;
}

/**
 * Sampling: one measurement line per 1.5 mm of edge. The weight of an edge does not depend on it (cardScore.ts: one
 * observation per edge); it only sets how finely the edge is integrated.
 */
const LINE_EVERY_MM = 1.5;

/**
 * A column this close to the card's middle (its own middle) has the front tab before it: the tab's half width and an
 * assumed 2 mm margin.
 */
const TAB_CLEAR_MM = CARD.tabWide / 2 + 2;

/**
 * The edges of the solid that the camera of pose `p` sees and whose two sides differ. A cheek in sight (`w` = depth at
 * that end) moves the visible outline to its back edge: black cheek beside black end strip is no edge. Lines stay
 * clear of the corners and crossings, where two edges meet.
 */
export function solidEdges(layout: CardLayout, p: number[]): Edge[] {
  const { width: W, height: H, strips } = layout;
  const D = CARD.depth,
    rows = layout.rows ?? 1;
  const eye = cameraCentre(p);
  const above = eye[1] < 0,
    left = eye[0] < 0,
    right = eye[0] > W;
  const edges: Edge[] = [];
  const along = Math.max(4, Math.round(H / LINE_EVERY_MM));
  const clear = 0.04 * H;
  for (const s of strips) {
    const dark = s.kind === 'black' ? -1 : 1;
    for (const [u, sign] of [
      [s.u0, dark],
      [s.u1, -dark],
    ]) {
      const end = u === 0 || u === W;
      const w = (u === 0 && left) || (u === W && right) ? D : 0;
      edges.push({
        kind: end ? 'end' : 'b',
        a: [u, clear, w],
        b: [u, H - clear, w],
        to: [1, 0, 0],
        sign: end ? 0 : sign,
        n: along,
      });
      if (above && !end)
        edges.push({
          kind: 'topedge',
          a: [u, 0, 0.6],
          b: [u, 0, D - 0.6],
          to: [1, 0, 0],
          sign,
          n: 4,
        });
    }
  }
  const columns = strips.flatMap((s, i) => {
    const next = strips[i + 1];
    const strip = { u0: s.u0, u1: s.u1, kind: s.kind as string };
    return next ? [strip, { u0: s.u1, u1: next.u0, kind: 'cell' }] : [strip];
  });
  /** across a column, clear of the strip sides: the middle 70 % */
  const across = (
    kind: EdgeKind,
    { u0, u1 }: { u0: number; u1: number },
    v: number,
    w: number,
    sign: number,
  ): Edge => ({
    kind,
    a: [u0 + 0.15 * (u1 - u0), v, w],
    b: [u1 - 0.15 * (u1 - u0), v, w],
    to: [0, 1, 0],
    sign,
    n: Math.max(3, Math.round((u1 - u0) / LINE_EVERY_MM)),
  });
  for (const c of columns) {
    edges.push(across('top', c, 0, above ? D : 0, 0));
    // white gets darker into the black foot; a black strip has no edge into it
    if (c.kind !== 'black')
      edges.push(across(c.kind === 'white' ? 'foot' : 'cellfoot', c, H, 0, -1));
    if (c.kind === 'cell')
      for (let r = 1; r < rows; r++)
        edges.push(across('row', c, (H * r) / rows, 0, 0));
    const front = across(
      'front',
      c,
      H + CARD.footThickness,
      -CARD.footFront,
      0,
    );
    // no front edge where the front tab sticks out of it
    if (Math.abs((c.u0 + c.u1) / 2 - W / 2) > TAB_CLEAR_MM) edges.push(front);
  }
  for (const u of [-CARD.footSide, W + CARD.footSide])
    edges.push({
      kind: 'side',
      a: [u, H + 0.2, -CARD.footFront],
      b: [u, H + CARD.footThickness - 0.2, -CARD.footFront],
      to: [1, 0, 0],
      sign: 0,
      n: 3,
    });
  return edges;
}

// ---- features on a line --------------------------------------------------------------------------------

export interface Feature {
  /** px from the line's middle along its direction */
  t: number;
  /** strength, noise sigmas */
  z: number;
}

const STEP = 0.5;
const HALVES = BASES.map((b) => Math.round(b / 2 / STEP));

/**
 * The edge features on the line of half length `R` px through (x, y) along the unit vector (nx, ny): the local maxima
 * above the gate of the edge difference (the best colour channel and baseline, in noise sigmas), each localised in
 * linear light as in alignStage (cardDetectV2.ts). `sign` 0: a difference of either sign.
 */
export function features(
  lv: Level,
  x: number,
  y: number,
  nx: number,
  ny: number,
  R: number,
  sign: number,
): Feature[] {
  const n = Math.ceil(R / STEP),
    margin = HALVES[HALVES.length - 1],
    len = 2 * (n + margin) + 1;
  const planes = [
    new Float64Array(len),
    new Float64Array(len),
    new Float64Array(len),
  ];
  const { w, h } = lv.g[0];
  const [g0, g1, g2] = [lv.g[0].d, lv.g[1].d, lv.g[2].d];
  const [p0, p1, p2] = planes;
  for (let i = 0; i < len; i++) {
    const t = (i - n - margin) * STEP;
    const fx = Math.min(w - 1.001, Math.max(0, x + nx * t - 0.5)),
      fy = Math.min(h - 1.001, Math.max(0, y + ny * t - 0.5));
    const x0 = fx | 0,
      y0 = fy | 0,
      ax = fx - x0,
      ay = fy - y0,
      k = y0 * w + x0;
    const a = (1 - ax) * (1 - ay),
      b = ax * (1 - ay),
      c = (1 - ax) * ay,
      d = ax * ay;
    p0[i] = g0[k] * a + g0[k + 1] * b + g0[k + w] * c + g0[k + w + 1] * d;
    p1[i] = g1[k] * a + g1[k + 1] * b + g1[k + w] * c + g1[k + w + 1] * d;
    p2[i] = g2[k] * a + g2[k + 1] * b + g2[k + w] * c + g2[k + w + 1] * d;
  }
  const response = new Float64Array(2 * n + 1),
    channel = new Uint8Array(2 * n + 1),
    base = new Uint8Array(2 * n + 1);
  for (let i = 0; i <= 2 * n; i++) {
    let best = -Infinity;
    for (let c = 0; c < 3; c++)
      for (let b = 0; b < BASES.length; b++) {
        const q = planes[c],
          half = HALVES[b],
          d = q[i + margin + half] - q[i + margin - half];
        const z = (sign ? sign * d : Math.abs(d)) / lv.noise[b];
        if (z > best) {
          best = z;
          channel[i] = c;
          base[i] = b;
        }
      }
    response[i] = best;
  }
  const out: Feature[] = [];
  for (let i = 1; i < 2 * n; i++) {
    const z = response[i];
    if (!(z > EDGE_GATE && z > response[i - 1] && z >= response[i + 1]))
      continue;
    const c = channel[i],
      half = HALVES[base[i]],
      q = planes[c];
    const polarity =
      Math.sign(q[i + margin + half] - q[i + margin - half]) || 1;
    const linear = (k: number) =>
      sample(lv.gl[c], x + nx * k * STEP, y + ny * k * STEP);
    const f = (k: number) => polarity * (linear(k + half) - linear(k - half));
    let k0 = i - n;
    for (let k = i - n - 2 * half; k <= i - n + 2 * half; k++)
      if (f(k) > f(k0)) k0 = k;
    const a = f(k0 - 1),
      b = f(k0),
      e = f(k0 + 1),
      den = a - 2 * b + e;
    out.push({
      t: k0 * STEP + (den < 0 ? (STEP * 0.5 * (a - e)) / den : 0),
      z,
    });
  }
  return out;
}

// ---- clutter -------------------------------------------------------------------------------------------

export interface Clutter {
  /** features per px of line that are no edge of the card: of either sign, and of one given sign */
  lambda: [number, number];
  /** exponent of the power law of their strength above the gate, likewise */
  alpha: [number, number];
  /** ln of the range of strengths, gate to full scale: a card edge's strength is log-uniform over it */
  range: number;
  /** `lambda` and `alpha` for lines along v, where they are measured apart */
  alongV?: { lambda: [number, number]; alpha: [number, number] };
  /** the whole photo's, kept beside a placement's own */
  photo?: Clutter;
}

/**
 * The clutter of the photo, on 768 lines of 20 px on a lattice, their directions a golden angle apart. Rates and
 * exponents are the maximum likelihood estimates (Poisson; Pareto) with one pseudo-observation.
 */
export function photoClutter(lv: Level): Clutter {
  const { w, h } = lv.luma,
    R = 10;
  const [either, one] = [0, 1].map((sign) => {
    let n = 0,
      length = 0,
      logs = 0,
      k = 0;
    for (let gy = 0; gy < 24; gy++)
      for (let gx = 0; gx < 32; gx++, k++) {
        const x = ((gx + 0.5) * w) / 32,
          y = ((gy + 0.5) * h) / 24,
          a = k * 2.399963;
        if (x < R || y < R || x > w - R || y > h - R) continue;
        for (const f of features(lv, x, y, Math.cos(a), Math.sin(a), R, sign)) {
          n++;
          logs += Math.log(f.z / EDGE_GATE);
        }
        length += 2 * R;
      }
    return {
      lambda: (n + 1) / (length + 1),
      alpha: (n + 1) / (logs + 1),
    };
  });
  return {
    lambda: [either.lambda, one.lambda],
    alpha: [either.alpha, one.alpha],
    range: Math.log(255 / Math.min(...lv.noise) / EDGE_GATE),
  };
}

/** Kept clear of a cell's sides, mm: more than the finder's tolerance and the blur of the side's edge. */
const CELL_MARGIN_MM = 1.5;

/**
 * The clutter where the placement `p` has its plain cells, on lines along u and along v: what texture is left on the
 * card itself. The photo's rate enters as a prior worth one observation; a feature of a given sign is taken as half of
 * all (either sign is as likely), and the strengths stay the photo's.
 */
export function cardClutter(
  lv: Level,
  layout: CardLayout,
  p: number[],
  photo: Clutter,
): Clutter {
  const point = posePoint(p, lv.k),
    { strips } = layout,
    rows = layout.rows ?? 1,
    rowHeight = layout.height / rows,
    { w, h } = lv.luma;
  const seen = [
    { n: 0, length: 0 },
    { n: 0, length: 0 },
  ];
  const line = (a: Point3, b: Point3, axis: number) => {
    const A = point(...a),
      B = point(...b);
    if (!A || !B) return;
    const x = (A.x + B.x) / 2,
      y = (A.y + B.y) / 2,
      L = Math.hypot(B.x - A.x, B.y - A.y);
    if (L < 4 || x < 1 || y < 1 || x > w - 1 || y > h - 1) return;
    seen[axis].n += features(
      lv,
      x,
      y,
      (B.x - A.x) / L,
      (B.y - A.y) / L,
      L / 2,
      0,
    ).length;
    seen[axis].length += L;
  };
  for (let i = 0; i + 1 < strips.length; i++)
    for (let r = 0; r < rows; r++) {
      const u0 = strips[i].u1 + CELL_MARGIN_MM,
        u1 = strips[i + 1].u0 - CELL_MARGIN_MM,
        v0 = r * rowHeight + CELL_MARGIN_MM,
        v1 = (r + 1) * rowHeight - CELL_MARGIN_MM;
      for (const f of [0.1, 0.5, 0.9]) {
        const v = v0 + f * (v1 - v0),
          u = u0 + f * (u1 - u0);
        line([u0, v, 0], [u1, v, 0], 0);
        line([u, v0, 0], [u, v1, 0], 1);
      }
    }
  const [alongU, alongV] = seen.map(({ n, length }) => {
    const lambda = (1 + n) / (1 / photo.lambda[0] + length),
      alpha = photo.alpha[0];
    return {
      lambda: [lambda, lambda / 2] as [number, number],
      alpha: [alpha, alpha] as [number, number],
    };
  });
  return { ...alongU, alongV, range: photo.range, photo };
}
