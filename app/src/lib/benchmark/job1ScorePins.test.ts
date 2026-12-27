// The pins of the job-1 score (Amendment 6): the list is complete against the derived import graph, and a changed file is
// refused by name. WRITE_JOB1_PINS=missing adds the files that are not listed (their hashes change nothing on main that
// is not already changed); WRITE_JOB1_PINS=all re-pins, which is a registration step (a dated line there).
import { expect, it } from 'vitest';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importGraph } from '../../../tests/helpers/importGraph';
import {
  readScorePins,
  SCORE_DATA,
  SCORE_PINS_FILE,
  SCORE_ROOTS,
  verifyScorePins,
} from './job1ScorePins';
import { sha256Hex } from './registrationCache';

const ROOT = resolve(__dirname, '../../../..');
const text = (f: string) => readFileSync(resolve(ROOT, f), 'utf8');
const needed = () =>
  [
    ...importGraph(resolve(ROOT, 'app'), SCORE_ROOTS).map((f) => `app/${f}`),
    ...SCORE_DATA,
  ].sort();

it('lists every file the score depends on', () => {
  const mode = process.env.WRITE_JOB1_PINS;
  if (mode) {
    const old = mode === 'all' ? {} : readScorePins(ROOT);
    const pins = Object.fromEntries(
      needed().map((f) => [
        f,
        (old as Record<string, string>)[f] ?? sha256Hex(text(f)),
      ]),
    );
    writeFileSync(
      resolve(ROOT, SCORE_PINS_FILE),
      `${JSON.stringify(pins, null, 2)}\n`,
    );
  }
  const pins = readScorePins(ROOT);
  expect(
    needed().filter((f) => !pins[f]),
    'add them with WRITE_JOB1_PINS=missing npx vitest run src/lib/benchmark/job1ScorePins.test.ts',
  ).toEqual([]);
});

it('reaches the scoring files, through the graph and not by hand', () => {
  const files = needed();
  for (const f of [
    'benchmark/targetsV2.ts',
    'benchmark/targets.ts',
    'benchmark/score.ts',
    'benchmark/job1Analysis.ts',
    'benchmark/job1Score.ts',
    'color.ts',
    'calibration/cardCoverage.ts',
  ])
    expect(files).toContain(`app/src/lib/${f}`);
});

it('refuses a changed file, by name', () => {
  const file = 'app/src/lib/benchmark/targetsV2.ts';
  const pins = { [file]: sha256Hex(text(file)) };
  expect(() => verifyScorePins(ROOT, pins)).not.toThrow();
  expect(() => verifyScorePins(ROOT, pins, (f) => `${text(f)} `)).toThrow(
    /targetsV2\.ts/,
  );
});
