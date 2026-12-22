// Card photo intake (plan v2, "Calibration handoff status", step 2), through the app's own path: decodeDng with the
// app's MAX_PX downscale and orientation (raw/file.ts readDngFile), detectInPhoto (the detect worker's job), then
// measureCard with the detector's covariance and the dialog's default-set bases. Writes the geometry and guard
// verdicts to OUT/intake.json and the colour readings to OUT/sealed.json, which stays unopened until every
// pre-registered prediction arm is saved.
// Run: PHOTOS=a.dng,b.dng OUT=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/card_intake.sim.ts
import { it } from 'vitest';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { decodeDng } from '../src/lib/calibration/raw/dng';
import { applyOrientation } from '../src/lib/calibration/raw/orient';
import { detectInPhoto, layoutOf } from '../src/lib/calibration/cardDetectJob';
import { measureCard, type Corners } from '../src/lib/calibration/cardMeasure';
import { planCard } from '../src/lib/calibration/card';
import { MAX_PX } from '../src/lib/calibration/photoLoad';
import { builtinModel } from '../tests/fixtures/historical/ownerFit';

it('card intake', () => {
  const out = process.env.OUT!;
  mkdirSync(out, { recursive: true });
  const plan = planCard();
  const m = builtinModel();
  const bases = {
    whiteBase: m.measuredBase?.[4],
    blackBase: m.measuredBase?.[3],
  };
  const intake: unknown[] = [];
  const sealed: unknown[] = [];
  for (const p of process.env.PHOTOS!.split(',')) {
    const buf = readFileSync(p);
    const r = decodeDng(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      { maxDim: MAX_PX },
    );
    const image = applyOrientation(r.image, r.orientation);
    const det = detectInPhoto(image, layoutOf(plan));
    const row: Record<string, unknown> = {
      photo: basename(p),
      size: [image.width, image.height],
      warnings: r.warnings ?? [],
      confidence: det.confidence,
      reasons: det.reasons,
      corners: det.corners,
    };
    if (det.corners) {
      try {
        const meas = measureCard(
          { image, corners: det.corners as Corners, cornerCov: det.cov },
          plan,
          bases,
        );
        row.guards = meas.guards;
        row.patchPx = meas.patchPx;
        row.stripPx = meas.stripPx;
        row.cutOff = meas.cutOff;
        row.clippedStrips = meas.clippedStrips;
        row.unreadable = [...meas.unreadable.entries()];
        row.method = meas.method;
        row.measureReasons = meas.reasons;
        row.refusal = meas.refusal ?? null;
        row.readable = meas.nubs.length;
        sealed.push({ photo: basename(p), nubs: meas.nubs });
      } catch (e) {
        row.error = (e as Error).message;
      }
    }
    intake.push(row);
  }
  writeFileSync(
    join(out, 'intake.json'),
    `${JSON.stringify({ plan: plan.nubs.map((n) => n.label), cells: plan.cells, intake }, null, 1)}\n`,
  );
  writeFileSync(join(out, 'sealed.json'), `${JSON.stringify(sealed)}\n`);
});
