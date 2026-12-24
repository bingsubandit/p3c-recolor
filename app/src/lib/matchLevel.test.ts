import { describe, expect, it } from 'vitest';
import {
  ACCEPTABLE_DE,
  DIFFERENT_DE,
  PERCEPTIBLE_DE,
  PRINT_TOLERANCE_DE,
  matchLevel,
} from './matchLevel';

describe('thresholds are the documented derivation (docs/match-levels.md)', () => {
  it('perceptibility and acceptability are the Paravina 2015 dE00 values', () => {
    expect(PERCEPTIBLE_DE).toBe(0.8);
    expect(ACCEPTABLE_DE).toBe(1.8);
  });
  it('print tolerance is dEab 5 scaled by the study ratio 1.8/2.7; different is twice that', () => {
    expect(PRINT_TOLERANCE_DE).toBeCloseTo(3.333, 3);
    expect(DIFFERENT_DE).toBeCloseTo(6.667, 3);
  });
});

describe('matchLevel bands (no cap by prediction accuracy)', () => {
  it.each([
    [0, 'exact'],
    [0.79, 'exact'],
    [0.8, 'veryClose'],
    [1.79, 'veryClose'],
    [1.8, 'close'],
    [3.33, 'close'],
    [3.34, 'noticeable'],
    [6.66, 'noticeable'],
    [6.67, 'different'],
    [30, 'different'],
    [-1, 'exact'],
  ])('dE %s -> %s', (de, id) => expect(matchLevel(de).id).toBe(id));
  it('only Different is flagged out of reach', () => {
    expect(matchLevel(7).far).toBe(true);
    expect(matchLevel(5).far).toBe(false);
  });
  it('a small dE is Exact, not softened', () => {
    expect(matchLevel(0.4)).toMatchObject({ label: 'Exact', cls: 'ok' });
  });
});

describe('match meter bars', () => {
  it.each([
    [0.4, 'Exact', 5],
    [1.2, 'Very close', 5], // Very close fills all bars like Exact (Maia, Dec 12); the label still differs
    [2.5, 'Close', 3],
    [5, 'Noticeable difference', 2],
    [9, 'Different', 1],
  ])('dE %s (%s) fills %s bars', (de, label, bars) => {
    const m = matchLevel(de);
    expect(m.label).toBe(label);
    expect(m.bars).toBe(bars);
  });
});
