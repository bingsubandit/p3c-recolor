// REHEARSAL of the whole job-1 chain on synthetic data (2B evaluation card, stage 2 S7 to S10), so the real run works the
// day the owner's photos arrive. Nothing here is a measurement, no real photo is read, and nothing is written under
// data/benchmark/production or to any real output path (the scratch folder is checked).
//
// Chain: synthetic S7 folder (rendered card photos on a dark background; pairA and pairB come from the committed targets-v4) -> buildCloth1 -> cloth1.json ->
// eval2b_calibrations.sim.ts with smoke photons (45 calibrations, on GitHub Actions) -> job1_freeze (runFreeze, smoke runs
// allowed, manifest marked `rehearsal`) -> `scripts/job1_analysis.ts freeze` (its R must equal the manifest's) -> the final
// plate (finalPlate.ts: check_3mf, template rules, slice and the stop rule when bambu-studio-cli is installed) ->
// synthetic plate photos rendered from the frozen predictions with KNOWN noise -> the scorer (job1Score.ts, rehearsal
// mode) -> `scripts/job1_analysis.ts analyse`. The truth of the synthetic plate is the PLANTED arm's own mean prediction
// (PLANTED, default lmmap). "Built to be best" is then decided WITHOUT photos by the ORACLE: the mean dE00 of each arm's
// frozen calibrations (24 seeded recipes) to that truth, on the scoring convention. An arm that is more repeatable than the
// planted one can be nearer the truth on average (the expected error contains the spread, Amendment 2 A2.3), so the oracle
// best need not be the planted arm; the check is that the analysis chooses the oracle best (and that arm is in the
// confidence set A). The planted arm, the oracle best, the chosen arm and A are printed.
//
// Two stages (env STAGE):
//   rel     one Actions job per (ARM x SET), run first: writes SIM_OUT/cloth1.json (from synthetic photos; every job
//           writes the same file). Then the same job runs eval2b_calibrations.sim.ts (see "Actions").
//   chain   local, after the 9 jobs' artifacts are in CAL_DIR: everything from the freeze to the analysis. SCRATCH is the
//           output folder (default a new folder under the system temp dir).
// Actions (from app/; 9 variants, one job each; about 10 minutes each on a runner):
//   gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=<branch> \
//     -f 'inputs[command]=STAGE=rel npx vitest run -c sims/vitest.sims.config.ts sims/job1_rehearsal.sim.ts && CAPTURES=$SIM_OUT/cloth1.json PHOTONS=300 SMOKE_FIT_PHOTONS=200 npx vitest run -c sims/vitest.sims.config.ts sims/eval2b_calibrations.sim.ts' \
//     -f 'inputs[variants]=["ARM=coord SET=pairA", ... every ARM x SET (pairA pairB cloth1) ...]' -f 'inputs[label]=job1-rehearsal'
// Local chain: CAL_DIR=<downloaded artifacts, flat> SCRATCH=<new folder> STAGE=chain \
//   npx vitest run -c sims/vitest.sims.config.ts sims/job1_rehearsal.sim.ts
import { execFileSync, execSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, it } from 'vitest';
import { decodePng, renderPlatePhotos } from '../tests/helpers/platePhoto';
import { syntheticCloth1 } from '../tests/helpers/cloth1';
import { buildFinalPlate } from '../src/lib/benchmark/finalPlate';
import {
  JOB1_FIT_SEEDS,
  JOB1_SEARCHES,
} from '../src/lib/benchmark/calibratedArm';
import { runFreeze } from '../src/lib/benchmark/job1Freeze';
import { runJob1Score, type PlateRecord } from '../src/lib/benchmark/job1Score';
import { rebuildCardPlan } from '../src/lib/calibration/card';
import { deltaE00, linToLab, type RGB } from '../src/lib/color';
import {
  CONVENTION_PRIMARY,
  LIN_FLOOR,
  relativeTo,
} from '../src/lib/benchmark/score';
import { BUILTIN_SET } from '../src/lib/filaments';

const ROOT = resolve(__dirname, '../..');
const APP = resolve(__dirname, '..');
const STAGE = process.env.STAGE ?? '';
/** The arm the synthetic truth is built from (not the incumbent, so an exact tie cannot hand it the choice). */
const PLANTED = (process.env.PLANTED ?? 'lmmap') as 'coord' | 'lmeb' | 'lmmap';
/** Known noise of the synthetic photos: sd of the reference-relative cell value, per channel, per photo and cell. */
const NOISE_SD = Number(process.env.NOISE_SD ?? 0.005);
const PHOTOS_PER_CARD = 3;
const PHOTO_SEED = 20261221;

/** The scratch folder must not be, or lie under, any real output path. */
function scratchOk(dir: string): string {
  const d = resolve(dir);
  const real = [
    resolve(ROOT, 'data/benchmark/production'),
    resolve(ROOT, 'project/test-prints'),
    resolve(ROOT, 'project/calibration'),
  ];
  for (const r of real)
    if (d === r || d.startsWith(`${r}/`))
      throw new Error(
        `${d} is a real output path: the rehearsal never writes there`,
      );
  return d;
}

const run = (args: string[]) =>
  execFileSync('npx', ['tsx', 'scripts/job1_analysis.ts', ...args], {
    cwd: APP,
    encoding: 'utf8',
  });

it.skipIf(STAGE !== 'rel')(
  'rehearsal stage rel: synthetic cloth photos through buildCloth1',
  () => {
    const out = resolve(process.env.SIM_OUT ?? 'rehearsal-out');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'cloth1.json'), syntheticCloth1());
  },
  900_000,
);

it.skipIf(STAGE !== 'chain')(
  'rehearsal stage chain: freeze, analysis freeze, plate, synthetic photos, scorer, analysis',
  async () => {
    expect(process.env.CAL_DIR, 'CAL_DIR is required').toBeTruthy();
    const calDir = resolve(process.env.CAL_DIR!);
    const scratch = scratchOk(
      process.env.SCRATCH ?? mkdtempSync(join(tmpdir(), 'job1-rehearsal-')),
    );
    mkdirSync(scratch, { recursive: true });
    const summary: Record<string, unknown> = {
      planted: PLANTED,
      noiseSd: NOISE_SD,
      photosPerCard: PHOTOS_PER_CARD,
    };

    // 1. the freeze (smoke calibrations allowed: marked rehearsal)
    const cloth1Text = readFileSync(join(calDir, 'cloth1.json'), 'utf8');
    const freezeDir = join(scratch, 'freeze');
    const f = await runFreeze({
      calDir,
      cloth1Text,
      targetsText: readFileSync(
        join(ROOT, 'data/benchmark/production/targets/dec13/targets-v4.json'),
        'utf8',
      ),
      outDir: freezeDir,
      recipesText: readFileSync(
        join(ROOT, 'data/benchmark/production/eval-2b/recipes-v1.json'),
        'utf8',
      ),
      calibratedListText: readFileSync(
        join(ROOT, 'data/benchmark/production/calibrated/recipes-v1.json'),
        'utf8',
      ),
      commit: execSync('git rev-parse HEAD', { cwd: ROOT }).toString().trim(),
      treeClean:
        execSync('git status --porcelain', { cwd: ROOT }).toString().length ===
        0,
      set: BUILTIN_SET,
      photons: Number(process.env.EST_PHOTONS ?? 300),
      allowSmoke: true,
      // FORCE_BLANK_TARGET=<0-based target>: the list runs out for it, its slot is a base-filament blank
      ...(process.env.FORCE_BLANK_TARGET
        ? { rehearsalForceBlankTarget: Number(process.env.FORCE_BLANK_TARGET) }
        : {}),
    });
    const manifest = JSON.parse(readFileSync(f.manifestFile, 'utf8'));
    summary.freeze = {
      files: f.files.length,
      failedCalibrations: manifest.failedCalibrations,
      slotsFilled: JSON.parse(
        readFileSync(join(freezeDir, 'recipes-v2.json'), 'utf8'),
      ).slots.filter((s: { c: unknown }) => s.c).length,
      rehearsal: manifest.rehearsal,
    };
    expect(manifest.rehearsal).toBe(true);

    // 2. `job1_analysis freeze` from the frozen predictions: its R must equal the manifest's
    const lins: Record<string, number[][][][]> = {
      coord: [],
      lmeb: [],
      lmmap: [],
    };
    const sets: string[] = manifest.captureSets.map(
      (s: { id: string }) => s.id,
    );
    for (const a of JOB1_SEARCHES)
      sets.forEach((_, si) => {
        lins[a][si] = JOB1_FIT_SEEDS.map(() => []);
      });
    for (const c of manifest.calibrations) {
      const p = JSON.parse(readFileSync(join(freezeDir, c.file), 'utf8'));
      lins[c.arm.replace('cal-', '')][sets.indexOf(c.set)][
        JOB1_FIT_SEEDS.indexOf(c.seed)
      ] = p.lin;
    }
    writeFileSync(
      join(scratch, 'freeze_in.json'),
      JSON.stringify({
        predictions: lins,
        seeded24: Array.from({ length: 24 }, (_, i) => i),
        dark: manifest.darkRecipesPrimary24,
      }),
    );
    run([
      'freeze',
      join(scratch, 'freeze_in.json'),
      join(scratch, 'freeze_out.json'),
    ]);
    const fr = JSON.parse(
      readFileSync(join(scratch, 'freeze_out.json'), 'utf8'),
    );
    expect(fr.R).toEqual(manifest.R);
    summary.analysisFreezeR = fr.R;

    // 3. the final plate: 3MF, check_3mf, template rules, slice and the stop rule
    const plateDir = join(scratch, 'plate');
    const plate = await buildFinalPlate({
      recipesV2Text: readFileSync(join(freezeDir, 'recipes-v2.json'), 'utf8'),
      outDir: plateDir,
      repoRoot: ROOT,
      cardSliceCheckScript: join(
        ROOT,
        'project/test-prints/card/card_slice_check.py',
      ),
      provisional3mf: join(
        ROOT,
        'project/test-prints/eval-2b-job1/p3c_eval2b_provisional.3mf',
      ),
    });
    // buildFinalPlate writes more than the fields the scorer reads (`PlateRecord`)
    const record = plate.record as PlateRecord & Record<string, unknown>;
    summary.plate = {
      check3mf: record.check3mf,
      templateRules: record.templateRules,
      stopRule: record.stopRule,
      slice: record.slice,
      splitSlot: record.splitSlot,
    };
    expect(plate.record.check3mf).toBe('OK');

    // 4. synthetic plate photos from the frozen predictions: truth = the planted arm's mean relative prediction
    const plans = {
      A: rebuildCardPlan(readFileSync(join(plateDir, 'plan_A.json'), 'utf8')),
      B: rebuildCardPlan(readFileSync(join(plateDir, 'plan_B.json'), 'utf8')),
    };
    const v2 = JSON.parse(
      readFileSync(join(freezeDir, 'recipes-v2.json'), 'utf8'),
    ) as {
      unseen: { c: number[]; r: number[] }[];
      repeats: { c: number[]; r: number[] }[];
      slots: { c: number[] | null; r: number[] | null }[];
    };
    const recipes = [
      ...v2.unseen,
      ...v2.repeats,
      ...v2.slots.filter((s) => s.c),
    ] as {
      c: number[];
      r: number[];
    }[];
    const keyOf = (c: number[], r: number[]) =>
      `${c.join('+')}@${r.map((x) => x.toFixed(4)).join('/')}`;
    const cellRecipe = (n: 'A' | 'B') =>
      plans[n].nubs
        .slice(0, plans[n].cells)
        .map((c) =>
          recipes.findIndex(
            (x) => keyOf(x.c, x.r) === keyOf(c.recipe.slots, c.recipe.ratios),
          ),
        );
    const idx = { A: cellRecipe('A'), B: cellRecipe('B') };
    const mine = manifest.calibrations.filter(
      (c: { arm: string }) => c.arm === `cal-${PLANTED}`,
    );
    const relTrue: [number, number, number][] = recipes.map((_, r) => {
      const acc = [0, 0, 0];
      for (const c of mine) {
        const p = JSON.parse(readFileSync(join(freezeDir, c.file), 'utf8'));
        for (let ch = 0; ch < 3; ch++)
          acc[ch] +=
            (p.lin[r][ch] - p.refK[ch]) /
            (p.refW[ch] - p.refK[ch]) /
            mine.length;
      }
      return acc as [number, number, number];
    });
    // the oracle: the noise-free expected error of each arm against this truth, from the frozen predictions alone
    const toLab = (rel: RGB) =>
      linToLab(
        [0, 1, 2].map((c) =>
          Math.max(
            LIN_FLOOR,
            rel[c] * (CONVENTION_PRIMARY.bW[c] - CONVENTION_PRIMARY.bK[c]) +
              CONVENTION_PRIMARY.bK[c],
          ),
        ) as RGB,
      );
    const oracle: Record<string, number> = {};
    for (const arm of JOB1_SEARCHES) {
      let sum = 0;
      let n = 0;
      for (const c of manifest.calibrations.filter(
        (x: { arm: string }) => x.arm === `cal-${arm}`,
      )) {
        const p = JSON.parse(readFileSync(join(freezeDir, c.file), 'utf8'));
        for (let r = 0; r < 24; r++) {
          const rel = relativeTo(p.lin[r], p.refK, p.refW)!;
          sum += deltaE00(toLab(rel), toLab(relTrue[r]));
          n++;
        }
      }
      oracle[arm] = sum / n;
    }
    const oracleBest = JOB1_SEARCHES.reduce((a, b) =>
      oracle[b] < oracle[a] ? b : a,
    );
    summary.oracle = { E: oracle, best: oracleBest };
    const photoDir = join(scratch, 'photos');
    mkdirSync(photoDir, { recursive: true });
    for (const p of renderPlatePhotos(plans, {
      rel: (card, i) => relTrue[idx[card][i]],
      noiseSd: NOISE_SD,
      photosPerCard: PHOTOS_PER_CARD,
      seed: PHOTO_SEED,
    }))
      writeFileSync(join(photoDir, p.name), p.bytes);

    // 5. the scorer, in rehearsal mode (the real scorer refuses a rehearsal freeze and a scratch folder)
    if (plate.record.stopRule.passed !== true) {
      // a slice time over the limit, or no slicer here: the scorer would refuse. Say so and score nothing.
      summary.scorer = `not run: stop rule ${String(plate.record.stopRule.passed)}`;
      writeFileSync(
        join(scratch, 'summary.json'),
        `${JSON.stringify(summary, null, 1)}\n`,
      );
      throw new Error(
        `the plate's stop rule did not pass: ${plate.record.stopRule.reason}`,
      );
    }
    const sc = runJob1Score({
      freezeDir,
      plateDir,
      photoDir,
      decode: decodePng,
      extensions: ['.png'],
      repoRoot: null,
      allowRehearsal: true,
    });
    summary.scorer = { resultSha256: sc.resultSha256 };
    // the once-only guard: a second run refuses
    expect(() =>
      runJob1Score({
        freezeDir,
        plateDir,
        photoDir,
        decode: decodePng,
        extensions: ['.png'],
        repoRoot: null,
        allowRehearsal: true,
      }),
    ).toThrow(/done once/);

    // 6. the analysis, by the script
    const analysisFile = join(scratch, 'analysis.json');
    run(['analyse', sc.analyseInputFile, analysisFile]);
    const an = JSON.parse(readFileSync(analysisFile, 'utf8'));
    run([
      'analyse',
      sc.analyseInputDark28File,
      join(scratch, 'analysis_dark28.json'),
    ]);
    const an28 = JSON.parse(
      readFileSync(join(scratch, 'analysis_dark28.json'), 'utf8'),
    );
    summary.analysis = {
      E: an.E,
      Emedian: an.Emedian,
      chosen: an.selection.chosen,
      set: an.selection.A,
      decidedBy: an.selection.decidedBy,
      U: an.selection.U,
      chosen28: an.selection28.chosen,
      chosenDark28Input: an28.selection.chosen,
      optimism: an.optimism,
      benefitShipped: an.benefitShipped,
    };
    writeFileSync(
      join(scratch, 'summary.json'),
      `${JSON.stringify(summary, null, 1)}\n`,
    );
    console.log(JSON.stringify(summary, null, 1));
    // the analysis must choose the oracle best, and keep the planted arm in the confidence set A
    console.log(
      `planted ${PLANTED}; oracle best ${oracleBest}; chosen ${an.selection.chosen}; A ${an.selection.A.join(',')}`,
    );
    expect(an.selection.chosen).toBe(oracleBest);
    expect(an.selection.A).toContain(oracleBest);
    // keep a copy of the summary where the Actions or the caller can collect it
    if (process.env.SIM_OUT) {
      mkdirSync(process.env.SIM_OUT, { recursive: true });
      copyFileSync(
        join(scratch, 'summary.json'),
        join(process.env.SIM_OUT, 'summary.json'),
      );
    }
  },
  3_600_000,
);
