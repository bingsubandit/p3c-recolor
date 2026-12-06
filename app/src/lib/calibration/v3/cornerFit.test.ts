import { describe, expect, it } from 'vitest';
import { fitCorner, type CornerImage } from './cornerFit';

// deterministic gaussian-ish noise
function rng(seed: number) {
  let s = seed;
  const u = () => ((s = (s * 1664525 + 1013904223) >>> 0) + 0.5) / 4294967296;
  return () => {
    let t = 0;
    for (let i = 0; i < 6; i++) t += u();
    return (t - 3) / Math.sqrt(0.5);
  };
}

/**
 * A dark quadrant (dark base) with its corner at (cx, cy); the dark region lies to the right of the
 * vertical edge and below the horizontal edge, both rotated by `deg`. 4x4 supersampled, separable gaussian
 * blur of `sigma` px, additive noise, 8 bit quantisation.
 */
function render(
  cx: number,
  cy: number,
  deg: number,
  sigma: number,
  noise: number,
  seed = 1,
  size = 120,
): CornerImage {
  const a = (deg * Math.PI) / 180;
  const ca = Math.cos(a),
    sa = Math.sin(a);
  const cov = new Float64Array(size * size);
  const ss = 4;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let n = 0;
      for (let j = 0; j < ss; j++)
        for (let i = 0; i < ss; i++) {
          const px = x + (i + 0.5) / ss - cx,
            py = y + (j + 0.5) / ss - cy;
          const u = ca * px + sa * py,
            v = -sa * px + ca * py;
          if (u >= 0 && v >= 0) n++;
        }
      cov[y * size + x] = n / (ss * ss);
    }
  let img = cov;
  if (sigma > 0) {
    const r = Math.ceil(sigma * 4);
    const k = Array.from({ length: 2 * r + 1 }, (_, i) =>
      Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)),
    );
    const sum = k.reduce((s, v) => s + v, 0);
    const pass = (src: Float64Array, horiz: boolean) => {
      const out = new Float64Array(size * size);
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          let s = 0;
          for (let t = -r; t <= r; t++) {
            const xx = Math.min(size - 1, Math.max(0, horiz ? x + t : x));
            const yy = Math.min(size - 1, Math.max(0, horiz ? y : y + t));
            s += k[t + r] * src[yy * size + xx];
          }
          out[y * size + x] = s / sum;
        }
      return out;
    };
    img = pass(pass(cov, true), false);
  }
  const g = rng(seed);
  const data = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    // dark 0.12, paper 0.85
    const v = 0.85 - 0.73 * img[i] + noise * g();
    const q = Math.round(Math.min(1, Math.max(0, v)) * 255);
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = q;
    data[i * 4 + 3] = 255;
  }
  return { width: size, height: size, data };
}

const dist = (a: { x: number; y: number }, x: number, y: number) =>
  Math.hypot(a.x - x, a.y - y);

describe('fitCorner', () => {
  it('finds a sharp axis-aligned corner to sub-pixel accuracy', () => {
    const f = fitCorner(render(60.3, 55.8, 0, 0, 0), { x: 62, y: 53 });
    expect(f).not.toBeNull();
    expect(dist(f!.point, 60.3, 55.8)).toBeLessThan(0.15);
  });

  for (const sigma of [0.5, 1, 2])
    it(`stays within 0.5 px under blur sigma ${sigma} px, noise and rotation`, () => {
      let worst = 0;
      for (let t = 0; t < 12; t++) {
        const cx = 50 + ((t * 0.37) % 1) * 10,
          cy = 50 + ((t * 0.61) % 1) * 10;
        const deg = ((t % 5) - 2) * 2.5;
        const f = fitCorner(render(cx, cy, deg, sigma, 0.02, t + 1), {
          x: cx + ((t % 3) - 1) * 3,
          y: cy + ((t % 4) - 1.5) * 2.5,
        });
        expect(f).not.toBeNull();
        worst = Math.max(worst, dist(f!.point, cx, cy));
      }
      expect(worst).toBeLessThan(0.5);
      // the typical case is far better; guard against regressions
      console.info(
        `corner fit worst error sigma ${sigma}: ${worst.toFixed(3)} px`,
      );
      expect(worst).toBeLessThan(0.3);
    });

  it('works on a dark base with the opposite quadrant orientation of the clicks', () => {
    // click on the dark side of the corner
    const f = fitCorner(render(60, 60, 0, 1, 0.01), { x: 64, y: 64 });
    expect(dist(f!.point, 60, 60)).toBeLessThan(0.25);
  });

  it('returns null without contrast, and when no corner is near the click', () => {
    const flat: CornerImage = {
      width: 80,
      height: 80,
      data: new Uint8ClampedArray(80 * 80 * 4).fill(200),
    };
    expect(fitCorner(flat, { x: 40, y: 40 })).toBeNull();
    expect(fitCorner(render(60, 60, 0, 1, 0.01), { x: 20, y: 20 })).toBeNull();
  });
});
