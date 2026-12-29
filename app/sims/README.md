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

Sims of the removed v2 fit engine, joint photometric fit, GPU kernel and robust pipeline (`photon_count_fit`, `fit_*`, `joint_*`, `black_v_diag`, `gpu_*` and others) were removed on 2026-12-13 (consolidation step S1). Their code and their docs live at the git tag `archive/pre-consolidation-2026-12`; research notes under `project/` cite those paths.

## Scripts and sims no document cites (stage 0 loose-ends audit, 2026-12-15)

These ten files are kept as reproducible diagnostics. A grep of the repo docs, `project/` and the workflows (at 2223abe) found no citation of any of them, so each line says what it reproduces; none supports a result in a results document. Run the `.sim.ts` files as in step 2 above, the scripts from `app/`.

- `scripts/sigma_b_dof.ts`: simulated degrees of freedom of the pooled median sigma_b^2 (`guards.ts pooledSigmaB`) against the closed form `pooledSigmaBDof`; the result (within 3 %) is in its header. Cited only in its own header.
- `scripts/rawImports.mjs`: node module hook that loads Vite `?raw` imports as strings and `?worker` imports as a throwing stub, so scripts that reach those modules run under tsx: `node --import tsx --import ./scripts/rawImports.mjs scripts/<script>.ts`. Cited only in its own header. It does not cope with `bake.ts` (its `?worker&inline` import still fails), which is why `defaultPhotons` lives in `bakeCore.ts`.
- `sims/ad_plate_check.sim.ts`: adding-doubling against the kernel on every unique prediction of the synthetic plate v3 (truth seed `TRUTH`), by route. Diagnostic for the stage 3 tops candidate; not cited.
- `sims/ad_surrogate_check.sim.ts`: the multi-fidelity surrogate `AD_lo(theta) + gap + G (theta - theta_s)` against the kernel at scaled `mu_t` and shifted albedo (s = 0.05, 0.1, 0.2). Same candidate; not cited.
- `sims/engine_gate.sim.ts`: the S0 equivalence gate of the consolidation plan, v2 engine running the v1 optics against the v1 kernel and the historical `recipes.json` (env `ANGLE`, `PHOTONS`, `SEEDS`). Names "consolidation-plan.md, section 6" in its header; that file is not in the tree.
- `sims/enginefit/crn.sim.ts`: common random numbers, the spread over seeds of a value against that of the difference of two nearby parameter values on one seed; supports fitting with a fixed seed. Not cited.
- `sims/enginefit/dump_locked.py`: dumps the locked-set rows of `tools/bench.py` (check print, model test print, Prusa holdout and fitting set with the CV folds) as JSON for `enginefit/locked.sim.ts`: `python3 sims/enginefit/dump_locked.py OUT.json`. Cited only by `locked.sim.ts` and its own header.
- `sims/fit_e2_accept.mjs`: scores experiment E2 by the rule pre-registered in `project/research/fit-methods-literature.md` (paired mean H - C and a bootstrap bound, or the 50 % wall-time clause): `node sims/fit_e2_accept.mjs DIR` over the `e2_<VARIANT>_<TRUTH>.json` files of the jobs. The research doc names the rule but not this script.
- `sims/refit/lockedScore.sim.ts`: the locked sets scored once through the built-in table as the bench's "Ours, calibrated" arm does (table grid read, other recipes simulated with 4000 photons, seed 7), all arms in one run (`ARMS` JSON). Locked-set rule: score once per change. Not cited.
- `sims/refit/slopes.sim.ts`: distance of the shipped table's slope columns (60, 30, 10 degrees) from the v1 kernel on the new optics, with the old optics as the noise reference (every 10th recipe, 20000 photons, seed 7); not applied. Not cited.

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

## The fit for untested sets (stage 2.5)

- `sims/lmmap_sets.sim.ts`: `lmmap` against the coordinate search on synthetic readings over noise seeds and truths, one job per `CASE` (`clear`, `main3a`, `partial`, `builtin`); env in its header.

## `lmmap_recalc.sim.ts`

The two checks before released calibrations are recalculated with `lmmap`
(`project/research/lmmap-recalc-prereg-2026-12-29.md`). `CASE=refit-builtin|refit-main3a|reader-all|reader-colours`,
`SEEDS` (default 8).
