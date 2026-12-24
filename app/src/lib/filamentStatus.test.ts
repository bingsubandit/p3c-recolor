import { describe, expect, it } from 'vitest';
import {
  calTip,
  calibratedCount,
  filamentCalStates,
  uncalibratedIn,
  uncalibratedNames,
} from './filamentStatus';
import { joinNames } from './joinNames';
import type { FilamentStatus } from './sets';

const st = (
  slot: number,
  over: Partial<FilamentStatus> = {},
): FilamentStatus => ({
  slot,
  name: `F${slot}`,
  calibrated: true,
  ...over,
});

describe('filamentCalStates', () => {
  it('a filament without stored optics is not calibrated', () => {
    const r = filamentCalStates([st(1, { calibrated: false })], 'bambu-p3c');
    expect(r[0].state).toBe('uncalibrated');
  });

  it('stored optics with no printer count as made on the P3C', () => {
    expect(filamentCalStates([st(1)], 'bambu-p3c')[0].state).toBe('calibrated');
    expect(filamentCalStates([st(1)], 'bambu-x1-carbon')[0]).toMatchObject({
      state: 'elsewhere',
      printer: 'bambu-p3c',
    });
  });

  it('optics fitted on the active printer are calibrated, on another one "elsewhere"', () => {
    const r = filamentCalStates(
      [st(1, { printer: 'bambu-x1-carbon' }), st(2, { printer: 'bambu-p3c' })],
      'bambu-x1-carbon',
    );
    expect(r.map((c) => c.state)).toEqual(['calibrated', 'elsewhere']);
  });

  it('an unknown active printer compares nothing', () => {
    const r = filamentCalStates(
      [st(1, { printer: 'bambu-x1-carbon' })],
      undefined,
    );
    expect(r[0].state).toBe('calibrated');
  });

  it('is per filament: one new filament is the only one not calibrated', () => {
    const r = filamentCalStates(
      [st(1), st(2), st(3), st(4, { calibrated: false }), st(5)],
      'bambu-p3c',
    );
    expect(r.map((c) => c.state)).toEqual([
      'calibrated',
      'calibrated',
      'calibrated',
      'uncalibrated',
      'calibrated',
    ]);
    expect(calibratedCount(r)).toBe(4);
  });

  it('counts "elsewhere" filaments as calibrated', () => {
    const r = filamentCalStates(
      [st(1, { printer: 'bambu-x1-carbon' }), st(2, { calibrated: false })],
      'bambu-p3c',
    );
    expect(calibratedCount(r)).toBe(1);
  });
});

describe('uncalibratedIn', () => {
  const cal = filamentCalStates(
    [st(1), st(2, { calibrated: false }), st(3), st(4, { calibrated: false })],
    'bambu-p3c',
  );
  it('names the uncalibrated filaments a mix uses', () => {
    expect(
      uncalibratedIn({ slots: [1, 2, 4], ratios: [0.5, 0.25, 0.25] }, cal),
    ).toEqual(['F2', 'F4']);
  });
  it('is empty when the mix uses only calibrated filaments, or unknown slots', () => {
    expect(uncalibratedIn({ slots: [1, 3], ratios: [0.5, 0.5] }, cal)).toEqual(
      [],
    );
    expect(uncalibratedIn({ slots: [9], ratios: [1] }, cal)).toEqual([]);
  });
});

describe('calTip', () => {
  it('says what each state means in plain words', () => {
    const [a, b, c] = filamentCalStates(
      [st(1), st(2, { calibrated: false }), st(3, { printer: 'x' })],
      'bambu-p3c',
    );
    expect(calTip(a)).toMatch(/is calibrated/);
    expect(calTip(b)).toMatch(/not calibrated.*less certain/);
    expect(calTip(c, 'X1 Carbon')).toMatch(/calibrated on a X1 Carbon/);
  });
});

describe('lists of uncalibrated filaments read in slot order', () => {
  const cal = filamentCalStates(
    ['Cyan', 'Magenta', 'Yellow', 'Black', 'White'].map((name, i) =>
      st(i + 1, { name, calibrated: i === 3 }),
    ),
  );
  const recipe = (slots: number[]) => ({ slots }) as never;

  it('whatever order the rows use them in', () => {
    const names = uncalibratedNames(
      [recipe([2, 3]), recipe([5, 1]), recipe([4, 2])],
      cal,
    );
    expect(names).toEqual(['Cyan', 'Magenta', 'Yellow', 'White']);
    expect(joinNames(names)).toBe('Cyan, Magenta, Yellow and White');
  });

  it('joins one, two and three names', () => {
    expect(joinNames(['A'])).toBe('A');
    expect(joinNames(['A', 'B'])).toBe('A and B');
    expect(joinNames(['A', 'B', 'C'])).toBe('A, B and C');
  });
});
