import { describe, expect, it } from 'vitest';
import { srgbToLinear } from '../../color';
import type { ImageLike, Pt } from '../measure';
import { quadPixels, statOf } from './sample';

const W = 64,
  H = 48;
const quad: Pt[] = [
  { x: 8, y: 6 },
  { x: 56, y: 6 },
  { x: 56, y: 42 },
  { x: 8, y: 42 },
];

/** Smooth gradient plus a bright glare patch, as unquantised encoded floats (0-255). */
function encoded(): Float32Array {
  const d = new Float32Array(W * H * 4);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const k = (y * W + x) * 4;
      const glare = x > 40 && y < 14 ? 60 : 0;
      d[k] = 120 + x + glare;
      d[k + 1] = 140 + y * 1.5 + glare;
      d[k + 2] = 160 + ((x + y) % 7) * 3;
      d[k + 3] = 255;
    }
  return d;
}
const to8 = (d: Float32Array): Uint8ClampedArray => Uint8ClampedArray.from(d);
const toLinear = (d: ArrayLike<number>): Float32Array => {
  const f = new Float32Array(d.length);
  for (let i = 0; i < d.length; i++)
    f[i] = i % 4 === 3 ? 1 : srgbToLinear(d[i] / 255);
  return f;
};
const img8 = (d: Uint8ClampedArray): ImageLike => ({
  width: W,
  height: H,
  data: d,
});
const imgF = (f: Float32Array, d8: Uint8ClampedArray): ImageLike => ({
  width: W,
  height: H,
  data: d8,
  linear: true,
  dataF32: f,
});

describe('float linear sampling', () => {
  const e = encoded();
  const d8 = to8(e);
  for (const stat of ['median', 'p30'] as const) {
    it(`float of the same 8-bit values reads the same (${stat})`, () => {
      const a = statOf(quadPixels(img8(d8), quad), stat);
      const b = statOf(quadPixels(imgF(toLinear(d8), d8), quad), stat);
      console.log(stat, 'same values: 8-bit', a.lin, 'float', b.lin);
      for (let c = 0; c < 3; c++)
        expect(Math.abs(b.lin[c] / a.lin[c] - 1)).toBeLessThan(1e-4);
      expect(b.n).toBe(a.n);
      expect(b.clipFrac).toBeCloseTo(a.clipFrac, 6);
      expect(b.crushFrac).toBeCloseTo(a.crushFrac, 6);
      expect(b.spread).toBeCloseTo(a.spread, 4);
    });
    it(`float of the unquantised image is within 8-bit quantisation (${stat})`, () => {
      const a = statOf(quadPixels(img8(d8), quad), stat);
      const b = statOf(quadPixels(imgF(toLinear(e), d8), quad), stat);
      let worst = 0;
      for (let c = 0; c < 3; c++)
        worst = Math.max(worst, Math.abs(b.lin[c] / a.lin[c] - 1));
      console.log(stat, 'quantisation difference', worst);
      expect(worst).toBeLessThan(0.015);
    });
  }
  it('values above 1 and clipping are kept', () => {
    const f = new Float32Array(W * H * 4).fill(1.4);
    const s = statOf(
      quadPixels(imgF(f, new Uint8ClampedArray(W * H * 4)), quad),
      'median',
    );
    expect(s.lin[0]).toBeCloseTo(1.4, 5);
    expect(s.clipFrac).toBe(1);
  });
  it('an image without linear data keeps the 8-bit path', () => {
    const px = quadPixels(
      { width: W, height: H, data: d8, dataF32: toLinear(d8) },
      quad,
    );
    expect(px.linear).toBeUndefined();
  });
});
