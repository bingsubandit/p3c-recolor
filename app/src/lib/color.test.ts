import { describe, expect, it } from 'vitest';
import { deltaE00, hexToLab, hexToLin, linToHex, type Lab } from './color';

// Sharma, Wu, Dalal 2005 supplementary test data (selected pairs)
const pairs: [Lab, Lab, number][] = [
  [[50, 2.6772, -79.7751], [50, 0, -82.7485], 2.0425],
  [[50, 3.1571, -77.2803], [50, 0, -82.7485], 2.8615],
  [[50, 2.8361, -74.02], [50, 0, -82.7485], 3.4412],
  [[50, -1.3802, -84.2814], [50, 0, -82.7485], 1.0],
  [[50, 2.5, 0], [50, 0, -2.5], 4.3065],
  [[50, 2.5, 0], [73, 25, -18], 27.1492],
  [[50, 2.5, 0], [61, -5, 29], 22.8977],
  [[60.2574, -34.0099, 36.2677], [60.4626, -34.1751, 39.4387], 1.2644],
  [[22.7233, 20.0904, -46.694], [23.0331, 14.973, -42.5619], 2.0373],
  [[90.8027, -2.0831, 1.441], [91.1528, -1.6435, 0.0447], 1.4441],
];
describe('deltaE00', () => {
  for (const [a, b, e] of pairs) {
    it(`matches ${a} vs ${b}`, () => {
      expect(deltaE00(a, b)).toBeCloseTo(e, 3);
      expect(deltaE00(b, a)).toBeCloseTo(e, 3);
    });
  }
});
describe('conversions', () => {
  it('hex roundtrip', () => {
    for (const h of ['#EC008C', '#0086D6', '#123456', '#FFFFFF', '#000000'])
      expect(linToHex(hexToLin(h))).toBe(h);
  });
  it('white is L=100', () =>
    expect(hexToLab('#FFFFFF')[0]).toBeCloseTo(100, 2));
});
