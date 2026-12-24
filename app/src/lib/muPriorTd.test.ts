// S4a: the TD transition of muPrior is continuous and monotone in ln TD and identical to the former hard switch
// outside [CLEAR_TD_OVERRIDE / CLEAR_TD_BAND, CLEAR_TD_OVERRIDE * CLEAR_TD_BAND].
// Pre-declaration: project/research/s4a-td-continuity-prereg-2026-12-16.md.
import { describe, expect, it } from 'vitest';
import { hexToLab, hexToLin } from './color';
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
} from './filaments';

/** frozen copy of the rule before S4a (hard TD switch at TD > CLEAR_TD_OVERRIDE), with the dark-floor stage of S4b */
function muHard(hex: string, td: number | undefined, hardSwitch = true) {
  const tdOk = td !== undefined && td > 0;
  const tmax = Math.max(...hexToLin(hex));
  let mu =
    MU_A *
    Math.pow((tdOk ? td : DEFAULT_TD) / DEFAULT_TD, -MU_TD_POW) *
    Math.pow(MU_TMAX_OFF - tmax, -MU_TMAX_POW);
  // dark floor stage: S4b's transition in L* (written out here independently of the code under test)
  const L = hexToLab(hex)[0];
  if (L < DARK_L_MAX + DARK_L_BAND) {
    const floored = Math.max(mu, MU_OLD_RULE_NUM / (tdOk ? td : DARK_FLOOR_TD));
    if (L <= DARK_L_MAX - DARK_L_BAND) mu = floored;
    else {
      const w = (L - (DARK_L_MAX - DARK_L_BAND)) / (2 * DARK_L_BAND);
      mu = Math.exp((1 - w) * Math.log(floored) + w * Math.log(mu));
    }
  }
  if (hardSwitch && tdOk && td > CLEAR_TD_OVERRIDE)
    mu = Math.min(mu, MU_OLD_RULE_NUM / td);
  return Math.min(MU_MAX, mu);
}

const HEXES = [
  '#ffffff',
  '#808080',
  '#3a3a3a',
  '#0d110e',
  '#000000',
  '#0086d6',
  '#ec008c',
  '#f4ee2a',
  '#9fc8f0',
  '#f0a0a0',
  '#e8e0d0',
  '#14213d',
  '#5a0f14',
];
const LO = CLEAR_TD_OVERRIDE / CLEAR_TD_BAND;
const HI = CLEAR_TD_OVERRIDE * CLEAR_TD_BAND;

describe('muPrior TD transition (S4a)', () => {
  it('has the declared interval, 8 to 12.5 mm', () => {
    expect(LO).toBe(8);
    expect(HI).toBe(12.5);
  });

  it('is bit-identical to the hard switch outside the interval', () => {
    const tds = [
      1e-9,
      0.1,
      0.7,
      2.15,
      2.5,
      5,
      7.6,
      7.99,
      8,
      HI,
      12.5001,
      13,
      20,
      40,
      100,
      1000,
    ];
    for (const hex of HEXES) {
      for (const td of tds)
        expect(muPrior(hex, td), `${hex} ${td}`).toBe(muHard(hex, td));
      expect(muPrior(hex, undefined)).toBe(muHard(hex, undefined));
    }
  });

  it('is continuous and monotone non-increasing in TD across the interval; the hard rule is not', () => {
    const step = 1e-4;
    const a = Math.log(7.5);
    const b = Math.log(13);
    for (const hex of HEXES) {
      let prev = Math.log(muPrior(hex, Math.exp(a)));
      let prevHard = Math.log(muHard(hex, Math.exp(a)));
      let worst = 0;
      let worstHard = 0;
      for (let x = a + step; x <= b; x += step) {
        const cur = Math.log(muPrior(hex, Math.exp(x)));
        expect(cur, `${hex} monotone at ${Math.exp(x)}`).toBeLessThanOrEqual(
          prev,
        );
        worst = Math.max(worst, Math.abs(cur - prev));
        prev = cur;
        const h = Math.log(muHard(hex, Math.exp(x)));
        worstHard = Math.max(worstHard, Math.abs(h - prevHard));
        prevHard = h;
      }
      // d ln mu / d ln TD is below 10 here, so a step of 1e-4 moves ln mu by at most 1e-3
      expect(worst, hex).toBeLessThan(1e-3);
      // sanity: the former switch jumps (more than 100 steps' worth) wherever the old rule is the lower one at 10
      if (muHard(hex, 10 + 1e-9) < muHard(hex, 10) * 0.98)
        expect(worstHard, hex).toBeGreaterThan(0.02);
    }
  });

  it('lies strictly between the two rules inside the interval', () => {
    for (const hex of HEXES) {
      const mA = muHard(hex, 10, false);
      const mB = muHard(hex, 10);
      const mu = muPrior(hex, 10);
      expect(mu).toBeLessThanOrEqual(mA * (1 + 1e-12));
      expect(mu).toBeGreaterThanOrEqual(
        Math.min(mA, MU_OLD_RULE_NUM / 10) * (1 - 1e-12),
      );
      if (mB < mA * 0.99) {
        expect(mu).toBeLessThan(mA);
        expect(mu).toBeGreaterThan(mB);
      }
    }
  });
});
