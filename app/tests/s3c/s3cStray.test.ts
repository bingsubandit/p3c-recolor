// Frame 4 stray light: the derived limit, the mask-patch check and the two-point r_d (s3cIntake.ts `kStrayLimit`).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { RGB } from '../../src/lib/color';
import {
  B_MAX,
  DELTA_T_MIN,
  MDE_T_PRIOR,
  R_K_CONVENTION,
  R_W_CONVENTION,
  diffuserReflectance,
  kStrayLimit,
  layoutFromAssignment,
  runIntake,
  type Layout,
} from '../../src/lib/calibration/s3c/s3cIntake';
import {
  makeSession,
  type SynthTruth,
} from '../../src/lib/calibration/s3c/s3cSynth';
import { backlitT } from '../../src/lib/lightmodel/v2/viewFactor';
import { BACK_K } from '../../src/lib/lightmodel/v2/opacity';

const layout: Layout = layoutFromAssignment(
  JSON.parse(
    readFileSync(
      resolve(
        __dirname,
        '../../../project/test-prints/s3c-job1/assignment.json',
      ),
      'utf8',
    ),
  ),
);
const truth: SynthTruth = {
  refl: () => [0.3, 0.3, 0.3],
  T: () => [0.5, 0.5, 0.5],
  rd: [0.62, 0.6, 0.58],
};
const rhoK = R_K_CONVENTION / R_W_CONVENTION;
const eMin = Math.min(...truth.rd.map((r) => kStrayLimit(r)));
/** v with e = v (1 - rho_K) / (1 + v) */
const vOf = (e: number) => e / (1 - rhoK - e);
const only = (id: string) => id.startsWith('rd_');
const session = (o: Parameters<typeof makeSession>[2]) => {
  const c = makeSession(layout, truth, {
    seed: 5,
    noise: 0,
    clickSigma: 0,
    gain: 0.4,
    only,
    ...o,
  });
  return c;
};
const intake = (
  c: ReturnType<typeof makeSession>,
  opts = {},
  manifest = c.manifest,
) => runIntake(manifest, (p) => c.images.get(p.id)!, layout, opts);

describe('derived stray-light limit', () => {
  it('uses the opacity.ts K reflectance and the frozen inputs', () => {
    expect(R_K_CONVENTION).toBe(BACK_K);
    expect(B_MAX).toBeCloseTo(DELTA_T_MIN - MDE_T_PRIOR, 15);
    expect(kStrayLimit(0.62)).toBeCloseTo(
      (4 * B_MAX * (1 - rhoK) * 0.38) / 0.23,
      12,
    );
    expect(kStrayLimit(R_W_CONVENTION)).toBe(Infinity);
  });

  it('boundary at r_d 0.62: just below passes, 1.1 x fails', () => {
    const lim = kStrayLimit(0.62);
    const read = (e: number) => {
      // linear readings with gain 1, D4 0: W 0.85, K at rho_K + e of W, window at ratio 0.62/0.85
      const front = {
        win: [0.62, 0.62, 0.62] as RGB,
        W: [0.85, 0.85, 0.85] as RGB,
        K: [0.85 * (rhoK + e), 0.85 * (rhoK + e), 0.85 * (rhoK + e)] as RGB,
      };
      const z: RGB = [0, 0, 0];
      return diffuserReflectance(front, { win: z, W: z, K: z }, undefined);
    };
    expect(read(0.999 * lim).kStrayPass).toBe(true);
    expect(read(1.1 * lim).kStrayPass).toBe(false);
  });
});

describe('planted glare', () => {
  it('uniform glare: the bias equals the formula and two-point r_d recovers truth', () => {
    const e = 0.5 * eMin;
    const r = intake(session({ glare: vOf(e) })).rd!;
    expect(r.kStray).toBeCloseTo(e + 0.001, 3);
    truth.rd.forEach((t, c) => {
      const bias = r.rd[c] - t;
      expect(bias).toBeGreaterThan(0);
      expect(Math.abs(bias - r.rdBias[c])).toBeLessThan(0.003);
      // the formula with the planted excess
      expect(
        Math.abs(bias - (e * (R_W_CONVENTION - t)) / (1 - rhoK)),
      ).toBeLessThan(0.004);
      expect(Math.abs(r.rdTwoPoint[c] - t)).toBeLessThan(0.004);
    });
    expect(r.kStrayPass).toBe(true);
  });

  it('glare at the window only (not at the K board) is caught by the mask patch', () => {
    const c = session({ glareNear: vOf(2 * eMin) });
    const r = intake(c).rd!;
    expect(r.kStrayK).toBeLessThan(0.01);
    expect(r.kStrayMask).toBeGreaterThan(eMin);
    expect(r.kStrayPass).toBe(false);
    expect(Object.keys(intake(c).reshoot)).toContain('rd_front/ref:K');
    expect(intake(c).reshoot['rd_front/ref:K']).toMatch(/reshoot|Reshoot/);
  });

  it('a second failure is flagged, not blocked, and both r_d values are recorded', () => {
    const c = session({ glare: vOf(2 * eMin) });
    const manifest = {
      ...c.manifest,
      photos: c.manifest.photos.map((p) =>
        p.frame === 'rdFront' ? { ...p, attempt: 2 } : p,
      ),
    };
    const m = intake(c, {}, manifest);
    expect(m.reshoot['rd_front/ref:K']).toBeUndefined();
    expect(m.rd!.kStrayFlag).toMatch(/r_d-sensitive/);
    expect(m.rd!.rdTwoPoint[0]).not.toBeCloseTo(m.rd!.rd[0], 2);
  });

  it('b_max <= 0: flag only, no reshoot', () => {
    const c = session({ glare: vOf(0.2) });
    const m = intake(c, { deltaTMin: 0.02, mdeT: 0.025 });
    expect(m.rd!.bMax).toBeLessThanOrEqual(0);
    expect(m.reshoot['rd_front/ref:K']).toBeUndefined();
    expect(m.rd!.kStrayFlag).toBeDefined();
  });

  it('rehearsal: glare at e_max leaves the cell choice unchanged and |dT_reserved| <= b_max', () => {
    // two cells whose predictions of a fit tile differ by Delta_T at the true r_d; the observation follows cell A
    const F = 1;
    const rdTrue = truth.rd[0];
    const cellA = { ts: 0.4, rs: 0.5 };
    const cellB = { ts: 0.4, rs: 0.5 };
    cellB.ts =
      cellA.ts *
      (1 - rdTrue * F * cellA.rs) ** -1 *
      (1 - rdTrue * F * cellB.rs) *
      (1 + DELTA_T_MIN / backlitT(cellA.ts, cellA.rs, rdTrue, F));
    const T = (cell: { ts: number; rs: number }, rd: number) =>
      backlitT(cell.ts, cell.rs, rd, F);
    expect(Math.abs(T(cellB, rdTrue) - T(cellA, rdTrue))).toBeCloseTo(
      DELTA_T_MIN,
      6,
    );
    const eAtLimit = Math.min(...truth.rd.map((r) => kStrayLimit(r)));
    const r = intake(session({ glare: vOf(0.999 * eAtLimit) })).rd!;
    expect(r.kStrayPass).toBe(true);
    const obs = T(cellA, rdTrue);
    const choose = (rd: number) =>
      Math.abs(T(cellA, rd) - obs) <= Math.abs(T(cellB, rd) - obs) ? 'A' : 'B';
    expect(choose(r.rd[0])).toBe(choose(rdTrue));
    expect(choose(r.rdTwoPoint[0])).toBe('A');
    // the reserved tile under the predictor-free bound: any (T_s, R_s) with T_s + R_s <= 1
    for (let rs = 0.05; rs < 1; rs += 0.05) {
      const reserved = { ts: 1 - rs, rs };
      truth.rd.forEach((t, c) => {
        const dT = Math.abs(T(reserved, r.rd[c]) - T(reserved, t));
        expect(dT).toBeLessThanOrEqual(B_MAX + 0.003);
      });
    }
  });
});
