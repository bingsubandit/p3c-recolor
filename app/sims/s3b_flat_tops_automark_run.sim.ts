// Mark the photos of the flat top print (READOUT-FREEZE.md, AMENDMENT2). Env: PHOTO_DIR (every *.dng in it, in name =
// capture order; the click files and manifest.json are written there), OVERLAY_DIR (one PPM per photo with the plate,
// the windows and the crosses), CONFIRMED=1 only after the overlays have been checked. No colour is printed or saved.
//   cd app && PHOTO_DIR=... OVERLAY_DIR=... npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops_automark_run.sim.ts
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import type { Pt } from '../src/lib/calibration/measure';
import { readDngFile } from '../src/lib/calibration/raw/file';
import {
  markFlatPhoto,
  plateOutline,
  windowOutlines,
  yellowMark,
} from '../src/lib/calibration/tops/flatAutoRun';
import { FLAT_MANIFEST_SCHEMA } from '../src/lib/calibration/tops/flatScore';
import { sha256 } from '../src/lib/calibration/tops/topsScore';
import { MAX_PX } from '../src/lib/benchmark/intake';
import { flatClicksName } from '../src/lib/devFlat';

type Rgb = [number, number, number];

function draw(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  quad: Pt[],
  colour: Rgb,
) {
  quad.forEach((a, i) => {
    const b = quad[(i + 1) % quad.length];
    const n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y)) + 1;
    for (let s = 0; s <= n; s++) {
      const x = Math.floor(a.x + ((b.x - a.x) * s) / n),
        y = Math.floor(a.y + ((b.y - a.y) * s) / n);
      if (x >= 0 && y >= 0 && x < w && y < h)
        rgba.set([...colour, 255], 4 * (y * w + x));
    }
  });
}

it.skipIf(!process.env.PHOTO_DIR)(
  'mark the flat top photos',
  async () => {
    const dir = resolve(process.env.PHOTO_DIR!);
    const overlays = resolve(process.env.OVERLAY_DIR!);
    const version = `automark-${execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()}`;
    const photos = readdirSync(dir)
      .filter((f) => /\.dng$/i.test(f))
      .sort();
    const captures = [];
    for (const name of photos) {
      const bytes = new Uint8Array(readFileSync(join(dir, name)));
      const { image, lens } = await readDngFile(new Blob([bytes]), MAX_PX);
      let m;
      try {
        m = markFlatPhoto(
          image,
          lens,
          { name, sha256: sha256(bytes) },
          version,
          process.env.CONFIRMED === '1',
        );
      } catch (e) {
        console.log(name, 'NOT MARKED:', (e as Error).message);
        continue;
      }
      const clicks = `${flatClicksName(name)}.clicks.json`;
      writeFileSync(join(dir, clicks), `${JSON.stringify(m.file, null, 2)}\n`);
      captures.push({ photo: name, clicks });
      console.log(JSON.stringify(m.report));
      const { width: w, height: h } = image;
      const rgba = Uint8ClampedArray.from(image.data);
      draw(rgba, w, h, plateOutline(m.clicks), [255, 0, 255]);
      for (const q of m.outlines) draw(rgba, w, h, q, [255, 230, 0]);
      for (const q of windowOutlines(m.clicks))
        draw(rgba, w, h, q.quad, q.ok ? [0, 230, 255] : [255, 0, 0]);
      // the letter, several pixels wide, its top towards the plate's back edge
      for (const [a, b] of yellowMark(m.clicks))
        for (let dx = -3; dx <= 3; dx++)
          for (let dy = -3; dy <= 3; dy++)
            draw(
              rgba,
              w,
              h,
              [a, b].map((p) => ({ x: p.x + dx, y: p.y + dy })),
              [255, 0, 255],
            );
      const ppm = Buffer.alloc(3 * w * h);
      for (let i = 0; i < w * h; i++)
        for (let c = 0; c < 3; c++) ppm[3 * i + c] = rgba[4 * i + c];
      writeFileSync(
        join(overlays, `${name.replace(/\.dng$/i, '')}.ppm`),
        Buffer.concat([Buffer.from(`P6\n${w} ${h}\n255\n`), ppm]),
      );
    }
    writeFileSync(
      join(dir, 'manifest.json'),
      `${JSON.stringify({ schema: FLAT_MANIFEST_SCHEMA, captures }, null, 2)}\n`,
    );
    expect(captures.length).toBe(photos.length);
  },
  3_600_000,
);
