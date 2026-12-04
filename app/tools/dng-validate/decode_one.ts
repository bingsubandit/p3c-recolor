// Decode one real DNG with our reader; print JSON (size, layout, tags, time, heap/rss) and optionally
// write the linear RGB floats. Usage: npx tsx tools/dng-validate/decode_one.ts FILE [maxDim] [OUT.f32]
import { readFileSync, writeFileSync } from 'node:fs';
import { decodeDng, DngError } from '../../src/lib/calibration/raw/dng';

const [file, md, out] = process.argv.slice(2);
if (!file) throw new Error('usage: decode_one.ts FILE [maxDim] [OUT.f32]');
const b = readFileSync(file);
const buf = b.buffer.slice(
  b.byteOffset,
  b.byteOffset + b.byteLength,
) as ArrayBuffer;
const t0 = performance.now();
try {
  const r = decodeDng(buf, { maxDim: Number(md ?? 2400) });
  const ms = Math.round(performance.now() - t0);
  const o = r.image.dataF32;
  if (out) {
    const rgb = new Float32Array((o.length / 4) * 3);
    for (let i = 0; i < o.length / 4; i++)
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = o[i * 4 + c];
    writeFileSync(out, new Uint8Array(rgb.buffer));
  }
  console.log(
    JSON.stringify({
      ok: true,
      w: r.image.width,
      h: r.image.height,
      layout: r.layout,
      source: r.sourceSize,
      ms,
      peakRssMB: Math.round(process.resourceUsage().maxRSS / 1024),
      tagsUsed: r.tagsUsed,
      tagsIgnored: r.tagsIgnored,
    }),
  );
} catch (e) {
  console.log(
    JSON.stringify({
      ok: false,
      code: e instanceof DngError ? e.code : 'other',
      msg: String(e instanceof Error ? e.message : e),
    }),
  );
}
