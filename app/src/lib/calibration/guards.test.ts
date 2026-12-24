import { describe, expect, it } from 'vitest';
import {
  CONTAIN_MARGIN_PX,
  chi2Upper,
  clippingTest,
  containment,
  containmentZ,
  frameAgreement,
  frameCentre,
  fUpper,
  huberCentre,
  logReading,
  pooledSigmaB,
  pooledSigmaBDof,
  readingZ,
  studentUpper,
  homogeneity,
  insetPx,
  invert,
  maxSemiAxis,
  normalUpper,
  propagate2,
  type WindowSample,
} from './guards';

/** Deterministic noise: a small LCG, Box-Muller. */
function rng(seed: number) {
  let a = seed >>> 0 || 1;
  const u = () => {
    a = (Math.imul(a, 1664525) + 1013904223) >>> 0;
    return (a + 0.5) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}

/** The pixels of a w x h window whose left part (x < edge) has level a and the rest level b, with noise. */
function window(
  w: number,
  h: number,
  level: (x: number, y: number) => number,
  sigma: number,
  seed = 1,
): WindowSample[] {
  const g = rng(seed);
  const out: WindowSample[] = [];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      out.push({
        d: Math.min(x + 0.5, w - x - 0.5, y + 0.5, h - y - 0.5),
        s: x + 0.5 - w / 2,
        t: y + 0.5 - h / 2,
        l: level(x, y) + g() * sigma,
      });
  return out;
}

describe('quantiles', () => {
  it('chi2Upper reproduces the tables (exact for 1 and 2 degrees, Wilson-Hilferty above)', () => {
    expect(chi2Upper(1, 0.05)).toBeCloseTo(3.84, 1);
    expect(chi2Upper(1, 0.01)).toBeCloseTo(6.63, 1);
    expect(chi2Upper(2, 0.01)).toBeCloseTo(9.21, 2);
    expect(chi2Upper(5, 0.01)).toBeCloseTo(15.09, 0);
    expect(chi2Upper(10, 0.01)).toBeCloseTo(23.21, 0);
  });
  it('normalUpper: 1.645 at 5 %, 2.326 at 1 %, 3.09 at 0.1 %', () => {
    expect(normalUpper(0.05)).toBeCloseTo(1.645, 2);
    expect(normalUpper(0.01)).toBeCloseTo(2.326, 2);
    expect(normalUpper(0.001)).toBeCloseTo(3.09, 2);
  });
  it('studentUpper and fUpper reproduce the tables and tend to the normal and chi-square limits', () => {
    expect(studentUpper(10, 0.025)).toBeCloseTo(2.228, 3);
    expect(studentUpper(1, 0.25)).toBeCloseTo(1, 6);
    expect(studentUpper(46, 5e-4)).toBeCloseTo(3.515, 2);
    expect(studentUpper(Infinity, 0.001)).toBeCloseTo(normalUpper(0.001), 9);
    expect(studentUpper(1e7, 0.001)).toBeCloseTo(3.09, 2);
    expect(fUpper(3, 10, 0.05)).toBeCloseTo(3.708, 3);
    expect(fUpper(6, 1e9, 0.01) * 6).toBeCloseTo(16.81, 1);
    expect(fUpper(6, Infinity, 0.01)).toBe(chi2Upper(6, 0.01) / 6);
  });
  it('invert and the covariance helpers', () => {
    const A = [
      [4, 1],
      [2, 3],
    ];
    const I = invert(A)!;
    expect(I[0][0] * 4 + I[0][1] * 2).toBeCloseTo(1);
    expect(
      invert([
        [1, 2],
        [2, 4],
      ]),
    ).toBeUndefined();
    const C = propagate2(
      [
        [1, 0],
        [0, 2],
      ],
      [
        [4, 0],
        [0, 1],
      ],
    );
    expect(C).toEqual([
      [4, 0],
      [0, 4],
    ]);
    expect(
      maxSemiAxis([
        [9, 0],
        [0, 1],
      ]),
    ).toBeCloseTo(3);
  });
});

describe('G3: containment', () => {
  it('a window needs z u + 2 px inside its part', () => {
    const z = containmentZ(60);
    expect(z).toBeCloseTo(normalUpper(0.05 / 240), 6);
    const need = z * 1.5 + CONTAIN_MARGIN_PX;
    expect(containment(need + 0.1, 1.5, z).pass).toBe(true);
    // a box shifted half over its edge: its corners are on or past the part's edge
    expect(containment(0, 1.5, z).pass).toBe(false);
    expect(containment(-5, 0.1, z).pass).toBe(false);
  });
  it('insetPx is the distance to the nearest edge, negative outside', () => {
    const q = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 10 },
    ];
    expect(insetPx(q, { x: 3, y: 5 })).toBeCloseTo(3);
    expect(insetPx(q, { x: -2, y: 5 })).toBeCloseTo(-2);
  });
});

describe('G4: straddle / homogeneity', () => {
  const N = 60;
  it('a clean box passes', () => {
    for (const seed of [1, 2, 3, 4, 5, 6])
      expect(
        homogeneity(
          window(20, 20, () => 100, 2, seed),
          N,
        ).pass,
      ).toBe(true);
  });
  it('a box with a smooth lighting gradient passes (the halves differ, but by less than their error allows)', () => {
    const w = window(20, 20, (x) => 100 + 0.02 * x, 2);
    expect(homogeneity(w, N).pass).toBe(true);
  });
  it('a box shifted half over an edge fails: the edge through its middle (halves test)', () => {
    const w = window(20, 20, (x) => (x < 10 ? 100 : 160), 2);
    expect(homogeneity(w, N).pass).toBe(false);
  });
  it('a box 40 % over an edge fails (the halves differ)', () => {
    const w = window(20, 20, (x) => (x < 12 ? 100 : 160), 2);
    expect(homogeneity(w, N).pass).toBe(false);
  });
  it('a flat 8-bit box, whose MAD is 0, does not call a one-level step an edge, but a clear step still fails', () => {
    // quantised and noise-free: ring one level above the core
    const one = window(
      20,
      20,
      (x, y) => (x < 2 || y < 2 || x > 17 || y > 17 ? 101 : 100),
      0,
    );
    expect(homogeneity(one, N, 1, 1).pass).toBe(true);
    const ten = window(
      20,
      20,
      (x, y) => (x < 2 || y < 2 || x > 17 || y > 17 ? 110 : 100),
      0,
    );
    expect(homogeneity(ten, N, 1, 1).pass).toBe(false);
  });
  it('too few pixels cannot be tested: the box is unreadable', () => {
    expect(
      homogeneity(
        window(3, 3, () => 100, 1),
        N,
      ).pass,
    ).toBe(false);
  });
});

describe('G5: clipping', () => {
  it('a window with no clipped pixel passes at any size; a clipped one fails', () => {
    expect(clippingTest(0, 40, 0.5, 60).pass).toBe(true);
    // 300 px: n_eff 50, limit 0.5 - 3.1 * 0.5 / sqrt(50) = 0.28
    expect(clippingTest(0.1, 300, 0.5, 60).pass).toBe(true);
    expect(clippingTest(0.45, 300, 0.5, 60).pass).toBe(false);
    expect(clippingTest(0.45, 300, 0.5, 60).limit).toBeLessThan(0.5);
    // the larger the window, the closer the limit to 1 - q
    expect(clippingTest(0, 30000, 0.5, 60).limit).toBeGreaterThan(0.45);
    // a higher statistic quantile tolerates less clipping
    expect(clippingTest(0.2, 3000, 0.9, 60).pass).toBe(false);
  });
});

describe('G6: cross-photo agreement', () => {
  it('three frames with one outlier raise the flag; the value stays the median and no frame is dropped', () => {
    const v = [0.2, 0.205, 0.4];
    const se = [0.005, 0.005, 0.005];
    const a = frameAgreement(v, se);
    expect(a.flag).toBe(true);
    expect(a.dof).toBe(2);
    expect(frameCentre(v)).toBe(0.205);
  });
  it('agreeing frames do not raise it, and a single frame cannot', () => {
    expect(
      frameAgreement([0.2, 0.203, 0.198], [0.005, 0.005, 0.005]).flag,
    ).toBe(false);
    expect(frameAgreement([0.2], [0.01]).flag).toBe(false);
  });
  it('two frames: the mean; four or more: Huber with MAD scale, which resists one bad frame', () => {
    expect(frameCentre([0.2, 0.3])).toBeCloseTo(0.25);
    const v = [0.2, 0.202, 0.198, 0.201, 0.9];
    const h = frameCentre(v);
    expect(h).toBeGreaterThan(0.198);
    expect(h).toBeLessThan(0.23);
    // Huber is not the plain mean
    expect(h).toBeLessThan(v.reduce((s, x) => s + x, 0) / v.length);
  });
});

describe('cross-photo error model (Dec 15)', () => {
  it('pooledSigmaBDof: the degrees of freedom of the median estimate (0.96 per value for 3 photos), Infinity without data', () => {
    const cell = (K: number) =>
      Array.from({ length: K }, () => logReading([0.2, 0.3, 0.4]));
    // 16 cells of 3 photos: n = 48 values, f(1) = ln2 / 2, nu = 8 n f^2 = 0.96 n
    expect(
      pooledSigmaBDof(Array.from({ length: 16 }, () => cell(3))),
    ).toBeCloseTo(0.96 * 48, 0);
    expect(pooledSigmaBDof([cell(1)])).toBe(Infinity);
    expect(pooledSigmaBDof([])).toBe(Infinity);
    // more photos, more degrees of freedom
    expect(pooledSigmaBDof([cell(4), cell(4)])).toBeGreaterThan(
      pooledSigmaBDof([cell(3), cell(3)]),
    );
  });
  it('pooledSigmaB recovers sigma_b from normal data, with and without se, and shrugs off a minority of bad cells', () => {
    const z = rng(11);
    const cells = (K: number, sigma: number, bad = 0) =>
      Array.from({ length: 40 }, (_, i) => {
        const t = [0.2 + 0.01 * i, 0.3, 0.1 + 0.005 * i];
        return Array.from({ length: K }, (_, k) =>
          logReading(
            t.map(
              (v) => v * Math.exp(sigma * z() + (i < bad && k === 0 ? 0.4 : 0)),
            ),
          ),
        );
      });
    for (const K of [2, 3, 5])
      expect(pooledSigmaB(cells(K, 0.04))).toBeGreaterThan(0.034);
    for (const K of [2, 3, 5])
      expect(pooledSigmaB(cells(K, 0.04))).toBeLessThan(0.047);
    // 6 of 40 cells with a 40 % error in one photo (the median is robust up to a breakdown point of 50 %)
    expect(pooledSigmaB(cells(3, 0.04, 6))!).toBeLessThan(0.06);
    expect(pooledSigmaB([[logReading([0.2, 0.2, 0.2])]])).toBeUndefined();
  });
  it('huberCentre: the weighted mean for 2 values, bounded influence of an outlier from 3', () => {
    expect(huberCentre([0, 1], [1, 1]).mu).toBeCloseTo(0.5);
    const h = huberCentre([0, 0.1, -0.1, 10], [1, 1, 1, 1]).mu;
    expect(h).toBeGreaterThan(0);
    expect(h).toBeLessThan(1.5); // the mean is 2.5
    // unequal variances: the precise value counts more
    expect(huberCentre([0, 1], [0.01, 1]).mu).toBeLessThan(0.1);
  });
  it("readingZ: added light of the cell's own colour is positive on the colour axis; a colourless offset is not", () => {
    const t = [0.1, 0.45, 0.8];
    const se = [0.003, 0.003, 0.003];
    const others = [logReading(t, se), logReading(t, se)];
    const back = readingZ(
      logReading(
        t.map((v, c) => v + [0.002, 0.059, 0.157][c]),
        se,
      ),
      others,
      0.03,
    );
    expect(back.back).toBeGreaterThan(3);
    const sheen = readingZ(
      logReading(
        t.map((v) => v + 0.05),
        se,
      ),
      others,
      0.03,
    );
    expect(Math.abs(sheen.grey)).toBeGreaterThan(3);
    expect(Math.abs(sheen.back)).toBeLessThan(2);
    // a grey cell has no colour axis
    const g = [0.3, 0.3, 0.3];
    expect(
      readingZ(logReading([0.4, 0.4, 0.4]), [logReading(g)], 0.03).back,
    ).toBe(0);
  });
});
