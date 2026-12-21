import { describe, expect, it } from 'vitest';
import { inContention, normalTail } from './nearCandidates';

describe('normalTail', () => {
  it('matches the standard normal', () => {
    expect(normalTail(0)).toBeCloseTo(0.5, 6);
    expect(normalTail(1.6448536)).toBeCloseTo(0.05, 5);
    expect(normalTail(-1.6448536)).toBeCloseTo(0.95, 5);
  });
});

describe('inContention (Holm step-down against the best)', () => {
  const sd = () => 1;
  const costs = (...c: number[]) =>
    c.map((cost, i) => ({ key: 'k' + i, cost }));
  it('keeps the best alone when everything else is far', () => {
    expect(inContention(costs(0, 20, 30, 40), sd)).toEqual(['k0']);
  });
  it('keeps the entries whose difference the noise explains', () => {
    // sd of a difference sqrt(2): 0.5 is 0.35 sigma away, 12 is 8.5 sigma away
    expect(inContention(costs(0, 0.5, 12), sd)).toEqual(['k0', 'k1']);
  });
  it('is stricter when many entries compete: the same distance is rejected alone and kept among ten', () => {
    // 3.2 is 2.26 sigma (p 0.012): below 0.05 alone, above 0.05 / 10 among ten such entries
    const near = (n: number) =>
      costs(0, ...Array.from({ length: n }, () => 3.2));
    expect(inContention(near(1), sd)).toEqual(['k0']);
    expect(inContention(near(10), sd)).toHaveLength(11);
  });
  it('a finer sd shrinks the set', () => {
    const c = costs(0, 1, 2, 3);
    const coarse = inContention(c, () => 1.1);
    const fine = inContention(c, () => 0.43);
    expect(fine.length).toBeLessThan(coarse.length);
  });
  it('handles an empty list and a single entry', () => {
    expect(inContention([], sd)).toEqual([]);
    expect(inContention(costs(3), sd)).toEqual(['k0']);
  });
});
