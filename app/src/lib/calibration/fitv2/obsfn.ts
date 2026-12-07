// The observation function of plan section 2.2 (WS7): predicts a sample and its K and W references with the same
// model and camera, normalises the measured sample onto the same footing, and returns the Lab residual with its
// derivatives w.r.t. the primitive quantities (predictions, tone curve, sheen, gain, offset). The engine chains
// those to the model and nuisance parameters.
//
//   h(x)    = max(x, eps)^gamma                        tone curve of the photo
//   q_pred  = (h(Rx+sx) - h(RK+sK)) / (h(RW+sW) - h(RK+sK))
//   q_meas  = (rawx - rawK) / (rawW - rawK)            gain and offset cancel
//   v_pred  = RK + q_pred (RW - RK)      v_meas = RK + q_meas (RW - RK)
//   r       = (Lab(v_pred) - Lab(v_meas)) / sigma
//
// Without references (single-point fallback) the comparison is in the raw domain:
//   r = (Lab(gain h(Rx+sx) + offset) - Lab(rawx)) / sigma
import type { Lab, RGB } from '../../color';
import { linToLab } from '../../color';

const EPS = 1e-6;

/** Primitive indices: Rx 0-2, RK 3-5, RW 6-8, gamma 9, sx 10, sK 11, sW 12, gain 13-15, offset 16-18. */
export const NPRIM = 19;
export const P = {
  Rx: 0,
  RK: 3,
  RW: 6,
  gamma: 9,
  sx: 10,
  sK: 11,
  sW: 12,
  gain: 13,
  off: 16,
} as const;

/**
 * Robust likelihood of one observation (its 3 Lab residuals over sigma, norm s): residual and Jacobian rows are
 * scaled by sqrt(w(s)), the iteratively reweighted least-squares form. 'huber': w = min(1, k / s). 'student':
 * Student-t with nu degrees of freedom, w = nu / (nu + s^2) (1 at s = 0). 'none': plain least squares.
 */
export type RobustLoss =
  | { kind: 'none' }
  | { kind: 'huber'; k: number }
  | { kind: 'student'; nu: number };

/** The loss the fit uses. Default 'none' until Huber or Student-t is chosen on the design family (not yet done). */
let loss: RobustLoss = { kind: 'none' };
export const setRobustLoss = (l: RobustLoss): void => {
  loss = l;
};
export const getRobustLoss = (): RobustLoss => loss;

export const lossWeight = (l: RobustLoss, s: number): number =>
  l.kind === 'huber'
    ? s <= l.k
      ? 1
      : l.k / s
    : l.kind === 'student'
      ? l.nu / (l.nu + s * s)
      : 1;

export interface ObsInputs {
  raw: RGB;
  refRaw?: { k: RGB; w: RGB };
  sigma: number;
  /** Predicted linear colours of the sample and its references. */
  Rx: RGB;
  RK?: RGB;
  RW?: RGB;
  gamma: number;
  sx: number;
  sK: number;
  sW: number;
  gain: RGB;
  offset: RGB;
}

export interface ObsOut {
  /** Residual, Lab components over sigma. */
  r: [number, number, number];
  /** dr_k / d primitive: 3 x NPRIM, row-major. */
  dr: Float64Array;
  labPred: Lab;
  labMeas: Lab;
}

const hOf = (x: number, g: number) => Math.pow(Math.max(x, EPS), g);
const dh = (x: number, g: number) => (x > EPS ? g * Math.pow(x, g - 1) : 0);
const dhg = (x: number, g: number) => {
  const y = Math.max(x, EPS);
  return Math.pow(y, g) * Math.log(y);
};

/** Jacobian of linear RGB -> Lab at v (central differences). */
export function labJacobian(v: RGB): { lab: Lab; J: number[][] } {
  const c: RGB = [
    Math.max(v[0], 1e-4),
    Math.max(v[1], 1e-4),
    Math.max(v[2], 1e-4),
  ];
  const J: number[][] = [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ];
  for (let k = 0; k < 3; k++) {
    const h = 1e-5 * Math.max(1, Math.abs(c[k]));
    const a = [...c] as RGB,
      b = [...c] as RGB;
    a[k] += h;
    b[k] -= h;
    const la = linToLab(a),
      lb = linToLab(b);
    for (let j = 0; j < 3; j++) J[j][k] = (la[j] - lb[j]) / (2 * h);
  }
  return { lab: linToLab(c), J };
}

export function obsResidual(o: ObsInputs): ObsOut {
  const dr = new Float64Array(3 * NPRIM);
  const g = o.gamma;
  const vp: RGB = [0, 0, 0],
    vm: RGB = [0, 0, 0];
  // d v / d primitives per channel c: (dvp[c], dvm[c]) as sparse lists of [prim, value]
  const dvp: [number, number][][] = [[], [], []];
  const dvm: [number, number][][] = [[], [], []];
  const noRef = !o.refRaw || !o.RK || !o.RW;
  for (let c = 0; c < 3; c++) {
    const xs = o.Rx[c] + o.sx;
    if (noRef) {
      const a = hOf(xs, g);
      const pred = o.gain[c] * a + o.offset[c];
      vp[c] = pred;
      vm[c] = o.raw[c];
      dvp[c] = [
        [P.Rx + c, o.gain[c] * dh(xs, g)],
        [P.sx, o.gain[c] * dh(xs, g)],
        [P.gamma, o.gain[c] * dhg(xs, g)],
        [P.gain + c, a],
        [P.off + c, 1],
      ];
      continue;
    }
    const RK = o.RK![c],
      RW = o.RW![c];
    const ks = RK + o.sK,
      ws = RW + o.sW;
    const a = hOf(xs, g),
      aK = hOf(ks, g),
      aW = hOf(ws, g);
    const num = a - aK;
    let den = aW - aK;
    if (Math.abs(den) < 1e-9) den = den < 0 ? -1e-9 : 1e-9;
    const q = num / den;
    const qm = (o.raw[c] - o.refRaw!.k[c]) / (o.refRaw!.w[c] - o.refRaw!.k[c]);
    const dR = RW - RK;
    vp[c] = RK + q * dR;
    vm[c] = RK + qm * dR;
    // dq / d(a, aK, aW)
    const dqa = 1 / den,
      dqK = (q - 1) / den,
      dqW = -q / den;
    const hx = dh(xs, g),
      hK = dh(ks, g),
      hW = dh(ws, g);
    dvp[c] = [
      [P.Rx + c, dR * dqa * hx],
      [P.sx, dR * dqa * hx],
      [P.RK + c, 1 - q + dR * dqK * hK],
      [P.sK, dR * dqK * hK],
      [P.RW + c, q + dR * dqW * hW],
      [P.sW, dR * dqW * hW],
      [P.gamma, dR * (dqa * dhg(xs, g) + dqK * dhg(ks, g) + dqW * dhg(ws, g))],
    ];
    dvm[c] = [
      [P.RK + c, 1 - qm],
      [P.RW + c, qm],
    ];
  }
  const lp = labJacobian(vp),
    lm = labJacobian(vm);
  const r: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    r[k] = (lp.lab[k] - lm.lab[k]) / o.sigma;
    for (let c = 0; c < 3; c++) {
      for (const [i, v] of dvp[c])
        dr[k * NPRIM + i] += (lp.J[k][c] * v) / o.sigma;
      for (const [i, v] of dvm[c])
        dr[k * NPRIM + i] -= (lm.J[k][c] * v) / o.sigma;
    }
  }
  const w = lossWeight(loss, Math.hypot(r[0], r[1], r[2]));
  if (w < 1) {
    const q = Math.sqrt(w);
    for (let k = 0; k < 3; k++) r[k] *= q;
    for (let i = 0; i < dr.length; i++) dr[i] *= q;
  }
  return { r, dr, labPred: lp.lab, labMeas: lm.lab };
}
