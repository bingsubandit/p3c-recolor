// Pre-render the photos of the dev marking tasks (`?dev`): decode each DNG with the app's own reader at the pipeline's
// grid (readDngFile, maxPx 2400, upright by the Orientation tag, as data/measurements/scripts/bleed_decode.ts does)
// and write an sRGB JPEG of exactly that grid, quality 90, with no metadata (jpeg-js writes none: no EXIF, no GPS).
// Usage (from app/): npx tsx scripts/render_dev_photos.ts OUT_DIR NAME=PATH.dng [NAME=PATH.dng ...]
// Prints one JSON line per photo (the `photos` entry of data/dev-marking/tasks.json).
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { encode } from 'jpeg-js';
import { readDngFile } from '../src/lib/calibration/raw/file';

export const JPEG_QUALITY = 90;
// the grid of data/dev-marking/tasks.json `decode.maxPx` (devTasks.ts DEV_DECODE_MAX_PX; not imported, that module pulls in
// build-time asset imports that tsx cannot load)
export const DEV_DECODE_MAX_PX = 2400;

export async function renderDevJpeg(
  dng: Uint8Array,
  maxPx = DEV_DECODE_MAX_PX,
) {
  const r = await readDngFile(new Blob([new Uint8Array(dng)]), maxPx);
  const { width, height, data } = r.image;
  const jpeg = encode(
    { data: Buffer.from(Uint8ClampedArray.from(data)), width, height },
    JPEG_QUALITY,
  );
  return { jpeg: jpeg.data, width, height, sourceSize: r.sourceSize };
}

async function main() {
  const [out, ...items] = process.argv.slice(2);
  if (!out || !items.length)
    throw new Error('usage: OUT_DIR NAME=PATH.dng ...');
  mkdirSync(out, { recursive: true });
  for (const it of items) {
    const [name, path] = it.split('=');
    const dng = readFileSync(path);
    const r = await renderDevJpeg(dng);
    const file = `photos/${name}.jpg`;
    writeFileSync(join(out, `${name}.jpg`), r.jpeg);
    console.log(
      JSON.stringify({
        [name]: {
          file,
          width: r.width,
          height: r.height,
          bytes: r.jpeg.length,
          source: basename(path),
          sourceSha256: createHash('sha256').update(dng).digest('hex'),
          sourceSize: r.sourceSize,
        },
      }),
    );
  }
}
if (process.argv[1]?.endsWith('render_dev_photos.ts')) void main();
