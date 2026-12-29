import { describe, expect, it } from 'vitest';
import { BUILTIN_SET, type SetFilament } from './filaments';
import { linToLab } from './color';
import {
  SEE_THROUGH_ESTIMATE_LABEL,
  printsSolid,
  resolveSeeThroughSlot,
  seeThroughColor,
  seeThroughFilaments,
} from './seeThrough';

const cmykw = BUILTIN_SET.filaments;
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
  const WHITE = '#EEEEEE';
  const RED = '#C03030';
  it('a set without see-through filaments gives no slot', () => {
    expect(seeThroughFilaments(cmykw)).toEqual([]);
    expect(resolveSeeThroughSlot({}, WHITE, cmykw)).toBeUndefined();
    expect(resolveSeeThroughSlot({ slot: 2 }, RED, cmykw)).toBeUndefined();
  });
  it("takes the see-through filament closest to the part's colour", () => {
    expect(resolveSeeThroughSlot({}, WHITE, withClear)).toBe(5);
    expect(resolveSeeThroughSlot({}, RED, withClear)).toBe(5);
    expect(resolveSeeThroughSlot({}, RED, withBoth)).toBe(6);
    expect(resolveSeeThroughSlot({}, WHITE, withBoth)).toBe(5);
  });
  it("the user's pick wins while it is still a see-through filament of the set", () => {
    expect(resolveSeeThroughSlot({ slot: 6 }, WHITE, withBoth)).toBe(6);
    expect(resolveSeeThroughSlot({ slot: 2 }, WHITE, withBoth)).toBe(5);
    expect(resolveSeeThroughSlot({ slot: 6 }, RED, withClear)).toBe(5);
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
  it("a part has its filament's colour and distance: an older part's own tint and distance are not used", () => {
    const red = withBoth[5];
    const old = {
      kind: 'clear' as const,
      tintHex: '#2040D0',
      attenuationMm: 50,
    };
    expect(seeThroughColor(old, 2, red).hex).toBe(
      seeThroughColor({ kind: 'tinted' }, 2, red).hex,
    );
    const far = { ...red, transparency: { kind: 'tinted' as const } };
    expect(L(seeThroughColor({ kind: 'clear' }, 2, red))).toBeLessThan(
      L(seeThroughColor({ kind: 'clear' }, 2, far)),
    );
  });
  it('the label says estimate, not calibrated', () => {
    expect(SEE_THROUGH_ESTIMATE_LABEL).toBe('estimate, not calibrated');
  });
});

describe('printsSolid', () => {
  const set = [
    { slot: 1, name: 'C', hex: '#0086d6' },
    {
      slot: 2,
      name: 'Clear',
      hex: '#f4f4f4',
      transparency: { kind: 'clear' as const },
    },
  ];
  const clear = { slots: [2], ratios: [1] };
  const cyan = { slots: [1], ratios: [1] };
  it('without a percentage keeps the condition of before: the set has a spool for the setting', () => {
    expect(printsSolid({ kind: 'clear' }, '#4f8fd0', cyan, set)).toBe(true);
    expect(
      printsSolid({ kind: 'clear' }, '#4f8fd0', cyan, set.slice(0, 1)),
    ).toBe(false);
  });
  it('with a percentage asks what the mix holds', () => {
    const t = { kind: 'clear' as const, percent: 60 };
    expect(printsSolid(t, '#4f8fd0', clear, set)).toBe(true);
    expect(printsSolid(t, '#4f8fd0', cyan, set)).toBe(false);
    expect(printsSolid({ ...t, percent: 0 }, '#4f8fd0', clear, set)).toBe(
      false,
    );
  });
});
