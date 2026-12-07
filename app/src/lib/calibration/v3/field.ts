// Numerics of the illumination field (robust-photo pipeline, step (a)): a log-linear model of the light on the white
// pins, fitted by Huber IRLS, with the order chosen by leave-one-pin-out.
//
// Model: log(W reading) = c_group + shape(u, z), with u = position along the piece in [-1, 1] and z the window height.
// Groups are the surfaces that have their own scale (T: pinTop, pinRoofT; F: the pinLow/pinMid grid, pinRoofF).

/** One white-pin window: log luminance, position, height, group and the pin it belongs to. */
export interface FieldObs {
  y: number;
  u: number;
  z: number;
  group: number;
  pin: number;
  /** F only: the window is on a wall (the z terms apply); roofs and tops carry no z terms. */
  wall: boolean;
}

/** Shape terms of a field order. */
export type FieldOrder = 'const' | 'lin' | 'quad' | 'linZ' | 'quadZ' | 'quadZu';

const TERMS: Record<FieldOrder, ('u' | 'uu' | 'z' | 'uz')[]> = {
  const: [],
  lin: ['u'],
  quad: ['u', 'uu'],
  linZ: ['u', 'z'],
  quadZ: ['u', 'uu', 'z'],
  quadZu: ['u', 'uu', 'z', 'uz'],
};

export const ORDERS: Record<'T' | 'F', FieldOrder[]> = {
  T: ['const', 'lin', 'quad'],
  F: ['linZ', 'quadZ', 'quadZu'],
};

const termValue = (t: 'u' | 'uu' | 'z' | 'uz', o: FieldObs): number =>
  t === 'u'
    ? o.u
    : t === 'uu'
      ? o.u * o.u
      : o.wall
        ? t === 'z'
          ? o.z
          : o.u * o.z
        : 0;

/** Solve the symmetric positive system A x = b (Gaussian elimination, tiny ridge). */
function solveSym(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let i = 0; i < n; i++) M[i][i] += 1e-9;
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++)
      if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    const d = M[c][c] || 1e-12;
    for (let r = c + 1; r < n; r++) {
      const f = M[r][c] / d;
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i--) {
    let s = M[i][n];
    for (let k = i + 1; k < n; k++) s -= M[i][k] * x[k];
    x[i] = s / (M[i][i] || 1e-12);
  }
  return x;
}

export interface FieldFit {
  order: FieldOrder;
  groups: number;
  /** Group scales (log), then the shape coefficients in the order of TERMS[order]. */
  scale: number[];
  shape: number[];
  /** Huber weights of the observations (1 = fully trusted). */
  weights: number[];
  /** Robust residual scale of the fit, relative. */
  resScale: number;
}

const row = (o: FieldObs, order: FieldOrder, groups: number): number[] => {
  const r = new Array<number>(groups).fill(0);
  r[o.group] = 1;
  for (const t of TERMS[order]) r.push(termValue(t, o));
  return r;
};

/** Number of free parameters of an order. */
export const nParams = (order: FieldOrder, groups: number): number =>
  groups + TERMS[order].length;

const HUBER = 1.345;
const SCALE_FLOOR = 0.004;

/** Huber IRLS fit of one order (undefined when under-determined). */
export function fitOrder(
  obs: FieldObs[],
  order: FieldOrder,
  groups: number,
): FieldFit | undefined {
  const p = nParams(order, groups);
  if (obs.length < p + 1) return undefined;
  const X = obs.map((o) => row(o, order, groups));
  let w = obs.map(() => 1);
  let beta = new Array<number>(p).fill(0);
  let scale = SCALE_FLOOR;
  for (let it = 0; it < 30; it++) {
    const A = Array.from({ length: p }, () => new Array<number>(p).fill(0));
    const b = new Array<number>(p).fill(0);
    X.forEach((x, i) => {
      for (let a = 0; a < p; a++) {
        b[a] += w[i] * x[a] * obs[i].y;
        for (let c = 0; c < p; c++) A[a][c] += w[i] * x[a] * x[c];
      }
    });
    beta = solveSym(A, b);
    const res = X.map(
      (x, i) => obs[i].y - x.reduce((s, v, a) => s + v * beta[a], 0),
    );
    const sorted = res.map(Math.abs).sort((a, c) => a - c);
    // robust scale from the median absolute residual, corrected for the fitted dimension
    const mad = sorted[sorted.length >> 1] / 0.6745;
    const dof = Math.max(1, obs.length - p);
    scale = Math.max(SCALE_FLOOR, mad * Math.sqrt(obs.length / dof));
    const nw = res.map((r) =>
      Math.abs(r) <= HUBER * scale ? 1 : (HUBER * scale) / Math.abs(r),
    );
    const change = nw.reduce((s, v, i) => s + Math.abs(v - w[i]), 0);
    w = nw;
    if (change < 1e-6) break;
  }
  return {
    order,
    groups,
    scale: beta.slice(0, groups),
    shape: beta.slice(groups),
    weights: w,
    resScale: scale,
  };
}

/** log field shape at a position (without the group scale). */
export function shapeAt(
  fit: { order: FieldOrder; shape: number[] },
  u: number,
  z: number,
  wall: boolean,
): number {
  const o: FieldObs = { y: 0, u, z, group: 0, pin: -1, wall };
  return TERMS[fit.order].reduce(
    (s, t, i) => s + fit.shape[i] * termValue(t, o),
    0,
  );
}

export interface FieldChoice {
  fit: FieldFit;
  /** Leave-one-pin-out RMS of the relative prediction error of the chosen order (the sigma of the field). */
  loo: number;
  /**
   * Sigma of the field as the reference of a new window: the LOO error contains the left-out pin's own noise and
   * glare, which the reference does not have; the fitted field carries only its leverage share, f / (1 + f)
   * with f = parameters per pin.
   */
  sigmaRef: number;
  /** LOO RMS of every order that could be tried. */
  tried: Partial<Record<FieldOrder, number>>;
  nPins: number;
}

/** Leave-one-pin-out residual of every window (in the order of `obs`), or undefined. */
export function looResiduals(
  obs: FieldObs[],
  order: FieldOrder,
  groups: number,
): number[] | undefined {
  const out = new Array<number>(obs.length).fill(0);
  for (const pin of new Set(obs.map((o) => o.pin))) {
    const train = obs.filter((o) => o.pin !== pin);
    if (new Set(train.map((o) => o.group)).size < groups) return undefined;
    const f = fitOrder(train, order, groups);
    if (!f) return undefined;
    obs.forEach((o, i) => {
      if (o.pin === pin)
        out[i] = o.y - (f.scale[o.group] + shapeAt(f, o.u, o.z, o.wall));
    });
  }
  return out;
}

/** Leave-one-pin-out RMS (relative, over all windows of the left-out pins) of an order, or undefined. */
function looRms(
  obs: FieldObs[],
  order: FieldOrder,
  groups: number,
): number | undefined {
  const pins = [...new Set(obs.map((o) => o.pin))];
  let s = 0,
    n = 0;
  for (const pin of pins) {
    const train = obs.filter((o) => o.pin !== pin);
    // every group must stay represented
    if (new Set(train.map((o) => o.group)).size < groups) return undefined;
    const f = fitOrder(train, order, groups);
    if (!f) return undefined;
    for (const o of obs.filter((q) => q.pin === pin)) {
      const pred = f.scale[o.group] + shapeAt(f, o.u, o.z, o.wall);
      s += (o.y - pred) ** 2;
      n++;
    }
  }
  return n ? Math.sqrt(s / n) : undefined;
}

/** The reference sigma from a LOO RMS: sqrt(f / (1 + f)) of it, f = parameters per pin (at most 2). */
export const refSigma = (loo: number, params: number, pins: number): number => {
  const f = Math.min(2, params / Math.max(1, pins));
  return Math.max(0.004, loo * Math.sqrt(f / (1 + f)));
};

/**
 * Fit the field with the order chosen by leave-one-pin-out. With fewer than 4 white pins, the lowest-order shape
 * with a position term (linear) is used and the field sigma has the prior floor `priorSigma` (2%); with fewer than
 * 3, a constant.
 */
export function chooseField(
  obs: FieldObs[],
  photo: 'T' | 'F',
  groups: number,
  priorSigma = 0.02,
): FieldChoice | undefined {
  const nPins = new Set(obs.map((o) => o.pin)).size;
  const orders = ORDERS[photo];
  const tried: Partial<Record<FieldOrder, number>> = {};
  if (nPins < 4) {
    const order: FieldOrder =
      nPins >= 3
        ? orders[photo === 'T' ? 1 : 0]
        : photo === 'T'
          ? 'const'
          : 'linZ';
    // F with so few pins: the z term is the only way to separate the two heights; keep it, drop the position term
    const fit =
      fitOrder(obs, order, groups) ?? fitOrder(obs, orders[0], groups);
    if (!fit) return undefined;
    const loo = looRms(obs, fit.order, groups);
    tried[fit.order] = loo;
    const l = Math.max(priorSigma, loo ?? priorSigma);
    return { fit, loo: l, sigmaRef: l, tried, nPins };
  }
  let best: { order: FieldOrder; loo: number } | undefined;
  for (const order of orders) {
    const loo = looRms(obs, order, groups);
    if (loo === undefined) continue;
    tried[order] = loo;
    // prefer the lower order unless the higher one is clearly better (5%)
    if (!best || loo < best.loo * 0.95) best = { order, loo };
  }
  if (!best) return undefined;
  const fit = fitOrder(obs, best.order, groups);
  if (!fit) return undefined;
  return {
    fit,
    loo: Math.max(0.004, best.loo),
    sigmaRef: refSigma(best.loo, nParams(best.order, groups), nPins),
    tried,
    nPins,
  };
}
