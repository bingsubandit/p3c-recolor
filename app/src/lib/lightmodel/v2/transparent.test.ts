import { describe, expect, it } from 'vitest';
import { linToLab } from '../../color';
import {
  BACKGROUND_R,
  predictPart,
  resolvePartThickness,
  transparentOptics,
} from './transparent';

// SANITY CHECKS of the transparent-part prior, NOT validation against prints (docs/transparency-model.md).
// Few photons: tolerances are wide on purpose.

const M = { ri: 0.6 };
const P = 4000;
const clear = { kind: 'clear' as const };
const red = { kind: 'tinted' as const, tintHex: '#d02020', attenuationMm: 3 };
const mean = (v: number[]) => (v[0] + v[1] + v[2]) / 3;
const pr = (
  t: typeof clear | typeof red,
  mm: number,
  bg: 'white' | 'black' | 'backlit',
) => predictPart(M, t, { photons: P, thicknessMm: mm, background: bg });

describe('transparentOptics (prior)', () => {
  it('clear: grey, scattering floor only, no absorption', () => {
    const o = transparentOptics(clear);
    expect(o.mut[0]).toBeCloseTo(0.14, 9);
    expect(o.alb).toEqual([1, 1, 1]);
  });
  it('tinted: Beer-Lambert, T of one attenuation length equals the tint', () => {
    const o = transparentOptics(red);
    const mua = o.mut.map((m, c) => m * (1 - o.alb[c]));
    const T = mua.map((a) => Math.exp(-a * 3));
    // linear tint of #d02020: r 0.63, g = b 0.0144 (the scattering floor is not absorption)
    expect(T[0]).toBeCloseTo(0.6308, 2);
    expect(T[1]).toBeCloseTo(0.0144, 3);
    // doubling the length squares the transmittance
    expect(Math.exp(-mua[0] * 6)).toBeCloseTo(T[0] ** 2, 6);
  });
});

describe('resolvePartThickness', () => {
  it('numbers pass, auto is not implemented without a measured value', () => {
    expect(resolvePartThickness(2.5)).toEqual({ ok: true, mm: 2.5 });
    expect(resolvePartThickness('auto')).toEqual({
      ok: false,
      reason: 'auto-not-implemented',
    });
    expect(resolvePartThickness('auto', 4)).toEqual({ ok: true, mm: 4 });
    expect(resolvePartThickness(-1)).toEqual({ ok: false, reason: 'invalid' });
    expect(() =>
      predictPart(M, clear, { photons: 10, background: 'white' }),
    ).toThrow(/auto-not-implemented/);
  });
});

describe('predictPart sanity (not validation)', () => {
  it('clear part over white is close to the backing, over black dark', () => {
    const w = pr(clear, 2, 'white');
    const k = pr(clear, 2, 'black');
    console.log('clear 2mm white', w.value, 'black', k.value);
    expect(mean(w.value)).toBeGreaterThan(0.55);
    expect(mean(w.value)).toBeLessThan(BACKGROUND_R.white + 0.02);
    expect(mean(k.value)).toBeLessThan(0.08);
  });
  it('energy never above 1 (reflect + transmit of a clear slab)', () => {
    const r = pr(clear, 3, 'black');
    const t = pr(clear, 3, 'backlit');
    console.log('clear 3mm over black', r.value, 'backlit', t.value);
    for (let c = 0; c < 3; c++) {
      expect(t.value[c]).toBeLessThanOrEqual(1.02);
      expect(r.value[c] + t.value[c]).toBeLessThanOrEqual(1.03);
    }
  });
  it('thicker tinted part is darker; chroma rises from thin to moderate, then falls as it blackens', () => {
    const lab = (mm: number) => linToLab(pr(red, mm, 'white').value);
    const L = [0.2, 1, 6].map(lab);
    const C = L.map((l) => Math.hypot(l[1], l[2]));
    console.log(
      'red over white L',
      L.map((l) => l[0]),
      'chroma',
      C,
    );
    expect(L[1][0]).toBeLessThan(L[0][0]);
    expect(L[2][0]).toBeLessThan(L[1][0]);
    expect(C[1]).toBeGreaterThan(C[0]);
    expect(C[2]).toBeLessThan(C[1]);
  });
  it('backlit transmits more than over black; monotone in thickness', () => {
    const lit = pr(red, 2, 'backlit').value;
    const dark = pr(red, 2, 'black').value;
    console.log('red 2mm backlit', lit, 'over black', dark);
    expect(mean(lit)).toBeGreaterThan(mean(dark));
    let prev = Infinity;
    for (const mm of [0.5, 1, 2, 4, 8]) {
      const v = pr(red, mm, 'backlit').value[0];
      console.log('red backlit red channel', mm, v);
      expect(v).toBeLessThan(prev + 0.02);
      prev = v;
    }
    let prevG = Infinity;
    for (const mm of [0.5, 1, 2, 4, 8]) {
      const v = pr(red, mm, 'white').value[1];
      expect(v).toBeLessThan(prevG + 0.02);
      prevG = v;
    }
  });
  it('variance has the Prediction shape', () => {
    const p = pr(red, 2, 'white');
    expect(p.variance?.length).toBe(3);
    expect(p.value.every((x) => x >= 0)).toBe(true);
  });
});
