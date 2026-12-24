// TIFF/EXIF Orientation (tag 274, values 1-8) applied to a decoded image: the pixels are moved, never
// resampled or blended, so patch medians read at the matching position are the same numbers.
import type { ImageLike } from '../measure';

type Img = ImageLike & { linear: true; dataF32: Float32Array };

/** Where source pixel (x, y) of a w x h image lands, for orientation 1-8 (values outside 1-8 mean 1). */
export function orientedPos(
  o: number,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number] {
  switch (o) {
    case 2:
      return [w - 1 - x, y];
    case 3:
      return [w - 1 - x, h - 1 - y];
    case 4:
      return [x, h - 1 - y];
    case 5:
      return [y, x];
    case 6:
      return [h - 1 - y, x];
    case 7:
      return [h - 1 - y, w - 1 - x];
    case 8:
      return [y, w - 1 - x];
    default:
      return [x, y];
  }
}

/** Rotate / flip both the float data and the 8-bit display copy; orientation 1 returns the image itself. */
export function applyOrientation(img: Img, orientation: number): Img {
  if (!(orientation >= 2 && orientation <= 8)) return img;
  const { width: w, height: h } = img;
  const swap = orientation >= 5;
  const ow = swap ? h : w;
  const oh = swap ? w : h;
  const data = new Uint8ClampedArray(ow * oh * 4);
  const dataF32 = new Float32Array(ow * oh * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const [nx, ny] = orientedPos(orientation, x, y, w, h);
      const s = (y * w + x) * 4;
      const d = (ny * ow + nx) * 4;
      for (let c = 0; c < 4; c++) {
        data[d + c] = img.data[s + c];
        dataF32[d + c] = img.dataF32[s + c];
      }
    }
  return { ...img, width: ow, height: oh, data, dataF32 };
}
