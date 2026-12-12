import { describe, expect, it } from 'vitest';
import {
  ACCEPTABLE_DE,
  DIFFERENT_DE,
  PERCEPTIBLE_DE,
  PREDICTION_FLOOR_DE,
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
  it('the prediction floor is the held-out calibrated median (3.68, data/benchmark/results.md)', () => {
    expect(PREDICTION_FLOOR_DE).toBeGreaterThanOrEqual(3.68);
    expect(PREDICTION_FLOOR_DE).toBeLessThan(3.8);
  });
});

describe('matchLevel without the cap (floor 0): the bands', () => {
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
  ])('dE %s -> %s', (de, id) => expect(matchLevel(de, 0).id).toBe(id));
});

describe('matchLevel with the honesty cap (default floor)', () => {
  it('never claims Exact, Very close or Close: below the floor it says so', () => {
    for (const de of [0, 0.5, 1, 2, 3.3, 3.6])
      expect(matchLevel(de)).toMatchObject({
        id: 'asClose',
        label: 'As close as we can predict',
        far: false,
      });
  });
  it('at and above the floor the plain bands apply and are never softened', () => {
    expect(matchLevel(PREDICTION_FLOOR_DE).id).toBe('noticeable');
    expect(matchLevel(5).id).toBe('noticeable');
    expect(matchLevel(6.6).id).toBe('noticeable');
    expect(matchLevel(7).id).toBe('different');
    expect(matchLevel(7).far).toBe(true);
    expect(matchLevel(5).far).toBe(false);
  });
  it('a lower floor lets the better words through', () => {
    expect(matchLevel(0.5, 0.4).id).toBe('exact');
    expect(matchLevel(0.3, 0.4).id).toBe('asClose');
  });
});
