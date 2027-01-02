// Every statistic, bound and verdict of the repaired card fit's check
// (project/research/detfit2-registration-2027-01.md), from the job records alone. A gate whose records are missing,
// incomplete, duplicated or not of one run gives "no verdict", never "pass". A bad fit or cell fails its gate whatever
// else is missing, and any failed gate fails the check.
import { deltaE00, type Lab } from '../../src/lib/color';
import { DET_FINE } from '../../src/lib/lightmodel/detfit/detFit';
import {
  DEV_REFERENCE_SECONDS,
  drawsText,
  EVAL_MIXES,
  FOLDS,
  GATE0_DRAWS,
  gate0Sigmas,
  LOFO_PARTS,
  lofoFilaments,
  lofoTest,
  meshName,
  prusaFolds,
  READINGS,
  SET_NAMES,
  uniforms,
  type Arm,
  type CardJob,
  type PrusaJob,
  type PrusaSet,
  type Spec,
  type SynthFit,
  type SynthJob,
} from './fitdet';

export type Verdict = 'pass' | 'fail' | 'no verdict';

export interface Gate {
  name: string;
  verdict: Verdict;
  detail: string;
}

export interface Gate0Record {
  set: string;
  mesh: string;
  photons: number;
  failed: number;
  compared: number;
  /** standard errors allowed */
  sigmas: number;
  /** the parameter draws (`drawsText`) */
  draws: string;
  commit: string;
}

/** What a gate-0 table holds, finished or not. */
export interface Gate0Table {
  set: string;
  mesh: string;
  commit: string;
  /** rows of cells that failed */
  failedCells: number;
  /** it has its last line */
  complete: boolean;
  failure?: string;
}

export interface Inputs {
  spec: Spec;
  gate0: Gate0Record[];
  /** every gate-0 table of this run, for the rows of unfinished ones */
  gate0Tables: Gate0Table[];
  /** mixed card cells of each set */
  gate0Cells: Record<string, number>;
  synthetic: SynthJob[];
  prusa: PrusaJob[];
  lofo: PrusaJob[];
  /** the records of the first check's part P: its T fits are what D is compared with */
  storedPrusa: PrusaJob[];
  storedLofo: PrusaJob[];
  prusaSet: PrusaSet;
  /** partial records of jobs lost to the runner, whose rerun replaced them: still read for bad fits and cells */
  replaced: {
    gate0: Gate0Table[];
    synthetic: SynthJob[];
    prusa: PrusaJob[];
    lofo: PrusaJob[];
  };
  /** jobs that ended in any other way without their result: each is a failure */
  failedJobs: string[];
}

export interface Analysis {
  gates: Gate[];
  overall: Verdict;
  /** reported, no verdict */
  reported: string[];
}

/** D's fine mesh */
export const MESH = meshName(DET_FINE);
/** S2: release gate of R */
const RELEASE_DE00 = 1.5;
/** S3: a third of the photo noise, as registered */
const NUMERICAL_DE00 = 0.43;
/** E3: dev-box seconds of the median fit, and of any fit (twice the median's limit: an assumption, not a study) */
const TIME_LIMIT_S = 90;
const SINGLE_LIMIT_S = 180;
/** P1, P2: accepted inflation from numerical noise (photonBudget.ts, sqrt(1 + 1/9) - 1) */
const MARGIN = 0.054;
const BOOTSTRAP = 10_000;
const BOOTSTRAP_SEED = 2027010101;
/** rounding of binary fractions at an "at most" limit */
const ROUNDING = 1e-9;
/** one-sided 95 % Student t quantiles, by degrees of freedom from 1 */
const T95 = [
  6.313752, 2.919986, 2.353363, 2.131847, 2.015048, 1.94318, 1.894579, 1.859548,
  1.833113, 1.812461, 1.795885, 1.782288, 1.770933, 1.76131, 1.75305, 1.745884,
  1.739607, 1.734064, 1.729133,
];

const atMost = (v: number, limit: number) => v <= limit + ROUNDING;
const verdictOf = (pass: boolean): Verdict => (pass ? 'pass' : 'fail');

/** The pass rules, each on its statistic. */
export const passes = {
  s1: (upper: number) => upper < 0,
  /** `upper` against T with different seeds; `sameUpper` and `sameT` against T with the same seed */
  s2: (upper: number, sameUpper: number, sameT: number, dMedian: number) =>
    upper < 0 &&
    atMost(sameUpper, MARGIN * sameT) &&
    atMost(dMedian, RELEASE_DE00),
  s3: (worst: number) => atMost(worst, NUMERICAL_DE00),
  e3: (medians: number[], slowest: number) =>
    medians.every((m) => atMost(m, TIME_LIMIT_S)) &&
    atMost(slowest, SINGLE_LIMIT_S),
  p: (upper: number, tMean: number) => atMost(upper, MARGIN * tMean),
};

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
export function median(v: number[]): number {
  const s = [...v].sort((a, b) => a - b);
  return (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2;
}
const percentile = (v: number[], q: number) =>
  [...v].sort((a, b) => a - b)[Math.max(0, Math.ceil(q * v.length) - 1)];

/** Median dE00 of two predictions of the same mixes. */
const distance = (a: Lab[], b: Lab[]) =>
  median(a.map((lab, i) => deltaE00(lab, b[i])));

/** Upper end of the one-sided 95 % t interval of the mean. */
export function tUpper(v: number[]): number {
  const m = mean(v);
  const sd = Math.sqrt(
    v.reduce((a, x) => a + (x - m) ** 2, 0) / (v.length - 1),
  );
  return m + (T95[v.length - 2] * sd) / Math.sqrt(v.length);
}

/**
 * 95 % one-sided upper bound of the mean of d by the bootstrap clustered by filament (Dec 16): an Exp(1) weight per
 * filament, a mix weighted by the product over its filaments.
 */
export function clusterUpper(
  d: number[],
  mixFilaments: number[][],
  nFilaments: number,
): number {
  const u = uniforms(BOOTSTRAP_SEED);
  const boot = Array.from({ length: BOOTSTRAP }, () => {
    const w = Array.from({ length: nFilaments }, () => -Math.log(1 - u()));
    let sw = 0;
    let sd = 0;
    mixFilaments.forEach((fs, i) => {
      const wi = [...new Set(fs)].reduce((p, f) => p * w[f], 1);
      sw += wi;
      sd += wi * d[i];
    });
    return sd / sw;
  });
  return percentile(boot, 0.95);
}

/** The GATE0 line of a gate-0 job's table. */
export function parseGate0(text: string): Gate0Record | undefined {
  const m =
    /^GATE0 (\S+) mesh (\S+) photons (\d+) sigmas ([\d.]+) draws (\S+) commit (\S+): (PASS|FAIL) \((\d+) of (\d+) cells failed\)$/m.exec(
      text,
    );
  if (!m) return undefined;
  const failed = Number(m[8]);
  if ((m[7] === 'PASS') !== (failed === 0)) return undefined;
  return {
    set: m[1],
    mesh: m[2],
    photons: Number(m[3]),
    sigmas: Number(m[4]),
    draws: m[5],
    commit: m[6],
    failed,
    compared: Number(m[9]),
  };
}

export function parseGate0Table(text: string): Gate0Table {
  const run = /^GATE0-RUN (\S+) mesh (\S+) commit (\S+)$/m.exec(text);
  return {
    set: run?.[1] ?? '',
    mesh: run?.[2] ?? '',
    commit: run?.[3] ?? '',
    failedCells: text.match(/^\|.*\| NO \|/gm)?.length ?? 0,
    complete: parseGate0(text) !== undefined,
    failure: /^GATE0-FAILURE (.*)$/m.exec(text)?.[1],
  };
}

/** E0: all five sets on D's fine mesh at one commit. A failing cell fails it, whatever else is missing. */
function gate0(inputs: Inputs): Gate & { commit?: string } {
  const name = 'E0';
  const commits = [...new Set(inputs.gate0.map((g) => g.commit))];
  const commit = commits.length === 1 ? commits[0] : undefined;
  const sigmas = gate0Sigmas(
    SET_NAMES.reduce((n, set) => n + inputs.gate0Cells[set], 0),
  );
  const registered = (g: Gate0Record) =>
    g.mesh === MESH &&
    g.photons === inputs.spec.gate0Photons &&
    g.draws === drawsText(inputs.spec.gate0Draws) &&
    g.compared === GATE0_DRAWS * inputs.gate0Cells[g.set] &&
    g.sigmas.toFixed(4) === sigmas.toFixed(4);
  const failed = inputs.gate0.filter((g) => registered(g) && g.failed > 0);
  // rows count too: of a table that never got its last line, or of one a rerun replaced
  const rows = [...inputs.gate0Tables, ...inputs.replaced.gate0].filter(
    (t) => t.mesh === MESH && t.failedCells > 0,
  );
  if (failed.length || rows.length)
    return {
      name,
      verdict: 'fail',
      detail: `cells fail on ${MESH}: ${[...new Set([...failed, ...rows].map((g) => g.set))].join(', ')}`,
      commit,
    };
  const missing = SET_NAMES.filter((set) => {
    const found = inputs.gate0.filter((g) => g.set === set);
    return found.length !== 1 || !registered(found[0]);
  });
  const stray = inputs.gate0.filter((g) => !SET_NAMES.includes(g.set));
  if (missing.length || stray.length || commits.length > 1)
    return {
      name,
      verdict: 'no verdict',
      detail: `missing, doubled or of other settings: ${[...missing, ...stray.map((g) => g.set)].join(', ')}${commits.length > 1 ? '; records of several commits' : ''}`,
      commit,
    };
  return { name, verdict: 'pass', detail: `mesh ${MESH}`, commit };
}

// ---- completeness

const finite = (v: number) => Number.isFinite(v);
const finiteLab = (v: Lab[] | undefined) =>
  v?.length === EVAL_MIXES && v.every((lab) => lab.every(finite));

/** Whether `fits` holds exactly these arms and seeds, once each. */
function exactly(
  fits: { arm: Arm; seed?: number }[],
  want: { arm: Arm; seed?: number }[],
): boolean {
  const key = (f: { arm: Arm; seed?: number }) => `${f.arm}:${f.seed ?? ''}`;
  const have = fits.map(key).sort();
  return (
    have.length === want.length &&
    want
      .map(key)
      .sort()
      .every((k, i) => k === have[i])
  );
}

const armsOf = (seeds: number[], others: Arm[]) => [
  ...seeds.map((seed) => ({ arm: 'T' as Arm, seed })),
  ...others.map((arm) => ({ arm })),
];

/** The truth numbers of a set over all jobs, and those that get every arm. */
const truthsOf = (spec: Spec, set: string) =>
  Object.values(spec.cardJobs)
    .filter((j) => j.set === set)
    .flatMap((j) => j.truths)
    .sort((a, b) => a - b);

const isAccuracyCard = (spec: Spec, set: string, truth: number) =>
  truthsOf(spec, set).slice(0, spec.accuracyCards).includes(truth);

function syntheticProblem(
  inputs: Inputs,
  name: string,
  { set, truths }: CardJob,
): string | undefined {
  const { spec } = inputs;
  const jobs = inputs.synthetic.filter((j) => j.name === name);
  if (jobs.length !== 1) return `${name}: ${jobs.length} records`;
  const [job] = jobs;
  if (
    !job.complete ||
    job.set !== set ||
    job.truthPhotons !== spec.truthPhotons ||
    job.predictPhotons !== spec.predictPhotons ||
    !(job.referenceSeconds > 0)
  )
    return `${name}: incomplete or other settings`;
  let count = 0;
  for (const truth of truths) {
    if (!finiteLab(job.truthLab[truth])) return `${name}: truth ${truth}`;
    const want = isAccuracyCard(spec, set, truth)
      ? armsOf(spec.syntheticSeeds, ['D', 'Dfine', 'Dtruth'])
      : armsOf([], ['D']);
    for (const reading of READINGS) {
      const fits = job.fits.filter(
        (f) => f.truth === truth && f.reading === reading,
      );
      count += fits.length;
      if (
        !exactly(fits, want) ||
        !fits.every(
          (f) =>
            finiteLab(f.lab) &&
            finite(f.seconds) &&
            (f.arm !== 'D' || finite(f.held ?? NaN)),
        )
      )
        return `${name}: fits of truth ${truth} reading ${reading}`;
    }
  }
  if (count !== job.fits.length) return `${name}: unexpected fits`;
  return undefined;
}

/** The test mixes and arms every split of job `j` must hold. */
function expectedSplits(inputs: Inputs, kind: 'prusa' | 'lofo', j: number) {
  const { prusaSet, spec } = inputs;
  if (kind === 'prusa')
    return [
      {
        index: j,
        testIds: prusaFolds(prusaSet)[j],
        want: armsOf(spec.prusaSeeds, ['D']),
      },
    ];
  return lofoFilaments(prusaSet, j).map((f) => ({
    index: f,
    testIds: lofoTest(prusaSet, f),
    want: armsOf(spec.lofoSeeds, ['D']),
  }));
}

function prusaProblem(
  inputs: Inputs,
  kind: 'prusa' | 'lofo',
  j: number,
  stored: boolean,
): string | undefined {
  const label = `${stored ? 'stored ' : ''}${kind} job ${j}`;
  const records = stored
    ? inputs[kind === 'prusa' ? 'storedPrusa' : 'storedLofo']
    : inputs[kind];
  const jobs = records.filter((x) => x.job === j);
  if (jobs.length !== 1) return `${label}: ${jobs.length} records`;
  const [job] = jobs;
  if (!job.complete || job.predictPhotons !== inputs.spec.prusaPhotons)
    return `${label}: incomplete or other settings`;
  if (stored && !job.commit.startsWith(inputs.spec.storedCommit))
    return `${label}: of another commit`;
  const expected = expectedSplits(inputs, kind, j);
  if (job.splits.length !== expected.length) return `${label}: splits`;
  for (const e of expected) {
    const split = job.splits.find((s) => s.index === e.index);
    if (
      !split ||
      split.testIds.join() !== e.testIds.join() ||
      !exactly(split.fits, stored ? e.want : armsOf([], ['D'])) ||
      !split.fits.every(
        (f) => f.errors.length === e.testIds.length && f.errors.every(finite),
      )
    )
      return `${label}: split ${e.index}`;
  }
  return undefined;
}

/** The new records must come from E0's commit (one commit for the whole run) and use D's fine mesh. */
function runProblem(inputs: Inputs, commit: string | undefined): string[] {
  const jobs = [...inputs.synthetic, ...inputs.prusa, ...inputs.lofo];
  const out: string[] = [];
  if (new Set(jobs.map((j) => j.commit)).size > 1)
    out.push('records of several commits');
  if (commit && jobs.some((j) => j.commit !== commit))
    out.push("records of another commit than E0's");
  if (jobs.some((j) => j.mesh !== MESH))
    out.push(`a record's mesh is not ${MESH}`);
  return out;
}

// ---- the cards

interface Card {
  set: string;
  of: (arm: Arm, reading: number) => SynthFit[];
  truth: Lab[];
}

/** The cards with every arm, from their jobs. */
function cardsOf(inputs: Inputs): Card[] {
  return Object.entries(inputs.spec.cardJobs).flatMap(
    ([name, { set, truths }]) => {
      const job = inputs.synthetic.find((j) => j.name === name) as SynthJob;
      return truths
        .filter((truth) => isAccuracyCard(inputs.spec, set, truth))
        .map((truth) => ({
          set,
          truth: job.truthLab[truth],
          of: (arm: Arm, reading: number) =>
            job.fits
              .filter(
                (f) =>
                  f.truth === truth && f.reading === reading && f.arm === arm,
              )
              .sort((a, b) => (a.seed ?? 0) - (b.seed ?? 0)),
        }));
    },
  );
}

/** D minus T of the median error to the truth. */
function accuracy(card: Card): number {
  const of = (arm: Arm) =>
    mean(
      READINGS.flatMap((r) =>
        card.of(arm, r).map((f) => distance(f.lab, card.truth)),
      ),
    );
  return of('D') - of('T');
}

/** Distance between the two readings: D, and T over pairs of seeds that differ (or that are equal). */
function stability(card: Card, sameSeed: boolean) {
  const [a, b] = READINGS.map((r) => card.of('T', r));
  const t = a.flatMap((fa) =>
    b
      .filter((fb) => (fa.seed === fb.seed) === sameSeed)
      .map((fb) => distance(fa.lab, fb.lab)),
  );
  const d = distance(card.of('D', 0)[0].lab, card.of('D', 1)[0].lab);
  return { d, t: mean(t) };
}

/** Per reading: how far D is from another D fit of the same card. */
const against = (card: Card, arm: Arm) =>
  READINGS.map((r) => distance(card.of('D', r)[0].lab, card.of(arm, r)[0].lab));

const f3 = (v: number) => v.toFixed(3);

const noVerdict = (name: string, problems: string[]): Gate => ({
  name,
  verdict: 'no verdict',
  detail: problems.join('; '),
});

/** "stop: count" of the fits, for a report */
const endings = (fits: { stop?: string }[]) =>
  [...new Set(fits.map((f) => f.stop))]
    .map((stop) => `${stop} ${fits.filter((f) => f.stop === stop).length}`)
    .join(', ');

/** E4 to E6, on the cards with every arm; their jobs are sound. */
function accuracyGates(inputs: Inputs, reported: string[]): Gate[] {
  const cards = cardsOf(inputs);
  const d1 = cards.map(accuracy);
  const s2 = cards.map((c) => stability(c, false));
  const d2 = s2.map((s) => s.d - s.t);
  const same = cards.map((c) => stability(c, true));
  const d3 = same.map((s) => s.d - s.t);
  const sameT = mean(same.map((s) => s.t));
  const dMedian = median(s2.map((s) => s.d));

  // a distance to a reference that did not converge says nothing
  const fine = cards.flatMap((c) =>
    against(c, 'Dfine').map((d, r) => ({
      d,
      converged: c.of('Dfine', READINGS[r])[0].converged === true,
    })),
  );
  const worst = Math.max(0, ...fine.filter((f) => f.converged).map((f) => f.d));
  const open = fine.filter((f) => !f.converged).length;
  const moved = cards.map((c) => against(c, 'Dtruth'));
  reported.push(
    `E4 error to the truth, D minus T, by card: ${d1.map(f3).join(' ')}`,
    `E5 D between readings, median over cards ${f3(dMedian)}; T with different seeds ${f3(median(s2.map((s) => s.t)))}; T with the same seed ${f3(median(same.map((s) => s.t)))}`,
    `E6 start at the truth ends over ${NUMERICAL_DE00} away: ${moved.filter((m) => m.some((v) => v > NUMERICAL_DE00)).length} of ${cards.length} cards (${moved.flat().filter((v) => v > NUMERICAL_DE00).length} of ${moved.flat().length} fits)`,
    `E6 start-at-truth fits by ending: ${endings(cards.flatMap((c) => READINGS.flatMap((r) => c.of('Dtruth', r))))}`,
    `E6 reference fits (finer mesh, tighter stop) by ending: ${endings(cards.flatMap((c) => READINGS.flatMap((r) => c.of('Dfine', r))))}`,
  );

  const u1 = tUpper(d1);
  const u2 = tUpper(d2);
  const u3 = tUpper(d3);
  return [
    {
      name: 'E4',
      verdict: verdictOf(passes.s1(u1)),
      detail: `mean D - T ${f3(mean(d1))}, upper bound ${f3(u1)} (needs below 0)`,
    },
    {
      name: 'E5',
      verdict: verdictOf(passes.s2(u2, u3, sameT, dMedian)),
      detail: `different seeds: mean D - T ${f3(mean(d2))}, upper bound ${f3(u2)} (needs below 0); same seed: mean D - T ${f3(mean(d3))}, upper bound ${f3(u3)} (at most ${f3(MARGIN * sameT)} = ${MARGIN} of T's ${f3(sameT)}); D median ${f3(dMedian)} (at most ${RELEASE_DE00})`,
    },
    {
      name: 'E6',
      verdict: !passes.s3(worst) ? 'fail' : open ? 'no verdict' : 'pass',
      detail: `largest median distance ${f3(worst)} (at most ${NUMERICAL_DE00}); references that did not converge: ${open} of ${fine.length}`,
    },
  ];
}

/**
 * E1 to E6. E1 and E3 fail on one bad fit of any record given, complete or not; what needs every fit of a job gives no
 * verdict without it.
 */
function cardGates(
  inputs: Inputs,
  mixed: string[],
  reported: string[],
): Gate[] {
  const { spec } = inputs;
  const names = Object.keys(spec.cardJobs);
  const problems = (of: string[]) => [
    ...of
      .map((name) => syntheticProblem(inputs, name, spec.cardJobs[name]))
      .filter((p): p is string => p !== undefined),
    ...mixed,
  ];
  const strangers = inputs.synthetic
    .filter((j) => !names.includes(j.name))
    .map((j) => `${j.name}: not a job of this run`);
  const all = [...problems(names), ...strangers];
  const accurate = [
    ...problems(
      names.filter((name) => {
        const { set, truths } = spec.cardJobs[name];
        return truths.some((t) => isAccuracyCard(spec, set, t));
      }),
    ),
    ...strangers,
  ];

  const dFits = [...inputs.synthetic, ...inputs.replaced.synthetic].flatMap(
    (job) =>
      job.fits
        .filter((f) => f.arm === 'D')
        .map((f) => ({
          set: job.set,
          converged: f.converged === true,
          stop: f.stop,
          held: f.held ?? 0,
          seconds: (f.seconds * DEV_REFERENCE_SECONDS) / job.referenceSeconds,
        })),
  );
  const unconverged = dFits.filter((f) => !f.converged);
  const held = dFits.filter((f) => f.held > 0);
  const slow = dFits.filter((f) => !atMost(f.seconds, SINGLE_LIMIT_S));
  const slowest = Math.max(0, ...dFits.map((f) => f.seconds));
  reported.push(
    `E2 D fits with a parameter held on a crease, by set: ${SET_NAMES.map((set) => `${set} ${held.filter((f) => f.set === set).length}`).join(', ')}`,
  );

  const e1: Gate = unconverged.length
    ? {
        name: 'E1',
        verdict: 'fail',
        detail: `${unconverged.length} of ${dFits.length} D fits did not stop by tolerance: ${unconverged.map((f) => `${f.set} ${f.stop}`).join(', ')}`,
      }
    : all.length
      ? noVerdict('E1', all)
      : {
          name: 'E1',
          verdict: 'pass',
          detail: `${dFits.length} of ${dFits.length} D fits stop by tolerance`,
        };
  // not a pass or a fail: without a held crease the run says nothing about the repair
  const e2: Gate = all.length
    ? noVerdict('E2', all)
    : {
        name: 'E2',
        verdict: held.length ? 'pass' : 'no verdict',
        detail: `${held.length} D fits end with a parameter held on a crease (needs at least 1)`,
      };
  const e3 = (): Gate => {
    const name = 'E3';
    if (slow.length)
      return {
        name,
        verdict: 'fail',
        detail: `${slow.length} D fits over ${SINGLE_LIMIT_S} dev-box seconds, the slowest ${slowest.toFixed(1)}`,
      };
    if (all.length) return noVerdict(name, all);
    const overall = median(dFits.map((f) => f.seconds));
    const perSet = SET_NAMES.map((set) =>
      median(dFits.filter((f) => f.set === set).map((f) => f.seconds)),
    );
    return {
      name,
      verdict: verdictOf(passes.e3([overall, ...perSet], slowest)),
      detail: `dev-box seconds: median ${overall.toFixed(1)}; ${SET_NAMES.map((s, i) => `${s} ${perSet[i].toFixed(1)}`).join(', ')} (at most ${TIME_LIMIT_S}); slowest ${slowest.toFixed(1)} (at most ${SINGLE_LIMIT_S})`,
    };
  };
  return [
    e1,
    e2,
    e3(),
    ...(accurate.length
      ? ['E4', 'E5', 'E6'].map((n) => noVerdict(n, accurate))
      : accuracyGates(inputs, reported)),
  ];
}

// ---- part P

function partP(
  inputs: Inputs,
  kind: 'prusa' | 'lofo',
  name: string,
  reported: string[],
): Gate {
  // T's fits are the stored ones, D's are this run's
  const stored = inputs[kind === 'prusa' ? 'storedPrusa' : 'storedLofo'];
  const splits = inputs[kind]
    .flatMap((j) => j.splits)
    .map((split) => ({
      ...split,
      fits: [
        ...split.fits,
        ...stored
          .flatMap((j) => j.splits)
          .filter((s) => s.index === split.index)
          .flatMap((s) => s.fits.filter((f) => f.arm === 'T')),
      ],
    }));
  const { mixes, hexes } = inputs.prusaSet;
  /** a mix tested in several splits (P2: once per filament it holds) counts once, with their mean */
  const errorOf = (arm: Arm, id: number) =>
    mean(
      splits.flatMap((s) => {
        const at = s.testIds.indexOf(id);
        if (at < 0) return [];
        return [
          mean(s.fits.filter((f) => f.arm === arm).map((f) => f.errors[at])),
        ];
      }),
    );
  const ids = [...new Set(splits.flatMap((s) => s.testIds))].sort(
    (a, b) => a - b,
  );
  const eT = ids.map((id) => errorOf('T', id));
  const eD = ids.map((id) => errorOf('D', id));
  const d = eD.map((v, i) => v - eT[i]);
  const upper = clusterUpper(
    d,
    ids.map((id) => mixes[id].slots),
    hexes.length,
  );
  const tMean = mean(eT);
  const stats = (e: number[]) =>
    `mean ${f3(mean(e))} median ${f3(median(e))} p90 ${f3(percentile(e, 0.9))}`;
  const bad = splits
    .flatMap((s) => s.fits)
    .filter((f) => f.arm === 'D' && !f.converged);
  const late = bad.filter((f) => f.stop === 'deadline').length;
  reported.push(
    `${name} per-mix error over ${ids.length} mixes: T ${stats(eT)}; D ${stats(eD)}; D fits not ended by tolerance: ${bad.length} (at the time limit: ${late})`,
  );
  if (kind === 'lofo')
    for (const s of [...splits].sort((a, b) => a.index - b.index)) {
      const of = (arm: Arm) =>
        mean(s.fits.filter((f) => f.arm === arm).flatMap((f) => f.errors));
      reported.push(
        `P2 filament ${s.index} left out: ${s.testIds.length} mixes, mean error T ${f3(of('T'))}, D ${f3(of('D'))}`,
      );
    }
  return {
    name,
    verdict: verdictOf(passes.p(upper, tMean)),
    detail: `mean D - T ${f3(mean(d))}, upper bound ${f3(upper)} (at most ${f3(MARGIN * tMean)} = ${MARGIN} of T's ${f3(tMean)})`,
  };
}

/** P3: every D fit on Prusa's rows stops by tolerance; real measurements are what users have. */
function prusaEndings(inputs: Inputs, problems: string[]): Gate {
  const fits = [
    ...inputs.prusa,
    ...inputs.lofo,
    ...inputs.replaced.prusa,
    ...inputs.replaced.lofo,
  ]
    .flatMap((j) => j.splits.flatMap((s) => s.fits))
    .filter((f) => f.arm === 'D');
  const bad = fits.filter((f) => !f.converged);
  if (bad.length)
    return {
      name: 'P3',
      verdict: 'fail',
      detail: `${bad.length} of ${fits.length} D fits did not stop by tolerance: ${endings(bad)}`,
    };
  return problems.length
    ? noVerdict('P3', problems)
    : {
        name: 'P3',
        verdict: 'pass',
        detail: `${fits.length} of ${fits.length} D fits stop by tolerance`,
      };
}

/**
 * What makes the check fail on its jobs: one whose own code ended it, one that ended without its result (named by
 * hand), and a record offered as replaced that no rerun may replace. Only an unfinished record without a reason of its
 * own, of this run's commit and mesh and with a finished rerun, may be.
 */
function jobFailures(inputs: Inputs, commit: string | undefined): string[] {
  const records = [...inputs.synthetic, ...inputs.prusa, ...inputs.lofo];
  const commits = [...new Set(records.map((j) => j.commit))];
  const run = commit ?? (commits.length === 1 ? commits[0] : undefined);
  const named = (j: SynthJob | PrusaJob) =>
    j.kind === 'synthetic' ? j.name : `${j.kind}-${j.job}`;
  const replaced = [
    ...inputs.replaced.synthetic,
    ...inputs.replaced.prusa,
    ...inputs.replaced.lofo,
  ];
  const tables = [...inputs.gate0Tables, ...inputs.replaced.gate0];
  return [
    ...inputs.failedJobs.map((n) => `${n}: ended without its result`),
    ...[...records, ...replaced]
      .filter((j) => j.failure !== undefined)
      .map((j) => `${named(j)}: ${j.failure}`),
    ...tables
      .filter((t) => t.failure !== undefined)
      .map((t) => `gate0-${t.set}: ${t.failure}`),
    ...replaced
      .filter(
        (j) =>
          j.complete ||
          j.commit !== run ||
          j.mesh !== MESH ||
          !records.some((r) => r.complete && named(r) === named(j)),
      )
      .map((j) => `${named(j)}: not a record a rerun may replace`),
    ...inputs.replaced.gate0
      .filter(
        (t) =>
          t.complete ||
          t.commit !== run ||
          t.mesh !== MESH ||
          !inputs.gate0.some((g) => g.set === t.set),
      )
      .map((t) => `gate0-${t.set}: not a record a rerun may replace`),
  ];
}

export function analyse(inputs: Inputs): Analysis {
  const reported: string[] = [];
  const first = gate0(inputs);
  const mixed = runProblem(inputs, first.commit);

  const gates: Gate[] = [
    { name: first.name, verdict: first.verdict, detail: first.detail },
    ...cardGates(inputs, mixed, reported),
  ];
  const newProblems = [...mixed];
  for (const [kind, name, count] of [
    ['prusa', 'P1', FOLDS],
    ['lofo', 'P2', LOFO_PARTS],
  ] as const) {
    const found = (stored: boolean) =>
      Array.from({ length: count }, (_, j) =>
        prusaProblem(inputs, kind, j, stored),
      ).filter((p): p is string => p !== undefined);
    const ours = found(false);
    newProblems.push(...ours);
    const problems = [...ours, ...found(true), ...mixed];
    gates.push(
      problems.length
        ? noVerdict(name, problems)
        : partP(inputs, kind, name, reported),
    );
  }
  gates.push(prusaEndings(inputs, newProblems));
  const failures = jobFailures(inputs, first.commit);
  if (failures.length)
    gates.push({ name: 'Jobs', verdict: 'fail', detail: failures.join('; ') });
  const replaced = [
    ...inputs.replaced.gate0.map((t) => `gate0-${t.set}`),
    ...inputs.replaced.synthetic.map((j) => j.name),
    ...inputs.replaced.prusa.map((j) => `prusa-${j.job}`),
    ...inputs.replaced.lofo.map((j) => `lofo-${j.job}`),
  ];
  reported.push(
    `Reruns that replaced a record: ${replaced.join(', ') || 'none'}`,
  );
  const has = (v: Verdict) => gates.some((g) => g.verdict === v);
  return {
    gates,
    overall: has('fail') ? 'fail' : has('no verdict') ? 'no verdict' : 'pass',
    reported,
  };
}

export const formatAnalysis = (a: Analysis) =>
  [
    ...a.gates.map(
      (g) => `${g.name}: ${g.verdict.toUpperCase()} - ${g.detail}`,
    ),
    `OVERALL: ${a.overall.toUpperCase()}`,
    '',
    'Reported, no verdict:',
    ...a.reported,
  ].join('\n');
