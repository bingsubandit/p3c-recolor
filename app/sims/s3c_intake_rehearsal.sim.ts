// Stage 3C job 1: REHEARSAL of the coupon intake on synthetic renders (Dec 21 2026). Nothing here is a measurement and no real
// photo, sealed or locked file is read. Plants a truth (the cell AF of the 2 x 2 at a known index n, absorption scales and
// diffuser reflectance r_d), renders sessions of photos from the forward model with noise (`s3cSynth.ts`), runs the intake
// (`s3cIntake.ts`), then `estimateClear` on the measured clear coupons and the DRAFT 2 x 2 decision rule
// (`s3cDecision.ts`), and checks that both recover what was planted. Output goes to a scratch folder only: OUT is required and
// refused under project/ or data/; the intake itself refuses a rehearsal manifest on the real path.
// Run (from app/): OUT=<scratch dir> [PHOTONS=1500] [SEED=3] \
//   npx vitest run -c sims/vitest.sims.config.ts sims/s3c_intake_rehearsal.sim.ts
import { expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import { createCellPredictor } from '../src/lib/benchmark/s3cCells';
import { decide, type DObs } from '../src/lib/benchmark/s3cDecision';
import {
  clearTransmittance,
  estimateClear,
  type ClearCoupon,
} from '../src/lib/lightmodel/v2/indexEstimator';
import {
  REAL_MEASUREMENTS_PATH,
  layoutFromAssignment,
  runIntake,
  type Manifest,
} from '../src/lib/calibration/s3c/s3cIntake';
import { runIntakeFolder } from './lib/s3cIntakeFolder';
import {
  makeSession,
  type SynthTruth,
} from '../src/lib/calibration/s3c/s3cSynth';

const ROOT = resolve(__dirname, '../..');
const APERTURE = { window: 12, gap: 1.2 };
const PLANT = { n: 1.54, sClear: 0.12, sTeal: 1.6, rd: 0.62 };

it('s3c intake rehearsal on synthetic renders', () => {
  const outEnv = process.env.OUT;
  if (!outEnv) throw new Error('OUT (a scratch folder) is required');
  const out = resolve(outEnv);
  const r = relative(ROOT, out);
  if (!r.startsWith('..') && !r.startsWith('/'))
    throw new Error('refused: a rehearsal writes outside the repository only');
  mkdirSync(out, { recursive: true });
  const photons = Number(process.env.PHOTONS ?? 1500);
  const seed = Number(process.env.SEED ?? 3);
  const prov = JSON.parse(
    readFileSync(
      join(ROOT, 'project/test-prints/s3c-job1/filament-provenance.json'),
      'utf8',
    ),
  ) as { filaments: { owner: string; published: { hex: string } | null }[] };
  const hexOf = (w: string) =>
    prov.filaments.find((f) => f.owner.includes(w))!.published!.hex;
  const rd: RGB = [PLANT.rd, PLANT.rd, PLANT.rd];
  const predict = createCellPredictor({
    photons,
    seeds: [11],
    aperture: APERTURE,
    rd,
    clearHex: hexOf('Clear'),
    tealHex: hexOf('Teal'),
  });
  const layout = layoutFromAssignment(
    JSON.parse(
      readFileSync(
        join(ROOT, 'project/test-prints/s3c-job1/assignment.json'),
        'utf8',
      ),
    ),
  );
  const tile = (name: string) => layout.coupons.find((c) => c.name === name)!;
  const matOf = (name: string): 'clear' | 'teal' | 'mist' =>
    name.includes('clear PETG')
      ? 'clear'
      : name.includes('teal PETG')
        ? 'teal'
        : 'mist';
  const planted = (mat: 'clear' | 'teal') => ({
    n: PLANT.n,
    s: mat === 'clear' ? PLANT.sClear : PLANT.sTeal,
  });
  const mkObs = (name: string, bg: DObs['bg']): DObs => {
    const c = tile(name);
    return {
      id: `${name}/${bg}`,
      material: matOf(name) as 'clear' | 'teal',
      thicknessMm: c.thicknessMm,
      bg,
      role: c.role === 'reserved' ? 'reserved' : 'fit',
      value: [0, 0, 0],
    };
  };
  // the planted truth: the AF cell at the planted parameters; clear backlit from the oracle that `estimateClear` inverts
  const truth: SynthTruth = {
    refl: (name, over) => {
      const m = matOf(name);
      if (m === 'mist') {
        const t = tile(name).thicknessMm;
        const b = over === 'K' ? 0.03 : 0.3;
        return [b + 0.02 * t, b + 0.018 * t, b + 0.016 * t];
      }
      return predict('AF', planted(m), mkObs(name, over === 'K' ? 'K' : 'W'));
    },
    T: (name) => {
      const m = matOf(name);
      const t = tile(name).thicknessMm;
      if (m === 'mist')
        return [Math.exp(-0.7 * t), Math.exp(-0.75 * t), Math.exp(-0.8 * t)];
      if (m === 'clear') {
        const T = clearTransmittance(PLANT.n, PLANT.sClear, {
          thicknessMm: t,
          rd: PLANT.rd,
          aperture: APERTURE,
        });
        return [T, T, T];
      }
      return predict('AF', planted(m), mkObs(name, 'T'));
    },
    rd,
  };
  const session = makeSession(layout, truth, { seed }, true);
  const m = runIntake(
    session.manifest,
    (p) => session.images.get(p.id)!,
    layout,
    {
      reservedUnlock: 'rehearsal',
    },
  );
  // 1. the intake against the planted values
  let maxT = 0,
    maxDE = 0;
  const worst: Record<string, number> = {};
  for (const c of m.coupons) {
    if (c.status !== 'read') continue;
    for (const o of ['K', 'W'] as const) {
      const got = c.reflected!.over[o]!.lin;
      const d = deltaE00(linToLab(got), linToLab(truth.refl(c.name, o)));
      maxDE = Math.max(maxDE, d);
      worst[`${c.name}/${o}`] = d;
    }
    const T = truth.T(c.name);
    c.backlit!.T.forEach((v, k) => {
      if (v !== null) maxT = Math.max(maxT, Math.abs(v - T[k]));
    });
  }
  const rdErr = Math.max(...m.rd!.rd.map((v) => Math.abs(v - PLANT.rd)));
  // 2. estimateClear on the measured clear fit coupons
  const sdT =
    (m.sigmaRep.T[0] + m.sigmaRep.T[1] + m.sigmaRep.T[2]) / 3 / Math.SQRT2;
  const rdMeas = (m.rd!.rd[0] + m.rd!.rd[1] + m.rd!.rd[2]) / 3;
  const clearCoupons: ClearCoupon[] = m.coupons
    .filter(
      (c) =>
        c.name.includes('clear PETG') &&
        c.status === 'read' &&
        c.role === 'fit',
    )
    .map((c) => ({
      split: 'fit' as const,
      y: (c.backlit!.T[0]! + c.backlit!.T[1]! + c.backlit!.T[2]!) / 3,
      sd: Math.max(sdT, 0.002),
      thicknessMm: c.thicknessMm,
      rd: rdMeas,
      aperture: APERTURE,
    }));
  const est = estimateClear(clearCoupons);
  // 3. the DRAFT decision rule on the measured observations
  const obs: DObs[] = [];
  for (const c of m.coupons) {
    const mat = matOf(c.name);
    if (mat === 'mist' || c.status !== 'read') continue;
    const role = c.role === 'reserved' ? 'reserved' : 'fit';
    for (const o of ['K', 'W'] as const)
      obs.push({ ...mkObs(c.name, o), role, value: c.reflected!.over[o]!.lin });
    obs.push({ ...mkObs(c.name, 'T'), role, value: c.backlit!.T as RGB });
  }
  const dec = decide(obs, { n: est.n, s: est.s }, predict);
  const summary = {
    rehearsal: true,
    photons,
    seed,
    planted: PLANT,
    intake: {
      photos: session.manifest.photos.length,
      complete: m.complete,
      reshoot: Object.keys(m.reshoot).length,
      problems: m.problems,
      coupons: m.coupons.length,
      read: m.coupons.filter((c) => c.status === 'read').length,
      lockedOrIncomplete: m.coupons.filter((c) => c.status !== 'read').length,
      maxAbsErrorT: maxT,
      maxDE00Reflected: maxDE,
      worstReflected: Object.entries(worst)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3),
      rdAbsError: rdErr,
      rdMeasured: m.rd!.rd,
      rdSigma: m.rd!.sigmaRd,
      kStray: m.rd!.kStray,
      sigmaRep: m.sigmaRep,
      checksFailed: m.checks.filter((c) => !c.pass).length,
    },
    estimateClear: {
      n: est.n,
      seN: est.seN,
      s: est.s,
      seS: est.seS,
      corr: est.corr,
      singular: est.singular,
      atBound: est.atBound,
      nDeviationInSe: Math.abs(est.n - PLANT.n) / est.seN,
      sDeviationInSe: Math.abs(est.s - PLANT.sClear) / est.seS,
      chi2: est.chi2,
      dof: est.dof,
    },
    decision: {
      dropped: dec.dropped,
      chosen: dec.chosen,
      second: dec.second,
      E: Object.fromEntries(
        Object.entries(dec.cells).map(([k, v]) => [k, v.E]),
      ),
      afTealScale: dec.cells.AF.params.teal.s,
      afAtBound: dec.cells.AF.atBound,
    },
  };
  writeFileSync(
    join(out, 'rehearsal-summary.json'),
    JSON.stringify(summary, null, 1),
  );
  writeFileSync(join(out, 'rehearsal-measurements.json'), JSON.stringify(m));
  // the real-path guard on a rehearsal manifest, end to end through the folder runner
  const dir = mkdtempSync(join(tmpdir(), 's3c-refuse-'));
  const man: Manifest = {
    schema: 's3c-intake-manifest-v1',
    rehearsal: true,
    photos: [],
  };
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(man));
  expect(() =>
    runIntakeFolder({
      dir,
      root: ROOT,
      out: join(ROOT, REAL_MEASUREMENTS_PATH),
    }),
  ).toThrow(/rehearsal/);
  // what the rehearsal must recover
  expect(m.problems).toEqual([]);
  expect(m.complete).toBe(true);
  expect(maxT).toBeLessThan(0.02);
  expect(rdErr).toBeLessThan(0.02);
  expect(summary.estimateClear.nDeviationInSe).toBeLessThan(3);
  expect(summary.estimateClear.sDeviationInSe).toBeLessThan(3);
  expect(dec.chosen).toBe('AF');
}, 3_600_000);
