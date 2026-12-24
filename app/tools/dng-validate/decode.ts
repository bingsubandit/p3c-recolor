// Decode every .dng in DIR with our reader and write NAME.ours.f32 (linear RGB, no alpha) beside it.
// Usage: npx tsx tools/dng-validate/decode.ts DIR [maxDim]   (used by encoder_check.py)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { decodeDng, DngError } from '../../src/lib/calibration/raw/dng';

const dir = process.argv[2];
const maxDim = Number(process.argv[3] ?? 100000);
if (!dir) throw new Error('usage: decode.ts DIR [maxDim]');
const res: Record<string, unknown> = {};
for (const f of readdirSync(dir).filter((n) => n.endsWith('.dng'))) {
  const name = f.replace(/\.dng$/, '');
  const b = readFileSync(`${dir}/${f}`);
  try {
    const t0 = performance.now();
    const r = decodeDng(
      b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer,
      { maxDim },
    );
    const ms = performance.now() - t0;
    const o = r.image.dataF32;
    const rgb = new Float32Array((o.length / 4) * 3);
    for (let i = 0; i < o.length / 4; i++)
      for (let c = 0; c < 3; c++) rgb[i * 3 + c] = o[i * 4 + c];
    writeFileSync(`${dir}/${name}.ours.f32`, new Uint8Array(rgb.buffer));
    res[name] = {
      ok: true,
      w: r.image.width,
      h: r.image.height,
      layout: r.layout,
      source: r.sourceSize,
      ms: Math.round(ms),
      tagsUsed: r.tagsUsed,
    };
  } catch (e) {
    res[name] = {
      ok: false,
      code: e instanceof DngError ? e.code : 'other',
      msg: String(e instanceof Error ? e.message : e),
    };
  }
}
writeFileSync(`${dir}/decoded.json`, JSON.stringify(res, null, 1));
console.log(JSON.stringify(res));
