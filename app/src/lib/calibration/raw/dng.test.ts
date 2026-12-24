import { describe, expect, it } from 'vitest';
import {
  writeDng,
  encodeLosslessJpeg,
  type DngSpec,
} from '../../../../tests/helpers/dngWriter';
import { decodeLosslessJpeg } from './losslessJpeg';
import { DngError, DNG_USER_MESSAGE, decodeDng } from './dng';
import { linearToSrgb, srgbToLinear } from '../../color';
import { samplePatch, type ImageLike } from '../measure';
import { boxStats } from '../photoQuality';
import { warpPoint } from './lens';
import { applyOrientation, orientedPos } from './orient';

const WL = 4095;
// a known linear ramp over the image: level 0..1 along x, offset by channel
const level = (x: number, y: number, c: number, w: number, h: number) =>
  Math.min(
    1,
    Math.max(0, (x / (w - 1)) * 0.8 + (y / (h - 1)) * 0.15 + c * 0.02),
  );
const ramp =
  (w: number, h: number, black = 0) =>
  (x: number, y: number, c: number) =>
    Math.round(black + level(x, y, c, w, h) * (WL - black));
const px = (
  r: { image: { dataF32: Float32Array; width: number } },
  x: number,
  y: number,
  c: number,
) => r.image.dataF32[(y * r.image.width + x) * 4 + c];
const step = 1 / WL;

describe('lossless JPEG', () => {
  for (const pred of [1, 2, 3, 4, 5, 6, 7])
    it(`round-trips predictor ${pred}`, () => {
      const w = 13,
        h = 9,
        nc = 3;
      const d = Uint16Array.from(
        { length: w * h * nc },
        (_, i) => (i * 2654435761) % 4096,
      );
      const j = decodeLosslessJpeg(encodeLosslessJpeg(d, w, h, nc, 12, pred));
      expect([j.width, j.height, j.components, j.precision]).toEqual([
        w,
        h,
        nc,
        12,
      ]);
      expect(Array.from(j.data)).toEqual(Array.from(d));
    });
  it('handles restart intervals and 16-bit extremes', () => {
    const w = 10,
      h = 6;
    const d = Uint16Array.from({ length: w * h }, (_, i) =>
      i % 2 ? 0 : 65535,
    );
    const j = decodeLosslessJpeg(encodeLosslessJpeg(d, w, h, 1, 16, 4, 7));
    expect(Array.from(j.data)).toEqual(Array.from(d));
  });
  it('rejects baseline JPEG as an unsupported compression', () => {
    const bad = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 8, 0, 8, 1, 1, 0x11, 0, 0xff, 0xd9,
    ]);
    expect(() => decodeLosslessJpeg(bad)).toThrow(DngError);
  });
});

describe('decodeDng LinearRaw', () => {
  const W = 40,
    H = 30;
  for (const little of [true, false])
    for (const comp of [1, 7])
      for (const tiled of [true, false])
        it(`${little ? 'LE' : 'BE'} ${comp === 7 ? 'lossless JPEG' : 'uncompressed'} ${tiled ? 'tiles' : 'strips'} round-trips the ramp`, () => {
          const spec: DngSpec = {
            width: W,
            height: H,
            layout: 'linear',
            little,
            compression: comp,
            precision: 12,
            white: WL,
            predictor: 6,
            value: ramp(W, H),
            tile: tiled ? { w: 16, h: 16 } : undefined,
            rowsPerStrip: 7,
          };
          const r = decodeDng(writeDng(spec));
          expect(r.layout).toBe('linear');
          expect(r.linear).toBe(true);
          expect([r.image.width, r.image.height]).toEqual([W, H]);
          let worst = 0;
          for (let y = 0; y < H; y++)
            for (let x = 0; x < W; x++)
              for (let c = 0; c < 3; c++)
                worst = Math.max(
                  worst,
                  Math.abs(px(r, x, y, c) - level(x, y, c, W, H)),
                );
          expect(worst).toBeLessThanOrEqual(step / 2 + 1e-6);
        });

  it('applies black level (per channel) and white level', () => {
    const black = [100, 200, 300];
    const r = decodeDng(
      writeDng({
        width: 8,
        height: 8,
        layout: 'linear',
        white: 3000,
        black,
        value: (_x, _y, c) => [100, 1650, 3000][c], // 0, 0.5 and 1 after scaling
      }),
    );
    expect(px(r, 3, 3, 0)).toBeCloseTo(0, 6);
    expect(px(r, 3, 3, 1)).toBeCloseTo((1650 - 200) / 2800, 6);
    expect(px(r, 3, 3, 2)).toBeCloseTo(1, 6);
    expect(r.tagsUsed).toEqual(
      expect.arrayContaining(['BlackLevel', 'WhiteLevel']),
    );
  });

  it('applies the as-shot white balance when there is no colour matrix', () => {
    const n = [0.5, 1, 0.8];
    const r = decodeDng(
      writeDng({
        width: 6,
        height: 6,
        layout: 'linear',
        neutral: n,
        value: (_x, _y, c) => Math.round(n[c] * 20000),
      }),
    );
    for (let c = 0; c < 3; c++)
      expect(px(r, 2, 2, c)).toBeCloseTo(20000 / 65535, 3);
    expect(r.whiteBalance[0]).toBeCloseTo(0.5, 4);
    expect(r.tagsUsed).toContain('AsShotNeutral');
  });

  it('maps camera RGB to linear sRGB through ColorMatrix1 (D65)', () => {
    // sRGB linear -> XYZ(D65); a made-up camera: XYZ -> cam
    const toXyz = [
      0.4124564, 0.3575761, 0.1804375, 0.2126729, 0.7151522, 0.072175,
      0.0193339, 0.119192, 0.9503041,
    ];
    const cm = [0.9, 0.1, 0, -0.1, 1.1, 0.05, 0, 0.1, 0.85];
    const mulv = (m: number[], v: number[]) =>
      [0, 1, 2].map(
        (i) => m[i * 3] * v[0] + m[i * 3 + 1] * v[1] + m[i * 3 + 2] * v[2],
      );
    const colours = [
      [0.2, 0.5, 0.1],
      [0.6, 0.1, 0.1],
      [0.05, 0.1, 0.7],
      [0.3, 0.3, 0.3],
    ];
    const cam = colours.map((s) => mulv(cm, mulv(toXyz, s)));
    const neutral = mulv(cm, mulv(toXyz, [1, 1, 1]));
    const r = decodeDng(
      writeDng({
        width: 4,
        height: 4,
        layout: 'linear',
        cm1: cm,
        illum1: 21,
        neutral,
        value: (x, _y, c) => Math.round(cam[x][c] * 30000),
      }),
    );
    colours.forEach((s, x) => {
      for (let c = 0; c < 3; c++)
        expect(px(r, x, 1, c)).toBeCloseTo((s[c] * 30000) / 65535, 3);
    });
    expect(r.tagsUsed).toContain('ColorMatrix1');
  });

  it('picks the SubIFD raw image behind a preview, and lists ignored tone tags without applying them', () => {
    const base: DngSpec = {
      width: 12,
      height: 10,
      layout: 'linear',
      value: ramp(12, 10),
      white: WL,
      compression: 7,
      precision: 12,
    };
    const plain = decodeDng(writeDng(base));
    const r = decodeDng(
      writeDng({
        ...base,
        subIfd: true,
        extra: [
          [50730, 5, [1.5]],
          [52525, 1, [1, 2, 3, 4, 5, 6, 7, 8]],
        ],
      }),
    );
    expect([r.image.width, r.image.height]).toEqual([12, 10]);
    expect(Array.from(r.image.dataF32)).toEqual(
      Array.from(plain.image.dataF32),
    );
    expect(r.tagsIgnored).toEqual(
      expect.arrayContaining(['BaselineExposure', 'ProfileGainTableMap']),
    );
    expect(plain.tagsIgnored).toEqual([]);
  });

  it('reads both CalibrationIlluminants from the raw SubIFD like the matrices (regression: IFD0 only)', () => {
    // found by comparing with an independent numpy implementation (app/tools/dng-validate)
    const spec: DngSpec = {
      width: 8,
      height: 8,
      layout: 'linear',
      value: ramp(8, 8),
      white: WL,
      neutral: [0.5, 1, 0.62],
      cm1: [0.9, -0.3, -0.1, -0.4, 1.2, 0.15, -0.05, 0.2, 0.7],
      cm2: [0.6, -0.1, -0.2, -0.35, 1.05, 0.3, -0.1, 0.1, 0.9],
      illum1: 21,
      illum2: 17,
    };
    const flat = decodeDng(writeDng(spec));
    const sub = decodeDng(writeDng({ ...spec, subIfd: true }));
    expect(Array.from(sub.image.dataF32)).toEqual(
      Array.from(flat.image.dataF32),
    );
    // the two matrices really differ, so a lost illuminant would show
    const oneIllum = decodeDng(writeDng({ ...spec, illum2: 21 }));
    expect(Math.abs(px(oneIllum, 3, 3, 0) - px(flat, 3, 3, 0))).toBeGreaterThan(
      1e-3,
    );
  });

  it('applies a LinearizationTable before the black and white levels (Apple ProRAW)', () => {
    const table = Array.from({ length: 4096 }, (_, i) =>
      Math.min(65535, Math.round(i * 10 + (i * i) / 1000)),
    );
    const r = decodeDng(
      writeDng({
        width: 6,
        height: 4,
        layout: 'linear',
        value: (x, y, c) => 100 + x * 400 + y * 30 + c * 7,
        precision: 12,
        compression: 7,
        white: 65535,
        black: [100, 100, 100],
        extra: [[50712, 3, table]],
      }),
    );
    for (const [x, y, c] of [
      [0, 0, 0],
      [5, 3, 2],
      [3, 1, 1],
    ]) {
      const code = 100 + x * 400 + y * 30 + c * 7;
      expect(px(r, x, y, c)).toBeCloseTo(
        (table[code] - 100) / (65535 - 100),
        6,
      );
    }
    expect(r.tagsUsed).toContain('LinearizationTable');
    expect(r.tagsIgnored).not.toContain('LinearizationTable');
  });

  it('derives the white balance from AsShotWhiteXY when AsShotNeutral is missing (Pixel 8 Pro)', () => {
    const cm = [0.9, -0.3, -0.1, -0.4, 1.2, 0.15, -0.05, 0.2, 0.7];
    const xy = [0.3127, 0.329];
    const white = [xy[0] / xy[1], 1, (1 - xy[0] - xy[1]) / xy[1]];
    const cam = [0, 1, 2].map((i) =>
      cm.slice(i * 3, i * 3 + 3).reduce((a, v, k) => a + v * white[k], 0),
    );
    const r = decodeDng(
      writeDng({
        width: 4,
        height: 4,
        layout: 'linear',
        white: 65535,
        cm1: cm,
        illum1: 21,
        value: (_x, _y, c) => Math.round((cam[c] * 40000) / Math.max(...cam)),
        extra: [[50729, 5, xy]],
      }),
    );
    expect(r.tagsUsed).toContain('AsShotWhiteXY');
    const g = [0, 1, 2].map((c) => px(r, 1, 1, c));
    expect(g[0]).toBeCloseTo(g[1], 2);
    expect(g[2]).toBeCloseTo(g[1], 2);
  });

  it('box-downsamples while decoding to maxDim', () => {
    const W2 = 64,
      H2 = 32;
    const spec: DngSpec = {
      width: W2,
      height: H2,
      layout: 'linear',
      value: ramp(W2, H2),
      white: WL,
      tile: { w: 16, h: 16 },
      compression: 7,
      precision: 12,
    };
    const full = decodeDng(writeDng(spec));
    const small = decodeDng(writeDng(spec), { maxDim: 16 });
    expect([small.image.width, small.image.height]).toEqual([16, 8]);
    expect(small.sourceSize).toEqual({ width: 64, height: 32 });
    for (let c = 0; c < 3; c++) {
      let m = 0;
      for (let j = 0; j < 4; j++)
        for (let i = 0; i < 4; i++) m += px(full, 4 + i, 4 + j, c) / 16;
      expect(px(small, 1, 1, c)).toBeCloseTo(m, 5);
    }
  });
});

describe('decodeDng Bayer', () => {
  const W = 32,
    H = 24;
  // flat scene colour per 8 px block; RGGB mosaic samples the matching channel
  const scene = (x: number, y: number) =>
    [
      [0.1, 0.4, 0.8],
      [0.7, 0.2, 0.3],
      [0.5, 0.5, 0.5],
      [0.05, 0.9, 0.2],
    ][((x >> 3) + 2 * (y >> 3)) % 4];
  const cfa = [0, 1, 1, 2];
  const val = (x: number, y: number) =>
    Math.round(scene(x, y)[cfa[(y & 1) * 2 + (x & 1)]] * WL);
  const check = (r: ReturnType<typeof decodeDng>) => {
    expect([r.image.width, r.image.height]).toEqual([W / 2, H / 2]);
    expect(r.layout).toBe('bayer');
    for (let oy = 0; oy < H / 2; oy++)
      for (let ox = 0; ox < W / 2; ox++)
        for (let c = 0; c < 3; c++)
          expect(px(r, ox, oy, c)).toBeCloseTo(scene(ox * 2, oy * 2)[c], 3);
  };
  for (const little of [true, false])
    for (const [name, extra] of [
      ['uncompressed tiles', { tile: { w: 16, h: 8 } }],
      ['uncompressed strips', { rowsPerStrip: 6 }],
      [
        'JPEG 1 component tiles',
        { compression: 7, tile: { w: 16, h: 8 }, jpegComponents: 1 },
      ],
      [
        'JPEG 2 component strips',
        { compression: 7, rowsPerStrip: 8, jpegComponents: 2 },
      ],
      [
        'JPEG 4 component tiles',
        { compression: 7, tile: { w: 16, h: 8 }, jpegComponents: 4 },
      ],
    ] as [string, Partial<DngSpec>][])
      it(`${little ? 'LE' : 'BE'} ${name}`, () => {
        check(
          decodeDng(
            writeDng({
              width: W,
              height: H,
              layout: 'bayer',
              little,
              white: WL,
              precision: 12,
              value: val,
              ...extra,
            }),
          ),
        );
      });
  it('honours the CFA pattern and a 2x2 black level', () => {
    const grbg = [1, 0, 2, 1];
    const r = decodeDng(
      writeDng({
        width: 8,
        height: 8,
        layout: 'bayer',
        cfa: grbg,
        black: [64, 64, 64, 64],
        blackDim: [2, 2],
        white: WL,
        value: (x, y) =>
          [64 + 1000, 64 + 2000, 64 + 3000, 64 + 1000][(y & 1) * 2 + (x & 1)],
      }),
    );
    // positions: (0,0)=G 1000, (1,0)=R 2000, (0,1)=B 3000, (1,1)=G 1000
    const d = WL - 64;
    expect(px(r, 1, 1, 0)).toBeCloseTo(2000 / d, 5);
    expect(px(r, 1, 1, 1)).toBeCloseTo(1000 / d, 5);
    expect(px(r, 1, 1, 2)).toBeCloseTo(3000 / d, 5);
  });
});

describe('decodeDng failures', () => {
  const base: DngSpec = {
    width: 8,
    height: 8,
    layout: 'linear',
    value: () => 1000,
  };
  for (const [name, comp] of [
    ['JPEG XL (52546)', 52546],
    ['lossy DNG (34892)', 34892],
    ['deflate (8)', 8],
  ] as const)
    it(`${name} gives a typed, user-readable error`, () => {
      let err: unknown;
      try {
        decodeDng(writeDng({ ...base, compression: comp }));
      } catch (e) {
        err = e;
      }
      expect(err).toBeInstanceOf(DngError);
      expect((err as DngError).code).toBe('unsupported-compression');
      expect((err as DngError).message).toBe(
        DNG_USER_MESSAGE['unsupported-compression'],
      );
      expect((err as DngError).message).toContain(
        'JPEG Lossless (Most Compatible)',
      );
    });
  it('baseline JPEG inside a DNG tile is unsupported compression', () => {
    const jpg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xc0, 0, 11, 8, 0, 8, 0, 8, 1, 1, 0x11, 0, 0xff, 0xd9,
    ]);
    expect(() =>
      decodeDng(writeDng({ ...base, compression: 7, chunkBytes: jpg })),
    ).toThrow(expect.objectContaining({ code: 'unsupported-compression' }));
  });
  it('a 4-component JPEG laid out as 2x2 quads (no real file does) is unsupported-format with its user message', () => {
    // 16x8 Bayer tile coded as an 8x4 JPEG with 4 components: neither one sample per pixel nor 4 across a row
    const jpg = encodeLosslessJpeg(new Uint16Array(8 * 4 * 4), 8, 4, 4, 12, 1);
    let err: unknown;
    try {
      decodeDng(
        writeDng({
          width: 16,
          height: 8,
          layout: 'bayer',
          tile: { w: 16, h: 8 },
          precision: 12,
          value: () => 100,
          compression: 7,
          chunkBytes: jpg,
        }),
      );
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(DngError);
    expect((err as DngError).code).toBe('unsupported-format');
    expect((err as DngError).message).toBe(
      DNG_USER_MESSAGE['unsupported-format'],
    );
  });
  it('not a TIFF at all', () => {
    expect(() => decodeDng(new Uint8Array(64).fill(7).buffer)).toThrow(
      expect.objectContaining({ code: 'not-dng' }),
    );
  });
  it('a truncated file fails as corrupt, not as garbage', () => {
    const b = writeDng({ ...base, compression: 7 });
    expect(() => decodeDng(b.slice(0, 40))).toThrow(DngError);
  });
  it('a corrupt JPEG body fails as corrupt', () => {
    const jpg = encodeLosslessJpeg(new Uint16Array(8 * 8 * 3), 8, 8, 3, 16, 1);
    const bad = jpg.slice(0, 40);
    expect(() =>
      decodeDng(writeDng({ ...base, compression: 7, chunkBytes: bad })),
    ).toThrow(DngError);
  });
});

describe('float path through the measurement code', () => {
  const W = 20,
    H = 20;
  const lin = new Float32Array(W * H * 4);
  const data = new Uint8ClampedArray(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    const v = 0.1 + 0.8 * ((i % W) / W);
    for (let c = 0; c < 3; c++) {
      lin[i * 4 + c] = v;
      data[i * 4 + c] = Math.round(255 * linearToSrgb(v));
    }
    lin[i * 4 + 3] = 1;
    data[i * 4 + 3] = 255;
  }
  it('reads linear floats directly, with no sRGB curve', () => {
    const img: ImageLike = {
      width: W,
      height: H,
      data,
      dataF32: lin,
      linear: true,
    };
    const got = samplePatch(img, 10, 10, 0);
    expect(got[0]).toBeCloseTo(lin[(10 * W + 10) * 4], 6);
    expect(
      boxStats(img, { cx: 10, cy: 10, halfW: 0, halfH: 0 }).lin[1],
    ).toBeCloseTo(lin[(10 * W + 10) * 4], 6);
  });
  it('an 8-bit image (or one without the linear flag) is read exactly as before', () => {
    const plain: ImageLike = { width: W, height: H, data };
    const flagless: ImageLike = { width: W, height: H, data, dataF32: lin };
    const a = samplePatch(plain, 10, 10, 2);
    expect(samplePatch(flagless, 10, 10, 2)).toEqual(a);
    expect(a[0]).toBeCloseTo(srgbToLinear(data[(10 * W + 10) * 4] / 255), 12);
  });
});

describe('Orientation', () => {
  // 3 x 2 image, every pixel distinct: R = column, G = row, A = 1; (x, y) -> id y * 3 + x
  const W = 3;
  const H = 2;
  const src = () => {
    const dataF32 = new Float32Array(W * H * 4);
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        dataF32.set([x / 10, y / 10, 0.5, 1], i);
        data.set([x * 10, y * 10, 128, 255], i);
      }
    return { width: W, height: H, data, dataF32, linear: true as const };
  };
  // expected oriented image as rows of [x, y] source ids, from the EXIF definition of each value
  const expected: Record<number, [number, number][][]> = {
    1: [
      [
        [0, 0],
        [1, 0],
        [2, 0],
      ],
      [
        [0, 1],
        [1, 1],
        [2, 1],
      ],
    ],
    2: [
      [
        [2, 0],
        [1, 0],
        [0, 0],
      ],
      [
        [2, 1],
        [1, 1],
        [0, 1],
      ],
    ],
    3: [
      [
        [2, 1],
        [1, 1],
        [0, 1],
      ],
      [
        [2, 0],
        [1, 0],
        [0, 0],
      ],
    ],
    4: [
      [
        [0, 1],
        [1, 1],
        [2, 1],
      ],
      [
        [0, 0],
        [1, 0],
        [2, 0],
      ],
    ],
    5: [
      [
        [0, 0],
        [0, 1],
      ],
      [
        [1, 0],
        [1, 1],
      ],
      [
        [2, 0],
        [2, 1],
      ],
    ],
    6: [
      [
        [0, 1],
        [0, 0],
      ],
      [
        [1, 1],
        [1, 0],
      ],
      [
        [2, 1],
        [2, 0],
      ],
    ],
    7: [
      [
        [2, 1],
        [2, 0],
      ],
      [
        [1, 1],
        [1, 0],
      ],
      [
        [0, 1],
        [0, 0],
      ],
    ],
    8: [
      [
        [2, 0],
        [2, 1],
      ],
      [
        [1, 0],
        [1, 1],
      ],
      [
        [0, 0],
        [0, 1],
      ],
    ],
  };
  for (let o = 1; o <= 8; o++)
    it(`orientation ${o} moves float and 8-bit pixels as EXIF defines`, () => {
      const r = applyOrientation(src(), o);
      const rows = expected[o];
      expect([r.height, r.width]).toEqual([rows.length, rows[0].length]);
      rows.forEach((row, ny) =>
        row.forEach(([x, y], nx) => {
          const i = (ny * r.width + nx) * 4;
          expect(Array.from(r.dataF32.slice(i, i + 4))).toEqual(
            Array.from(
              src().dataF32.slice((y * W + x) * 4, (y * W + x) * 4 + 4),
            ),
          );
          expect(
            Array.from((r.data as Uint8ClampedArray).slice(i, i + 4)),
          ).toEqual([x * 10, y * 10, 128, 255]);
          expect(orientedPos(o, x, y, W, H)).toEqual([nx, ny]);
        }),
      );
    });
  it('a patch median is the same after orientation (only the position moves)', () => {
    const base = src();
    for (let o = 1; o <= 8; o++) {
      const r = applyOrientation(base, o);
      const [nx, ny] = orientedPos(o, 2, 1, W, H);
      expect(samplePatch(r, nx, ny, 0)).toEqual(samplePatch(base, 2, 1, 0));
    }
  });
  it('decodeDng returns the tag (1 when absent or invalid) and leaves the pixels as written', () => {
    const spec: DngSpec = {
      width: 4,
      height: 2,
      layout: 'linear',
      value: (x) => x * 1000,
    };
    expect(decodeDng(writeDng(spec)).orientation).toBe(1);
    for (const o of [1, 3, 6, 8]) {
      const r = decodeDng(writeDng({ ...spec, extra: [[274, 3, [o]]] }));
      expect(r.orientation).toBe(o);
      expect([r.image.width, r.image.height]).toEqual([4, 2]);
    }
    expect(
      decodeDng(writeDng({ ...spec, extra: [[274, 3, [9]]] })).orientation,
    ).toBe(1);
  });
});

// ---- opcode lists, ActiveArea, DefaultCrop (DNG 1.6, chapter 7)
const opBytes = (ops: { id: number; flags: number; body: DataView }[]) => {
  const parts: number[] = [];
  const u32 = (v: number) =>
    parts.push(v >>> 24, (v >> 16) & 255, (v >> 8) & 255, v & 255);
  u32(ops.length);
  for (const o of ops) {
    u32(o.id);
    u32(0x01060000);
    u32(o.flags);
    u32(o.body.byteLength);
    for (let i = 0; i < o.body.byteLength; i++) parts.push(o.body.getUint8(i));
  }
  return parts;
};
const vignetteOp = (k: number[], cx: number, cy: number, flags = 0) => {
  const dv = new DataView(new ArrayBuffer(56));
  [...k, cx, cy].forEach((v, i) => dv.setFloat64(i * 8, v, false));
  return { id: 3, flags, body: dv };
};
const gainMapOp = (
  area: [number, number, number, number],
  pitch: [number, number],
  pv: number,
  ph: number,
  gains: number[],
) => {
  const dv = new DataView(new ArrayBuffer(76 + gains.length * 4));
  [...area, 0, 1, pitch[0], pitch[1], pv, ph].forEach((v, i) =>
    dv.setUint32(i * 4, v, false),
  );
  [1 / (pv - 1 || 1), 1 / (ph - 1 || 1), 0, 0].forEach((v, i) =>
    dv.setFloat64(40 + i * 8, v, false),
  );
  dv.setUint32(72, 1, false);
  gains.forEach((g, i) => dv.setFloat32(76 + i * 4, g, false));
  return { id: 9, flags: 0, body: dv };
};
const flat =
  (n: number) =>
  () =>
    n;

describe('decodeDng opcodes, ActiveArea and DefaultCrop', () => {
  const W = 80,
    H = 60;
  const K = [0.5, 0.2, 0, 0, 0];
  const expectGain = (
    x: number,
    y: number,
    w: number,
    h: number,
    cx: number,
    cy: number,
  ) => {
    const ccx = cx * w,
      ccy = cy * h;
    const m2 = Math.max(ccx, w - ccx) ** 2 + Math.max(ccy, h - ccy) ** 2;
    const r2 = ((x + 0.5 - ccx) ** 2 + (y + 0.5 - ccy) ** 2) / m2;
    return 1 + K[0] * r2 + K[1] * r2 * r2;
  };

  it('applies FixVignetteRadial with the gain at known radii (LinearRaw)', () => {
    const r = decodeDng(
      writeDng({
        width: W,
        height: H,
        layout: 'linear',
        white: WL,
        value: flat(1000),
        extra: [[51022, 7, opBytes([vignetteOp(K, 0.5, 0.5)])]],
      }),
    );
    const base = 1000 / WL;
    expect(r.opcodesApplied).toEqual(['OpcodeList3:FixVignetteRadial']);
    expect(r.warnings).toEqual([]);
    for (const [x, y] of [
      [40, 30],
      [0, 0],
      [W - 1, H - 1],
      [W - 1, 0],
      [60, 30],
      [40, 5],
    ])
      expect(px(r, x, y, 1) / base).toBeCloseTo(
        expectGain(x, y, W, H, 0.5, 0.5),
        6,
      );
    // the corner is at r ~ 1: gain 1 + k0 + k1 (to within half a pixel)
    expect(px(r, 0, 0, 0) / base).toBeGreaterThan(1.66);
    expect(px(r, 0, 0, 0) / base).toBeLessThan(1.7);
    // centre ~ 1
    expect(px(r, 40, 30, 0) / base).toBeLessThan(1.001);
  });

  it('applies it to a Bayer image too, normalised to the ActiveArea and with an off-centre principal point', () => {
    // 8 zero columns of padding on the right, as in the iPhone raw (4032 of 4224)
    const AW = 72;
    const r = decodeDng(
      writeDng({
        width: W,
        height: H,
        layout: 'bayer',
        white: WL,
        value: (x) => (x < AW ? 1000 : 0),
        extra: [
          [50829, 4, [0, 0, H, AW]],
          [51022, 7, opBytes([vignetteOp(K, 0.45, 0.55)])],
        ],
      }),
    );
    expect([r.image.width, r.image.height]).toEqual([AW / 2, H / 2]);
    expect(r.crop).toEqual({ x: 0, y: 0, width: AW, height: H });
    const base = 1000 / WL;
    // binned pixel (x, y) is the mean of raw pixels 2x..2x+1; gain at its centre to second order
    for (const [x, y] of [
      [0, 0],
      [35, 29],
      [18, 15],
    ]) {
      const g = expectGain(2 * x + 0.5, 2 * y + 0.5, AW, H, 0.45, 0.55);
      // channel 1 (green) is the mean of two diagonal raw pixels
      const gg =
        (expectGain(2 * x + 1, 2 * y, AW, H, 0.45, 0.55) +
          expectGain(2 * x, 2 * y + 1, AW, H, 0.45, 0.55)) /
        2;
      expect(px(r, x, y, 1) / base).toBeCloseTo(gg, 6);
      expect(px(r, x, y, 0) / base).toBeGreaterThan(g * 0.97);
      expect(px(r, x, y, 0) / base).toBeLessThan(g * 1.03);
    }
  });

  it('applies a GainMap on the pixels of its area and pitch only', () => {
    const r = decodeDng(
      writeDng({
        width: 16,
        height: 8,
        layout: 'linear',
        white: WL,
        value: flat(1000),
        extra: [
          // 2 x 2 map over the whole image, left column 1, right column 3
          [
            51009,
            7,
            opBytes([gainMapOp([0, 0, 8, 16], [1, 1], 2, 2, [1, 3, 1, 3])]),
          ],
        ],
      }),
    );
    const base = 1000 / WL;
    expect(r.opcodesApplied).toEqual(['OpcodeList2:GainMap']);
    expect(px(r, 0, 3, 0) / base).toBeCloseTo(1, 6);
    expect(px(r, 15, 3, 0) / base).toBeCloseTo(3, 6);
    expect(px(r, 5, 3, 0) / base).toBeCloseTo(1 + (2 * 5) / 15, 6);
    const half = decodeDng(
      writeDng({
        width: 16,
        height: 8,
        layout: 'linear',
        white: WL,
        value: flat(1000),
        extra: [
          [
            51009,
            7,
            opBytes([gainMapOp([0, 0, 8, 8], [2, 2], 2, 2, [2, 2, 2, 2])]),
          ],
        ],
      }),
    );
    expect(px(half, 0, 0, 0) / base).toBeCloseTo(2, 6); // on the pitch, inside the area
    expect(px(half, 1, 0, 0) / base).toBeCloseTo(1, 6); // off the pitch
    expect(px(half, 8, 0, 0) / base).toBeCloseTo(1, 6); // outside the area
  });

  it('crops to ActiveArea then DefaultCrop (origin relative to the ActiveArea)', () => {
    const r = decodeDng(
      writeDng({
        width: W,
        height: H,
        layout: 'linear',
        white: WL,
        value: (x, y) => 100 + x + 1000 * y,
        extra: [
          [50829, 4, [4, 6, H - 4, W - 10]],
          [50719, 5, [2, 0]], // (x, y)
          [50720, 5, [30, 20]],
        ],
      }),
    );
    expect(r.crop).toEqual({ x: 8, y: 4, width: 30, height: 20 });
    expect([r.image.width, r.image.height]).toEqual([30, 20]);
    expect(px(r, 0, 0, 0)).toBeCloseTo((100 + 8 + 1000 * 4) / WL, 6);
    expect(r.tagsUsed).toEqual(
      expect.arrayContaining(['ActiveArea', 'DefaultCropOrigin']),
    );
  });

  it('warns about a required opcode it cannot apply, not about an optional one', () => {
    const unk = (flags: number) => ({
      id: 6,
      flags,
      body: new DataView(new ArrayBuffer(8)),
    });
    const req = decodeDng(
      writeDng({
        width: 8,
        height: 8,
        layout: 'linear',
        value: flat(100),
        extra: [[51022, 7, opBytes([unk(0)])]],
      }),
    );
    expect(req.warnings).toHaveLength(1);
    expect(req.warnings[0]).toMatch(/TrimBounds in OpcodeList3/);
    const opt = decodeDng(
      writeDng({
        width: 8,
        height: 8,
        layout: 'linear',
        value: flat(100),
        extra: [[51022, 7, opBytes([unk(1)])]],
      }),
    );
    expect(opt.warnings).toEqual([]);
  });
});

describe('decodeDng WarpRectilinear', () => {
  const warpOp = (planes: number[][], cx: number, cy: number, flags = 0) => {
    const dv = new DataView(new ArrayBuffer(4 + planes.length * 48 + 16));
    dv.setUint32(0, planes.length, false);
    planes.forEach((pl, i) =>
      pl.forEach((v, j) => dv.setFloat64(4 + i * 48 + j * 8, v, false)),
    );
    dv.setFloat64(4 + planes.length * 48, cx, false);
    dv.setFloat64(12 + planes.length * 48, cy, false);
    return { id: 1, flags, body: dv };
  };
  const plane = [1.02, -0.05, 0.01, 0, 0.002, -0.001];
  // DNG 1.6 formula written out independently, on the active-area grid
  const ref = (
    x: number,
    y: number,
    aw: number,
    ah: number,
    cx: number,
    cy: number,
  ) => {
    const ccx = cx * aw,
      ccy = cy * ah;
    const m = Math.max(
      ...[
        [0, 0],
        [aw, 0],
        [0, ah],
        [aw, ah],
      ].map(([a, b]) => Math.hypot(a - ccx, b - ccy)),
    );
    const dx = (x - ccx) / m,
      dy = (y - ccy) / m;
    const r2 = dx * dx + dy * dy;
    const f =
      plane[0] + plane[1] * r2 + plane[2] * r2 ** 2 + plane[3] * r2 ** 3;
    return [
      ccx +
        m * (f * dx + 2 * plane[4] * dx * dy + plane[5] * (r2 + 2 * dx * dx)),
      ccy +
        m * (f * dy + plane[4] * (r2 + 2 * dy * dy) + 2 * plane[5] * dx * dy),
    ];
  };

  it('returns the coefficients without resampling, and nothing without the opcode', () => {
    const base = {
      width: 80,
      height: 60,
      layout: 'linear' as const,
      white: WL,
      value: flat(1000),
    };
    const r = decodeDng(
      writeDng({
        ...base,
        extra: [[51022, 7, opBytes([warpOp([plane], 0.5, 0.5)])]],
      }),
    );
    expect(r.warnings).toEqual([]);
    expect(r.opcodesApplied).toEqual(['OpcodeList3:WarpRectilinear']);
    expect(r.lens?.planes[0]).toEqual({
      kr: plane.slice(0, 4),
      kt: plane.slice(4),
    });
    expect(r.lens?.m).toBeCloseTo(50, 9);
    expect([r.lens?.cx, r.lens?.cy]).toEqual([40, 30]);
    expect(px(r, 10, 10, 1)).toBeCloseTo(1000 / WL, 6);
    expect(decodeDng(writeDng(base)).lens).toBeUndefined();
  });

  it('maps the warp onto the downscaled and cropped decode grid', () => {
    const r = decodeDng(
      writeDng({
        width: 80,
        height: 60,
        layout: 'linear',
        white: WL,
        value: flat(1000),
        extra: [
          [50829, 4, [4, 6, 56, 76]],
          [50719, 5, [8, 4]],
          [50720, 5, [60, 40]],
          [51022, 7, opBytes([warpOp([plane], 0.4, 0.6)])],
        ],
      }),
      { maxDim: 30 },
    );
    expect(r.crop).toEqual({ x: 14, y: 8, width: 60, height: 40 });
    const f = 2;
    expect([r.image.width, r.image.height]).toEqual([30, 20]);
    const lens = r.lens!;
    for (const [u, v] of [
      [0, 0],
      [15, 10],
      [29.5, 3],
    ]) {
      // decode point -> active-area point (crop origin 8, 4 inside the 70 x 52 active area), reference, back
      const [ax, ay] = ref(u * f + 8, v * f + 4, 70, 52, 0.4, 0.6);
      const got = warpPoint(lens, u, v);
      expect(got.x).toBeCloseTo((ax - 8) / f, 9);
      expect(got.y).toBeCloseTo((ay - 4) / f, 9);
    }
  });

  it('a corrupt WarpRectilinear is a corrupt DNG', () => {
    expect(() =>
      decodeDng(
        writeDng({
          width: 8,
          height: 8,
          layout: 'linear',
          value: flat(100),
          extra: [
            [
              51022,
              7,
              opBytes([
                { id: 1, flags: 0, body: new DataView(new ArrayBuffer(8)) },
              ]),
            ],
          ],
        }),
      ),
    ).toThrow();
  });
});
