// S4b: the dark-lightness transition of muPrior is continuous and monotone in L* and identical to the former hard
// step (floor below L* 25) outside [DARK_L_MAX - DARK_L_BAND, DARK_L_MAX + DARK_L_BAND].
// Pre-declaration: project/research/s4b-dark-l-continuity-prereg-2026-12-16.md.
import { describe, expect, it } from 'vitest';
import { hexToLab, hexToLin, labToHex } from './color';
import {
  CLEAR_TD_BAND,
  CLEAR_TD_OVERRIDE,
  DARK_FLOOR_TD,
  DARK_L_BAND,
  DARK_L_MAX,
  DEFAULT_TD,
  MU_A,
  MU_MAX,
  MU_OLD_RULE_NUM,
  MU_TD_POW,
  MU_TMAX_OFF,
  MU_TMAX_POW,
  muPrior,
  muPriorAt,
} from './filaments';

const mu0Of = (tmax: number, td: number | undefined) =>
  MU_A *
  Math.pow(
    (td !== undefined && td > 0 ? td : DEFAULT_TD) / DEFAULT_TD,
    -MU_TD_POW,
  ) *
  Math.pow(MU_TMAX_OFF - tmax, -MU_TMAX_POW);

/** frozen copy of the rule before S4b (hard step at L* 25) with the S4a TD blend, written out here */
function muHardL(tmax: number, L: number, td: number | undefined) {
  const tdOk = td !== undefined && td > 0;
  let mu = mu0Of(tmax, td);
  if (L < DARK_L_MAX)
    mu = Math.max(mu, MU_OLD_RULE_NUM / (tdOk ? td : DARK_FLOOR_TD));
  if (tdOk && td > CLEAR_TD_OVERRIDE / CLEAR_TD_BAND) {
    const old = Math.min(mu, MU_OLD_RULE_NUM / td);
    if (td >= CLEAR_TD_OVERRIDE * CLEAR_TD_BAND) mu = old;
    else {
      const w =
        Math.log(td / (CLEAR_TD_OVERRIDE / CLEAR_TD_BAND)) /
        (2 * Math.log(CLEAR_TD_BAND));
      mu = Math.exp((1 - w) * Math.log(mu) + w * Math.log(old));
    }
  }
  return Math.min(MU_MAX, mu);
}

/** linear grey (= Y) of CIE lightness L* */
const greyOfL = (L: number) =>
  L > 8 ? Math.pow((L + 16) / 116, 3) : (L * 27) / 24389;
const LO = DARK_L_MAX - DARK_L_BAND;
const HI = DARK_L_MAX + DARK_L_BAND;
const TDS = [undefined, 0.2, 0.3, 1, 2.15, 4, 7.9, 8, 9, 10, 11, 12.5, 20, 100];
const HEXES = [
  '#000000',
  '#0d110e',
  '#252e2e',
  '#383838',
  '#2a4144',
  '#004d3d',
  '#4d4c33',
  '#808080',
  '#ffffff',
  '#0086d6',
  '#ec008c',
  '#f4ee2a',
  '#14213d',
  '#5a0f14',
];

describe('muPrior dark-lightness transition (S4b)', () => {
  it('has the declared interval, L* 20 to 30', () => {
    expect(LO).toBe(20);
    expect(HI).toBe(30);
  });

  it('is bit-identical to the hard step outside the interval (hexes)', () => {
    let outside = 0;
    for (const hex of HEXES) {
      const L = hexToLab(hex)[0];
      if (L > LO && L < HI) continue;
      outside++;
      const tmax = Math.max(...hexToLin(hex));
      for (const td of TDS)
        expect(muPrior(hex, td), `${hex} ${td}`).toBe(muHardL(tmax, L, td));
    }
    expect(outside).toBeGreaterThan(6);
  });

  it('is bit-identical to the hard step outside the interval (L* grid)', () => {
    for (const tmax of [0.01, 0.05, 0.3, 0.9]) {
      for (const L of [0, 5, 12, 19, 19.999, LO, HI, 30.001, 35, 60, 100]) {
        if (L > LO && L < HI) continue;
        for (const td of TDS)
          expect(muPriorAt(tmax, L, td), `${tmax} ${L} ${td}`).toBe(
            muHardL(tmax, L, td),
          );
      }
    }
  });

  it('is continuous in L* and its floor effect monotone; the hard step is not', () => {
    const step = 1e-4;
    for (const td of TDS) {
      for (const grey of [false, true]) {
        const tmaxAt = (L: number) => (grey ? greyOfL(L) : 0.05);
        let prev = Math.log(muPriorAt(tmaxAt(19), 19, td));
        let prevRatio = muPriorAt(tmaxAt(19), 19, td) / mu0Of(tmaxAt(19), td);
        let worst = 0;
        let worstHard = 0;
        let prevHard = Math.log(muHardL(tmaxAt(19), 19, td));
        for (let L = 19 + step; L <= 31; L += step) {
          const m = muPriorAt(tmaxAt(L), L, td);
          const cur = Math.log(m);
          worst = Math.max(worst, Math.abs(cur - prev));
          prev = cur;
          // the floor's effect (mu / mu0) never rises with L*; the slow rise of mu0 itself is not part of it, and the
          // TD blend (if any) is a non-decreasing map of its input so it keeps the order
          const ratio = m / mu0Of(tmaxAt(L), td);
          if (td === undefined || td <= 8 || td >= 12.5)
            expect(ratio, `${td} ${L}`).toBeLessThanOrEqual(
              prevRatio * (1 + 1e-12),
            );
          prevRatio = ratio;
          const h = Math.log(muHardL(tmaxAt(L), L, td));
          worstHard = Math.max(worstHard, Math.abs(h - prevHard));
          prevHard = h;
        }
        // d ln mu / dL* is below 1 here (the grey prior rises slowly, the ramp is at most ln(floor/mu0) / 10 per L*)
        expect(worst, `${td} grey ${grey}`).toBeLessThan(1e-3);
        const jump =
          Math.log(muHardL(tmaxAt(24.9999), 24.9999, td)) -
          Math.log(muHardL(tmaxAt(25), 25, td));
        // sanity: where the floor binds strongly the former step jumps by far more than the 1e-3 tolerance
        if (td !== undefined && td <= 2.15) {
          expect(worstHard, `${td}`).toBeGreaterThan(0.5);
          expect(Math.abs(jump)).toBeGreaterThan(0.5);
        }
      }
    }
  });

  it('lies strictly between the two rules at L* 25', () => {
    for (const td of [0.2, 0.3, 1, 2.15, 4]) {
      const tmax = 0.04;
      const mN = mu0Of(tmax, td);
      const mF = Math.max(mN, MU_OLD_RULE_NUM / td);
      const mu = muPriorAt(tmax, 25, td);
      expect(mu).toBeLessThanOrEqual(mF * (1 + 1e-12));
      expect(mu).toBeGreaterThanOrEqual(mN * (1 - 1e-12));
      if (mF > mN * 1.01) {
        expect(mu).toBeLessThan(mF);
        expect(mu).toBeGreaterThan(mN);
      }
    }
  });

  it('keeps the TD blend working across both boundaries', () => {
    const step = 1e-4;
    const tmax = 0.05;
    // continuity in L* at TDs across the TD interval, in TD at L*s across the L* interval
    for (const td of [7.5, 8, 9, 10, 11, 12.5, 13]) {
      let prev = Math.log(muPriorAt(tmax, 19, td));
      for (let L = 19 + step; L <= 31; L += step) {
        const cur = Math.log(muPriorAt(tmax, L, td));
        expect(Math.abs(cur - prev), `L sweep td ${td} L ${L}`).toBeLessThan(
          1e-3,
        );
        prev = cur;
      }
    }
    for (const L of [19, 20, 22, 25, 28, 30, 31]) {
      let prev = Math.log(muPriorAt(tmax, L, Math.exp(Math.log(7.5))));
      let prevMu = Math.exp(prev);
      for (let x = Math.log(7.5) + step; x <= Math.log(13); x += step) {
        const m = muPriorAt(tmax, L, Math.exp(x));
        const cur = Math.log(m);
        expect(Math.abs(cur - prev), `TD sweep L ${L}`).toBeLessThan(1e-3);
        expect(m, `monotone in TD, L ${L}`).toBeLessThanOrEqual(prevMu);
        prev = cur;
        prevMu = m;
      }
    }
    // corners outside both bands: identical to the hard rules
    for (const [L, td] of [
      [15, 5],
      [15, 20],
      [40, 5],
      [40, 20],
    ] as const)
      expect(muPriorAt(tmax, L, td)).toBe(muHardL(tmax, L, td));
    // at L* >= 30 the result is the S4a rule alone (no floor), at all TD
    for (const td of TDS)
      expect(muPriorAt(tmax, 30, td)).toBe(muHardL(tmax, 30, td));
    // hex entry point equals the exposed function
    const hex = labToHex([24, 0, 0]);
    expect(muPrior(hex, 9)).toBe(
      muPriorAt(Math.max(...hexToLin(hex)), hexToLab(hex)[0], 9),
    );
  });
});
