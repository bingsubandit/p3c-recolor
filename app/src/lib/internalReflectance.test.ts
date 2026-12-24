import { describe, expect, it } from 'vitest';
import {
  externalDiffuseReflectance,
  internalDiffuseReflectance,
  plaIndex,
} from './internalReflectance';

describe('internal diffuse reflectance', () => {
  it('n = 1.5 gives about 0.596 (r_e about 0.092)', () => {
    expect(externalDiffuseReflectance(1.5)).toBeCloseTo(0.0918, 3);
    expect(internalDiffuseReflectance(1.5)).toBeCloseTo(0.596, 3);
  });
  it('n = 1 reflects nothing', () => {
    expect(externalDiffuseReflectance(1)).toBeCloseTo(0, 10);
  });
  it('PLA at 589 nm is 1.459 and r_i is in 0.57 to 0.60', () => {
    expect(plaIndex()).toBeCloseTo(1.459, 3);
    const ri = internalDiffuseReflectance(plaIndex());
    expect(ri).toBeGreaterThan(0.57);
    expect(ri).toBeLessThan(0.6);
  });
});
