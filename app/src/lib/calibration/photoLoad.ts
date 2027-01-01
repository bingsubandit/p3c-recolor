import { supportsDisplayP3Canvas, type PhotoColorSpace } from './photoDecode';
import { readBuffer, readDngFile } from './raw/file';
import { focal35 } from './raw/focal';
import type { ImageLike, Pt } from './measure';
import type { LensWarp } from './raw/lens';
import type { Below, ShotInput } from './photos';

export const MAX_PX = 2400;

export interface RowMarks {
  first?: Pt;
  last?: Pt;
  centers: Pt[];
  /** the user marked the row's K / W reference nub as unusable */
  missingK?: boolean;
  missingW?: boolean;
}
export interface Photo {
  name: string;
  /** full-resolution pixels (downscaled to MAX_PX) */
  image: ImageLike;
  canvas: HTMLCanvasElement;
  /** EXIF FocalLengthIn35mmFilm, mm: the lens, for the card finder */
  f35?: number;
  /** optional white paper patch (fallback normalization) */
  paper?: Pt;
  rows: RowMarks[];
  /** DNG lens warp on the grid of `image`, for a camera fit */
  lens?: LensWarp;
  /** DNG: the values cut at zero and the colour transform, for the stored picture (photos.ts) */
  below?: Below;
  raw?: ShotInput['raw'];
  /** decode warnings the user must see (a required DNG correction this page cannot apply) */
  warnings?: string[];
}
export async function loadShot(
  file: Blob & { name?: string },
  rows: number,
  /** the dev tasks decode their JPEG as plain sRGB (the pipeline grid), whatever the display supports */
  forceSrgb = false,
): Promise<Photo> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const s = Math.min(1, MAX_PX / Math.max(bmp.width, bmp.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bmp.width * s);
  canvas.height = Math.round(bmp.height * s);
  // Display P3 canvas where supported, so saturated colours of a P3 photo are not clipped to sRGB
  const colorSpace: PhotoColorSpace =
    !forceSrgb && supportsDisplayP3Canvas() ? 'display-p3' : 'srgb';
  const ctx = canvas.getContext('2d', {
    willReadFrequently: true,
    colorSpace,
  })!;
  ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
  bmp.close();
  const d = ctx.getImageData(0, 0, canvas.width, canvas.height, { colorSpace });
  const f35 = focal35(await readBuffer(file));
  return {
    name: file.name ?? '',
    f35,
    image: { width: d.width, height: d.height, data: d.data, colorSpace },
    canvas,
    rows: Array.from({ length: rows }, () => ({ centers: [] })),
  };
}

/** RAW path: a DNG is decoded to linear floats (no sRGB curve downstream); the canvas shows an sRGB copy. */
export async function loadDngShot(file: File, rows: number): Promise<Photo> {
  const { image, warnings, lens, below, colourMatrix, whiteBalance } =
    await readDngFile(file, MAX_PX, true);
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  const id = ctx.createImageData(image.width, image.height);
  id.data.set(image.data as Uint8ClampedArray);
  ctx.putImageData(id, 0, 0);
  return {
    name: file.name,
    f35: focal35(await readBuffer(file)),
    image,
    canvas,
    rows: Array.from({ length: rows }, () => ({ centers: [] })),
    warnings,
    ...(lens ? { lens } : {}),
    below,
    raw: {
      matrix: colourMatrix,
      whiteBalance,
      ...(lens ? { lens } : {}),
    },
  };
}
