# Simulation batches

Long simulations run on GitHub Actions, not on the dev machine. How to write, dispatch, monitor and collect one: [`../../docs/workflows/simulations.md`](../../docs/workflows/simulations.md).

Keep scripts deterministic (fixed seeds) so a rerun reproduces the numbers.

Sims are type-checked with the app (`npm run typecheck`, `tsconfig.sims.json`), so CI fails on a broken one. A file frozen by sha256, or one that needs removed code, is excluded there by name with its reason.

Scripts and sims of finished studies are not kept: they are in git history at commit `6855e68` (`git show 6855e68:app/sims/<name>.sim.ts > app/sims/<name>.sim.ts`, or check that commit out to run one with its libraries).

Sims of the removed v2 fit engine, joint photometric fit, GPU kernel and robust pipeline (`photon_count_fit`, `fit_*`, `joint_*`, `black_v_diag`, `gpu_*` and others) and their docs are in history at commit `91152c9`; research notes under `project/` cite those paths.

## Job 1 chain (2B evaluation card, stage 2)

- `sims/job1_score.sim.ts` (library `src/lib/benchmark/job1Score.ts`): THE job-1 scorer, run once after the photos. It verifies the freeze manifest and every hash, refuses a rehearsal freeze, requires itself, the freeze and the plate folders to be committed and unmodified, refuses when `<freeze>/../score/job1_score.json` exists, reads the photos `A_*.dng` / `B_*.dng` through the app's card pipeline and the frozen scoring, and writes the `errors[arm][recipe][set][seed]` input of `scripts/job1_analysis.ts analyse`. Void unless committed before any job-1 photo exists.
- Since Amendment 5 (`project/calibration/photo-session-2026-12/preregistration.md`): `FREEZE_DIR` is `eval-2b/freeze-2`; the reading's files are pinned (`benchmark/job1ReaderPins.ts`).
- `sims/eval2b_final_plate.sim.ts` (library `src/lib/benchmark/finalPlate.ts`, assignment `evalPlate.ts`): the final plate from the freeze's `recipes-v2.json`: 3MF, `tools/check_3mf.py`, export template rules, headless slice and the stop rule (approved 3 h 47 m + 10 %). The provisional plate is `sims/eval2b_card_export.sim.ts`.
- `sims/job1_rehearsal.sim.ts`: the whole chain on synthetic data (synthetic S7 folder, intake, smoke calibrations on Actions, freeze, plate, rendered plate photos with known noise, scorer, analysis). Writes only to a scratch folder; its summary is `project/rehearsals/job1-2026-12-21.md`. Stage `rel` runs on Actions with the calibrations, stage `chain` locally (header of the file).

## Stage 3C job 1 (see-through coupons)

- `sims/s3c_coupons_export.sim.ts`: the two plates' 3MFs and `assignment.json` (the PETG slots carry Bambu Studio's system preset "Bambu PETG Translucent @BBL P3C", snapshot `project/test-prints/s3c-job1/petg-translucent-p3c-preset.json` by `tools/studio_preset_snapshot.py`).
- `sims/s3c_hypotheses.sim.ts` + `sims/s3c_cancel_merge.sim.ts` (library `src/lib/benchmark/s3cCancel.ts`): the pre-freeze cancel check of the design's stop rule, on Actions with one job per filament (`ONLY=Clear THICKNESS=1,2,4,6,10`, `ONLY=Teal THICKNESS=1,2,3,4,6`) and the merge command; result `project/test-prints/s3c-job1/pre-freeze-cancel-check.md`. Not a frozen prediction.
- `sims/s3c_intake.sim.ts` (library `src/lib/calibration/s3c/s3cIntake.ts`, folder runner `sims/lib/s3cIntakeFolder.ts`): the coupon intake from the owner's photos and clicks; writes `project/test-prints/s3c-job1/measurements.json` only when complete; refuses a rehearsal manifest on the real path.
- `sims/s3c_intake_rehearsal.sim.ts` (`s3cSynth.ts`, `s3cCells.ts`, `s3cDecision.ts`): the rehearsal on synthetic renders, scratch output only; record `project/rehearsals/s3c-2026-12-21.md`.

## Deterministic card fit (plan 3A.3, fit repair)

- The registered check of the repaired deterministic fit against today's: `project/research/detfit2-registration-2027-01.md`. Dispatch only after it is committed and reviewed.
  - `sims/fitdet-gate0.sim.ts` (E0; sets in `tests/helpers/detFitSets.ts`): the cell solver of `src/lib/lightmodel/detfit/` against the kernel at 12 million photons, one job per set (`SET=`).
  - `sims/fitdet-synthetic.sim.ts` (E1 to E6, `JOB=` a name of `REGISTERED.cardJobs`), `sims/fitdet-prusa.sim.ts` (P1, `FOLD=0..5`), `sims/fitdet-prusa-lofo.sim.ts` (P2, `PART=0..23`, one filament each), both D only. Library `sims/lib/fitdet.ts` (numbers, jobs, Prusa fitting-set reader, folds), `fitdetPrusaRun.ts` and `fitdetPool.ts` (D's rows on worker threads).
  - `sims/fitdet-analysis.sim.ts` (library `sims/lib/fitdetStats.ts`, tests `tests/fitdet/`): run locally over the downloaded outputs (`FITDET_IN=`, and the first check's part P as `FITDET_STORED=`), prints pass, fail or no verdict.
  - Rehearsals: `REHEARSE=1` (overrides by environment variable, no new truth numbers; invented rows instead of Prusa's).

## Evaluation print of any set (plan 3A.3)

- `sims/eval_rehearsal.sim.ts`: the whole chain for the 3A set on synthetic readings (card, the live fit, mixes, plate, freeze, photos, score); env in its header. Slow; run it on Actions.
- `sims/eval_score.sim.ts` (library `src/lib/benchmark/evalScore.ts`, freeze `evalFreeze.ts`, recipes and cards `evalSet.ts`): the once-only scorer of a frozen evaluation. Job 1 keeps its own files. Assumptions replaced: `project/research/s3a-tools-2026-12-26.md`.
