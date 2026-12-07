import { describe, expect, it } from 'vitest';
import type { RGB } from '../../color';
import { NPRIM, obsResidual, P, type ObsInputs } from './obsfn';

const base = (): ObsInputs => ({
  raw: [0.31, 0.22, 0.17],
  refRaw: { k: [0.02, 0.025, 0.02], w: [0.8, 0.82, 0.78] },
  sigma: 1.2,
  Rx: [0.35, 0.25, 0.2],
  RK: [0.03, 0.03, 0.03],
  RW: [0.85, 0.86, 0.84],
  gamma: 1.1,
  sx: 0.004,
  sK: 0.002,
  sW: 0.003,
  gain: [1.02, 1, 0.97],
  offset: [0.003, 0.002, 0.001],
});

/** Perturb one primitive. */
function bump(o: ObsInputs, i: number, h: number): ObsInputs {
  const c = {
    ...o,
    Rx: [...o.Rx] as RGB,
    RK: [...o.RK!] as RGB,
    RW: [...o.RW!] as RGB,
    gain: [...o.gain] as RGB,
    offset: [...o.offset] as RGB,
  };
  if (i < 3) c.Rx[i] += h;
  else if (i < 6) c.RK![i - 3] += h;
  else if (i < 9) c.RW![i - 6] += h;
  else if (i === P.gamma) c.gamma += h;
  else if (i === P.sx) c.sx += h;
  else if (i === P.sK) c.sK += h;
  else if (i === P.sW) c.sW += h;
  else if (i < 16) c.gain[i - 13] += h;
  else c.offset[i - 16] += h;
  return c;
}

describe('observation function', () => {
  for (const withRefs of [true, false])
    it(`derivatives match finite differences (${withRefs ? 'two-point' : 'single point'})`, () => {
      const o = base();
      if (!withRefs) {
        o.refRaw = undefined;
        o.RK = undefined;
        o.RW = undefined;
      }
      const out = obsResidual(o);
      for (let i = 0; i < NPRIM; i++) {
        if (!withRefs && i >= 3 && i < 9) continue;
        if (!withRefs && (i === P.sK || i === P.sW)) continue;
        if (withRefs && i >= P.gain) continue;
        const h = 1e-5;
        const a = withRefs
          ? obsResidual(bump(o, i, h))
          : obsResidual(bumpNoRef(o, i, h));
        const b = withRefs
          ? obsResidual(bump(o, i, -h))
          : obsResidual(bumpNoRef(o, i, -h));
        for (let k = 0; k < 3; k++) {
          const fd = (a.r[k] - b.r[k]) / (2 * h);
          expect(out.dr[k * NPRIM + i]).toBeCloseTo(fd, 3);
        }
      }
    });

  it('is zero when the model reproduces the measurement, and gain and offset cancel in the two-point form', () => {
    const o = base();
    // measured raw built from the model's own prediction through the tone curve, gain and offset
    const h = (x: number, c: number) =>
      o.gain[c] * Math.pow(x, o.gamma) + o.offset[c];
    const mk = (R: RGB, s: number): RGB =>
      [0, 1, 2].map((c) => h(R[c] + s, c)) as RGB;
    o.raw = mk(o.Rx, o.sx);
    o.refRaw = { k: mk(o.RK!, o.sK), w: mk(o.RW!, o.sW) };
    const out = obsResidual(o);
    for (const v of out.r) expect(Math.abs(v)).toBeLessThan(1e-9);
    const o2 = {
      ...o,
      gain: [1.3, 0.8, 1.1] as RGB,
      offset: [0.01, 0, 0.02] as RGB,
    };
    const out2 = obsResidual(o2);
    for (let k = 0; k < 3; k++) expect(out2.r[k]).toBeCloseTo(out.r[k], 12);
  });
});

function bumpNoRef(o: ObsInputs, i: number, h: number): ObsInputs {
  const c = {
    ...o,
    Rx: [...o.Rx] as RGB,
    gain: [...o.gain] as RGB,
    offset: [...o.offset] as RGB,
  };
  if (i < 3) c.Rx[i] += h;
  else if (i === P.gamma) c.gamma += h;
  else if (i === P.sx) c.sx += h;
  else if (i < 16) c.gain[i - 13] += h;
  else c.offset[i - 16] += h;
  return c;
}

describe('robust loss weights', () => {
  it('is 1 inside the Huber knee, k/s outside, nu/(nu+s^2) for Student-t', async () => {
    const { lossWeight } = await import('./obsfn');
    expect(lossWeight({ kind: 'huber', k: 2.5 }, 1)).toBe(1);
    expect(lossWeight({ kind: 'huber', k: 2.5 }, 5)).toBeCloseTo(0.5, 12);
    expect(lossWeight({ kind: 'student', nu: 4 }, 0)).toBe(1);
    expect(lossWeight({ kind: 'student', nu: 4 }, 2)).toBeCloseTo(0.5, 12);
    expect(lossWeight({ kind: 'none' }, 9)).toBe(1);
  });
});
