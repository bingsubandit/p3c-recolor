// The other colour-mixing formulas in an evaluation of any filament set (plan step 3A.3): the arms registered in
// project/research/fair-comparison-prereg-2026-12-28.md, without calibration and with the same calibration card. The
// formulas, fits, statistics and paired intervals are those of tools/bench/fair_comparison.py (a child process);
// nothing is reimplemented here. Node only.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { RGB } from '../color';
import type { FilamentSet } from '../filaments';

const REPO = resolve(__dirname, '../../../..');

/** The arms without calibration. */
export const RIVALS_BLIND = [
  'bambu',
  'prusa',
  'pp_yn2',
  'imagemap',
  'prusa-refit',
] as const;
/** The arms with the calibration card, one prediction file per capture set each. */
export const RIVALS_CALIBRATED: readonly string[] = [
  ...RIVALS_BLIND.flatMap((f) => ['a', 'c', 'c-mixes'].map((v) => `${f}:${v}`)),
  'prusa:b-from-published',
  'prusa:b-from-fitting-set',
  'prusa:b',
];

export interface RivalPrediction {
  lin: RGB[];
  refK: RGB;
  refW: RGB;
}
export interface CardCell {
  c: number[];
  r: number[];
  rel: RGB;
}
/** The JOB of `fair_comparison.py set`. */
export interface RivalJob {
  hex: Record<number, string>;
  td: Record<number, number>;
  black: number;
  white: number;
  captureSets: Record<string, CardCell[]>;
  recipes: { c: number[]; r: number[] }[];
}
export interface RivalPredictions {
  withoutCalibration: Record<string, RivalPrediction>;
  /** capture set -> arm */
  withCalibration: Record<string, Record<string, RivalPrediction>>;
}

function python<T>(command: 'set' | 'summary', input: unknown): T {
  const dir = mkdtempSync(join(tmpdir(), 'rivals-'));
  try {
    const job = join(dir, 'in.json');
    const out = join(dir, 'out.json');
    writeFileSync(job, JSON.stringify(input));
    execFileSync(
      'python3',
      [join(REPO, 'tools/bench/fair_comparison.py'), command, job, out],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
    return JSON.parse(readFileSync(out, 'utf8')) as T;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The published hexes and TDs of the set, by slot. */
export function rivalFilaments(set: FilamentSet) {
  const slot = set.filaments.map((f, i) => f.slot ?? i + 1);
  return {
    hex: Object.fromEntries(set.filaments.map((f, i) => [slot[i], f.hex])),
    td: Object.fromEntries(
      set.filaments.flatMap((f, i) => (f.td ? [[slot[i], f.td]] : [])),
    ),
  };
}

const sameKeys = (a: object, b: readonly string[]) =>
  JSON.stringify(Object.keys(a).sort()) === JSON.stringify([...b].sort());

/** Every registered arm for every capture set, or it throws: none can be left out of a freeze. */
export function predictRivals(job: RivalJob): RivalPredictions {
  const out = python<RivalPredictions>('set', job);
  const ids = Object.keys(job.captureSets);
  if (
    !sameKeys(out.withoutCalibration, RIVALS_BLIND) ||
    !sameKeys(out.withCalibration, ids) ||
    !ids.every((s) => sameKeys(out.withCalibration[s], RIVALS_CALIBRATED))
  )
    throw new Error('fair_comparison.py did not give the registered arms');
  return out;
}

export interface RivalEntry {
  arm: string;
  /** the capture set; null: no calibration */
  set: string | null;
}

export const rivalEntries = (captureSets: readonly string[]): RivalEntry[] => [
  ...RIVALS_BLIND.map((arm) => ({ arm, set: null })),
  ...RIVALS_CALIBRATED.flatMap((arm) =>
    captureSets.map((set) => ({ arm, set })),
  ),
];

export const rivalFile = ({ arm, set }: RivalEntry) =>
  `freeze-other-${arm.replace(':', '.')}${set === null ? '' : `-${set}`}.json`;

export interface Statistics {
  n: number;
  mean: number;
  median: number;
  p90: number;
  worst: number;
  under5: number;
}
export interface Paired {
  /** mean over recipes of ours minus theirs, with its percentile bootstrap 95 % interval */
  diff: number;
  lo: number;
  hi: number;
  /** recipes where ours is nearer */
  wins: number;
  n: number;
}
export type Verdict = 'ahead' | 'behind' | 'tie';

/** Ahead: the whole interval is below 0. Behind: the whole interval is above 0. Otherwise a tie. */
export const verdictOf = (p: Pick<Paired, 'lo' | 'hi'>): Verdict =>
  p.hi < 0 ? 'ahead' : p.lo > 0 ? 'behind' : 'tie';

/** Over the variants of one formula: ahead only of every one; behind if behind any one; otherwise a tie. */
export const formulaVerdict = (v: readonly Verdict[]): Verdict =>
  v.includes('behind')
    ? 'behind'
    : v.every((x) => x === 'ahead')
      ? 'ahead'
      : 'tie';

export interface Comparison {
  ours: Statistics;
  arms: Record<
    string,
    Statistics & { oursMinusTheirs: Paired; verdict: Verdict }
  >;
  formulas: Record<string, Verdict>;
}

/**
 * Per recipe errors in, the three declared comparisons out: the estimate against the uncalibrated formulas, the
 * calibrated method against the calibrated formulas, and the calibrated method against the uncalibrated ones.
 */
export function compareRivals(e: {
  estimate: number[];
  calibrated: number[];
  blind: Record<string, number[]>;
  withCard: Record<string, number[]>;
}) {
  type Raw = Record<
    string,
    {
      ours: Statistics;
      theirs: Record<string, Statistics & { oursMinusTheirs: Paired }>;
    }
  >;
  const raw = python<Raw>('summary', {
    groups: {
      withoutCalibration: { ours: e.estimate, theirs: e.blind },
      withCalibration: { ours: e.calibrated, theirs: e.withCard },
      calibratedAgainstUncalibrated: { ours: e.calibrated, theirs: e.blind },
    },
  });
  const comparison = (name: string): Comparison => {
    const arms = Object.fromEntries(
      Object.entries(raw[name].theirs).map(([k, x]) => [
        k,
        { ...x, verdict: verdictOf(x.oursMinusTheirs) },
      ]),
    );
    const formulas = [
      ...new Set(Object.keys(arms).map((k) => k.split(':')[0])),
    ];
    return {
      ours: raw[name].ours,
      arms,
      formulas: Object.fromEntries(
        formulas.map((f) => [
          f,
          formulaVerdict(
            Object.entries(arms)
              .filter(([k]) => k.split(':')[0] === f)
              .map(([, x]) => x.verdict),
          ),
        ]),
      ),
    };
  };
  return {
    withoutCalibration: comparison('withoutCalibration'),
    withCalibration: comparison('withCalibration'),
    calibratedAgainstUncalibrated: comparison('calibratedAgainstUncalibrated'),
  };
}
