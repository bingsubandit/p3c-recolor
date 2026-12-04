import { describe, expect, it } from 'vitest';
import { PRESETS, type SetFilament } from './filaments';
import { linToLab } from './color';
import {
  SEE_THROUGH_ESTIMATE_LABEL,
  resolveSeeThroughSlot,
  seeThroughColor,
  seeThroughFilaments,
} from './seeThrough';

const cmykw = PRESETS.find((p) => p.builtin)!.filaments;
const withClear: SetFilament[] = [
  ...cmykw.slice(0, 4),
  {
    slot: 5,
    name: 'Clear',
    hex: '#F4F4F4',
    transparency: { kind: 'clear', attenuationMm: 20 },
  },
];
const withBoth: SetFilament[] = [
  ...withClear,
  {
    slot: 6,
    name: 'Red glass',
    hex: '#D02020',
    transparency: { kind: 'tinted', attenuationMm: 3 },
  },
];

describe('resolveSeeThroughSlot', () => {
  it('a set without clear or tinted filaments gives no slot', () => {
    expect(seeThroughFilaments(cmykw)).toEqual([]);
    expect(resolveSeeThroughSlot({ kind: 'clear' }, cmykw)).toBeUndefined();
    expect(resolveSeeThroughSlot({ kind: 'tinted' }, cmykw)).toBeUndefined();
  });
  it('takes the first filament of the same kind, a tinted one is not used for clear', () => {
    expect(resolveSeeThroughSlot({ kind: 'clear' }, withClear)).toBe(5);
    expect(
      resolveSeeThroughSlot({ kind: 'tinted' }, withClear),
    ).toBeUndefined();
    expect(resolveSeeThroughSlot({ kind: 'tinted' }, withBoth)).toBe(6);
    expect(resolveSeeThroughSlot({ kind: 'clear' }, withBoth)).toBe(5);
  });
  it("the user's pick wins while it is still a see-through filament of the set", () => {
    expect(resolveSeeThroughSlot({ kind: 'clear', slot: 6 }, withBoth)).toBe(6);
    expect(resolveSeeThroughSlot({ kind: 'clear', slot: 2 }, withBoth)).toBe(5);
    expect(resolveSeeThroughSlot({ kind: 'clear', slot: 6 }, withClear)).toBe(
      5,
    );
  });
});

describe('seeThroughColor (estimate from predictPart, uncalibrated)', () => {
  const L = (c: { lin: [number, number, number] }) => linToLab(c.lin)[0];
  it('is deterministic and a valid hex', () => {
    const a = seeThroughColor({ kind: 'clear' }, 2);
    const b = seeThroughColor({ kind: 'clear' }, 2);
    expect(a).toEqual(b);
    expect(a.hex).toMatch(/^#[0-9A-F]{6}$/i);
  });
  it('clear over white is light, over black dark, backlit lightest', () => {
    const w = seeThroughColor({ kind: 'clear', background: 'white' }, 2);
    const k = seeThroughColor({ kind: 'clear', background: 'black' }, 2);
    const bl = seeThroughColor({ kind: 'clear', background: 'backlit' }, 2);
    expect(L(w)).toBeGreaterThan(L(k) + 30);
    expect(L(bl)).toBeGreaterThan(L(w) - 5);
  });
  it('a thicker tinted part is darker and its thickness is the control value', () => {
    const t = { kind: 'tinted' as const, tintHex: '#D02020', attenuationMm: 3 };
    const thin = seeThroughColor(t, 0.5);
    const thick = seeThroughColor(t, 8);
    expect(L(thick)).toBeLessThan(L(thin) - 10);
    expect(thick.thicknessMm).toBe(8);
  });
  it('a tinted part without a tint uses the filament colour', () => {
    const f = withBoth[5];
    const c = seeThroughColor({ kind: 'tinted' }, 2, f);
    const [, a] = linToLab(c.lin);
    expect(a).toBeGreaterThan(10); // red
  });
  it('the label says estimate, not calibrated', () => {
    expect(SEE_THROUGH_ESTIMATE_LABEL).toBe('estimate, not calibrated');
  });
});
