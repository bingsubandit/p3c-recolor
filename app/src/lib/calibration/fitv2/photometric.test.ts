// The photometric nuisance model of one photo (photometric.ts): projected Jacobian against finite differences, recovery
// of the nuisances at the stated noise (5 seeds), and the physical constraints (flare and sheen >= 0, a grey field).
import { describe, expect, it } from 'vitest';
import { gauss, rng } from '../../../../tests/helpers/simObsV3';
import {
  FLARE_SD,
  photometricSolve,
  type PhotometricBasis,
  type PhotometricIn,
} from './photometric';

const NW = 24;
const SCALE: [number, number, number] = [0.34, 0.33, 0.3];

/** One photo of a row of NW windows: field terms 1, u, uu of one group; windows 0 to 3 are the roof group's, with sheen. */
function basis(roof = true): PhotometricBasis {
  const nb = 3;
  const phi = new Float64Array(NW * nb);
  for (let k = 0; k < NW; k++) {
    const u = (k / (NW - 1)) * 2 - 1;
    phi.set([1, u, u * u], k * nb);
  }
  return {
    nw: NW,
    nb,
    phi,
    fixed: [1, null, null],
    mean: [1, 0, 0],
    sd: [10, 0.6, 0.6],
    names: ['field0.1', 'field0.u', 'field0.uu'],
    sheenOf: Array.from({ length: NW }, (_, k) => (roof && k < 4 ? 0 : -1)),
    sheenNames: roof ? ['sheen0'] : [],
  };
}

interface Truth {
  a: [number, number];
  gain: [number, number, number];
  flare: number;
  sheen: number;
}
const TRUTH: Truth = {
  a: [0.15, -0.1],
  gain: [1.06, 1, 0.93],
  flare: 0.008,
  sheen: 0.012,
};

/** Reflectances of the windows: a spread from dark to white, three channels. */
const reflectance = (): Float64Array => {
  const R = new Float64Array(3 * NW);
  for (let k = 0; k < NW; k++)
    for (let c = 0; c < 3; c++)
      R[3 * k + c] = 0.02 + (0.83 * ((k * 7 + c * 3) % NW)) / (NW - 1);
  return R;
};

function synth(seed: number, R: Float64Array, noise = 0.01) {
  const r = rng(seed);
  const B = basis();
  const y = new Float64Array(3 * NW);
  const sigma = new Float64Array(3 * NW);
  for (let k = 0; k < NW; k++) {
    const u = B.phi[k * 3 + 1];
    const F = 1 + TRUTH.a[0] * u + TRUTH.a[1] * u * u;
    const s = B.sheenOf[k] >= 0 ? TRUTH.sheen : 0;
    for (let c = 0; c < 3; c++) {
      const m =
        SCALE[c] * TRUTH.gain[c] * (F * (R[3 * k + c] + s) + TRUTH.flare);
      sigma[3 * k + c] = Math.hypot(noise * m, 0.0008);
      y[3 * k + c] = m + sigma[3 * k + c] * gauss(r);
    }
  }
  return { B, y, sigma };
}

const input = (
  B: PhotometricBasis,
  R: Float64Array,
  y: Float64Array,
  sigma: Float64Array,
  n = 0,
  dR?: Float64Array,
): PhotometricIn => ({
  basis: B,
  scale: SCALE,
  R,
  y,
  sigma,
  w: new Float64Array(NW).fill(1),
  n,
  ...(dR ? { dR } : {}),
});

describe('photometric nuisance model', () => {
  it('recovers the nuisances at the stated noise on 5 seeds: rms z about 1, no sign, flare and sheen non-negative', () => {
    const R = reflectance();
    const z: number[] = [];
    for (let seed = 1; seed <= 5; seed++) {
      const { B, y, sigma } = synth(seed, R);
      const o = photometricSolve(input(B, R, y, sigma), false);
      // standardised residual of every window and channel
      for (const v of o.res) z.push(v);
      const get = (n: string) => o.nuVals[o.nuNames.indexOf(n)];
      expect(get('flare')).toBeGreaterThanOrEqual(0);
      expect(get('sheen0')).toBeGreaterThanOrEqual(0);
      expect(get('field0.u')).toBeGreaterThan(0.08);
      expect(get('field0.u')).toBeLessThan(0.22);
      // raw-unit gains: the truth red/blue ratio is (0.34 x 1.06) / (0.30 x 0.93)
      expect(get('gain.r') / get('gain.b')).toBeGreaterThan(1.24);
      expect(get('gain.r') / get('gain.b')).toBeLessThan(1.34);
    }
    const rms = Math.sqrt(z.reduce((a, v) => a + v * v, 0) / z.length);
    const mean = z.reduce((a, v) => a + v, 0) / z.length;
    // 24 windows x 3 channels x 5 photos; about 9 fitted parameters per photo reduce the dof slightly
    expect(rms).toBeGreaterThan(0.85);
    expect(rms).toBeLessThan(1.15);
    expect(Math.abs(mean)).toBeLessThan(0.1);
  });

  it('does not absorb a model error: a wrong prediction of the dark windows stays in the residuals, the flare stays >= 0', () => {
    const R = reflectance();
    const { B, y, sigma } = synth(11, R);
    // the model over-predicts the five darkest windows by 40 % (a wrong K optics)
    const bad = Float64Array.from(R);
    const order = [...Array(NW).keys()].sort(
      (p, q) => R[3 * p + 1] - R[3 * q + 1],
    );
    for (const k of order.slice(0, 5))
      for (let c = 0; c < 3; c++) bad[3 * k + c] *= 1.4;
    const o = photometricSolve(input(B, bad, y, sigma), false);
    const get = (n: string) => o.nuVals[o.nuNames.indexOf(n)];
    expect(get('flare')).toBeGreaterThanOrEqual(0);
    // the flare is bounded by its half-normal prior: it cannot be pulled far from its physical range
    expect(get('flare')).toBeLessThan(4 * FLARE_SD);
    const dark = order
      .slice(0, 5)
      .flatMap((k) => [3 * k, 3 * k + 1, 3 * k + 2]);
    const rmsDark = Math.sqrt(
      dark.reduce((a, i) => a + o.res[i] ** 2, 0) / dark.length,
    );
    expect(rmsDark).toBeGreaterThan(3);
  });

  it('projected Jacobian equals the finite difference of the projected residual', () => {
    const R = reflectance();
    const n = 2;
    // R depends on two optics parameters: R = R0 + dR theta
    const dR = new Float64Array(3 * NW * n);
    const r = rng(5);
    for (let i = 0; i < dR.length; i++) dR[i] = 0.05 * gauss(r);
    const { B, y, sigma } = synth(3, R);
    const at = (t: number[]) => {
      const Rt = Float64Array.from(
        R,
        (v, i) => v + dR[i * n] * t[0] + dR[i * n + 1] * t[1],
      );
      return photometricSolve(input(B, Rt, y, sigma, n, dR), true);
    };
    const o0 = at([0, 0]);
    for (let j = 0; j < n; j++) {
      const h = 1e-5;
      const tp = [0, 0],
        tm = [0, 0];
      tp[j] = h;
      tm[j] = -h;
      const a = at(tp).rw,
        b = at(tm).rw;
      let num = 0,
        den = 0;
      for (let i = 0; i < a.length; i++) {
        const fd = (a[i] - b[i]) / (2 * h);
        const an = o0.Jdata![i * n + j];
        num += (fd - an) ** 2;
        den += fd * fd;
      }
      // Gauss-Newton Jacobian: exact up to the curvature term, which is small here
      expect(Math.sqrt(num / den)).toBeLessThan(0.05);
    }
  });
});
