// The renderer's detection pilot (tools/cardrender/detect): made-up photos read through the app's own decoder and both
// card finders. Writes OUT/pilot.json (found or refused with its reasons, the reader's guards, corner error against the
// truth in decoded px) and OUT/NAME.{luma,json} (and the first photo of each view as OUT/NAME.rgba) for tools/cardrender/detect/metrics.py. No colour reading is kept.
// Run: PHOTOS=<dir of *.detect-only.dng and *.truth.json, of snap.py> OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts
//      sims/render_pilot.sim.ts
// DECODE_ONLY=1: the decoded pictures (NAME.{rgba,json}), no finder.
import { it } from 'vitest';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { decodeDng } from '../src/lib/calibration/raw/dng';
import { applyOrientation } from '../src/lib/calibration/raw/orient';
import {
  detectInPhoto,
  layoutOf,
  type PhotoDetection,
} from '../src/lib/calibration/cardDetectJob';
import { findSteps, runFind } from '../src/lib/calibration/cardFinder';
import { measureCard, type Corners } from '../src/lib/calibration/cardMeasure';
import { planCard } from '../src/lib/calibration/card';
import { MAX_PX } from '../src/lib/calibration/photoLoad';
import { builtinModel } from '../tests/fixtures/historical/ownerFit';

it('render pilot', () => {
  const from = process.env.PHOTOS!;
  const out = process.env.OUT!;
  mkdirSync(out, { recursive: true });
  const plan = planCard();
  const m = builtinModel();
  const bases = {
    whiteBase: m.measuredBase?.[4],
    blackBase: m.measuredBase?.[3],
  };
  const rows: unknown[] = [];
  for (const file of readdirSync(from).sort()) {
    if (!file.endsWith('.detect-only.dng')) continue;
    const name = file.replace('.detect-only.dng', '');
    const truth = JSON.parse(
      readFileSync(join(from, `${name}.truth.json`), 'utf8'),
    ) as { corners: [number, number][] };
    const buf = readFileSync(join(from, file));
    const r = decodeDng(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      { maxDim: MAX_PX },
    );
    const image = applyOrientation(r.image, r.orientation);
    // only the decoded pictures wanted (tools/cardrender/detect/bands.py)
    if (process.env.DECODE_ONLY) {
      writeFileSync(join(out, `${name}.rgba`), Uint8Array.from(image.data));
      writeFileSync(
        join(out, `${name}.json`),
        JSON.stringify({ w: image.width, h: image.height }),
      );
      continue;
    }
    // metrics.py reads lightness only; the display pixels of each view's first photo, to look at
    const linear = image.dataF32!;
    const luma = new Float32Array(image.width * image.height);
    for (let i = 0; i < luma.length; i++)
      luma[i] =
        0.2126 * linear[4 * i] +
        0.7152 * linear[4 * i + 1] +
        0.0722 * linear[4 * i + 2];
    writeFileSync(join(out, `${name}.luma`), new Uint8Array(luma.buffer));
    // green for tools/cardrender/stats.py, the statistics real_stats.json holds
    const green = new Float32Array(luma.length);
    for (let i = 0; i < green.length; i++) green[i] = linear[4 * i + 1];
    writeFileSync(join(out, `${name}.green`), new Uint8Array(green.buffer));
    if (process.env.PIXELS || name.endsWith('-00'))
      writeFileSync(join(out, `${name}.rgba`), Uint8Array.from(image.data));
    writeFileSync(
      join(out, `${name}.json`),
      JSON.stringify({ w: image.width, h: image.height }),
    );
    const judge = (det: PhotoDetection, ms: number) => {
      const row: Record<string, unknown> = {
        found: !!det.corners,
        reasons: det.reasons,
        corners: det.corners,
        ms,
      };
      if (det.corners) {
        row.error = det.corners.map((c, i) =>
          Math.hypot(c.x - truth.corners[i][0], c.y - truth.corners[i][1]),
        );
        const meas = measureCard(
          { image, corners: det.corners as Corners, cornerCov: det.cov },
          plan,
          bases,
        );
        row.refusal = meas.refusal ?? null;
        row.measureReasons = meas.reasons;
        row.readable = meas.nubs.length;
      }
      return row;
    };
    let start = Date.now();
    const present = judge(
      detectInPhoto(image, layoutOf(plan)),
      Date.now() - start,
    );
    start = Date.now();
    let next: PhotoDetection | undefined;
    runFind(findSteps(image, layoutOf(plan)), {
      progress: () => {},
      done: (d) => {
        next = d;
      },
    }).resume();
    const v2 = judge(next!, Date.now() - start);
    rows.push({ name, source: 'rendered', present, v2 });
    console.log(name, present.found, v2.found);
    writeFileSync(join(out, 'pilot.json'), JSON.stringify(rows, null, 1));
  }
}, 3_600_000);
