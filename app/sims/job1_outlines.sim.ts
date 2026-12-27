// The outline the reader found in each photo, drawn on a grey copy (preregistration Amendment 9, item 2). It prints and
// writes no reading: only a picture and whether an outline was found. A dot marks the first corner.
// Env: PLATE_DIR, PHOTO_DIR as for job1_check.sim.ts; OUT (a folder for <photo>.png).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { PNG } from 'pngjs';
import { expect, it } from 'vitest';
import { rebuildCardPlan } from '../src/lib/calibration/card';
import { decodeDngPhoto, intakePhoto } from '../src/lib/benchmark/intake';
import type { Corners } from '../src/lib/calibration/cardMeasure';
import { loadJob1Photos } from '../src/lib/benchmark/job1Score';
import { memoryCache, sha256Hex } from '../src/lib/benchmark/registrationCache';

const WIDTH = 1200;

it.skipIf(!process.env.OUT)(
  'job 1 outlines',
  () => {
    const env = (n: string) => {
      expect(process.env[n], `${n} is required`).toBeTruthy();
      return resolve(process.env[n]!);
    };
    const plateDir = env('PLATE_DIR');
    const out = env('OUT');
    mkdirSync(out, { recursive: true });
    for (const p of loadJob1Photos(env('PHOTO_DIR'))) {
      const plan = rebuildCardPlan(
        readFileSync(join(plateDir, `plan_${p.card}.json`), 'utf8'),
      );
      const decoded = decodeDngPhoto(p.bytes);
      const r = intakePhoto(
        {
          pieceId: `eval2b-job1-${p.card}`,
          design: { file: `plan_${p.card}.json`, sha256: plan.planId },
          // the reader wants one region per cell of the plan
          regions: plan.nubs.slice(0, plan.cells).map((n) => ({
            regionId: `cell${n.index + 1}`,
            kind: 'cell' as const,
            surface: 'wall' as const,
            angleDeg: 90,
            recipeIntended: {
              comps: [...n.recipe.slots],
              ratios: [...n.recipe.ratios],
            },
            recipeSliced: null,
            slicedSource: null,
            assignedRefs: null,
            eligibility: {
              estimate: 'confirmation' as const,
              calibrated: 'confirmation' as const,
            },
          })),
        },
        { name: p.name, storedSha256: sha256Hex(p.bytes) },
        p.bytes,
        { plan, cache: memoryCache(), decode: () => decoded },
      );
      const { width, height, data } = decoded.image;
      const k = WIDTH / width;
      const png = new PNG({ width: WIDTH, height: Math.round(height * k) });
      for (let y = 0; y < png.height; y++)
        for (let x = 0; x < png.width; x++) {
          const i =
            (Math.min(height - 1, Math.floor(y / k)) * width +
              Math.min(width - 1, Math.floor(x / k))) *
            4;
          const g = (data[i] + data[i + 1] + data[i + 2]) / 3;
          png.data.set([g, g, g, 255], (y * png.width + x) * 4);
        }
      const dot = (cx: number, cy: number, rad: number) => {
        for (let dy = -rad; dy <= rad; dy++)
          for (let dx = -rad; dx <= rad; dx++) {
            const x = Math.round(cx) + dx;
            const y = Math.round(cy) + dy;
            if (x >= 0 && y >= 0 && x < png.width && y < png.height)
              png.data.set([255, 0, 0, 255], (y * png.width + x) * 4);
          }
      };
      const c = r.registration.corners as Corners | null;
      c?.forEach((a, i) => {
        const b = c[(i + 1) % 4];
        for (let t = 0; t <= 1; t += 0.0005)
          dot((a.x + (b.x - a.x) * t) * k, (a.y + (b.y - a.y) * t) * k, 1);
      });
      if (c) dot(c[0].x * k, c[0].y * k, 8);
      writeFileSync(
        join(out, p.name.replace(/\.dng$/i, '.png')),
        PNG.sync.write(png),
      );
      process.stdout.write(
        `${p.name} card ${p.card}: ${c ? 'outline' : 'NO outline'}\n`,
      );
    }
  },
  3_600_000,
);
