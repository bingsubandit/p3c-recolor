import { describe, expect, it } from 'vitest';
import { PEEL_SLOW_MS, peelSlow, peelWanted, softwareGl } from './peelSetup';

describe('peel', () => {
  it('is slow when two of the latest three pictures are', () => {
    const slow = PEEL_SLOW_MS + 1;
    expect(peelSlow([slow, slow])).toBe(false);
    expect(peelSlow([slow, 1, 1])).toBe(false);
    expect(peelSlow([1, slow, slow])).toBe(true);
    expect(peelSlow([slow, slow, 1, 1])).toBe(false);
  });

  it('knows a renderer on the processor by its name', () => {
    expect(softwareGl('ANGLE (Google, Vulkan (SwiftShader Device))')).toBe(
      true,
    );
    expect(softwareGl('ANGLE (Mesa, llvmpipe, OpenGL ES 3.2)')).toBe(true);
    expect(softwareGl('Microsoft Basic Render Driver')).toBe(true);
    expect(softwareGl('Apple GPU')).toBe(false);
    expect(softwareGl('ANGLE (Intel, Intel(R) UHD Graphics)')).toBe(false);
  });

  it('is wanted only where something holds a see-through filament', () => {
    const set = [{ slot: 1 }, { slot: 2, transparency: { kind: 'clear' } }];
    const of = (slots: number[]) => [{ recipe: { slots } }];
    const wanted = (slots: number[], solid: number[] = []) =>
      peelWanted(set as never, of(slots), solid);
    expect(wanted([1])).toBe(false);
    expect(wanted([1, 2])).toBe(true);
    expect(wanted([1], [3])).toBe(true);
  });
});
