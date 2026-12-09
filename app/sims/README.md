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

## Photon count of the fit (`photon_count_fit.sim.ts`, step M2 of `project/research/gpu-acceleration.md`)

Fits the synthetic full plate v3 (truth seed 5, 128 observations, patch black model) three times per job, changing only the kernel seeds of the fit (an extra `seedTag` on each observation's geometry changes every seed; the fit code is untouched), and reports the spread between seeds of the fit parameters (relative sd) and of the held-out predictions (dE00 against the truth, and dE00 between the fits). Held-out = 40 recipes off the plate x wall, 30 degree roof, top, predicted at 40 000 photons with common seeds. Synthetic data only. One job per photon count; about 2 min per fit at 4000 photons on 4 cores, so the 40 000 job takes a few hours (6 h limit).

```
gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=main \
  -f 'inputs[command]=npx vitest run -c sims/vitest.sims.config.ts sims/photon_count_fit.sim.ts' \
  -f 'inputs[variants]=["PHOTONS=4000","PHOTONS=12000","PHOTONS=40000"]' -f 'inputs[label]=photon_count_fit' -f 'inputs[timeout]=360'
```

Results: `photon_count_fit_<PHOTONS>.json` (per-seed parameters, held-out dE00, spreads) and `.txt` (printed summary) in each job's artifact. Env knobs for a smoke test (`PHOTONS=500 SEEDS=2 TRUTH_PHOTONS=1000 HELD_PHOTONS=1000 HELD_RECIPES=4`, 100 s) are in the script header.

The photon-count summary now also has `paramAbsSd` (absolute sd between seeds of every fit parameter), `sheenAbsSd` (the near-zero sheen terms) and `paramRelSdExcludingSheen`; the relative-sd fields are unchanged.

## Fit methods study (`project/research/fit-methods-literature.md`)

- `fit_e0_roughness.sim.ts`: E0, roughness of the fixed-seed cost. Variants `POINT=prior|fit PHOTONS=4000|40000`.
- `fit_staged.sim.ts`: E1, retrospective approximation (opt-in `staged` option of the fit). One job per variant and truth: `VARIANT=A|B|C|Cp TRUTH=51..58`; scored by `node sims/fit_staged_accept.mjs <dir with the e1_*.json>` against the pre-registered rules.
  E1b adds `VARIANT=D|Dp` (stage 3 at 20 000 photons), truths 61..68; score with `ALIAS="D:C,Dp:Cp" node sims/fit_staged_accept.mjs <dir>` (A and B reruns included).

## Joint photometric fit (`joint_fit.sim.ts`, `jointFitLib.ts`, plan items 2 and 3 of `project/research/methods-audit-2026-12.md`)

Synthetic photos with KNOWN optics (a truth ModelV2 predicts every surface with the kernel, `v3/synth.ts` paints it under a random light field, glare, PSF, veil, bleed, jitter and noise, three frames per view). The sequential pipeline (`measureRobust` then `buildObservationsV3`, ratio-form fit) and the joint fit (`buildJointWindows`, `FitV2Options.joint`) read the same photos. Scores: parameter recovery against the truth, the Laplace intervals (|error| / sd) and the predictive dE00 of held-out recipes. The pre-registration (design seeds 101 to 108, the fresh `FAMILY_VALIDATION` on seeds 601 to 624, run once) is in the header of `joint_fit.sim.ts`.

```
gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=main \
  -f 'inputs[command]=npx vitest run -c sims/vitest.sims.config.ts sims/joint_fit.sim.ts' \
  -f 'inputs[variants]=["FAMILY=design S0=101 N=2","FAMILY=design S0=103 N=2"]' -f 'inputs[label]=joint_fit' -f 'inputs[timeout]=360'
```

Score the downloaded artifacts with `node sims/joint_fit_accept.mjs DIR [FAMILY]`. `joint_oracle.sim.ts` evaluates the joint model at the truth (the scene must be consistent with the model: dE00 at the noise level, weights near 1.7) and `joint_ideal.sim.ts` fits raw windows without a renderer.

## Print V model-misfit diagnostics (`black_v_diag.sim.ts`)

D1, D2, D3 of `project/test-prints/black-V/post-V1/README.md`; modes resid, grid, profile (PASS=1|2), reeval; header of the script has the inputs. They need `selected-<v>.json` and the `start-<v>-*.json` endpoints of the multi-start search (`input_runs`). Analysis in `data/measurements/scripts/black_v/diag/` (`run_diag.py`).

## GPU kernel (opt-in, `BACKEND=gpu`)

`FitV2Options.backend: 'gpu'` (default `'cpu'`) runs the photon kernel of `runFitV2` on WebGPU (`lightmodel/v2/gpu/`): the kernel runs of all observations of a pass are gathered into batches (`lightmodel/v2/backend.ts`, `predictObsGen`), queued on one command buffer with an on-device thread sum, and read back once per chunk. The adding-doubling and cell evaluations stay on the CPU. A startup self-test (two small runs against the CPU kernel) and a missing adapter fall back to the CPU with a console warning. A fixed seed gives the same result on a given backend, not across backends (the photons are shared out over different threads); never mix backends inside one fit. `fitV2Sync` is CPU only.

The V fit sims take env `BACKEND=gpu` (`black_v_fit_predict.sim.ts`, `black_v_diag.sim.ts`, via `sims/backendLib.ts`; Node needs the `webgpu` package, Metal on a Mac). In the sims a missing adapter is an error. `GPU_PPT` sets the photons per GPU thread (default 32). Console output is swallowed under Dawn: read the result JSON files. `PMODE=passtime` of `black_v_fit_predict.sim.ts` times one fit pass. Equivalence tools: `gpu_equiv.sim.ts` (z-test of every tally), `gpu_equiv_reps.sim.ts` and `gpu_equiv_xrep.sim.ts` (replicas; the latter uses the spread across replicas with a CPU-CPU control, the right test for the heavy-tailed score tallies).
