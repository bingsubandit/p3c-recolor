// Every file the job-1 score depends on, pinned by sha256 (Amendment 6): the scorer refuses to score when one differs,
// so a later change to the app cannot silently change a registered number. The list is the import graph of the scorer
// and of the analysis script, the dependency lock and the frozen plate and freeze manifests; job1ScorePins.test.ts
// derives the graph and fails when a file of it is missing. After such a change on main, score from a checkout of the
// commit the registration names. (Manifests pin their own files; the photo reader is also in job1ReaderPins.ts.)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sha256Hex } from './registrationCache';

export const SCORE_PINS_FILE = 'app/src/lib/benchmark/job1ScorePins.json';

/** What the graph is walked from (relative to app/): the two sims, their vitest config and setup, the analysis. */
export const SCORE_ROOTS = [
  'sims/job1_score.sim.ts',
  'sims/job1_check.sim.ts',
  'sims/vitest.sims.config.ts',
  'tests/helpers/oldTable.ts',
  'scripts/job1_analysis.ts',
];

/** Files the score depends on that no import reaches (relative to the repository). */
export const SCORE_DATA = [
  'app/package-lock.json',
  'project/test-prints/eval-2b-job1/final/plate.json',
  'project/test-prints/eval-2b-job1/final/plan_A.json',
  'project/test-prints/eval-2b-job1/final/plan_B.json',
  'data/benchmark/production/eval-2b/freeze-3/manifest.json',
  'data/benchmark/production/eval-2b/freeze-2/manifest.json',
  'data/benchmark/production/eval-2b/freeze/manifest.json',
];

export const readScorePins = (root: string): Record<string, string> =>
  JSON.parse(readFileSync(resolve(root, SCORE_PINS_FILE), 'utf8'));

/** Throws, naming every file that differs from its pin. */
export function verifyScorePins(
  root: string,
  pins: Readonly<Record<string, string>> = readScorePins(root),
  read: (file: string) => string = (f) =>
    readFileSync(resolve(root, f), 'utf8'),
): void {
  const bad = Object.entries(pins)
    .filter(([f, sha]) => sha256Hex(read(f)) !== sha)
    .map(([f]) => f);
  if (bad.length)
    throw new Error(
      `files the job-1 score depends on changed since they were pinned (Amendment 6): ${bad.join(', ')}. Score from a checkout of the commit named there.`,
    );
}
