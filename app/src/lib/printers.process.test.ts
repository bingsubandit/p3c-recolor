import { describe, expect, it } from 'vitest';
import {
  P3C_PROFILE,
  firstValue,
  processSettings,
  type PrinterProfile,
} from './printers';

const withSettings = (settings: Record<string, unknown>): PrinterProfile => ({
  ...P3C_PROFILE,
  template: {
    settings,
    sliceInfo: '',
    filamentSettings: [],
    application: '',
  },
});

describe('processSettings', () => {
  it('reads the layer height, walls and sub-layer mode of the P3C template', () => {
    const p = processSettings(P3C_PROFILE);
    expect(p.layerHeight).toBeGreaterThan(0);
    expect(p.wallLoops).toBeGreaterThan(0);
    expect(p.mixedSublayer).toBe(true);
    expect(p.settings).toBe(processSettings(P3C_PROFILE).settings);
  });

  it('takes the first element of a list and treats absent values as unknown', () => {
    const p = processSettings(
      withSettings({
        layer_height: ['0.16', '0.2'],
        wall_loops: '3',
        enable_mixed_color_sublayer: ['0'],
      }),
    );
    expect(p).toMatchObject({
      layerHeight: 0.16,
      wallLoops: 3,
      mixedSublayer: false,
    });
    const none = processSettings(withSettings({}));
    expect(none.layerHeight).toBeUndefined();
    expect(none.wallLoops).toBeUndefined();
    expect(none.mixedSublayer).toBe(true);
  });

  it('firstValue unwraps a one-element list and keeps a scalar', () => {
    expect(firstValue(['a', 'b'])).toBe('a');
    expect(firstValue('a')).toBe('a');
    expect(firstValue(undefined)).toBeUndefined();
  });
});
