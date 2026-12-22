import { describe, expect, it } from 'vitest';
import type { PrintEstimate } from './printEstimate';
import {
  compareText,
  durationText,
  filamentRows,
  gramsRangeText,
  gramsText,
  insideRange,
  shareText,
  timeRangeText,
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
  it('names every used head from the set (head k of the colour slots holds filament k) with its share', () => {
    const r = filamentRows(
      est([
        [1, 6],
        [3, 2],
        [5, 12],
      ]),
      set,
      [1, 2, 5],
    );
    expect(r.map((x) => [x.head, x.name])).toEqual([
      [1, 'Cyan'],
      [3, 'Filament 3'],
      [5, 'White'],
    ]);
    expect(r[0].brand).toBe('Snapmaker');
    expect(r.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1);
    expect(r[2].share).toBeCloseTo(0.6);
  });
  it('leaves out heads that print nothing and handles no use', () => {
    expect(filamentRows(est([[1, 0]]), set, [1, 2, 5])).toEqual([]);
    expect(filamentRows(est([]), set, [1, 2, 5])).toEqual([]);
  });
});

describe('wording', () => {
  it('durations', () => {
    expect(durationText(42 * 60)).toBe('42 min');
    expect(durationText(3 * 3600)).toBe('3 h');
    expect(durationText(3 * 3600 + 42 * 60 + 20)).toBe('3 h 42 min');
    expect(durationText(-5)).toBe('0 min');
  });
  it('a time is a range with ≈: minutes under two hours, hours above', () => {
    expect(timeRangeText(89 * 60, 0.2)).toBe('≈ 70–105 min');
    expect(timeRangeText(10 * 3600, 0.2)).toBe('≈ 8–12 h');
    expect(timeRangeText(2.5 * 3600, 0.2)).toBe('≈ 2–3 h');
  });
  it('a weight is a range with ≈ and a single filament one value with ≈', () => {
    expect(gramsRangeText(16.42, 0.2)).toBe('≈ 13–20 g');
    expect(gramsRangeText(27.25, 0.2)).toBe('≈ 22–33 g');
    expect(gramsRangeText(150, 0.2)).toBe('≈ 120–180 g');
    expect(gramsText(6.24)).toBe('≈ 6.2 g');
    expect(gramsText(120.4)).toBe('≈ 120 g');
  });
  it('a range never collapses to one number', () => {
    expect(gramsRangeText(10, 0.02)).toBe('≈ 9–11 g');
    expect(gramsRangeText(10.2, 0.01)).toBe('≈ 10–11 g');
    expect(timeRangeText(2.5 * 3600, 0.01)).toBe('≈ 2–3 h');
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
