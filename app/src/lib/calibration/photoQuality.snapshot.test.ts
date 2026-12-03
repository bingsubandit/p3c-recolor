// Pins today's photoQuality output (full issue lists, in order) over a grid of synthetic photos, so the
// WS3 extraction into photoQualityFromFeatures is provably a pure refactor. The snapshot was recorded
// against the code before the extraction.
import { describe, expect, it } from 'vitest';
import { STRIP } from '../strip';
import { photoQuality } from './photoQuality';
import type { ImageLike, PhotoShot } from './measure';

type C3 = [number, number, number];
interface Opts {
  spacing?: number;
  width?: number;
  nubs?: number;
  banded?: boolean;
  k?: C3;
  w?: C3;
  colour?: C3;
  gain?: (i: number) => number;
  kAt?: (i: number) => C3 | undefined;
  wHalves?: (i: number) => [C3, C3] | undefined;
  noise?: number;
}
const MZ = 14;

function plate(o: Opts = {}): PhotoShot {
  const spacing = o.spacing ?? 150;
  const n = o.nubs ?? 8;
  const x0 = 120;
  const width = o.width ?? Math.round(x0 + spacing * (n - 1) + 120);
  const height = 500;
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 12345;
  const rnd = () =>
    (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let i = 0; i < width * height; i++) {
    data.set([215, 215, 215, 255], i * 4);
  }
  const paint = (a: number, b: number, y0: number, y1: number, c: C3) => {
    for (let y = Math.max(0, Math.round(y0)); y < Math.min(height, y1); y++)
      for (let x = Math.max(0, Math.round(a)); x < Math.min(width, b); x++) {
        const i = (y * width + x) * 4;
        const d = o.noise ? (rnd() - 0.5) * o.noise : 0;
        data[i] = c[0] + d;
        data[i + 1] = c[1] + d;
        data[i + 2] = c[2] + d;
      }
  };
  const pxMm = spacing / STRIP.pitch;
  const dia = STRIP.nubDiameter * pxMm;
  const centers = Array.from({ length: n }, (_, i) => ({
    x: x0 + i * spacing,
    y: 250,
  }));
  const k0 = o.k ?? [6, 6, 6],
    w0 = o.w ?? [225, 225, 225],
    c0 = o.colour ?? [200, 90, 60];
  centers.forEach((p, i) => {
    const g = o.gain?.(i) ?? 1;
    const s = (c: C3): C3 => c.map((v) => Math.min(255, v * g)) as C3;
    const band = (z0: number, z1: number, c: C3) =>
      paint(
        p.x - dia / 2,
        p.x + dia / 2,
        p.y - (z1 - MZ) * pxMm,
        p.y - (z0 - MZ) * pxMm,
        c,
      );
    if (o.banded === false) {
      const c = i === 0 ? k0 : i === n - 1 ? w0 : c0;
      paint(p.x - dia / 2, p.x + dia / 2, p.y - 4 * pxMm, p.y + 4 * pxMm, s(c));
      return;
    }
    band(0, 3, s(o.kAt?.(i) ?? k0));
    const h = o.wHalves?.(i);
    if (h) {
      band(3, 6.5, s(h[1]));
      band(6.5, 10, s(h[0]));
    } else band(3, 10, s(w0));
    band(10, 18, s(i === 0 ? k0 : i === n - 1 ? w0 : c0));
  });
  const image: ImageLike = { width, height, data };
  return {
    image,
    kind: 'wall',
    ...(o.banded === false ? {} : { markerZ: MZ }),
    rows: [
      {
        nubIndices: centers.map((_, i) => i),
        centers,
        refs: { black: 0, white: n - 1 },
      },
    ],
  };
}

const cases: Record<string, () => PhotoShot> = {
  clean: () => plate(),
  cleanOld: () => plate({ banded: false }),
  clipW: () => plate({ w: [255, 255, 255] }),
  clipWOld: () => plate({ banded: false, w: [255, 255, 255] }),
  clipColour: () => plate({ colour: [255, 90, 60] }),
  crushK: () => plate({ k: [0, 0, 0] }),
  tint: () => plate({ w: [225, 190, 120] }),
  tintHeavy: () => plate({ w: [225, 150, 100] }),
  liftedBlack: () => plate({ k: [90, 90, 90] }),
  liftedBlackHeavy: () => plate({ k: [150, 150, 150] }),
  lowRes: () => plate({ spacing: 40 }),
  lowResMid: () => plate({ spacing: 90 }),
  cutRef: () => plate({ width: 120 + 150 * 7 + 30 }),
  cutOld: () => plate({ banded: false, width: 120 + 150 * 7 + 30 }),
  glare: () => plate({ kAt: (i) => (i === 3 ? [120, 120, 120] : undefined) }),
  uneven: () =>
    plate({
      wHalves: (i) =>
        i === 3
          ? [
              [225, 225, 225],
              [150, 150, 150],
            ]
          : undefined,
    }),
  unevenMany: () =>
    plate({
      wHalves: () => [
        [225, 225, 225],
        [150, 150, 150],
      ],
    }),
  gradient: () => plate({ gain: (i) => 1 - i * 0.1 }),
  gradientStrong: () => plate({ gain: (i) => 1 - i * 0.12 }),
  flat: () => plate({ w: [20, 20, 20], k: [6, 6, 6] }),
  noisy: () => plate({ noise: 60 }),
  noisyOld: () => plate({ banded: false, noise: 60 }),
  smallRow: () => plate({ nubs: 3 }),
  missingBoth: () => {
    const s = plate();
    s.rows[0].refs.missing = { black: true, white: true };
    return s;
  },
  missingBothPaper: () => {
    const s = plate();
    s.rows[0].refs.missing = { black: true, white: true };
    s.paper = { x: 60, y: 450 };
    return s;
  },
  paperOutside: () => {
    const s = plate();
    s.paper = { x: 2, y: 450 };
    return s;
  },
  whiteOnly: () => {
    const s = plate();
    s.rows[0].refs = { white: 7 };
    return s;
  },
  twoRows: () => {
    const s = plate();
    s.rows.push({
      ...s.rows[0],
      nubIndices: s.rows[0].nubIndices.map((i) => i + 8),
      centers: s.rows[0].centers.map((p) => ({ x: p.x, y: p.y + 10 })),
    });
    return s;
  },
  unmarked: () => {
    const s = plate();
    s.rows[0].centers = [];
    return s;
  },
  cone: () => ({ ...plate({ banded: false }), kind: 'cone' }),
};

describe('photoQuality snapshot (pins the pre-refactor behaviour)', () => {
  for (const [name, make] of Object.entries(cases))
    it(name, () => {
      expect(photoQuality(make())).toMatchSnapshot();
    });
});
