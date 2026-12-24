// Regression test on a tiny crop (48x32 px) of a REAL Apple ProRAW file: Apple iPhone 12 Pro, IMG_1361.DNG,
// from raw.pixls.us (CC0, public domain). Tiles re-encoded with libjpeg-turbo lossless (not our encoder), real tags
// (LinearizationTable, ColorMatrix1/2, AsShotNeutral). Golden values: LibRaw's linearised samples through an
// independent numpy + colour-science DNG colour step (app/tools/dng-validate/make_fixture.py).
// Found by the real-file check: without the LinearizationTable the image was about 40 times too dark.
import { realLfsFile } from '../../../../tests/helpers/lfsFile';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { decodeDng } from './dng';
import { readDngFile } from './file';
import { orientedPos } from './orient';

const fx = (n: string) =>
  readFileSync(
    fileURLToPath(
      new URL(`../../../../tests/fixtures/dng/${n}`, import.meta.url),
    ),
  );

describe('real ProRAW crop (iPhone 12 Pro, CC0 raw.pixls.us)', () => {
  const b = fx('iphone12pro-crop.dng');
  const gold = JSON.parse(fx('iphone12pro-crop.golden.json').toString()) as {
    step: number;
    linear_srgb: number[][][];
  };
  const r = decodeDng(
    b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
  );

  it('applies the LinearizationTable and matches the independent colour pipeline', () => {
    expect(r.layout).toBe('linear');
    expect([r.image.width, r.image.height]).toEqual([48, 32]);
    expect(r.tagsUsed).toContain('LinearizationTable');
    let worst = 0;
    gold.linear_srgb.forEach((row, gy) =>
      row.forEach((rgb, gx) =>
        rgb.forEach((v, c) => {
          const o =
            r.image.dataF32[
              (gy * gold.step * r.image.width + gx * gold.step) * 4 + c
            ];
          worst = Math.max(worst, Math.abs(o - v));
        }),
      ),
    );
    // McCamy (reference) vs our CCT formula moves the matrix slightly
    expect(worst).toBeLessThan(0.004);
  });

  it('reports Orientation 6 (LibRaw flip 6, portrait) and readDngFile turns it upright', async () => {
    expect(r.orientation).toBe(6);
    expect(r.tagsUsed).toContain('Orientation');
    const up = (await readDngFile(new Blob([b]))).image;
    expect([up.width, up.height]).toEqual([32, 48]);
    for (const [x, y] of [
      [0, 0],
      [47, 0],
      [5, 20],
      [47, 31],
    ]) {
      const [nx, ny] = orientedPos(6, x, y, 48, 32);
      for (let c = 0; c < 4; c++)
        expect(up.dataF32[(ny * 32 + nx) * 4 + c]).toBe(
          r.image.dataF32[(y * 48 + x) * 4 + c],
        );
    }
  });
});

// Real phone DNG with the lens vignetting only in OpcodeList3 (FixVignetteRadial): iPhone 16, Lightroom iOS, the plate v3 A'
// set D photos. The file lives in git LFS (data/photos); the test skips when only the pointer is present.
describe('real iPhone DNG: vignette correction (APC_0011)', () => {
  const path = fileURLToPath(
    new URL('../../../../../data/photos/APC_0011.dng', import.meta.url),
  );
  const have = realLfsFile(path);
  it.skipIf(!have)(
    'flattens the light falloff of a paper strip to at most 1.2x (about 1.35x before)',
    async () => {
      const b = readFileSync(path);
      const r = await readDngFile(new Blob([b]));
      expect(r.opcodesApplied).toContain('OpcodeList3:FixVignetteRadial');
      expect(r.warnings).toEqual([]);
      // no zero padding left: the image is the ActiveArea (4032 x 3024 raw px, binned 2x2), upright
      expect(r.crop.width).toBe(4032);
      expect([r.image.width, r.image.height]).toEqual([1512, 2016]);
      const { width: w, dataF32: d } = r.image;
      // paper strip of set D photo D11_T_A (clicked in this upright frame): u 405..470, v 401..1574, 8 cells
      const cells = Array.from({ length: 8 }, (_, i) => {
        const v0 = 401 + ((1574 - 401) * i) / 8;
        const v1 = 401 + ((1574 - 401) * (i + 1)) / 8;
        const vals: number[] = [];
        for (let v = Math.ceil(v0); v < v1; v++)
          for (let u = 405; u < 470; u++) {
            const o = (v * w + u) * 4;
            vals.push((d[o] + d[o + 1] + d[o + 2]) / 3);
          }
        vals.sort((a, c) => a - c);
        return vals[vals.length >> 1];
      });
      expect(Math.max(...cells) / Math.min(...cells)).toBeLessThanOrEqual(1.2);
    },
  );
});
