/**
 * Re-runs measureCard on the card photos with the E2c / E2c-rb1 scoring bases (predictions-clean.json scoringBases)
 * and writes the readings to intake/measured-e2c-bases.json, which sims/card_score.sim.ts scores those two arms on.
 * It also compares them with the affine renormalisation of the sealed readings: they agree to rounding except where
 * normalizeLin's floor (1e-5) clipped a channel of the sealed reading (the information is lost there).
 * Run: PHOTOS=../data/photos/APC_0056.dng,../data/photos/APC_0060.dng CARD=../project/test-prints/card-2026-12-13
 *   npx vitest run -c sims/vitest.sims.config.ts sims/card_score_renorm.sim.ts
 * Optional, for another set of readings: MEASURED (file under CARD holding the sealed readings, default
 * intake/measured.json), OUTFILE (the re-run readings, default intake/measured-e2c-bases.json) and CHECKFILE (default
 * score/renorm-check.json).
 */
import { it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { decodeDng } from '../src/lib/calibration/raw/dng';
import { applyOrientation } from '../src/lib/calibration/raw/orient';
import { detectInPhoto, layoutOf } from '../src/lib/calibration/cardDetectJob';
import { measureCard, type Corners } from '../src/lib/calibration/cardMeasure';
import { planCard } from '../src/lib/calibration/card';
import { MAX_PX } from '../src/lib/calibration/photoLoad';
import type { RGB } from '../src/lib/color';

it('renorm', () => {
  const dir = process.env.CARD!;
  const bases = JSON.parse(
    readFileSync(`${dir}/predictions/predictions-clean.json`, 'utf8'),
  ).scoringBases.E2c as { bK: RGB; bW: RGB };
  const sealed = JSON.parse(
    readFileSync(
      `${dir}/${process.env.MEASURED ?? 'intake/measured.json'}`,
      'utf8',
    ),
  );
  const plan = planCard();
  const out: unknown[] = [];
  const check: unknown[] = [];
  for (const p of process.env.PHOTOS!.split(',')) {
    const buf = readFileSync(p);
    const r = decodeDng(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
      { maxDim: MAX_PX },
    );
    const image = applyOrientation(r.image, r.orientation);
    const det = detectInPhoto(image, layoutOf(plan));
    const meas = measureCard(
      { image, corners: det.corners as Corners, cornerCov: det.cov },
      plan,
      {
        whiteBase: bases.bW,
        blackBase: bases.bK,
      },
    );
    out.push({ photo: basename(p), nubs: meas.nubs });
    const old = sealed.find(
      (s: { photo: string }) => s.photo === basename(p),
    ).nubs;
    const diffs: unknown[] = [];
    for (const n of meas.nubs) {
      const o = old.find((x: { index: number }) => x.index === n.index);
      const aff = [0, 1, 2].map(
        (c) =>
          ((o.lin[c] - o.blackBase[c]) / (o.whiteBase[c] - o.blackBase[c])) *
            (bases.bW[c] - bases.bK[c]) +
          bases.bK[c],
      );
      const d = [0, 1, 2].map((c) => Math.abs(aff[c] - n.lin[c]));
      if (Math.max(...d) > 1e-9)
        diffs.push({
          index: n.index,
          sealedLin: o.lin,
          affine: aff,
          rerun: n.lin,
          sameIndexRead: true,
        });
    }
    check.push({
      photo: basename(p),
      nubs: meas.nubs.length,
      nubsWhereAffineDiffers: diffs,
      nub0: {
        sealedLin: old[0].lin,
        affine: [0, 1, 2].map(
          (c) =>
            ((old[0].lin[c] - old[0].blackBase[c]) /
              (old[0].whiteBase[c] - old[0].blackBase[c])) *
              (bases.bW[c] - bases.bK[c]) +
            bases.bK[c],
        ),
        rerun: meas.nubs[0].lin,
      },
    });
  }
  writeFileSync(
    `${dir}/${process.env.OUTFILE ?? 'intake/measured-e2c-bases.json'}`,
    `${JSON.stringify(out)}\n`,
  );
  writeFileSync(
    `${dir}/${process.env.CHECKFILE ?? 'score/renorm-check.json'}`,
    `${JSON.stringify(check, null, 1)}\n`,
  );
});
