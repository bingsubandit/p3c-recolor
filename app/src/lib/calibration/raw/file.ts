import { decodeDng, type DngResult } from './dng';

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

/** Read and decode a DNG file (throws DngError with a user-facing message). */
export async function readDngFile(
  f: Blob,
  maxDim?: number,
): Promise<DngResult> {
  return decodeDng(await readBuffer(f), { maxDim });
}
