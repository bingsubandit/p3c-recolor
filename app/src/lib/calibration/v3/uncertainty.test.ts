import { describe, expect, it } from 'vitest';
import type { RGB } from '../../color';
import type { WindowEstimate } from './lightfield';
import {
  classVerdicts,
  commonError,
  COMMON_MAX,
  EXCLUDE_SIGMA,
  FULL_SIGMA,
  mergeEstimates,
  normalised,
  sigmaDE,
  verdictOf,
  windowUncertainty,
} from './uncertainty';

const est = (over: Partial<WindowEstimate> = {}): WindowEstimate => ({
  id: 'F:wall:0',
  feature: 'wall',
  family: 'pinMid',
  v: [0.4, 0.4, 0.4],
  rho: [0.03, 0.03, 0.03],
  scale: [0.3, 0.3, 0.3],
  ind: { stat: 0.003 },
  sh: { field: 0.01, bleed: 0.004, glare: 0.002, K: 0.003, frames: 0 },
  mirror: 0,
  n: 500,
  clipFrac: 0,
  crushFrac: 0,
  ...over,
});

describe('propagation to dE00 (JCGM 101 Monte Carlo)', () => {
  const v: RGB = [0.4, 0.4, 0.4],
    rho: RGB = [0.03, 0.03, 0.03];
  it('is deterministic and zero without errors', () => {
    const e = { stat: 0.01, mult: 0.01, add: 0.002, K: 0.002 };
    expect(sigmaDE(v, rho, e, 'a')).toBe(sigmaDE(v, rho, e, 'a'));
    expect(sigmaDE(v, rho, { stat: 0, mult: 0, add: 0, K: 0 }, 'a')).toBe(0);
  });
  it('grows with every component', () => {
    const base = { stat: 0.003, mult: 0.005, add: 0.001, K: 0.001 };
    const s0 = sigmaDE(v, rho, base, 'a');
    for (const k of ['stat', 'mult', 'add', 'K'] as const)
      expect(
        sigmaDE(v, rho, { ...base, [k]: base[k] * 5 }, 'a'),
      ).toBeGreaterThan(s0);
  });
  it('1% in luminance at mid grey is about 0.2 dE00', () => {
    const q = 0.2045;
    const vv = rho.map((r) => r + q * (1 - r)) as RGB;
    const s = sigmaDE(
      vv,
      rho,
      { stat: 0, mult: 0.01, add: 0, K: 0 },
      'a',
      2000,
    );
    expect(s).toBeGreaterThan(0.15);
    expect(s).toBeLessThan(0.3);
  });
  it('a dark window is far more sensitive to an additive error than a bright one', () => {
    const dark: RGB = [0.05, 0.05, 0.05];
    const e = { stat: 0, mult: 0, add: 0.003, K: 0 };
    expect(sigmaDE(dark, rho, e, 'a')).toBeGreaterThan(
      3 * sigmaDE([0.8, 0.8, 0.8], rho, e, 'a'),
    );
  });
  it('the normalised colour is the fraction between the black and the white reference', () => {
    expect(normalised([0.5, 0.5, 0.5], [0.1, 0.1, 0.1])[0]).toBeCloseTo(
      0.4 / 0.9,
      12,
    );
  });
  it('verdict thresholds: full up to 1.0, weighted to 2.5, excluded above', () => {
    expect(verdictOf(FULL_SIGMA)).toBe('full');
    expect(verdictOf(1.5)).toBe('weighted');
    expect(verdictOf(EXCLUDE_SIGMA)).toBe('weighted');
    expect(verdictOf(EXCLUDE_SIGMA + 0.01)).toBe('excluded');
  });
  it('a glared window gets a larger sigma and can be excluded; the photo is never failed', () => {
    const good = windowUncertainty(est());
    const glared = windowUncertainty(
      est({
        v: [0.05, 0.05, 0.05],
        sh: { field: 0.01, bleed: 0.004, glare: 0.05, K: 0.003, frames: 0 },
      }),
    );
    expect(glared.sigma).toBeGreaterThan(good.sigma);
    expect(glared.status).toBe('excluded');
  });
  it('the error common to all windows stays within the budget for a well-fitted light', () => {
    expect(commonError(0.004, 0.002)).toBeLessThan(COMMON_MAX);
    expect(commonError(0.04, 0.01)).toBeGreaterThan(COMMON_MAX);
  });
});

describe('class verdicts', () => {
  const e = (feature: 'wall' | 'top', sigma: number) => ({ feature, sigma });
  it('measurable: two thirds kept and median at most 1.0', () => {
    const v = classVerdicts([e('wall', 0.5), e('wall', 0.8), e('wall', 3)]);
    expect(v.wall!.status).toBe('MEASURABLE');
    expect(v.wall!.excluded).toBe(1);
  });
  it('inconclusive when too many are excluded or the median is above 1.0, and only that class', () => {
    const v = classVerdicts([
      e('wall', 0.5),
      e('wall', 3),
      e('wall', 3),
      e('top', 0.5),
      e('top', 0.6),
      e('top', 1.4),
      e('top', 1.5),
      e('top', 1.2),
    ]);
    expect(v.wall!.status).toBe('INCONCLUSIVE');
    expect(v.top!.status).toBe('INCONCLUSIVE');
    const w = classVerdicts([e('wall', 0.5), e('top', 0.5)]);
    expect(w.wall!.status).toBe('MEASURABLE');
  });
});

describe('merging the frames of one view', () => {
  const frame = (lum: number, over: Partial<WindowEstimate> = {}) =>
    est({ v: [lum, lum, lum], ...over });
  it('one frame passes through', () => {
    const f = frame(0.4);
    expect(mergeEstimates([f])).toBe(f);
  });
  it('3 frames: the median, so one bad frame does not move it; the disagreement is carried', () => {
    const m = mergeEstimates([frame(0.4), frame(0.401), frame(0.5)]);
    expect(m.v[0]).toBeCloseTo(0.401, 6);
    expect(m.sh.frames).toBeGreaterThan(0);
  });
  it('2 frames: the mean, whatever their distance; a far frame is never dropped, it raises the G6 flag (Amendment 5)', () => {
    const a = frame(0.4),
      b = frame(0.4004);
    const m = mergeEstimates([a, b]);
    expect(m.v[0]).toBeCloseTo(0.4002, 6);
    expect(m.frameChi2!.flag).toBe(false);
    const far = mergeEstimates([a, frame(0.6)]);
    expect(far.v[0]).toBeCloseTo(0.5, 6);
    expect(far.frameChi2!.flag).toBe(true);
    expect(far.frameChi2!.dof).toBe(1);
  });
  it('3 frames with one outlier: the flag is raised and the value is the median of all three', () => {
    const m = mergeEstimates([frame(0.4), frame(0.401), frame(0.5)]);
    expect(m.frameChi2!.flag).toBe(true);
    expect(m.v[0]).toBeCloseTo(0.401, 6);
  });
  it('4 or more frames: Huber with MAD scale resists one bad frame, which is kept and flagged', () => {
    const m = mergeEstimates([
      frame(0.4),
      frame(0.401),
      frame(0.399),
      frame(0.4005),
      frame(0.7),
    ]);
    expect(m.v[0]).toBeLessThan(0.43);
    expect(m.frameChi2!.flag).toBe(true);
    expect(m.frameChi2!.dof).toBe(4);
  });
  it('independent noise shrinks with frames, shared components do not', () => {
    const m = mergeEstimates([frame(0.4), frame(0.4), frame(0.4), frame(0.4)]);
    expect(m.ind.stat).toBeLessThan(0.003);
    expect(m.sh.field).toBe(0.01);
    expect(m.sh.glare).toBe(0.002);
  });
});
