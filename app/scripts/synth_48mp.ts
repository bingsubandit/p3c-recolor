// Synthetic 48 MP (8064 x 6048) card photos for scripts/photo_memory.ts: the 1200 x 420 synthetic card photo
// (tests/fixtures/files/synth_card.png) scaled to 7200 px wide on a white frame, with fine noise in the JPEG, as a JPEG and as a linear-raw DNG with lossless-JPEG tiles (the layout of an iPhone ProRAW).
//   npx tsx scripts/synth_48mp.ts <outdir>        (needs ImageMagick `convert`; the DNG takes a few minutes)
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeDng } from '../tests/helpers/dngWriter';

const out = process.argv[2];
if (!out) throw new Error('usage: synth_48mp.ts <outdir>');
mkdirSync(out, { recursive: true });
const W = 8064;
const H = 6048;
const src = 'tests/fixtures/files/synth_card.png';
const common = [
  src,
  '-filter',
  'Lanczos',
  '-resize',
  '7200x',
  '-background',
  'white',
  '-gravity',
  'center',
  '-extent',
  `${W}x${H}`,
];
// the DNG is noise-free: the writer holds the file in a JS array (at most about 128 M bytes), and noise would not
// compress; the JPEG gets fine noise so that it is not trivially small
const noise = ['-attenuate', '0.15', '+noise', 'Gaussian'];
execFileSync('convert', [
  ...common,
  ...noise,
  '-quality',
  '90',
  join(out, 'synth_48mp.jpg'),
]);
console.log(`wrote ${join(out, 'synth_48mp.jpg')}`);
const rgb = execFileSync('convert', [...common, '-depth', '8', 'rgb:-'], {
  maxBuffer: W * H * 3 + 1024,
});
if (rgb.length !== W * H * 3)
  throw new Error(`unexpected raw size ${rgb.length}`);
// sRGB 8 bit -> linear 16 bit sample
const lut = Uint16Array.from({ length: 256 }, (_, v) => {
  const s = v / 255;
  return Math.round(
    65535 * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4),
  );
});
const dng = writeDng({
  width: W,
  height: H,
  layout: 'linear',
  tile: { w: 512, h: 512 },
  compression: 7,
  value: (x, y, c) => lut[rgb[(y * W + x) * 3 + c]],
  white: 65535,
  neutral: [1, 1, 1],
});
writeFileSync(join(out, 'synth_48mp.dng'), new Uint8Array(dng));
console.log(
  `wrote ${join(out, 'synth_48mp.dng')} (${(dng.byteLength / 2 ** 20).toFixed(0)} MB)`,
);
