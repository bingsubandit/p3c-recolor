import { decodeDng, type DngResult } from './dng';
import { orientLens } from './lens';
import { applyOrientation } from './orient';

/** A DNG by name or MIME type (browsers rarely know the type, so the extension decides). */
export const isDngFile = (f: { name: string; type?: string }): boolean =>
  /\.dng$/i.test(f.name) || f.type === 'image/x-adobe-dng';

async function readBuffer(f: Blob): Promise<ArrayBuffer> {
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
): Promise<DngResult> {
  const r = decodeDng(await readBuffer(f), { maxDim });
  // upright for display and clicking; patch medians do not depend on it
  const image = applyOrientation(r.image, r.orientation);
  return {
    ...r,
    image,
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
