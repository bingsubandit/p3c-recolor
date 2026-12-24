import { linearToSrgb, srgbToLinear } from '../color';
import type { TexData } from './types';

export interface RGBAImage {
  w: number;
  h: number;
  data: ArrayLike<number>; // RGBA bytes
}
export type ImageDecoder = (
  bytes: Uint8Array,
  mime: string,
) => Promise<RGBAImage>;

/** Browser decoder: createImageBitmap + canvas, with no color-space conversion or premultiplication. */
export const browserDecoder: ImageDecoder = async (bytes, mime) => {
  const bmp = await createImageBitmap(
    new Blob([bytes as BlobPart], { type: mime }),
    {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    },
  );
  const w = bmp.width,
    h = bmp.height;
  const canvas: OffscreenCanvas | HTMLCanvasElement =
    typeof OffscreenCanvas !== 'undefined'
      ? new OffscreenCanvas(w, h)
      : Object.assign(document.createElement('canvas'), {
          width: w,
          height: h,
        });
  const ctx = canvas.getContext('2d', {
    willReadFrequently: true,
  }) as CanvasRenderingContext2D;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, w, h);
  bmp.close?.();
  return { w, h, data: d.data };
};

let decoder: ImageDecoder = browserDecoder;
/** Tests/scripts running in node install a pngjs/jpeg-js based decoder here. */
export function setImageDecoder(d: ImageDecoder): void {
  decoder = d;
}
export const decodeImage: ImageDecoder = (b, m) => decoder(b, m);

export function mimeOf(name: string, hint?: string): string {
  if (hint) return hint;
  const e = name.toLowerCase().split('.').pop();
  return e === 'jpg' || e === 'jpeg'
    ? 'image/jpeg'
    : e === 'webp'
      ? 'image/webp'
      : e === 'bmp'
        ? 'image/bmp'
        : e === 'tga'
          ? 'image/x-tga'
          : 'image/png';
}

const SRGB_LIN = new Float64Array(256).map((_, i) => srgbToLinear(i / 255));

/** Per-channel byte LUT for texel*factor in linear light (factor in linear space). */
function factorLut(f: number): Uint8Array {
  const o = new Uint8Array(256);
  for (let i = 0; i < 256; i++)
    o[i] = Math.round(linearToSrgb(SRGB_LIN[i] * f) * 255);
  return o;
}

export function bakeTexture(
  img: RGBAImage,
  factorLin: [number, number, number],
  opts: { flipY: boolean; wrapS: number; wrapT: number; matrix: number[] },
): TexData {
  const n = img.w * img.h;
  const rgb = new Int32Array(n);
  const d = img.data;
  const unit = factorLin[0] === 1 && factorLin[1] === 1 && factorLin[2] === 1;
  if (unit)
    for (let i = 0; i < n; i++)
      rgb[i] = (d[i * 4] << 16) | (d[i * 4 + 1] << 8) | d[i * 4 + 2];
  else {
    const lr = factorLut(factorLin[0]),
      lg = factorLut(factorLin[1]),
      lb = factorLut(factorLin[2]);
    for (let i = 0; i < n; i++)
      rgb[i] =
        (lr[d[i * 4]] << 16) | (lg[d[i * 4 + 1]] << 8) | lb[d[i * 4 + 2]];
  }
  return { w: img.w, h: img.h, rgb, ...opts };
}
