# Simulation batches

Long simulations run on GitHub Actions, not on the dev machine (Maia, Dec 3: use GitHub's free processing).

1. Put the script in `app/sims/<name>.sim.ts` on a branch. Read the variant from environment variables and write results (JSON, logs) under `process.env.SIM_OUT`.
2. Push the branch and start `.github/workflows/sim.yml`:

   ```
   gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=<branch> \
     -f 'inputs[command]=npx vitest run -c sims/vitest.sims.config.ts sims/<name>.sim.ts' \
     -f 'inputs[variants]=["GEO=old","GEO=new"]' -f 'inputs[label]=<name>'
   ```

   Each variant runs as its own job, in parallel (4 cores each, 6 h max). For Python scripts, pass `inputs[python]=numpy scipy` and a `python3 ...` command.

3. Download the results: list `repos/.../actions/runs/<run_id>/artifacts`, then `gh api repos/.../actions/artifacts/<id>/zip > out.zip`.

Keep scripts deterministic (fixed seeds) so a rerun reproduces the numbers.

Sims are type-checked with the app (`npm run typecheck`, `tsconfig.sims.json`), so CI fails on a broken one. A file frozen by sha256, or one that needs removed code, is excluded there by name with its reason.

Scripts and sims of finished studies are not kept: they are in git history at commit `6855e68` (`git show 6855e68:app/sims/<name>.sim.ts > app/sims/<name>.sim.ts`, or check that commit out to run one with its libraries).

Sims of the removed v2 fit engine, joint photometric fit, GPU kernel and robust pipeline (`photon_count_fit`, `fit_*`, `joint_*`, `black_v_diag`, `gpu_*` and others) were removed on 2026-12-13 (consolidation step S1). Their code and their docs live at the git tag `archive/pre-consolidation-2026-12`; research notes under `project/` cite those paths.

## Job 1 chain (2B evaluation card, stage 2)

- `sims/job1_score.sim.ts` (library `src/lib/benchmark/job1Score.ts`): THE job-1 scorer, run once after the photos. It verifies the freeze manifest and every hash, refuses a rehearsal freeze, requires itself, the freeze and the plate folders to be committed and unmodified, refuses when `<freeze>/../score/job1_score.json` exists, reads the photos `A_*.dng` / `B_*.dng` through the app's card pipeline and the frozen scoring, and writes the `errors[arm][recipe][set][seed]` input of `scripts/job1_analysis.ts analyse`. Void unless committed before any job-1 photo exists.
- Since Amendment 5 (`project/calibration/photo-session-2026-12/preregistration.md`): `FREEZE_DIR` is `eval-2b/freeze-2`; the reading's files are pinned (`benchmark/job1ReaderPins.ts`).
- `sims/eval2b_final_plate.sim.ts` (library `src/lib/benchmark/finalPlate.ts`, assignment `evalPlate.ts`): the final plate from the freeze's `recipes-v2.json`: 3MF, `tools/check_3mf.py`, export template rules, headless slice and the stop rule (approved 3 h 47 m + 10 %). The provisional plate is `sims/eval2b_card_export.sim.ts`.
- `sims/job1_rehearsal.sim.ts`: the whole chain on synthetic data (synthetic S7 folder, intake, 60 smoke calibrations on Actions, freeze, plate, rendered plate photos with known noise, scorer, analysis). Writes only to a scratch folder; its summary is `project/rehearsals/job1-2026-12-21.md`. Stage `rel` runs on Actions with the calibrations, stage `chain` locally (header of the file).

## Stage 3C job 1 (see-through coupons)

- `sims/s3c_coupons_export.sim.ts`: the two plates' 3MFs and `assignment.json` (the PETG slots carry Bambu Studio's system preset "Bambu PETG Translucent @BBL P3C", snapshot `project/test-prints/s3c-job1/petg-translucent-p3c-preset.json` by `tools/studio_preset_snapshot.py`).
- `sims/s3c_hypotheses.sim.ts` + `sims/s3c_cancel_merge.sim.ts` (library `src/lib/benchmark/s3cCancel.ts`): the pre-freeze cancel check of the design's stop rule, on Actions with one job per filament (`ONLY=Clear THICKNESS=1,2,4,6,10`, `ONLY=Teal THICKNESS=1,2,3,4,6`) and the merge command; result `project/test-prints/s3c-job1/pre-freeze-cancel-check.md`. Not a frozen prediction.
- `sims/s3c_intake.sim.ts` (library `src/lib/calibration/s3c/s3cIntake.ts`, folder runner `sims/lib/s3cIntakeFolder.ts`): the coupon intake from the owner's photos and clicks; writes `project/test-prints/s3c-job1/measurements.json` only when complete; refuses a rehearsal manifest on the real path.
- `sims/s3c_intake_rehearsal.sim.ts` (`s3cSynth.ts`, `s3cCells.ts`, `s3cDecision.ts`): the rehearsal on synthetic renders, scratch output only; record `project/rehearsals/s3c-2026-12-21.md`.

## Evaluation print of any set (plan 3A.3)

- `sims/eval_rehearsal.sim.ts`: the whole chain for the 3A set on synthetic readings (card, three fit methods, mixes, plate, freeze, photos, score); env in its header. `FIT=full` takes about an hour.
- `sims/eval_score.sim.ts` (library `src/lib/benchmark/evalScore.ts`, freeze `evalFreeze.ts`, recipes and cards `evalSet.ts`): the once-only scorer of a frozen evaluation. Job 1 keeps its own files. Assumptions replaced: `project/research/s3a-tools-2026-12-26.md`.
