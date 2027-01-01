// The verdict of the deterministic card fit's test on made-up job records, and the Prusa reader. No fit runs here.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Lab } from '../../src/lib/color';
import {
  EVAL_MIXES,
  finerCell,
  GATE0_FIRST_COMMIT,
  gate0Sigmas,
  FOLDS,
  inventedPrusa,
  LOFO_PARTS,
  lofoFilaments,
  lofoTest,
  prusaFolds,
  readPrusaSet,
  REFERENCE_FINE,
  REGISTERED,
  SET_NAMES,
  type Arm,
  type PrusaFit,
  type PrusaJob,
  type SynthJob,
} from '../../sims/lib/fitdet';
import { readRecords } from '../../sims/lib/fitdetRead';
import {
  analyse,
  clusterUpper,
  DEV_REFERENCE_SECONDS,
  parseGate0,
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

function synthetic(set: string, make: Make, card: number): SynthJob {
  const job: SynthJob = {
    kind: 'synthetic',
    set,
    commit: 'abc',
    cone: '8x48',
    complete: true,
    truthPhotons: REGISTERED.truthPhotons,
    predictPhotons: REGISTERED.predictPhotons,
    referenceSeconds: DEV_REFERENCE_SECONDS,
    truthLab: {},
    fits: [],
  };
  REGISTERED.truths.forEach((truth, n) => {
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
          ...(arm === 'T' ? {} : { stop: 'tolerance', converged: true }),
          lab: labs(error * wiggle),
        });
      REGISTERED.syntheticSeeds.forEach((seed, s) =>
        at('T', make.t * (1 + 0.2 * reading + (make.seed ?? 0.1) * s), seed),
      );
      for (const arm of ['D', 'Dfine', 'Dtruth'] as const)
        at(arm, make.d * (1 + 0.2 * reading));
    }
  });
  return job;
}

function split(
  index: number,
  testIds: number[],
  seeds: number[],
  make: Make,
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
    fits: [...seeds.map((seed) => fit('T', make.eT, seed)), fit('D', make.eD)],
  };
}

function prusaJob(kind: 'prusa' | 'lofo', j: number, make: Make): PrusaJob {
  return {
    kind,
    job: j,
    commit: 'abc',
    cone: '8x48',
    complete: true,
    predictPhotons: REGISTERED.prusaPhotons,
    splits:
      kind === 'prusa'
        ? [split(j, prusaFolds(prusaSet)[j], REGISTERED.prusaSeeds, make)]
        : lofoFilaments(prusaSet, j).map((f) =>
            split(f, lofoTest(prusaSet, f), REGISTERED.lofoSeeds, make),
          ),
  };
}

const SIGMAS = Number(gate0Sigmas(CELLS * SET_NAMES.length).toFixed(4));

const gate0Of = (failing?: string): Gate0Record[] =>
  SET_NAMES.map((set) => ({
    set,
    cone: '8x48',
    photons: REGISTERED.gate0Photons,
    failed: set === failing ? 1 : 0,
    compared: 6 * CELLS,
    sigmas: SIGMAS,
    commit: 'abc',
  }));

/** the records of the failed first run */
const firstRun = (commit = GATE0_FIRST_COMMIT): Gate0Record[] =>
  SET_NAMES.map((set) => ({
    set,
    cone: '6x24',
    photons: 3_000_000,
    failed: set === 'dark' ? 2 : 0,
    compared: 6 * CELLS,
    commit,
  }));

const inputs = (make: Make): Inputs => ({
  spec: REGISTERED,
  gate0: gate0Of(),
  gate0Cells: Object.fromEntries(SET_NAMES.map((s) => [s, CELLS])),
  synthetic: SET_NAMES.map((s, i) => synthetic(s, make, 4 * i)),
  prusa: Array.from({ length: FOLDS }, (_, j) => prusaJob('prusa', j, make)),
  lofo: Array.from({ length: LOFO_PARTS }, (_, j) => prusaJob('lofo', j, make)),
  prusaSet,
});

const verdicts = (i: Inputs) => {
  const a = analyse(i);
  return {
    overall: a.overall,
    ...Object.fromEntries(a.gates.map((g) => [g.name, g.verdict])),
  } as Record<string, Verdict>;
};

const NAMES = ['Gate 0', 'S1', 'S2', 'S3', 'S4', 'S5', 'P1', 'P2'];
const every = (v: Verdict) => Object.fromEntries(NAMES.map((n) => [n, v]));

describe('deterministic card fit: the verdict', () => {
  it('passes every gate when D is clearly better', () => {
    expect(verdicts(inputs(BETTER))).toEqual({
      overall: 'pass',
      ...every('pass'),
    });
  });

  it('fails when D is clearly worse', () => {
    const v = verdicts(inputs(WORSE));
    expect(v.overall).toBe('fail');
    expect([v.S1, v.S2, v.P1, v.P2]).toEqual(Array(4).fill('fail'));
  });

  it('fails S1 and S2, and passes P, when the arms are equal', () => {
    const v = verdicts(inputs({ t: 1, d: 1, seed: 0, eT: 5, eD: 5 }));
    expect([v.S1, v.S2, v.P1, v.P2]).toEqual(['fail', 'fail', 'pass', 'pass']);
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
    expect([passes.s5([90, 90]), passes.s5([10, 90.01])]).toEqual([
      true,
      false,
    ]);
    expect([passes.p(0.054, 1), passes.p(0.0541, 1)]).toEqual([true, false]);
  });

  it('fails S2 when D beats T only across seeds, not at the same seed', () => {
    const v = analyse(inputs({ t: 1, d: 1.5, seed: 2, eT: 5, eD: 4 }));
    const s2 = v.gates.find((g) => g.name === 'S2');
    expect(s2?.verdict).toBe('fail');
    expect(s2?.detail).toMatch(/different seeds: mean D - T -/);
    expect(s2?.detail).toMatch(/same seed: mean D - T 0\./);
  });

  it('holds S5 at its limit, over all fits and for each set', () => {
    const i = inputs(BETTER);
    for (const f of i.synthetic[2].fits) f.seconds = 90;
    expect(verdicts(i).S5).toBe('pass');
    for (const f of i.synthetic[2].fits) f.seconds = 90.01;
    expect(verdicts(i).S5).toBe('fail');
  });

  it('gives no verdict, never a pass, when a job is missing', () => {
    const cases: [string[], (i: Inputs) => void][] = [
      [['S1', 'S2', 'S3', 'S4', 'S5'], (i) => i.synthetic.pop()],
      [['P1'], (i) => i.prusa.splice(3, 1)],
      [['P2'], (i) => i.lofo.splice(23, 1)],
      [['Gate 0'], (i) => i.gate0.pop()],
    ];
    for (const [gates, drop] of cases) {
      const i = inputs(BETTER);
      drop(i);
      const v = verdicts(i);
      expect(v.overall).toBe('no verdict');
      for (const g of gates) expect(v[g]).toBe('no verdict');
    }
  });

  it('gives no verdict for a stopped job, a lost fit, a doubled job, two commits or another cone', () => {
    const cases: ((i: Inputs) => void)[] = [
      (i) => (i.synthetic[0].complete = false),
      (i) => i.synthetic[1].fits.pop(),
      (i) => i.prusa[2].splits[0].fits.shift(),
      (i) => i.prusa.push(i.prusa[0]),
      (i) => i.lofo[4].splits.pop(),
      (i) => (i.lofo[1].splits[0].fits[0].errors[0] = NaN),
      (i) => (i.prusa[5].commit = 'def'),
      (i) => (i.synthetic[3].cone = '6x24'),
      (i) => (i.gate0[2].commit = 'def'),
      (i) => i.gate0.forEach((g) => (g.commit = 'def')),
    ];
    for (const spoil of cases) {
      const i = inputs(BETTER);
      spoil(i);
      expect(verdicts(i).overall).toBe('no verdict');
    }
  });

  it('fails S4 on one D fit that did not end by its tolerance', () => {
    const i = inputs(BETTER);
    const fit = i.synthetic[3].fits.find((f) => f.arm === 'D');
    Object.assign(fit as object, { stop: 'cap', converged: false });
    expect(verdicts(i)).toMatchObject({ S4: 'fail', overall: 'fail' });
  });

  it('takes the records of the failed first run beside it, at their commit only', () => {
    const i = inputs(BETTER);
    i.gate0 = [...firstRun(), ...gate0Of()];
    expect(verdicts(i)).toMatchObject({ 'Gate 0': 'pass', overall: 'pass' });
    i.gate0 = [...firstRun('other'), ...gate0Of()];
    expect(verdicts(i)['Gate 0']).toBe('no verdict');
    i.gate0 = firstRun();
    expect(verdicts(i)['Gate 0']).toBe('no verdict');
    i.gate0 = gate0Of('cmy');
    expect(verdicts(i)).toMatchObject({ 'Gate 0': 'fail', overall: 'fail' });
  });

  it('gives no verdict for gate-0 records of other settings or of the first commit', () => {
    const cases: ((g: Gate0Record) => void)[] = [
      (g) => (g.sigmas = 3),
      (g) => delete g.sigmas,
      (g) => (g.photons = 3_000_000),
      (g) => (g.cone = '10x64'),
    ];
    for (const spoil of cases) {
      const i = inputs(BETTER);
      spoil(i.gate0[1]);
      expect(verdicts(i)['Gate 0']).toBe('no verdict');
    }
    const first = inputs(BETTER);
    for (const g of first.gate0) g.commit = GATE0_FIRST_COMMIT;
    for (const j of [...first.synthetic, ...first.prusa, ...first.lofo])
      j.commit = GATE0_FIRST_COMMIT;
    expect(verdicts(first)['Gate 0']).toBe('no verdict');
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
        `fitdet-gate0-SET_${g.set}`,
        `gate0-${g.set}-${g.cone}.md`,
        `| a table |\nGATE0 ${g.set} cone ${g.cone} photons ${g.photons} sigmas ${g.sigmas} commit ${g.commit}: PASS (0 of ${g.compared} cells failed)\n`,
      );
    for (const j of made.synthetic)
      put(
        `fitdet-synthetic-SET_${j.set}`,
        `synthetic-${j.set}.json`,
        JSON.stringify(j),
      );
    for (const j of [...made.prusa, ...made.lofo])
      put(
        `fitdet-${j.kind}-${j.job}`,
        `${j.kind}-${j.job}.json`,
        JSON.stringify(j),
      );
    const read = readRecords(dir);
    rmSync(dir, { recursive: true });
    expect(read.lofo.map((j) => j.job).sort((a, b) => a - b)).toEqual(
      Array.from({ length: 24 }, (_, j) => j),
    );
    expect(verdicts({ ...made, ...read })).toEqual({
      overall: 'pass',
      ...every('pass'),
    });
  });

  it('defines one finer reference for each cone', () => {
    expect(finerCell(REFERENCE_FINE)).toMatchObject({
      coneNs: 8,
      conePh: 48,
    });
    expect(
      finerCell({ ...REFERENCE_FINE, coneNs: 8, conePh: 48 }),
    ).toMatchObject({ coneNs: 10, conePh: 64 });
  });

  it('reads the line of a gate-0 table', () => {
    expect(
      parseGate0(
        'GATE0 dark cone 6x24 photons 12000000 sigmas 4.0940 commit abc: FAIL (2 of 60 cells failed)\n',
      ),
    ).toEqual({
      set: 'dark',
      cone: '6x24',
      photons: 12000000,
      failed: 2,
      compared: 60,
      sigmas: 4.094,
      commit: 'abc',
    });
    expect(
      parseGate0(
        'GATE0 cmy cone 6x24 photons 3000000 commit abc: PASS (0 of 78 cells failed)',
      ),
    ).toMatchObject({ cone: '6x24', failed: 0, compared: 78 });
    expect(parseGate0('GATE0 dark cone 6x24')).toBeUndefined();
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

describe('deterministic card fit: the Prusa rows', () => {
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
