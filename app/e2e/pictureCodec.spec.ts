// The stored picture of a calibration photo (lib/calibration/pictureCodec.ts) packs and unpacks to the same values in
// every browser engine: the same input gives the same numbers everywhere (the compressed bytes may differ).
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import { build } from 'vite';

const CODEC = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  'src',
  'lib',
  'calibration',
  'pictureCodec.ts',
);

/** The codec as one script that sets `window.codec`. */
async function bundle(): Promise<string> {
  const out = await build({
    configFile: false,
    logLevel: 'silent',
    build: {
      write: false,
      minify: false,
      lib: { entry: CODEC, formats: ['iife'], name: 'codec' },
    },
  });
  const [first] = Array.isArray(out) ? out : [out];
  return (first as { output: { code: string }[] }).output[0].code;
}

test('the stored picture of a photo holds the same values in every engine', async ({ page }) => {
  await page.goto('/');
  await page.addScriptTag({ content: await bundle() });
  const got = await page.evaluate(async () => {
    const codec = (window as unknown as Record<string, any>).codec;
    // integer generator and exact arithmetic only, so every engine starts from the same input
    let s = 1;
    const random = () => {
      s ^= s << 13;
      s ^= s >>> 17;
      s ^= s << 5;
      return (s >>> 0) / 4294967296;
    };
    const width = 320,
      height = 90,
      n = width * height * 3;
    const level = (i: number) => ((i % (width * 3)) / (width * 3)) * 1.05;
    const codes = Uint8Array.from({ length: n }, (_, i) =>
      Math.min(255, Math.floor(level(i) * 250 + random() * 6)),
    );
    const linear = Float32Array.from(
      { length: n },
      (_, i) => level(i) + (random() + random() - 1) * 0.01 * (level(i) + 0.05),
    );
    const hash = (a: ArrayBufferView) => {
      let h = 2166136261;
      for (const b of new Uint8Array(a.buffer, a.byteOffset, a.byteLength))
        h = Math.imul(h ^ b, 16777619) >>> 0;
      return h;
    };
    const rect = { x: 0, y: 0, width, height };
    const eight = await codec.decodeRegion(
      await codec.encodeCut({ ...rect, rgb: codes.slice() }),
    );
    const region = await codec.encodeCut({ ...rect, rgb: linear });
    const raw = await codec.decodeRegion(region);
    return {
      eightExact: eight.rgb.every((v: number, i: number) => v === codes[i]),
      noise: region.noise,
      linear: hash(raw.rgb),
      clipped: hash(raw.clipped),
    };
  });
  expect(got.eightExact).toBe(true);
  expect(got).toEqual(EXPECTED);
});

/** As Chromium, WebKit and Firefox gave it when the format was made. */
const EXPECTED = {
  eightExact: true,
  noise: { a: 0.000007079457645886578, b: 2.44271136651264e-9 },
  linear: 3089215247,
  clipped: 2454758057,
};
