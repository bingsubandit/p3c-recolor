// Dump synthetic DNGs (app/tests/helpers/dngWriter.ts) plus our reader's output, for the independent
// check in compare.py. Usage: npx tsx tools/dng-validate/dump.ts OUTDIR
import { mkdirSync, writeFileSync } from 'node:fs';
import { decodeDng } from '../../src/lib/calibration/raw/dng';
import { writeDng, type DngSpec } from '../../tests/helpers/dngWriter';

const out = process.argv[2];
if (!out) throw new Error('usage: dump.ts OUTDIR');
mkdirSync(out, { recursive: true });

// smooth, channel-dependent gradient so demosaic and binning differences stay tiny
const smooth =
  (lo: number, hi: number) =>
  (x: number, y: number, c: number) =>
    Math.round(
      lo + (hi - lo) * (0.15 + (0.5 * (x / 96 + y / 64)) / 2 + 0.1 * c),
    );
const CM1 = [0.9, -0.3, -0.1, -0.4, 1.2, 0.15, -0.05, 0.2, 0.7];
const CM2 = [0.8, -0.2, -0.1, -0.35, 1.15, 0.2, -0.05, 0.15, 0.65];
// DNGVersion (and Make/Model, which LibRaw wants) are not written by the test helper itself
const ident: [number, number, number[]][] = [
  [50706, 1, [1, 4, 0, 0]],
  [271, 2, [...Buffer.from('Test\0')]],
  [272, 2, [...Buffer.from('Synth\0')]],
];
const NEU = [0.5, 1, 0.62];
const base = {
  width: 96,
  height: 64,
  value: smooth(300, 60000),
  extra: ident,
  neutral: NEU,
};
const cases: Record<string, DngSpec> = {
  lin_le_strips_raw_blk: {
    ...base,
    layout: 'linear',
    black: [1000, 800, 600],
    white: 60000,
  },
  lin_le_strips_raw: { ...base, layout: 'linear' },
  lin_be_tiles_raw: {
    ...base,
    layout: 'linear',
    little: false,
    tile: { w: 32, h: 32 },
  },
  lin_le_tiles_jpeg_p1: {
    ...base,
    layout: 'linear',
    tile: { w: 32, h: 32 },
    compression: 7,
  },
  lin_be_strips_jpeg_p4_rst: {
    ...base,
    layout: 'linear',
    little: false,
    rowsPerStrip: 16,
    compression: 7,
    predictor: 4,
    restart: 96,
  },
  // restart interval not a multiple of the row: valid T.81, rejected by libjpeg-turbo and LibRaw
  lin_le_strips_jpeg_rst20: {
    ...base,
    layout: 'linear',
    compression: 7,
    restart: 20,
  },
  lin_subifd_jpeg_p7_cm: {
    ...base,
    layout: 'linear',
    compression: 7,
    predictor: 7,
    subIfd: true,
    black: [256, 256, 256],
    white: 60000,
    cm1: CM1,
    cm2: CM2,
  },
  bay_le_strips_raw: { ...base, layout: 'bayer', black: [512], white: 62000 },
  bay_be_tiles_jpeg1: {
    ...base,
    layout: 'bayer',
    little: false,
    tile: { w: 32, h: 32 },
    compression: 7,
    jpegComponents: 1,
    black: [512],
    white: 62000,
  },
  bay_le_tiles_jpeg2_p5: {
    ...base,
    layout: 'bayer',
    tile: { w: 32, h: 32 },
    compression: 7,
    jpegComponents: 2,
    predictor: 5,
    black: [512],
    white: 62000,
    cm1: CM1,
    cm2: CM2,
  },
  bay_le_tiles_jpeg4_p6: {
    ...base,
    layout: 'bayer',
    tile: { w: 32, h: 32 },
    compression: 7,
    jpegComponents: 4,
    predictor: 6,
    black: [512],
    white: 62000,
    cm1: CM1,
    cm2: CM2,
  },
  bay_grbg_strips_jpeg1_cm: {
    ...base,
    layout: 'bayer',
    cfa: [1, 0, 2, 1],
    compression: 7,
    black: [512],
    white: 62000,
    cm1: CM1,
    cm2: CM2,
    rowsPerStrip: 16,
  },
  bay_bggr_12bit: {
    ...base,
    layout: 'bayer',
    cfa: [2, 1, 1, 0],
    compression: 7,
    precision: 12,
    value: smooth(100, 4000),
    black: [64],
    white: 4095,
    cm1: CM1,
    cm2: CM2,
  },
};
const meta: Record<string, unknown> = {};
for (const [name, spec] of Object.entries(cases)) {
  const buf = writeDng(spec);
  writeFileSync(`${out}/${name}.dng`, new Uint8Array(buf));
  const r = decodeDng(buf, { maxDim: 100000 });
  const f = r.image.dataF32;
  const rgb = new Float32Array((f.length / 4) * 3);
  for (let i = 0; i < f.length / 4; i++)
    for (let c = 0; c < 3; c++) rgb[i * 3 + c] = f[i * 4 + c];
  writeFileSync(`${out}/${name}.ours.f32`, new Uint8Array(rgb.buffer));
  meta[name] = {
    cm1: spec.cm1,
    cm2: spec.cm2,
    cfa: spec.cfa ?? [0, 1, 1, 2],
    neutral: spec.neutral ?? NEU,
    black: spec.black ?? [0],
    white: spec.white ?? 65535,
    lo: name.includes('12bit') ? 100 : 300,
    hi: name.includes('12bit') ? 4000 : 60000,
    w: r.image.width,
    h: r.image.height,
    layout: r.layout,
    tagsUsed: r.tagsUsed,
  };
}
writeFileSync(`${out}/meta.json`, JSON.stringify(meta, null, 1));
console.log('wrote', Object.keys(cases).length, 'cases to', out);
