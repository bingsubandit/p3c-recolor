// The files that turn an evaluation photo into a score (plan step 3A.3), hashed into the freeze so that a later app
// change cannot silently change the registered reading. Node only.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { READER_PINS } from './job1ReaderPins';
import { sha256Hex } from './registrationCache';

const REPO = resolve(__dirname, '../../../..');
const LIB = 'app/src/lib';
const FILES = [
  ...Object.keys(READER_PINS),
  `${LIB}/calibration/cardSide.ts`,
  `${LIB}/benchmark/evalFinder.ts`,
  `${LIB}/calibration/cardFinder.ts`,
  `${LIB}/calibration/cardDetectV2.ts`,
  `${LIB}/benchmark/job1Side.ts`,
  `${LIB}/benchmark/targetsV2.ts`,
  `${LIB}/benchmark/score.ts`,
  `${LIB}/benchmark/evalScore.ts`,
  `${LIB}/benchmark/evalRivals.ts`,
  `${LIB}/benchmark/job1Analysis.ts`,
  `${LIB}/color.ts`,
  'tools/bench/fair_comparison.py',
  'tools/bench/colorlib.py',
];

export const evalReaderPins = (root = REPO): Record<string, string> =>
  Object.fromEntries(
    FILES.map((f) => [f, sha256Hex(readFileSync(resolve(root, f), 'utf8'))]),
  );

/** Throws, naming every pinned file that differs. */
export function verifyEvalPins(
  pins: Readonly<Record<string, string>>,
  root = REPO,
): void {
  const now = evalReaderPins(root);
  const bad = [...new Set([...Object.keys(pins), ...Object.keys(now)])].filter(
    (f) => pins[f] !== now[f],
  );
  if (bad.length)
    throw new Error(
      `the registered reader or scorer changed since the freeze: ${bad.join(', ')}. Score with the files of the freeze commit.`,
    );
}
