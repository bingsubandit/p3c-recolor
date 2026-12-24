// Intake of the five photos with the dark cloth into job 1's capture set cloth1 (preregistration Amendment 3;
// library src/lib/benchmark/cloth1.ts). The photos stay where they are (working copies without location data, outside
// the repository); written to OUT: cloth1.json (readings and photo hashes, no photo) and, per photo, a grey preview
// with the found outline, to check that it lies on the card (the second ground for refusing a photo, OFF_CARD).
// No colour value is printed.
// Run (from app/): PHOTO_DIR=<folder with APC_0061.dng ...> OUT=<scratch folder> [OFF_CARD=APC_0063.dng,...] \
//   npx vitest run -c sims/vitest.sims.config.ts sims/cloth1_intake.sim.ts
// Without PHOTO_DIR the test is skipped.
import { it } from 'vitest';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { CLOTH1_PHOTOS, buildCloth1 } from '../src/lib/benchmark/cloth1';
import { decodeDngPhoto } from '../src/lib/benchmark/intake';
import { canonicalJson } from '../src/lib/benchmark/targets';

const ROOT = resolve(__dirname, '../..');

it.skipIf(!process.env.PHOTO_DIR)(
  'cloth1 intake',
  () => {
    const dir = resolve(process.env.PHOTO_DIR!);
    const out = resolve(process.env.OUT ?? 'cloth1-out');
    mkdirSync(out, { recursive: true });
    const photos = readdirSync(dir)
      .filter((f) => CLOTH1_PHOTOS.includes(f))
      .sort()
      .map((name) => ({
        name,
        bytes: new Uint8Array(readFileSync(join(dir, name))),
      }));
    const c = buildCloth1(photos, {
      registryText: readFileSync(
        resolve(ROOT, 'data/benchmark/production/pieces.json'),
        'utf8',
      ),
      offCard: process.env.OFF_CARD?.split(',') ?? [],
      onReading: (name, r) => {
        const bytes = photos.find((p) => p.name === name)!.bytes;
        writeFileSync(
          join(out, `${name}.outline.png`),
          preview(decodeDngPhoto(bytes).image, r.registration.corners),
        );
      },
    });
    writeFileSync(join(out, 'cloth1.json'), canonicalJson(c));
    for (const p of c.photos)
      console.log(
        `${p.name}: ${p.status} ${p.reasons.join('; ')}; ${p.rejected.length} cell(s) rejected${p.rejected.map((x) => ` [${x.regionId}: ${x.reason}]`).join('')}`,
      );
    console.log(`cells read: ${c.cells.length} of 16; counts: ${c.counts}`);
  },
  3_600_000,
);

/** Half-size grey copy with the outline drawn in white and black dashes, first corner marked by a square. */
function preview(
  image: { width: number; height: number; data: ArrayLike<number> },
  corners: { x: number; y: number }[] | null,
): Buffer {
  const w = image.width >> 1;
  const h = image.height >> 1;
  const png = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = 4 * (2 * y * image.width + 2 * x);
      const g = Math.round(
        0.2126 * image.data[i] +
          0.7152 * image.data[i + 1] +
          0.0722 * image.data[i + 2],
      );
      png.data.set([g, g, g, 255], 4 * (y * w + x));
    }
  const dot = (x: number, y: number, v: number) => {
    const px = Math.round(x);
    const py = Math.round(y);
    if (px >= 0 && py >= 0 && px < w && py < h)
      png.data.set([v, v, v, 255], 4 * (py * w + px));
  };
  corners?.forEach((a, k) => {
    const b = corners[(k + 1) % 4];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 2);
    for (let t = 0; t <= n; t++)
      dot(
        (a.x + ((b.x - a.x) * t) / n) / 2,
        (a.y + ((b.y - a.y) * t) / n) / 2,
        (t >> 3) & 1 ? 0 : 255,
      );
  });
  if (corners)
    for (let dy = -4; dy <= 4; dy++)
      for (let dx = -4; dx <= 4; dx++)
        dot(corners[0].x / 2 + dx, corners[0].y / 2 + dy, 255);
  return PNG.sync.write(png);
}
