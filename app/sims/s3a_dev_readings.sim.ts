// The app's card reader on the 3A calibration card's development photos (DNG, private), one ledger row per cell read.
// Writes the measurement ledger (data/measurements/measurements.json); development data, never part of a score.
// Env: PHOTOS = folder of the photos (without it the test is skipped); OUTLINES = folder of r<n>.json hand outlines
// for photos the finder misses. From app/: npx vitest run -c sims/vitest.sims.config.ts s3a_dev_readings
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { mirrorBack } from './lib/mirrorBack';
import { LIVE_FINDER } from '../src/lib/benchmark/evalFinder';
import { set3a } from '../src/lib/benchmark/evalSet3a';
import { decodeDngPhoto } from '../src/lib/benchmark/intake';
import { job1Measure } from '../src/lib/benchmark/job1Reader';
import { rebuildCardPlan } from '../src/lib/calibration/card';
import { cardReadings, measureCard } from '../src/lib/calibration/cardMeasure';
import { setActiveFilamentSet } from '../src/lib/printers';
import { installMemStorage } from '../tests/helpers/memStorage';

const { PHOTOS, OUTLINES } = process.env;
const LEDGER = '../data/measurements/measurements.json';
const SOURCE = ['app/sims/s3a_dev_readings.sim.ts'];
const bases = {
  whiteBase: [0.85, 0.85, 0.85] as [number, number, number],
  blackBase: [0.02, 0.02, 0.02] as [number, number, number],
};
const SETS = [
  { from: 106, to: 109, dir: 'calibration', date: '2026-12-30' },
  {
    from: 110,
    to: 114,
    dir: 'arrived-black-backing',
    date: '2026-12-31',
    back: true,
  },
  {
    from: 121,
    to: 125,
    dir: 'calibration-set2-0121-0125',
    date: 'received 2027-01-01',
  },
];
const round = (v: readonly number[]) => v.map((x) => Number(x.toFixed(5)));

it.skipIf(!PHOTOS)('the development readings go into the ledger', () => {
  installMemStorage();
  setActiveFilamentSet(set3a());
  const text = readFileSync(
    '../project/test-prints/s3a/plan_calibration.json',
    'utf8',
  );
  const plan = rebuildCardPlan(text);
  const labels = (
    JSON.parse(text) as { rows: { label: string }[][] }
  ).rows.flatMap((r) => r.map((c) => c.label));

  const rows: unknown[] = [];
  for (const set of SETS)
    for (let n = set.from; n <= set.to; n++) {
      const name = `APC_0${n}.dng`;
      const bytes = new Uint8Array(
        readFileSync(`${PHOTOS}/${set.dir}/${name}`),
      );
      const decode = set.back ? mirrorBack(decodeDngPhoto) : decodeDngPhoto;
      const { image } = decode(bytes);
      const live = LIVE_FINDER.detect(image, plan);
      const hand = `${OUTLINES}/r${n}.json`;
      if (!live.corners && !existsSync(hand))
        throw new Error(`${name}: no card`);
      const corners =
        live.corners ??
        (
          JSON.parse(readFileSync(hand, 'utf8')) as {
            proto: { corners: NonNullable<typeof live.corners> };
          }
        ).proto.corners;
      const m = job1Measure(measureCard)(
        { image, corners, cornerCov: live.corners ? live.cov : undefined },
        plan,
        bases,
        {},
      );
      const read = cardReadings(m, plan).filter((x) => x.index < plan.cells);
      console.log(name, live.corners ? 'finder' : 'hand outline', read.length);
      for (const x of read)
        rows.push({
          print: 'P3C 3A calibration card',
          date: set.date,
          photo: name,
          photoSha256: createHash('sha256').update(bytes).digest('hex'),
          role: 'development, DNG',
          swatch: `cell${x.index + 1}`,
          recipe: labels[x.index],
          normalisation: `app card reader (3A.3 second attempt: local white, all black strips in the error); rel: 0 = black strips, 1 = white strips; card found by ${live.corners ? 'the app finder' : 'a hand outline'}${set.back ? '; back face, image mirrored' : ''}`,
          measured: {
            rel: x.rel && round(x.rel),
            relSe: x.relSe && round(x.relSe),
            outline: corners.map((p) => [
              Number(p.x.toFixed(1)),
              Number(p.y.toFixed(1)),
            ]),
          },
          predicted: null,
          dE: null,
          source: SOURCE,
        });
    }

  const old = readFileSync(LEDGER, 'utf8').trimEnd();
  if (old.includes(SOURCE[0]))
    throw new Error('rows of this script are already in the ledger');
  writeFileSync(
    LEDGER,
    `${old.slice(0, -1).trimEnd()},\n${JSON.stringify(rows, null, 2).slice(2)}\n`,
  );
  console.log(rows.length, 'rows added');
});
