// Decode a DNG with the app's reader (linear sRGB floats, upright by the Orientation tag) and write RGB float32
// (little endian, width*height*3) plus a JSON meta file. Usage (from app/): npx tsx ../data/measurements/scripts/bleed_decode.ts IN.dng OUT_PREFIX
import { readFileSync, writeFileSync } from 'node:fs';
import { readDngFile } from '../../../app/src/lib/calibration/raw/file';

const [file, prefix] = process.argv.slice(2);
if (!file || !prefix)
  throw new Error('usage: bleed_decode.ts IN.dng OUT_PREFIX');
async function main() {
  const b = readFileSync(file);
  const r = await readDngFile(new Blob([new Uint8Array(b)]), 2400);
  const o = r.image.dataF32;
  const rgb = new Float32Array((o.length / 4) * 3);
  for (let i = 0; i < o.length / 4; i++)
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = o[i * 4 + c];
  writeFileSync(prefix + '.f32', new Uint8Array(rgb.buffer));
  writeFileSync(
    prefix + '.json',
    JSON.stringify({
      width: r.image.width,
      height: r.image.height,
      layout: r.layout,
      orientationTag: r.orientation,
      sourceSize: r.sourceSize,
      whiteBalanceAsShotNeutral: r.whiteBalance,
      tagsUsed: r.tagsUsed,
      tagsIgnored: r.tagsIgnored,
    }),
  );
  console.log(file, r.image.width, r.image.height, r.layout, r.orientation);
}
main();
