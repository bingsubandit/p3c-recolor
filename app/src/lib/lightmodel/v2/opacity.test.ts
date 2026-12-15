import { describe, expect, it } from 'vitest';
import type { RGB } from '../../color';
import { builtinModel } from '../../../../tests/fixtures/historical/ownerFit';
import {
  filamentRoles,
  hasOpaqueDark,
  type SetFilament,
} from '../../filaments';
import { v1ToV2 } from './model';
import {
  filamentOpaque,
  hidingContrast,
  isOpaque,
  opticsHidingContrast,
} from './opacity';

// MC test: opacity is a physical definition (1.2 mm wall over K vs W < 2 DE00).

const TK = { mut: [0.43, 0.39, 0.43] as RGB, alb: [0.59, 0.59, 0.59] as RGB };

describe('opacity', () => {
  const shipped = v1ToV2(builtinModel());
  it('shipped black is opaque', () => {
    expect(hidingContrast(shipped, 3)).toBeLessThan(2);
    expect(isOpaque(shipped, 3)).toBe(true);
    expect(isOpaque(builtinModel(), 3)).toBe(true);
  });
  it('the TK primary fit is not opaque', () => {
    expect(opticsHidingContrast(TK)).toBeGreaterThan(2);
    expect(filamentOpaque({ optics: TK })).toBe(false);
  });
  it('without optics the TD decides (translucent above 2.5 mm, unknown counts as opaque)', () => {
    expect(filamentOpaque({ td: 3 })).toBe(false);
    expect(filamentOpaque({ td: 2.5 })).toBe(true);
    expect(filamentOpaque({})).toBe(true);
  });
  it('declared clear or tinted transparency is translucent, with or without TD', () => {
    expect(filamentOpaque({ transparency: { kind: 'clear' } })).toBe(false);
    expect(filamentOpaque({ transparency: { kind: 'tinted' } })).toBe(false);
    expect(filamentOpaque({ td: 1, transparency: { kind: 'tinted' } })).toBe(
      false,
    );
  });
});

describe('opaque dark filament keyed to opacity', () => {
  const set = (k: Partial<SetFilament>): SetFilament[] => [
    { slot: 1, name: 'White', hex: '#f5f5f5' },
    { slot: 2, name: 'Black', hex: '#101010', ...k },
  ];
  it('an opaque black stays dark', () => {
    expect(filamentRoles(set({}))[1].dark).toBe(true);
    expect(filamentRoles(set({ td: 1 }))[1].dark).toBe(true);
  });
  it('a translucent black (TD above 2.5, or calibrated optics) is not dark', () => {
    expect(filamentRoles(set({ td: 4 }))[1].dark).toBe(false);
    expect(filamentRoles(set({ optics: TK }))[1].dark).toBe(false);
  });
  it('the direct check (hasOpaqueDark) follows the opacity key; an old opaqueDark field changes nothing', () => {
    expect(hasOpaqueDark(set({}))).toBe(true);
    expect(hasOpaqueDark(set({ td: 4 }))).toBe(false);
    expect(hasOpaqueDark(set({ optics: TK }))).toBe(false);
    const old = { td: 4, opaqueDark: true } as Partial<SetFilament>;
    expect(hasOpaqueDark(set(old))).toBe(false);
    expect(filamentRoles(set({ opaqueDark: false } as object))[1].dark).toBe(
      true,
    );
  });
  it('a white filament is never dark', () => {
    for (const r of filamentRoles(set({})).slice(0, 1))
      expect(r.dark).toBe(false);
  });
});
