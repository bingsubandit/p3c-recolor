import { describe, expect, it } from 'vitest';
import {
  CARD_STRATA,
  card,
  cardJson,
  readingsFromMeasured,
  registeredE2c,
} from '../../../tests/helpers/cardScoring';
import {
  METRIC_SLOT_IDS,
  buildManifest,
  honestyLabel,
  renderReport,
  validateManifest,
} from './report';
import { calibratedRunInput } from './calibratedRun';
import { sha256Hex } from './registrationCache';
import { scoreArm, type PredictionSet } from './score';
import { buildTargets } from './targets';

const built = buildTargets(
  card,
  readingsFromMeasured(cardJson('intake/measured-dll.json')),
);
const scaled = (f: number): PredictionSet => {
  const p = registeredE2c();
  p.header = { ...p.header, arm: `E2c-x${f}`, family: 'comparator' };
  p.regions = p.regions.map((r) => ({
    ...r,
    cell: r.cell!.map((v) => v * f) as typeof r.cell,
  }));
  return p;
};
const arm = (p: PredictionSet) => {
  const text = JSON.stringify(p);
  return {
    score: scoreArm(
      [
        {
          piece: card,
          targets: built.targets,
          mask: built.mask,
          predictions: p,
          strata: CARD_STRATA,
          hashes: {
            predictions: sha256Hex(text),
            targets: built.targetsSha256,
            mask: built.maskSha256,
          },
        },
      ],
      'estimate',
    ),
    predictionsPath: 'p.json',
    predictionsSha256: sha256Hex(text),
  };
};
const manifest = () =>
  buildManifest({
    mode: 'test',
    commit: 'abc',
    pieces: [
      {
        piece: card,
        targets: built.targets,
        targetsSha256: built.targetsSha256,
        maskSha256: built.maskSha256,
      },
    ],
    arms: [arm(registeredE2c()), arm(scaled(1.2))],
  });

describe('manifest', () => {
  const m = manifest();
  it('validates against the committed schema', () => {
    expect(validateManifest(m)).toEqual([]);
  });
  it('has every metric slot of the reporting contract, each with a value or unknown plus a reason', () => {
    expect(m.slots.map((s) => s.id)).toEqual([...METRIC_SLOT_IDS]);
    for (const s of m.slots) {
      if (s.status === 'unknown') expect(s.reason!.length).toBeGreaterThan(10);
      else expect(s.value).toBeDefined();
    }
    const by = (id: string) => m.slots.find((s) => s.id === id)!;
    expect(by('prediction-error').status).toBe('value');
    for (const id of [
      'gamut-assignment-error',
      'target-to-print-error',
      'repeatability-calibration',
      'repeatability-print-to-print',
      'cost-fit-time',
      'reliability-failed-exports',
      'calibrated-prediction-error',
    ])
      expect(by(id).status).toBe('unknown');
    expect(by('cost-grams').value).toMatchObject({
      total: 26.087,
      main: 15.214,
    });
    expect(by('cost-purge').value).toMatchObject({
      purge: expect.closeTo(10.873, 3),
    });
    expect(by('repeatability-capture').status).toBe('value');
    expect(by('cost-manual-minutes').status).toBe('unknown');
  });
  it('strata with no regions are unknown with a reason (low dose, slope, top, transparent)', () => {
    const strata = m.arms[0].conventions.primary.strata;
    for (const n of ['low-dose', 'slope', 'top', 'transparent']) {
      const s = strata.find((x) => x.stratum === n)!;
      expect(s.status).toBe('unknown');
      expect(s.reason).toMatch(/no region/);
    }
    expect(strata.find((x) => x.stratum === 'family:PLA')!.status).toBe(
      'scored',
    );
  });
  it('the opened card is reported as development, never validation', () => {
    expect(m.arms[0].honesty).toBe(
      'development (opened data, never validation)',
    );
    expect(honestyLabel([])).toMatch(/unknown/);
    expect(honestyLabel(['validation'])).toBe('validation');
    expect(honestyLabel(['development', 'validation'])).toMatch(/mixed/);
  });
  it('holds no cell colour: no Lab or relative colour of a cell, only errors and signed residuals', () => {
    const text = JSON.stringify(m);
    expect(text).not.toMatch(/measuredLab|predictedLab|"rel"|"cell":\[/);
  });
  it('is rejected when a slot is missing, an unknown has no reason, or a hash is malformed', () => {
    const bad1 = structuredClone(m);
    bad1.slots = bad1.slots.slice(1);
    expect(validateManifest(bad1)).toContain(
      'slot prediction-error is missing',
    );
    const bad2 = structuredClone(m);
    const u = bad2.slots.find((s) => s.status === 'unknown')!;
    delete u.reason;
    expect(validateManifest(bad2).length).toBeGreaterThan(0);
    const bad3 = structuredClone(m);
    bad3.arms[0].predictionsSha256 = 'xyz';
    expect(validateManifest(bad3).length).toBeGreaterThan(0);
    const bad4 = structuredClone(m);
    bad4.arms[0].conventions.primary.strata[3].reason = '';
    expect(validateManifest(bad4).length).toBeGreaterThan(0);
  });
  it('the convention ranking is part of the manifest', () => {
    expect(m.conventionSensitivity.primary).toHaveLength(2);
    expect(typeof m.conventionSensitivity.sensitive).toBe('boolean');
  });
});

describe('report.md', () => {
  const md = renderReport(manifest());
  it('names every slot, the hash, the photons and the unknown strata with reasons', () => {
    for (const id of METRIC_SLOT_IDS) expect(md).toContain(`| ${id} |`);
    expect(md).toContain(
      'Photons: reference 4000 (the shipped slope photons of the estimate; calibrated arms: defaultPhotons of 3 workers), lower bound 2000',
    );
    expect(md).toMatch(/Predictions sha256 [0-9a-f]{64}/);
    expect(md).toContain('- low-dose: unknown.');
    expect(md).toContain('development (opened data, never validation)');
  });
  it('is concise', () => {
    expect(md.split('\n').length).toBeLessThan(120);
  });
});

describe('assignment and export slots (stage 1 step 10)', () => {
  const summary = (arm: string) => {
    const e = { n: 125, mean: 1, median: 1, p90: 2, worst: 3 };
    return {
      arm,
      family: 'estimate',
      tableVersion: 'v',
      targets: 125,
      candidates: 10,
      distinctRecipes: 9,
      outsideGamut: 4,
      outsideGamutThresholdDE00: 1.3,
      gamut: e,
      assignment: e,
      total: e,
    };
  };
  const attempt = (arm: string, ok: boolean) => ({
    arm,
    ok,
    failure: ok ? undefined : 'check_3mf.py failed: open edges',
    file: ok ? 'f.3mf' : null,
    bytes: ok ? 10 : null,
    sha256: ok ? 'a'.repeat(64) : null,
    check: ok ? 'OK' : null,
    checkWarnings: [],
    assignments: {},
    recipesHash: ok ? '1:1@1.0000' : null,
    guardChanged: ok ? 0 : null,
  });
  const withStep10 = () =>
    buildManifest({
      mode: 'test',
      commit: 'abc',
      pieces: [],
      arms: [arm(registeredE2c())],
      assignment: {
        targetsFile: 'list.json',
        targetsSha256: 'b'.repeat(64),
        arms: [summary('estimate'), summary('E0')],
        failed: [{ arm: 'calibrated', error: 'no table' }],
      },
      exports: {
        file: 'cube.3mf',
        attempts: [attempt('estimate', true), attempt('E0', false)],
      },
    });
  it('records the assignment errors and the failed-export count, valid against the schema', () => {
    const m = withStep10();
    expect(validateManifest(m)).toEqual([]);
    const by = (id: string) => m.slots.find((s) => s.id === id)!;
    expect(by('gamut-assignment-error').status).toBe('value');
    expect(by('reliability-failed-exports').value).toMatchObject({
      attempts: 2,
      failed: 1,
      failures: [{ arm: 'E0', reason: 'check_3mf.py failed: open edges' }],
    });
  });
  it('the report names both, with the failure and the arm that could not be assigned', () => {
    const md = renderReport(withStep10());
    expect(md).toContain('## Gamut and assignment error (dE00)');
    expect(md).toContain('| estimate | 125 | 4 (> 1.3) | 9 |');
    expect(md).toContain('calibrated: not assigned. no table');
    expect(md).toContain('2 exports (one per arm table), 1 failed');
    expect(md).toContain('FAILED: check_3mf.py failed: open edges');
  });
  it('the scores the plan lists as unknown stay unknown with a reason', () => {
    const m = withStep10();
    for (const id of [
      'target-to-print-error',
      'sliced-recipe-agreement',
      'calibrated-prediction-error',
    ]) {
      const s = m.slots.find((x) => x.id === id)!;
      expect(s.status).toBe('unknown');
      expect(s.reason!.length).toBeGreaterThan(20);
    }
  });
  it('without a run the two slots read unknown with a reason', () => {
    const m = buildManifest({
      mode: 'test',
      commit: 'abc',
      pieces: [],
      arms: [arm(registeredE2c())],
    });
    for (const id of ['gamut-assignment-error', 'reliability-failed-exports'])
      expect(m.slots.find((s) => s.id === id)!.status).toBe('unknown');
  });
});

describe('status, labels and the merged calibrated run (step 13)', () => {
  const base = {
    mode: 'test',
    commit: 'abc',
    pieces: [
      {
        piece: card,
        targets: built.targets,
        targetsSha256: built.targetsSha256,
        maskSha256: built.maskSha256,
      },
    ],
    arms: [arm(registeredE2c()), arm(scaled(1.2))],
  };
  const calManifest = JSON.stringify({
    commit: 'c0ffee1',
    status: 'descriptive repeatability',
    photonLevels: [2800],
    fitSearch: 'coord',
    runs: [
      {
        set: 'pairA',
        photons: 2800,
        status: 'ok',
        predictionsSha256: 'aa',
        msFitAndBake: 1000,
        predict: { api: 'predict-v1' },
      },
      {
        set: 'pairB',
        photons: 2800,
        status: 'ok',
        predictionsSha256: 'bb',
        msFitAndBake: 3000,
        predict: { api: 'predict-v1' },
      },
    ],
  });
  const calRep = JSON.stringify({
    'independent pairs, 2800 photons | pairA vs pairB': [1, 2, 3, 4],
    'Monte Carlo reference: x | pairA': [0, 0, 0, 0],
  });
  const withRun = () =>
    buildManifest({
      ...base,
      fitSearch: 'coord',
      calibratedRun: calibratedRunInput('d/run-x', calManifest, calRep),
    });

  it('derives the status block from the arms and the slots, and validates', () => {
    const m = withRun();
    expect(validateManifest(m)).toEqual([]);
    expect(m.status.arms.map((a) => a.arm)).toEqual(m.arms.map((a) => a.arm));
    expect(m.status.counts.slots).toBe(m.slots.length);
    expect(m.status.counts.unknown).toBe(
      m.slots.filter((x) => x.status === 'unknown').length,
    );
    expect(m.status.unknowns.map((u) => u.slot)).toContain(
      'target-to-print-error',
    );
    expect(m.status.calibratedRunMerged).toBe('d/run-x');
    expect(m.fitSearch).toBe('coord');
  });
  it('records the prediction configuration (stage 2 S0) in the manifest and the report', () => {
    const rec = {
      schema: 'prediction-config-v0',
      file: 'config/prediction-config-v0.json',
      sha256: 'a'.repeat(64),
      items: 24,
      open: ['estimate.photons'],
    };
    const m = buildManifest({ ...base, predictionConfig: rec });
    expect(m.predictionConfig).toEqual(rec);
    expect(validateManifest(m)).toEqual([]);
    expect(renderReport(m)).toContain(`sha256 ${rec.sha256}`);
    expect(
      validateManifest({
        ...m,
        predictionConfig: { ...rec, sha256: 'xyz' },
      }),
    ).not.toEqual([]);
  });
  it('merging a calibrated run fills the repeatability and fit-time slots but never the prediction error', () => {
    const m = withRun();
    const by = (id: string) => m.slots.find((x) => x.id === id)!;
    expect(by('repeatability-calibration').status).toBe('value');
    expect(by('cost-fit-time').status).toBe('value');
    expect(by('calibrated-prediction-error').status).toBe('unknown');
    expect(m.calibratedRun!.fitSearch).toBe('coord');
    expect(m.calibratedRun!.repeatability).toHaveLength(1);
    expect(m.calibratedRun!.repeatability[0].median).toBeCloseTo(2.5);
    const none = buildManifest(base);
    expect(
      none.slots.find((x) => x.id === 'repeatability-calibration')!.status,
    ).toBe('unknown');
    expect(none.status.calibratedRunMerged).toBeNull();
  });
  it('the report labels the card as opened development data and lists every slot with a value or a reason', () => {
    const md = renderReport(withRun());
    expect(md).toContain('opened development data, not a held-out score');
    expect(md).toContain('none of it is a validation or held-out result');
    for (const id of METRIC_SLOT_IDS) expect(md).toContain(`| ${id} | `);
    expect(md).toMatch(/\| target-to-print-error \| unknown \| .{20,}/);
    expect(md).toMatch(/\| prediction-error \| value \| .*median/);
    expect(md).toContain('## Calibrated run (merged, descriptive)');
  });
});
