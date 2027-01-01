import { decodeDng, type DngResult } from './dng';
import { orientLens } from './lens';
import { applyOrientation, orientedPos } from './orient';

/** A DNG by name or MIME type (browsers rarely know the type, so the extension decides). */
export const isDngFile = (f: { name: string; type?: string }): boolean =>
  /\.dng$/i.test(f.name) || f.type === 'image/x-adobe-dng';

export async function readBuffer(f: Blob): Promise<ArrayBuffer> {
  if (typeof f.arrayBuffer === 'function') return f.arrayBuffer();
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result as ArrayBuffer);
    r.onerror = () => rej(r.error);
    r.readAsArrayBuffer(f);
  });
}

/** Read and decode a DNG file, rotated upright by its Orientation tag (throws DngError with a user-facing message). */
export async function readDngFile(
  f: Blob,
  maxDim?: number,
  keepBelow?: boolean,
): Promise<DngResult> {
  const r = decodeDng(await readBuffer(f), { maxDim, keepBelow });
  // upright for display and clicking; patch medians do not depend on it
  const image = applyOrientation(r.image, r.orientation);
  return {
    ...r,
    image,
    ...(r.below && r.orientation > 1
      ? {
          below: {
            by: r.below.by,
            at: r.below.at.map((i) => {
              const p = Math.floor(i / 4);
              const [x, y] = orientedPos(
                r.orientation,
                p % r.image.width,
                Math.floor(p / r.image.width),
                r.image.width,
                r.image.height,
              );
              return (y * image.width + x) * 4 + (i % 4);
            }),
          },
        }
      : {}),
    ...(r.lens
      ? {
          lens: orientLens(
            r.lens,
            r.orientation,
            r.image.width,
            r.image.height,
          ),
        }
      : {}),
  };
}
