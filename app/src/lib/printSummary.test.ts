import { describe, expect, it } from 'vitest';
import type { PrintEstimate } from './printEstimate';
import {
  compareText,
  durationText,
  filamentRows,
  gramsText,
  insideRange,
  shareText,
  timeText,
  totalGramsText,
} from './printSummary';

const est = (use: [number, number][]): PrintEstimate =>
  ({
    grams: use.reduce((a, [, g]) => a + g, 0),
    filaments: use.map(([slot, grams]) => ({
      slot,
      grams,
      modelGrams: grams,
      wasteGrams: 0,
    })),
  }) as PrintEstimate;

describe('filamentRows', () => {
  const set = [
    { name: 'Cyan', brand: 'Snapmaker', hex: '#0086D6' },
    { name: 'Magenta', hex: '#EC008C' },
    { name: 'White', hex: '#FFFFFF' },
  ];
  it('names every used head from the set (head k holds filament k) with its share', () => {
    const r = filamentRows(
      est([
        [1, 6],
        [3, 2],
        [5, 12],
      ]),
      set,
    );
    expect(r.map((x) => [x.head, x.name])).toEqual([
      [1, 'Cyan'],
      [3, 'White'],
      [5, 'Filament 5'],
    ]);
    expect(r[0].brand).toBe('Snapmaker');
    expect(r.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1);
    expect(r[2].share).toBeCloseTo(0.6);
  });
  it('leaves out heads that print nothing and handles no use', () => {
    expect(filamentRows(est([[1, 0]]), set)).toEqual([]);
    expect(filamentRows(est([]), set)).toEqual([]);
  });
});

describe('wording', () => {
  it('durations', () => {
    expect(durationText(42 * 60)).toBe('42 min');
    expect(durationText(3 * 3600)).toBe('3 h');
    expect(durationText(3 * 3600 + 42 * 60 + 20)).toBe('3 h 42 min');
    expect(durationText(-5)).toBe('0 min');
  });
  it('shows the time in hours and minutes to 5 minutes, and whole grams', () => {
    expect(timeText(89 * 60)).toBe('≈ 1 h 30 min');
    expect(timeText(10 * 3600)).toBe('≈ 10 h');
    expect(timeText(47 * 60)).toBe('≈ 45 min');
    expect(timeText(20)).toBe('≈ 5 min');
    expect(totalGramsText(16.42)).toBe('≈ 16 g');
    expect(totalGramsText(0.2)).toBe('≈ 1 g');
    expect(gramsText(6.24)).toBe('≈ 6.2 g');
    expect(gramsText(120.4)).toBe('≈ 120 g');
  });
  it('shares', () => {
    expect(shareText(0.27)).toBe('27%');
    expect(shareText(0.05)).toBe('<10%');
    expect(shareText(0)).toBe('0%');
  });
  it('compares with the value Studio shows', () => {
    expect(compareText(80, 100)).toBe('20% below Studio');
    expect(compareText(105, 100)).toBe('5% above Studio');
    expect(compareText(100, 100)).toBe('equal to Studio');
    expect(compareText(100, 0)).toBeNull();
    expect(insideRange(100, 115, 0.2)).toBe(true);
    expect(insideRange(100, 130, 0.2)).toBe(false);
  });
});
