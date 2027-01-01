// The files that turn a job-1 photo into a reading, pinned by sha256 (Amendment 5): the scorer refuses to score when
// one differs, so a later app change cannot silently change the registered reading. To fix the app's reader later:
// first copy the pinned files as they are into lib/benchmark (as cardMeasureV1.ts was), point intake.ts's job-1 route
// at the copies and pin those, in a dated line of the registration, before the job-1 photos are scored.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sha256Hex } from './registrationCache';

// Job 1 was scored once, on Dec 27 2026: that score is reproduced with the files of commit e39eb840. The pins of
// intake.ts, cardMeasure.ts and measure.ts follow the app's reader since 3A.3's second attempt (Jan 1 2027).
const LIB = 'app/src/lib';
export const READER_PINS: Readonly<Record<string, string>> = {
  [`${LIB}/benchmark/intake.ts`]:
    'd52251f4008a6a47881a4ae0b44d7f807a008666a7802357319f672b98d09a70',
  [`${LIB}/benchmark/cardMeasureV1.ts`]:
    '6af58722c8e36a50a41386d49458350ec251deb1ddff41885cb82f4f40ca5047',
  [`${LIB}/benchmark/cardMeasureV2.ts`]:
    'a0307b9f0c719fa292cdcfe620122eecb224fcaa64977b3cb56290af0bc8d8e5',
  [`${LIB}/benchmark/job1Reader.ts`]:
    'c1e9d19dfe5657a3ca422fee9812ac186d5dd5696dbfa423ce8633d7bf011749',
  [`${LIB}/calibration/ownBlack.ts`]:
    '5c9a212340a27b84aba5065543fcb91dd173b47a6269c282365210f45edee462',
  [`${LIB}/calibration/cardMeasure.ts`]:
    '448ed552bac0157491ed35803b785a5d9613fcfde4a7fa406022216cea941346',
  [`${LIB}/calibration/guards.ts`]:
    '8156fa2291ae29daaa299aa6b0c310b463881c03a2baa28b9ba8cce863f536e7',
  [`${LIB}/calibration/cardDetect.ts`]:
    'c214eca995936769126cec2d7c6fa4dbce4c4b09632ea6c55ea69faa1425af94',
  [`${LIB}/calibration/cardDetectJob.ts`]:
    '29eeca589f68a10bcde9ab019c922b1ce140658bfeef256d912c67e974782ac0',
  [`${LIB}/calibration/measure.ts`]:
    '77a6ab01f4a8617b6f0a307bdff7d7c4d0d01b66bf376af3926ab1676352e937',
  [`${LIB}/calibration/stats.ts`]:
    '174ada22bf6950d8c29b59825b85903b0d521f9f19c177da23a1773eb4f14610',
  [`${LIB}/calibration/photoDecode.ts`]:
    '0409d451d707506103f0f25e7ed9cf7c12bde15f51cf9ecd62e1c2e0eca70b2e',
  [`${LIB}/calibration/cardGeometry.ts`]:
    '141bfb7ac4da68930eef76a7cc3b7e314e54397cdb5d5bd60c6548248bd79ac6',
  [`${LIB}/calibration/referenceContrastCore.ts`]:
    'a061a9d082654cf8e75c53a631c9a30ef2e47dc6b69e7029862a7cfbcbf720c7',
  [`${LIB}/stripGeometry.ts`]:
    'ca2e7b1a8a453095579e0a083ca94690386719a6d104b0dd6e3f7a4a40768940',
  [`${LIB}/calibration/raw/dng.ts`]:
    '8c3df8ba348a71a0513dbeb059513e93d487fd139a50e846e1fd7ce2cfb2e549',
  [`${LIB}/calibration/raw/losslessJpeg.ts`]:
    'efd4bebe55968cbac14ddf240b9ca053b5ca59172cbbf00c74b6b8d07ef6ae68',
  [`${LIB}/calibration/raw/lens.ts`]:
    '73958ccc80a5b83acf61367138a4f56a883612144314f39ae06ccdee94824303',
  [`${LIB}/calibration/raw/tiff.ts`]:
    '8a2dda47dd08fcc7c58f529bf40736e3d43e5e3fd2d1bab2b3290d55a409184f',
  [`${LIB}/calibration/raw/orient.ts`]:
    '89c0ba1de8e25e360c871efa63242d9ae67e6869ee91525c8247ab7347ddad90',
};

/** Throws, naming every file that differs from its pin. */
export function verifyReaderPins(
  root: string,
  pins: Readonly<Record<string, string>> = READER_PINS,
  read: (file: string) => string = (f) =>
    readFileSync(resolve(root, f), 'utf8'),
): void {
  const bad = Object.entries(pins)
    .filter(([f, sha]) => sha256Hex(read(f)) !== sha)
    .map(([f]) => f);
  if (bad.length)
    throw new Error(
      `the registered job-1 reader changed (Amendment 5): ${bad.join(', ')}. Score with the pinned files (git), see job1ReaderPins.ts.`,
    );
}
