// The verdict of the repaired card fit's check on made-up job records, its jobs and the Prusa reader. No fit runs here.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Lab } from '../../src/lib/color';
import { DET_FINE } from '../../src/lib/lightmodel/detfit/detFit';
import {
  EVAL_MIXES,
  DEV_REFERENCE_SECONDS,
  drawsText,
  FINER_CELL,
  gate0Sigmas,
  FOLDS,
  inventedPrusa,
  LOFO_PARTS,
  lofoFilaments,
  lofoTest,
  prusaFolds,
  readPrusaSet,
  recording,
  REGISTERED,
  SET_NAMES,
  specOf,
  type Arm,
  type PrusaFit,
  type PrusaJob,
  type SynthJob,
} from '../../sims/lib/fitdet';
import { failedJobs, readRecords } from '../../sims/lib/fitdetRead';
import {
  analyse,
  clusterUpper,
  MESH,
  parseGate0,
  parseGate0Table,
  passes,
  tUpper,
  type Gate0Record,
  type Inputs,
  type Verdict,
} from '../../sims/lib/fitdetStats';

const prusaSet = inventedPrusa();
const CELLS = 10;

/** 32 colours, moved by `offset` in lightness. */
const labs = (offset: number): Lab[] =>
  Array.from({ length: EVAL_MIXES }, (_, i) =>
    [30 + i + offset, 10, -10] as Lab,
  );

interface Make {
  /** lightness error of T: its size, and its jumps between readings and seeds */
  t: number;
  /** the same of D */
  d: number;
  /** T's jump from one seed to the next, as a share of its error */
  seed?: number;
  /** dE of the prusa mixes */
  eT: number;
  eD: number;
}

const BETTER: Make = { t: 3, d: 0.3, eT: 5, eD: 4 };
const WORSE: Make = { t: 0.3, d: 3, eT: 4, eD: 5 };

const STORED = REGISTERED.storedCommit;
const accurate = (truth: number) => truth < 301 + REGISTERED.accuracyCards;

function synthetic(name: string, make: Make, card: number): SynthJob {
  const { set, truths } = REGISTERED.cardJobs[name];
  const job: SynthJob = {
    kind: 'synthetic',
    name,
    set,
    commit: 'abc',
    mesh: MESH,
    complete: true,
    truthPhotons: REGISTERED.truthPhotons,
    predictPhotons: REGISTERED.predictPhotons,
    referenceSeconds: DEV_REFERENCE_SECONDS,
    truthLab: {},
    fits: [],
  };
  truths.forEach((truth, n) => {
    job.truthLab[truth] = labs(0);
    // cards differ a little, so the t bound has a spread to work with
    const wiggle = 1 + 0.01 * (card + n);
    for (const reading of [0, 1]) {
      const at = (arm: Arm, error: number, seed?: number) =>
        job.fits.push({
          arm,
          seed,
          truth,
          reading,
          seconds: 30,
          ...(arm === 'T'
            ? {}
            : { stop: 'tolerance', converged: true, held: 0 }),
          lab: labs(error * wiggle),
        });
      if (accurate(truth))
        REGISTERED.syntheticSeeds.forEach((seed, s) =>
          at('T', make.t * (1 + 0.2 * reading + (make.seed ?? 0.1) * s), seed),
        );
      const arms: Arm[] = accurate(truth) ? ['D', 'Dfine', 'Dtruth'] : ['D'];
      for (const arm of arms) at(arm, make.d * (1 + 0.2 * reading));
    }
  });
  // one fit of the run ends on a crease
  if (name === 'translucent-301')
    Object.assign(job.fits.find((f) => f.arm === 'D') as object, { held: 1 });
  return job;
}

/** One split with T's seeds (`stored`, beside the first check's own D fit) or this run's D fit alone. */
function split(
  index: number,
  testIds: number[],
  seeds: number[],
  make: Make,
  stored: boolean,
): PrusaJob['splits'][number] {
  const fit = (arm: Arm, e: number, seed?: number): PrusaFit => ({
    arm,
    seed,
    seconds: 100,
    ...(arm === 'D' ? { stop: 'tolerance', converged: true } : {}),
    errors: testIds.map(() => e),
  });
  return {
    index,
    testIds,
    fits: stored
      ? // the first check's D must not enter the statistic
        [...seeds.map((seed) => fit('T', make.eT, seed)), fit('D', 100)]
      : [fit('D', make.eD)],
  };
}

function prusaJob(
  kind: 'prusa' | 'lofo',
  j: number,
  make: Make,
  stored = false,
): PrusaJob {
  return {
    kind,
    job: j,
    commit: stored ? STORED : 'abc',
    mesh: stored ? 'old' : MESH,
    complete: true,
    predictPhotons: REGISTERED.prusaPhotons,
    splits:
      kind === 'prusa'
        ? [
            split(
              j,
              prusaFolds(prusaSet)[j],
              REGISTERED.prusaSeeds,
              make,
              stored,
            ),
          ]
        : lofoFilaments(prusaSet, j).map((f) =>
            split(f, lofoTest(prusaSet, f), REGISTERED.lofoSeeds, make, stored),
          ),
  };
}

const SIGMAS = Number(gate0Sigmas(CELLS * SET_NAMES.length).toFixed(4));

const gate0Of = (failing?: string): Gate0Record[] =>
  SET_NAMES.map((set) => ({
    set,
    mesh: MESH,
    photons: REGISTERED.gate0Photons,
    failed: set === failing ? 1 : 0,
    compared: 6 * CELLS,
    sigmas: SIGMAS,
    draws: drawsText(REGISTERED.gate0Draws),
    commit: 'abc',
  }));

const JOBS = Object.keys(REGISTERED.cardJobs);
const folds = (make: Make, stored?: boolean) =>
  Array.from({ length: FOLDS }, (_, j) => prusaJob('prusa', j, make, stored));
const parts = (make: Make, stored?: boolean) =>
  Array.from({ length: LOFO_PARTS }, (_, j) =>
    prusaJob('lofo', j, make, stored),
  );

const inputs = (make: Make): Inputs => ({
  spec: REGISTERED,
  gate0: gate0Of(),
  gate0Tables: [],
  gate0Cells: Object.fromEntries(SET_NAMES.map((s) => [s, CELLS])),
  synthetic: JOBS.map((name, i) => synthetic(name, make, i)),
  prusa: folds(make),
  lofo: parts(make),
  storedPrusa: folds(make, true),
  storedLofo: parts(make, true),
  prusaSet,
  replaced: { gate0: [], synthetic: [], prusa: [], lofo: [] },
  failedJobs: [],
});

const verdicts = (i: Inputs) => {
  const a = analyse(i);
  return {
    overall: a.overall,
    ...Object.fromEntries(a.gates.map((g) => [g.name, g.verdict])),
  } as Record<string, Verdict>;
};

const CARD_GATES = ['E1', 'E2', 'E3', 'E4', 'E5', 'E6'];
const NAMES = ['E0', ...CARD_GATES, 'P1', 'P2', 'P3'];
const every = (v: Verdict) => Object.fromEntries(NAMES.map((n) => [n, v]));
/** the job of a name, and all D fits */
const job = (i: Inputs, name: string) =>
  i.synthetic.find((j) => j.name === name) as SynthJob;
const dFits = (i: Inputs) =>
  i.synthetic.flatMap((j) => j.fits).filter((f) => f.arm === 'D');

describe('repaired card fit: the verdict', () => {
  it('passes every gate when D is clearly better', () => {
    expect(verdicts(inputs(BETTER))).toEqual({
      overall: 'pass',
      ...every('pass'),
    });
    expect(dFits(inputs(BETTER))).toHaveLength(120);
  });

  it('fails when D is clearly worse', () => {
    const v = verdicts(inputs(WORSE));
    expect(v.overall).toBe('fail');
    expect([v.E4, v.E5, v.P1, v.P2]).toEqual(Array(4).fill('fail'));
  });

  it('fails E4 and E5, and passes P, when the arms are equal', () => {
    const v = verdicts(inputs({ t: 1, d: 1, seed: 0, eT: 5, eD: 5 }));
    expect([v.E4, v.E5, v.P1, v.P2]).toEqual(['fail', 'fail', 'pass', 'pass']);
    expect(v.overall).toBe('fail');
  });

  it('passes P exactly at the margin and fails just over it', () => {
    const at = verdicts(inputs({ ...BETTER, eT: 1, eD: 1.054 }));
    expect([at.P1, at.P2]).toEqual(['pass', 'pass']);
    const over = verdicts(inputs({ ...BETTER, eT: 1, eD: 1.0541 }));
    expect([over.P1, over.P2, over.overall]).toEqual(['fail', 'fail', 'fail']);
  });

  it('holds each rule at its limit', () => {
    expect([passes.s1(0), passes.s1(-1e-12)]).toEqual([false, true]);
    expect(passes.s2(-0.1, 0.054, 1, 1.5)).toBe(true);
    expect(passes.s2(0, 0, 1, 1)).toBe(false);
    expect(passes.s2(-0.1, 0.0541, 1, 1)).toBe(false);
    expect(passes.s2(-0.1, 0, 1, 1.501)).toBe(false);
    expect([passes.s3(0.43), passes.s3(0.431)]).toEqual([true, false]);
    expect([
      passes.e3([90, 90], 180),
      passes.e3([10, 90.01], 100),
      passes.e3([10], 180.01),
    ]).toEqual([true, false, false]);
    expect([passes.p(0.054, 1), passes.p(0.0541, 1)]).toEqual([true, false]);
  });

  it('fails E5 when D beats T only across seeds, not at the same seed', () => {
    const v = analyse(inputs({ t: 1, d: 1.5, seed: 2, eT: 5, eD: 4 }));
    const e5 = v.gates.find((g) => g.name === 'E5');
    expect(e5?.verdict).toBe('fail');
    expect(e5?.detail).toMatch(/different seeds: mean D - T -/);
    expect(e5?.detail).toMatch(/same seed: mean D - T 0\./);
  });

  it('holds E3 at its limit, for each set and for any one fit', () => {
    const i = inputs(BETTER);
    const cmy = ['cmy-301', 'cmy-305'].flatMap((n) => job(i, n).fits);
    for (const f of cmy) f.seconds = 90;
    expect(verdicts(i).E3).toBe('pass');
    for (const f of cmy) f.seconds = 90.01;
    expect(verdicts(i).E3).toBe('fail');
    for (const f of cmy) f.seconds = 30;
    const one = dFits(i)[0];
    one.seconds = 180;
    expect(verdicts(i).E3).toBe('pass');
    one.seconds = 180.01;
    expect(verdicts(i)).toMatchObject({ E3: 'fail', overall: 'fail' });
  });

  it('gives no verdict when no fit ended on a crease', () => {
    const i = inputs(BETTER);
    for (const f of dFits(i)) f.held = 0;
    expect(verdicts(i)).toMatchObject({
      E1: 'pass',
      E2: 'no verdict',
      overall: 'no verdict',
    });
  });

  it('gives no verdict, never a pass, when a job is missing', () => {
    const cases: [string[], (i: Inputs) => void][] = [
      // the last job holds no card with every arm: E4 to E6 do without it
      [['E1', 'E2', 'E3'], (i) => i.synthetic.pop()],
      [CARD_GATES, (i) => i.synthetic.shift()],
      [['P1', 'P3'], (i) => i.prusa.splice(3, 1)],
      [['P2', 'P3'], (i) => i.lofo.splice(23, 1)],
      [['P1'], (i) => i.storedPrusa.splice(3, 1)],
      [['P2'], (i) => i.storedLofo.splice(23, 1)],
      [['E0'], (i) => i.gate0.pop()],
    ];
    for (const [gates, drop] of cases) {
      const i = inputs(BETTER);
      drop(i);
      const v = verdicts(i);
      expect(v.overall).toBe('no verdict');
      for (const g of gates) expect(v[g]).toBe('no verdict');
    }
  });

  it('gives no verdict for a stopped job, a lost fit, a doubled job, two commits or another mesh', () => {
    const cases: ((i: Inputs) => void)[] = [
      (i) => (i.synthetic[0].complete = false),
      (i) => i.synthetic[1].fits.pop(),
      (i) => delete dFits(i)[5].held,
      (i) => i.synthetic.push({ ...i.synthetic[0], name: 'brown-401' }),
      (i) => i.prusa[2].splits[0].fits.shift(),
      (i) => i.storedPrusa[2].splits[0].fits.shift(),
      (i) => i.prusa.push(i.prusa[0]),
      (i) => i.lofo[4].splits.pop(),
      (i) => (i.storedLofo[1].splits[0].fits[0].errors[0] = NaN),
      (i) => (i.prusa[1].splits[0].fits[0].errors[0] = NaN),
      (i) => (i.lofo[1].splits[0].fits[0].errors[0] = NaN),
      (i) => (i.prusa[5].commit = 'def'),
      (i) => (i.storedPrusa[5].commit = 'def'),
      // T run again, or the first check's records given as this run's
      (i) => (i.prusa = i.storedPrusa),
      (i) => (i.synthetic[3].mesh = 'n6x10-8x48'),
      (i) => (i.gate0[2].commit = 'def'),
      (i) => i.gate0.forEach((g) => (g.commit = 'def')),
    ];
    for (const spoil of cases) {
      const i = inputs(BETTER);
      spoil(i);
      expect(verdicts(i).overall).toBe('no verdict');
    }
  });

  it('fails E1 on one D fit that did not end by its tolerance', () => {
    const i = inputs(BETTER);
    Object.assign(dFits(i)[7], { stop: 'stall', converged: false });
    expect(verdicts(i)).toMatchObject({ E1: 'fail', overall: 'fail' });
  });

  it('fails E0 on a failing cell', () => {
    const i = inputs(BETTER);
    i.gate0 = gate0Of('cmy');
    expect(verdicts(i)).toMatchObject({ E0: 'fail', overall: 'fail' });
  });

  it('gives no verdict for gate-0 records of other settings or of another mesh', () => {
    const cases: ((g: Gate0Record) => void)[] = [
      (g) => (g.sigmas = 3),
      (g) => (g.photons = 3_000_000),
      (g) => (g.mesh = 'n6x10-8x48'),
      // the seen draws of the first check's gate 0
      (g) => (g.draws = drawsText(specOf({ REHEARSE: '1' }).gate0Draws)),
    ];
    for (const spoil of cases) {
      const i = inputs(BETTER);
      spoil(i.gate0[1]);
      expect(verdicts(i).E0).toBe('no verdict');
    }
  });

  it('fails on a failing gate 0 alone, when nothing else has run', () => {
    const i = inputs(BETTER);
    i.gate0 = gate0Of('dark').slice(3, 4);
    i.synthetic = [];
    i.prusa = [];
    i.lofo = [];
    expect(verdicts(i)).toMatchObject({ E0: 'fail', overall: 'fail' });
  });

  it('fails on one stalled fit even when no fit held a crease', () => {
    const i = inputs(BETTER);
    for (const f of dFits(i)) f.held = 0;
    Object.assign(dFits(i)[7], { stop: 'stall', converged: false });
    expect(verdicts(i)).toMatchObject({
      E1: 'fail',
      E2: 'no verdict',
      overall: 'fail',
    });
  });

  it('fails E1 and E3 on a bad fit whatever job is missing or stopped', () => {
    const i = inputs(BETTER);
    // a job of cards without the other arms is missing: E4 to E6 do not need it
    i.synthetic = i.synthetic.filter((j) => j.name !== 'brown-305');
    const stopped = job(i, 'matte-305');
    stopped.complete = false;
    stopped.fits = stopped.fits.slice(0, 2);
    Object.assign(stopped.fits[1], {
      stop: 'deadline',
      converged: false,
      seconds: 361,
    });
    expect(verdicts(i)).toMatchObject({
      E1: 'fail',
      E2: 'no verdict',
      E3: 'fail',
      E4: 'pass',
      E5: 'pass',
      E6: 'pass',
      P1: 'pass',
      overall: 'fail',
    });
    // a missing job of the cards with every arm
    i.synthetic = i.synthetic.filter((j) => j.name !== 'cmy-301');
    expect(verdicts(i)).toMatchObject({
      E1: 'fail',
      E4: 'no verdict',
      overall: 'fail',
    });
  });

  it('takes an unfinished record beside its rerun, reads it for bad fits, and lists it', () => {
    const i = inputs(BETTER);
    const partial = structuredClone(job(i, 'cmy-305'));
    partial.complete = false;
    i.replaced.synthetic = [partial];
    const a = analyse(i);
    expect(a.overall).toBe('pass');
    expect(a.reported.join()).toContain(
      'Reruns that replaced a record: cmy-305',
    );
    Object.assign(partial.fits[0], { stop: 'stall', converged: false });
    expect(verdicts(i)).toMatchObject({ E1: 'fail', overall: 'fail' });
  });

  it('fails on a replaced record that no rerun may replace', () => {
    const cases: ((partial: SynthJob, i: Inputs) => void)[] = [
      // the job's own code ended it
      (p) => (p.failure = 'Error: detfit check: the job budget is used up'),
      // finished, with colours that would change E4 to E6
      (p) => {
        p.complete = true;
        p.fits[0].lab = labs(30);
      },
      (p) => (p.commit = 'def'),
      (p) => (p.mesh = 'n6x10-8x48'),
      (p) => (p.name = 'cmy-401'),
      (_, i) => (job(i, 'cmy-305').complete = false),
    ];
    for (const [n, spoil] of cases.entries()) {
      const i = inputs(BETTER);
      const partial = structuredClone(job(i, 'cmy-305'));
      partial.complete = false;
      i.replaced.synthetic = [partial];
      spoil(partial, i);
      expect(verdicts(i), `case ${n}`).toMatchObject({
        Jobs: 'fail',
        overall: 'fail',
      });
    }
    const i = inputs(BETTER);
    i.replaced.prusa = [{ ...i.prusa[2], complete: true }];
    expect(verdicts(i)).toMatchObject({ Jobs: 'fail', overall: 'fail' });
  });

  it('fails on a record that says why its job ended, listed as replaced or not', () => {
    const own = [
      (i: Inputs) => (job(i, 'cmy-305').failure = 'Error: out of memory'),
      (i: Inputs) => (i.lofo[3].failure = 'Error: out of memory'),
    ];
    for (const spoil of own) {
      const i = inputs(BETTER);
      spoil(i);
      expect(verdicts(i)).toMatchObject({ Jobs: 'fail', overall: 'fail' });
    }
  });

  it('writes why a job ended into its record', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'fitdet-'));
    const before = process.env.SIM_OUT;
    process.env.SIM_OUT = dir;
    const record = structuredClone(job(inputs(BETTER), 'cmy-305'));
    record.complete = false;
    await expect(
      recording('synthetic-cmy-305', record, async () => {
        throw new Error('the job budget is used up');
      }),
    ).rejects.toThrow('budget');
    process.env.SIM_OUT = before;
    const read = readRecords(dir, dir);
    rmSync(dir, { recursive: true });
    expect(read.synthetic[0].failure).toBe('Error: the job budget is used up');
  });

  it('reads the failed cells of unfinished and replaced gate-0 tables', () => {
    const table = (last: string, row = 'NO') =>
      `GATE0-RUN cmy mesh ${MESH} commit abc\n| set | pass | s |\n| cmy | ${row} | 1.0 |\n${last}`;
    expect(parseGate0Table(table(''))).toEqual({
      set: 'cmy',
      mesh: MESH,
      commit: 'abc',
      failedCells: 1,
      complete: false,
      failure: undefined,
    });
    for (const where of ['gate0Tables', 'replaced'] as const) {
      const i = inputs(BETTER);
      const failing = [parseGate0Table(table(''))];
      if (where === 'replaced') i.replaced.gate0 = failing;
      else i.gate0Tables = failing;
      expect(verdicts(i)).toMatchObject({ E0: 'fail', overall: 'fail' });
    }
    const i = inputs(BETTER);
    i.replaced.gate0 = [parseGate0Table(table('', 'yes'))];
    expect(verdicts(i).overall).toBe('pass');
    i.replaced.gate0 = [
      parseGate0Table(table('GATE0-FAILURE cmy: Error: x\n', 'yes')),
    ];
    expect(verdicts(i)).toMatchObject({ Jobs: 'fail', overall: 'fail' });
  });

  it('takes the failed jobs by name, dropping empty ones', () => {
    expect(failedJobs(undefined, REGISTERED)).toEqual([]);
    expect(failedJobs('', REGISTERED)).toEqual([]);
    expect(failedJobs('cmy-305, lofo-23,,gate0-dark,', REGISTERED)).toEqual([
      'cmy-305',
      'lofo-23',
      'gate0-dark',
    ]);
    expect(() => failedJobs('cmy-306', REGISTERED)).toThrow('no job');
  });

  it('fails on a job that ended without its result', () => {
    const i = inputs(BETTER);
    i.failedJobs = ['cmy-305'];
    expect(verdicts(i)).toMatchObject({ Jobs: 'fail', overall: 'fail' });
  });

  it('fails P3 on one D fit on Prusa rows that did not end by its tolerance', () => {
    const i = inputs(BETTER);
    Object.assign(i.lofo[3].splits[0].fits[0], {
      stop: 'cap',
      converged: false,
    });
    i.prusa.pop();
    expect(verdicts(i)).toMatchObject({
      P1: 'no verdict',
      P3: 'fail',
      overall: 'fail',
    });
  });

  it('gives no E6 pass where a finer reference did not converge', () => {
    const i = inputs(BETTER);
    const reference = job(i, 'brown-301').fits.find((f) => f.arm === 'Dfine');
    Object.assign(reference as object, {
      stop: 'deadline',
      converged: false,
    });
    expect(verdicts(i)).toMatchObject({
      E1: 'pass',
      E6: 'no verdict',
      overall: 'no verdict',
    });
    // another card over the limit against a reference that did converge
    const far = job(i, 'cmy-301').fits.find((f) => f.arm === 'Dfine');
    (far as { lab: Lab[] }).lab = labs(20);
    expect(verdicts(i)).toMatchObject({ E6: 'fail', overall: 'fail' });
  });

  it('sets the standard errors of gate 0 from the count of its comparisons', () => {
    // two-sided 5 % over 1170 comparisons: 65 mixed cells x 6 draws x 3 channels
    expect(gate0Sigmas(65)).toBeCloseTo(4.0922, 3);
    // 90 comparisons (5 cells): the tail 0.05 / 180
    expect(gate0Sigmas(5)).toBeCloseTo(3.4527, 3);
    expect(REGISTERED.gate0Photons).toBe(12_000_000);
  });

  it('gives the same verdict from the files of the jobs', () => {
    const made = inputs(BETTER);
    const dir = mkdtempSync(join(tmpdir(), 'fitdet-'));
    const put = (folder: string, file: string, text: string) => {
      mkdirSync(join(dir, folder), { recursive: true });
      writeFileSync(join(dir, folder, file), text);
    };
    for (const g of made.gate0)
      put(
        `new/fitdet-gate0-SET_${g.set}`,
        `gate0-${g.set}-${g.mesh}.md`,
        `GATE0-RUN ${g.set} mesh ${g.mesh} commit ${g.commit}\n| a table |\nGATE0 ${g.set} mesh ${g.mesh} photons ${g.photons} sigmas ${g.sigmas} draws ${g.draws} commit ${g.commit}: PASS (0 of ${g.compared} cells failed)\n`,
      );
    for (const j of made.synthetic)
      put(
        `new/fitdet-synthetic-JOB_${j.name}`,
        `synthetic-${j.name}.json`,
        JSON.stringify(j),
      );
    for (const [folder, jobs] of [
      ['new', [...made.prusa, ...made.lofo]],
      ['stored', [...made.storedPrusa, ...made.storedLofo]],
    ] as const)
      for (const j of jobs)
        put(
          `${folder}/fitdet-${j.kind}-${j.job}`,
          `${j.kind}-${j.job}.json`,
          JSON.stringify(j),
        );
    put(
      'replaced/fitdet-synthetic-JOB_cmy-305',
      'synthetic-cmy-305.json',
      JSON.stringify({ ...job(made, 'cmy-305'), complete: false }),
    );
    const read = readRecords(
      join(dir, 'new'),
      join(dir, 'stored'),
      join(dir, 'replaced'),
    );
    expect(read.replaced.synthetic.map((j) => j.name)).toEqual(['cmy-305']);
    rmSync(dir, { recursive: true });
    expect(read.lofo.map((j) => j.job).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 24 }, (_, j) => j),
    );
    expect(verdicts({ ...made, ...read })).toEqual({
      overall: 'pass',
      ...every('pass'),
    });
  });

  it('holds 60 new cards, 24 of them translucent, and no seen one', () => {
    const cards = Object.values(REGISTERED.cardJobs).flatMap((j) =>
      j.truths.map((truth) => ({ set: j.set, truth })),
    );
    expect(cards).toHaveLength(60);
    expect(new Set(cards.map((c) => `${c.set} ${c.truth}`)).size).toBe(60);
    for (const set of SET_NAMES)
      expect(
        cards
          .filter((c) => c.set === set)
          .map((c) => c.truth)
          .sort((a, b) => a - b),
      ).toEqual(
        Array.from(
          { length: set === 'translucent' ? 24 : 9 },
          (_, i) => 301 + i,
        ),
      );
  });

  it('ends only fits that have already failed E3 at the card limit', () => {
    expect(REGISTERED.cardLimitSeconds).toBe(360);
    for (const j of Object.values(REGISTERED.cardJobs))
      if (j.truths[0] < 301 + REGISTERED.accuracyCards)
        expect(j.truths).toHaveLength(2);
  });

  it('keeps a rehearsal away from the new truths', () => {
    expect(specOf({ REHEARSE: '1', TRUTHS: '101,300' }).cardJobs.cmy).toEqual({
      set: 'cmy',
      truths: [101, 300],
    });
    expect(() => specOf({ REHEARSE: '1', TRUTHS: '1,301' })).toThrow(
      'new truth',
    );
    expect(specOf({ TRUTHS: '1' })).toBe(REGISTERED);
  });

  it('takes a reference mesh finer than the fine mesh in every direction', () => {
    for (const key of ['n', 'nPhi', 'coneNs', 'conePh'] as const)
      expect(FINER_CELL[key], key).toBeGreaterThan(DET_FINE[key] as number);
    for (const key of ['tauZ', 'tau0', 'hx', 'tol', 'rhoZ'] as const)
      expect(FINER_CELL[key], key).toBeLessThan(DET_FINE[key] as number);
    expect(FINER_CELL.coneDisk).toBe(true);
  });

  it('reads the line of a gate-0 table', () => {
    expect(
      parseGate0(
        'GATE0 dark mesh n12x14-disk2x64 photons 12000000 sigmas 4.0940 draws 221x1,225x0.3 commit abc: FAIL (2 of 60 cells failed)\n',
      ),
    ).toEqual({
      set: 'dark',
      mesh: 'n12x14-disk2x64',
      photons: 12000000,
      failed: 2,
      compared: 60,
      sigmas: 4.094,
      draws: '221x1,225x0.3',
      commit: 'abc',
    });
    expect(parseGate0('GATE0 dark mesh n12x14-disk2x64')).toBeUndefined();
  });

  it('computes the t bound and the clustered bound', () => {
    // mean 2, sd 1, 3 values: 2 + 2.919986 / sqrt(3)
    expect(tUpper([1, 2, 3])).toBeCloseTo(3.685854, 5);
    const slots = prusaSet.mixes.map((m) => m.slots);
    expect(
      clusterUpper(
        slots.map(() => 0.25),
        slots,
        24,
      ),
    ).toBeCloseTo(0.25, 9);
    const d = slots.map((_, i) => (i % 2 ? 1 : -1));
    const upper = clusterUpper(d, slots, 24);
    expect(upper).toBeGreaterThan(0);
    expect(clusterUpper(d, slots, 24)).toBe(upper);
  });
});

describe('repaired card fit: the Prusa rows', () => {
  it('refuses the holdout, by either name', () => {
    for (const key of ['prusa-holdout', 'holdout-set', 'holdout'])
      expect(() => readPrusaSet(key)).toThrow(/refused.*never the holdout/);
  });

  it('invents rows in the shape of the fitting set', () => {
    const combos = new Set(
      prusaSet.mixes.map((m) => [...m.slots].sort((a, b) => a - b).join()),
    );
    expect(prusaSet.hexes).toHaveLength(24);
    expect(prusaSet.mixes).toHaveLength(121);
    expect(combos.size).toBe(58);
    expect([...combos].filter((c) => c.split(',').length === 3)).toHaveLength(
      14,
    );
  });

  it('tests every mix in one fold, but the combination with the lone filament', () => {
    const folds = prusaFolds(prusaSet);
    const tested = folds.flat();
    expect(folds).toHaveLength(FOLDS);
    expect(new Set(tested).size).toBe(tested.length);
    const uses = (f: number) =>
      new Set(
        prusaSet.mixes
          .filter((m) => m.slots.includes(f))
          .map((m) => [...m.slots].sort((a, b) => a - b).join()),
      ).size;
    const lone = prusaSet.mixes.flatMap((m, i) =>
      m.slots.some((f) => uses(f) === 1) ? [i] : [],
    );
    expect(lone.length).toBeGreaterThan(0);
    expect(tested.length).toBe(121 - lone.length);
    const foldOf = new Map<string, number>();
    folds.forEach((ids, k) =>
      ids.forEach((i) => {
        const c = [...prusaSet.mixes[i].slots].sort((a, b) => a - b).join();
        expect(foldOf.get(c) ?? k).toBe(k);
        foldOf.set(c, k);
      }),
    );
  });

  it('leaves each filament out once, with every mix that holds it', () => {
    const left = Array.from({ length: LOFO_PARTS }, (_, p) =>
      lofoFilaments(prusaSet, p),
    ).flat();
    expect([...left].sort((a, b) => a - b)).toEqual(
      prusaSet.hexes.map((_, f) => f),
    );
    for (const f of left)
      for (const i of lofoTest(prusaSet, f))
        expect(prusaSet.mixes[i].slots).toContain(f);
  });
});
