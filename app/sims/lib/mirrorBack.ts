// A capture set photographed from the card's back face (registration, amendment of Jan 1): each photo is decoded as
// registered, then mirrored left to right, and the registered reading runs on that image. Both faces carry the same
// recipes in mirrored places, so a mirrored back reads as a front. Pixels are moved, never resampled.
import { decodeDngPhoto, type Decoder } from '../../src/lib/benchmark/intake';
import { orientedPos } from '../../src/lib/calibration/raw/orient';

const MIRRORED = 2; // TIFF orientation 2: flipped horizontally

export const mirrorBack =
  (decode: Decoder): Decoder =>
  (bytes) => {
    const got = decode(bytes);
    const { width: w, height: h, data, dataF32 } = got.image;
    const flip = <T extends Uint8ClampedArray | Float32Array>(
      from: ArrayLike<number>,
      to: T,
    ): T => {
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const [nx, ny] = orientedPos(MIRRORED, x, y, w, h);
          for (let c = 0; c < 4; c++)
            to[(ny * w + nx) * 4 + c] = from[(y * w + x) * 4 + c];
        }
      return to;
    };
    return {
      ...got,
      image: {
        ...got.image,
        data: flip(data, new Uint8ClampedArray(w * h * 4)),
        ...(dataF32
          ? { dataF32: flip(dataF32, new Float32Array(w * h * 4)) }
          : {}),
      },
    };
  };

/** The decoder of one capture set: the given one, mirrored only for a set marked as the card's back face. */
export const sessionDecoder = (
  session: { backFace?: boolean },
  decode?: Decoder,
): Decoder | undefined =>
  session.backFace ? mirrorBack(decode ?? decodeDngPhoto) : decode;
