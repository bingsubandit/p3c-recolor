// The synthetic example photo of the tops marking task (data/dev-marking, task "tops-example-P1_overhead"): piece 1 seen
// from above, drawn with topsSynth (the faces of the frozen topsGeometry.json, each face kind in its own flat colour).
// It is not a photo of the print and carries no measured value. A sim file because the app modules import build-time assets
// that tsx cannot load. Usage (from app/): OUT_DIR=... npx vitest run -c sims/vitest.sims.config.ts sims/tops_example_photo.sim.ts
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encode } from 'jpeg-js';
import { it } from 'vitest';
import { VIEW_FACES } from '../src/lib/calibration/tops/topsReadout';
import { render, rng } from '../src/lib/calibration/tops/topsSynth';
import { TOPS_GEOMETRY, topsViewCamera } from '../src/lib/devTops';
import { exampleOwn, examplePaint } from '../src/lib/devTopsExample';

it.skipIf(!process.env.OUT_DIR)('writes the synthetic example photo', () => {
  const out = process.env.OUT_DIR!;
  const W = 2016,
    H = 1512;
  const cam = topsViewCamera(TOPS_GEOMETRY, 1, 'overhead', W, H);
  const img = render(
    exampleOwn(TOPS_GEOMETRY, 1),
    cam,
    W,
    H,
    VIEW_FACES.overhead,
    examplePaint(TOPS_GEOMETRY),
    1,
    rng(5),
    0.004,
    0.2,
  );
  const jpeg = encode({ data: img.data, width: W, height: H }, 90).data;
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'tops_example_P1_overhead.jpg'), jpeg);
  console.log(
    JSON.stringify({
      tops_example_P1_overhead: {
        file: 'photos/tops_example_P1_overhead.jpg',
        width: W,
        height: H,
        bytes: jpeg.length,
        source: 'tops_example_P1_overhead.jpg',
        sourceSha256: createHash('sha256').update(jpeg).digest('hex'),
        sourceSize: { width: W, height: H },
      },
    }),
  );
});
