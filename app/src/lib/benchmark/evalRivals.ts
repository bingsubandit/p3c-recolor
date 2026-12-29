// The other colour-mixing formulas in an evaluation of any filament set (plan step 3A.3): the arms registered in
// project/research/fair-comparison-prereg-2026-12-28.md, without calibration and with the same calibration card. The
// formulas, statistics and paired intervals are those of tools/bench/fair_comparison.py (a child process);
// nothing is reimplemented here. Node only.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { RGB } from '../color';
import type { FilamentSet } from '../filaments';

const REPO = resolve(__dirname, '../../../..');

/**
 * The formulas, each as shipped with a colour typed in: the published hex (no calibration) and the measured colour of
 * the pure filament from the card (`:a`). Owner decision, Dec 28 (after job 1 was scored, before any 3A.3 or sealed-set
 * photo): no fitted variants, because entering a filament's colour is how those tools are used.
 */
export const RIVALS_BLIND = [
  'bambu',
  'prusa',
  'pp_yn2',
  'imagemap',
  'prusa-refit',
] as const;
/** The arms with the calibration card, one prediction file per capture set each. */
export const RIVALS_CALIBRATED: readonly string[] = RIVALS_BLIND.map(
  (f) => `${f}:a`,
);

/** The formulas that carry words: each as its maker ships it. */
export const VERDICT_FORMULAS = [
  'bambu',
  'prusa',
  'pp_yn2',
  'imagemap',
] as const;
/** Why an arm is reported without a word. */
export const NOT_AS_SHIPPED = 'not as shipped';
export const STAND_IN = 'no published colour; stand-in';
/** A published hex and where it was read; `standIn`: nobody publishes one and `hex` stands in for it. */
export interface PublishedHex {
  hex: string;
  source: string;
  standIn: boolean;
}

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

/**
 * What a user of the other methods types in, by slot: `published` replaces the set's own colours (which may be
 * stand-ins) and then has to name every slot. TDs are the set's.
 */
export function rivalFilaments(
  set: FilamentSet,
  published?: Record<number, PublishedHex>,
) {
  const slot = set.filaments.map((f, i) => f.slot ?? i + 1);
  const hexOf = (s: number, own: string) => {
    if (!published) return own;
    if (!published[s]?.source)
      throw new Error(`no published hex with its source for slot ${s}`);
    return published[s].hex;
  };
  return {
    hex: Object.fromEntries(
      set.filaments.map((f, i) => [slot[i], hexOf(slot[i], f.hex)]),
    ),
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

/** Over the two arms of one formula: ahead only of every one; behind if behind any one; otherwise a tie. */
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
    Statistics & {
      oursMinusTheirs: Paired;
      /** absent exactly when `mark` says why */
      verdict?: Verdict;
      mark?: string;
    }
  >;
}

/**
 * Per recipe errors in; out: the estimate against the published hex, the calibrated method against the measured colour
 * and against the published hex, and per formula a word over both of its arms (ahead only of both, never the better one
 * picked). Arms of Prusa with refitted constants carry no word; where a filament's published colour is a stand-in
 * (`standIn`) the published-hex arms carry none either and the measured colour alone decides.
 */
export function compareRivals(e: {
  estimate: number[];
  calibrated: number[];
  blind: Record<string, number[]>;
  withCard: Record<string, number[]>;
  standIn: boolean;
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
  const shipped = VERDICT_FORMULAS as readonly string[];
  const comparison = (name: string, standIn: boolean): Comparison => ({
    ours: raw[name].ours,
    arms: Object.fromEntries(
      Object.entries(raw[name].theirs).map(([k, x]) => {
        const mark = !shipped.includes(k.split(':')[0])
          ? NOT_AS_SHIPPED
          : standIn
            ? STAND_IN
            : null;
        return [
          k,
          mark
            ? { ...x, mark }
            : { ...x, verdict: verdictOf(x.oursMinusTheirs) },
        ];
      }),
    ),
  });
  const withCalibration = comparison('withCalibration', false);
  const againstPublished = comparison(
    'calibratedAgainstUncalibrated',
    e.standIn,
  );
  return {
    withoutCalibration: comparison('withoutCalibration', e.standIn),
    withCalibration,
    calibratedAgainstUncalibrated: againstPublished,
    formulas: Object.fromEntries(
      VERDICT_FORMULAS.map((f) => [
        f,
        formulaVerdict(
          [againstPublished.arms[f], withCalibration.arms[`${f}:a`]].flatMap(
            (x) => (x.verdict ? [x.verdict] : []),
          ),
        ),
      ]),
    ),
  };
}
