# After V1 is measured: fit on V1, predict V2 (exact steps)

Do these only after the V1 photos exist and the V2 photos are **not** to be looked at. The V2 windows are never read by the script; they are only predicted.

1. Measure the V1 windows from `V1_T` and `V1_F` (windows: `../windows.json`, piece `V1`, ids `F:skinK|skinW:<unit>:<loops>`, `T:tileK|tileW:<unit>:<tile index>`, references `F:pinLow|pinMid:<pin>` and `T:bareK|bareW:<unit>` of piece V1). Write the linear RAW readings (r, g, b per window, median or p30 as the window says) into `measured-V1.json`:

   ```json
   {
     "raw": true,
     "readings": {
       "F:skinK:0:1": [0.0213, 0.0801, 0.1500],
       "F:pinLow:1": [0.0211, 0.0210, 0.0215]
     }
   }
   ```

   Put every per-window value, with the normalisation method, into the ledger (`data/measurements/README.md`, `measurements.json`) in the same turn (measurement ledger rule). V1 readings only.

2. **Amended 2026-12-08 (numerics only, committed before any V1 fit; models, free parameters, starts, selection rule and stop rule unchanged).** Reason: the Dec 4 finding (`project/handoff-2026-12-04.md`) that fits at 4000 photons change predictions by a median of 2.7 to 6.5 dE00 between seeds, far above the 0.3 and 0.5 margins the V2 test decides on; and the cell route of the staged hybrid default ignores rLoop (the cell solver never reads `KernelInput.interfaces`) on exactly the K10W90 skins, which would bias G2. So all four variants use the plain kernel (`hybrid: false`), run locally on Maia's laptop instead of GitHub Actions (`RUN-LOCAL.md`, `run_local.sh`):
   - **Fit**: staged plain-kernel schedule (variant C of E3) whose final stage is `PHOTONS_FIT` (default 64 000): stages at PHOTONS_FIT/16, /4 and x1 with iteration caps 30, 12 and 6 (a stage ends after two rejected trials), E1 seed offsets.
   - **Two fit seeds** per variant (seedTag 1000 and 1001 on every observation's geometry). Each fit predicts V2 at `PHOTONS_FINAL` = 1 000 000 photons with the same prediction seeds (7 and 13).
   - **Noise rule**: a variant is accepted when the median over the V2 windows of the dE00 between the two seeds' predicted sample colours is at most 0.1. Otherwise `PHOTONS_FIT` of the failing variant is doubled and it is rerun (at most six rounds); every round is logged (`noise-log.json`, `rounds.log`).
   - **Committed predictions** (`predictions-P0r.json`, `-G0`, `-G1`, `-G2`) are the mean of the two seeds' predictions in linear values; the meta carries both seeds' fits and the seed spread. The G2-over-G1 rule uses the seed-mean V1 median (and the seed-mean rLoop and posterior sd).
   - Unchanged: the four variants and their free parameters and two starts (`app/sims/black_v_fit_predict.sim.ts` header), the selection rule below, the stop rule of plan 5.4.
   **Amended again 2026-12-09 (numerics only; committed before any V1 rerun; models, free parameters, starts, selection rule, noise rule and stop rule unchanged).** Reason: the first V1 fits (Maia's laptop, `PHOTONS_FIT` 64 000, V1 fit results only, no V2 value looked at) did not reach an optimum. Costs of the two starts: G1 seed 0: 425.93 and 408.66 (kept 408.66, deposit 0); G2 seed 0: 376.31 and 374.01 (rLoop 0.29 +- 0.041); G2 seed 1: 386.91 and 275.99 (rLoop 0.092 +- 0.012, deposit 0.0021). G2 nests G1 and G2 seed 1 ended near G1's space (small rLoop), yet G1's kept cost is 133 units higher; the two G2 seeds differ by 98 cost units, far beyond Monte Carlo noise; posterior sds differ by up to 9x between seeds. So those fits were not at an optimum and their sds are not usable. Cause (`app/src/lib/calibration/fitv2/lm.ts`): steps were clipped at the bounds with no active set; a stage that ended after two rejected trials was reported `converged`; the iteration caps 30, 12 and 6 ended G0's last stage while the cost still fell about 3 % per step; the shard recorded no cost. Changes:
   - **Optimiser** (shared with the app fit, same interface): projected steps with an active set (a bounded parameter whose gradient points outward is frozen, the rest re-solved); `converged` only when an accepted step lowers the cost by under 1e-3 relative, or the projected Newton decrement is under 1e-3 of the cost, or every variable is held at a bound by an outward gradient (or the noise stop, off here); rejects, the iteration cap and the time budget are reported as `stopReason` and leave `converged` false.
   - **Schedule**: the stage caps 30 and 12 stay, the final stage has a safety cap of 60 iterations and 8 rejects (logged when hit); stage 1 and 2 stop reasons are recorded.
   - **Shard** records the cost of each start, the kept cost, iterations and stop reason per stage, the active bounds and the correlation of the general terms. **Merge** flags (never changes the selection): cost(G1) <= cost(G0) + tol and cost(G2) <= cost(G1) + tol per seed (tol: the larger of 1 and the cost difference between the two seeds of either variant), and every fit `stopReason` converged.
   - **Runs**: on GitHub Actions (`sim.yml`, one job per shard, then the merge job), not on a laptop; `PMODE=check` verified the fix on SYNTH data first. Predictions of the rerun are not committed until the lead has reviewed them.
   **Amended again 2026-12-09b (numerics only; written and committed before any rerun; models, free parameters and their bounds, priors, the registered starts, the selection rule, the noise rule, the stop rule and the scoring are unchanged).** Reason: run 48266306605 (the fixed LM of a0c19b3) converged every fit, but into different local optima. Costs of the two registered starts per seed: G1 seed 0: 328.59 and 406.69, seed 1: 420.71 and 412.51; G2 seed 0: 361.20 and 338.21, seed 1: 273.66 and 341.11; the Monte Carlo sd of a cost is about 1. The cost surface on the real V1 data has several basins, so two starts do not find the global optimum. The standard answer is a multi-start global search (Latin hypercube or Sobol starts plus the problem's own warm starts, then a common-random-number comparison of the best endpoints), not more photons. Only numerics change; the amendment of 2026-12-09 (LM stopping rule) stays.
   - **Starts per variant**, one start per job (`PMODE=start VARIANT=<v> START=<tag>`), each the registered staged LM (stages PHOTONS_FIT/16, /4 and x1, caps 30, 12, 60 with 8 rejects) at `PHOTONS_FIT` 64 000, fit seed 0, no V2 prediction:
     - `reg0`, `reg1`: the registered starts (general terms at their floor, and at deposit 0.01 / rLoop 0.15; P0r and G0 have only `reg0`, the shipped model).
     - `warm0`, `warm1` (G1 and G2 only): nested warm starts. G1 from the selected G0 optimum (all its parameters, nuisance included) with deposit 0 and with deposit 0.01; G2 from the selected G1 optimum with rLoop 0 and with rLoop 0.15 (deposit kept).
     - `lhs0` ... `lhs7`: 8 points of one Latin hypercube (McKay, Beckman and Conover; mulberry32 seed 20261209, regenerated identically by every job) over the parameter bounds: deposit [0, 0.05] and rLoop [0.005, 0.5] (the registered hard bounds); ri, mut and alb over the registered prior mean +- 2 sd (ri also within its range 0.2 to 0.85; mut on the log scale, alb on the logit scale). Nuisance terms (gain, offset, sheen, paper) start at the prior centre. Helper: `app/src/lib/calibration/fitv2/multistart.ts` (unit tests beside it).
     - Totals: P0r 9, G0 9, G1 12, G2 12 starts. Each start records endpoint (all parameters, posterior sd), cost, cost sd, stopReason, stages. The model, its parameters, bounds, priors and the cost are those of the registered fit; the only code change to the fit engine is the opt-in option `startParams` (start vector by parameter key).
   - **Order** (nesting): P0r and G0 first, then G1, then G2, as separate dispatches; the warm starts need the selected G0 (G1) and G1 (G2) optimum.
   - **Selection**: the 3 lowest endpoints of a variant (by the 64k cost) are re-evaluated at `PHOTONS_FINAL` 1 000 000 photons with one common random-number seed (fit seed 0, seed offset 0, one pass, no fit), giving cost and its Monte Carlo sd (delta method, `costVariance`). The lowest 1M cost is the global optimum of the variant. It is **confirmed** when at least 2 independent starts (itself included) reach it: 1M cost within 2 sd of the best (sd of the difference of two costs) and every parameter within 1 sd of the best's value (the larger of the two 64k posterior sds). **If it is not confirmed, the programme reports it and goes no further** (no polish, no predictions).
   - **Noise rule** (applied to Monte Carlo noise only, as registered): the selected optimum is polished with fit seeds 0 and 1 (one stage at `PHOTONS_FIT`, same LM, `POLISH=1`), each predicts V2 at 1M, the predictions are the seed mean, accepted when the median seed spread over the V2 windows is <= 0.1 dE00; otherwise `PHOTONS_FIT` doubles (up to 6 rounds, polishing again from the same selected optimum). Stop and report if the rule still fails after round 2 or a round would exceed the job cap.
   - **Merge checks** (flag, never change the selection): cost(G1) <= cost(G0) + 2 sd and cost(G2) <= cost(G1) + 2 sd, both on the 1M common-seed costs of the selected optima (sd = root of the sum of the two cost variances); every polished fit `stopReason` converged; the optimum confirmed. The G2-over-G1 selection is the registered rule (rLoop > 2 sd and V1 median improvement >= 0.3) on the polished seed means.
   - **Runs**: GitHub Actions `sim.yml` (`input_runs` hands the earlier stage's artifacts to the next as `SIM_IN`). Predictions are not committed until the lead has reviewed them.
3. Collect `predictions-P0r.json`, `predictions-G0.json`, `predictions-G1.json`, `predictions-G2.json` (`$OUT/final/`) into this folder. Each has meta (variant, selected general model, fitted deposit and rLoop with posterior sd per seed, V1 median and p90, photons, seeds, seed spread, noise log, app commit) and the predictions for every V2 window.
4. Commit them with their sha256 in the commit message and the V1 measurements, **before any V2 window is measured**. Then, and only then, measure V2 and score once with the accept rules of plan 5.4 (stop rule: on V2, the general model median dE00 > max(P0r + 0.5, 5) on K10 C90 and K10 Y90 stops the programme before L is printed).

Pre-registered selection (V1 only, in the script header): all variants are fitted with the fit engine of the app on the V1 windows (`fitV2Sync`, raw photos, C, Y and W optics free, K frozen). P0r keeps the patch; G0 clears the dark role (no patch); G1 adds a shared deposit `d` (`general: { deposit: 'shared' }`, key `deposit`); G2 adds `rLoop` (`general.rLoop`; `rLayer` stays 0 at one layer height). G2 replaces G1 only if the fitted `rLoop` exceeds twice its posterior sd and the V1 median dE00 falls by at least 0.3; otherwise G1 is the general model. P0r is always written beside it. Photons: 4000 for the fit (the app default), 400 000 for the predictions.

## Status (2026-12-08): V1 measured (faces and tiles); fit pending

- `measured-V1.json` holds the 66 raw linear readings of V1 (34 face windows and pins from the primary front frame APC_0046, 32 tile and bare windows from the primary overhead frame APC_0043); nothing is excluded, the patch index is reported only. Ledger: `data/measurements/README.md`, "Print V piece V1 (2026-12-08)". The fit of step 2 reads this file.
- Measurement procedure, frozen for V2 (nothing here changes after the V2 photos arrive): `app/sims/black_v_measure.sim.ts` (clicks as `data/measurements/black_v/clicks_V1_*.json`), then `data/measurements/scripts/black_v/combine.py` (primary frame by the evenness rule, pair normalisation, patch index, no exclusion) and `ledger.py`; the rules and constants are in the docstring of `combine.py`. Readability gate of plate A'.

## V1 model-misfit diagnostics D1, D2, D3 (pre-registration, 2026-12-09)

Written and committed before any diagnostic value is computed. They diagnose only: no model, parameter, bound, prior, selection, noise-rule, stop-rule or scoring change. They read V1 data only. They run on the selected multi-start optimum (amendment 2026-12-09b) of the selected variant, after its merge output exists.

**Disclosure.** Dumping an old pre-multistart r1 G1 shard printed one stale V2 prediction row (`F:skinK:4:1`) and one V2 reference row. No V2 measurement was read. No V2 window, photo, measurement or prediction enters any diagnostic.

**Lead decisions.** D4 (bootstrap) is deferred: it runs only if D1's result is unsupported or borderline. D3 runs the core profiles only (G1 deposit, G2 deposit, G2 rLoop); the optics-parameter profiles are deferred.

**Inputs.**

- Fit residual = Lab difference / sigma (1.2 for faces, 1.5 for tiles), n = 144 rows plus prior rows; chi2 = 2 x cost (`app/sims/black_v_fit_predict.sim.ts`, `v3/observations.ts`, `lm.ts`).
- Per-frame readings in `data/measurements/black_v/V1_records.json` and `V1_{F,T}_APC_*.json`. F frames: 0046 (primary), 0045, 0037, 0036. T frames: 0043 (primary), 0044, 0035.

**D1, lack of fit against replicate noise.**

- Evaluate the selected optimum at 1M photons and apply the fit's residual function to each frame's readings.
- Per view and Lab component, fit REML r_wfc = mu_w + beta_f + e with Var e = sigma^2(frame, backing); Grubbs' estimators as a cross-check.
- Sigma_hat = primary sigma^2 + frame-offset variance (method of moments on beta_hat) + MC row variance.
- F = r' Sigma_hat^-1 r / (n - p_eff), p_eff = trace of the hat matrix including the prior rows, against F_0.95(n - p_eff, nu_hat), nu_hat by Satterthwaite.
- Report the Birge ratio and the Paule-Mandel tau. nu_hat <= 4 means unsupported (no verdict).

**D2, Gauss-Newton regression** of the scaled residuals (with prior rows) on [J, Z]: cluster-robust Wald test clustered by window (G = 48), F(q, 47), Holm at FWER 0.05. Seven blocks: depth index, backing K/W, depth x backing, unit (9 columns), K10W90 x depth, log PI, view F vs T.

**D3, profile likelihood** (core profiles only).

- Grid: the optimum +-1, 2, 3 posterior sd plus 9 points evenly over the bounds.
- Each point refitted from the optimum and from the nearest multistart endpoint, then a neighbour pass, keeping the lowest cost. A new opt-in `fixParams` in `FitV2Options` fixes a parameter (unit-tested: fixing at the optimum leaves the cost unchanged).
- Re-evaluate at 1M photons with common seeds 0 and 1.
- Threshold: Delta(2 x cost)/phi_hat > F_0.95(1, n - p_eff), or F_0.90 when the optimum is on a bound (Self-Liang). Decided only if clear by 1.645 sd of Delta, otherwise one rerun at 2x photons.
- Classes: identified / one-sided / flat / multimodal.

**Build.** `app/sims/black_v_diag.sim.ts` (modes resid, profile, reeval); Python in `data/measurements/scripts/black_v/diag/` with tests on synthetic inputs. Job count stays under about 200.

**Implementation notes (written with the code, before any real diagnostic value was computed; synthetic and smoke checks only).**

- V1 has 4 units (C, Y, W, K10W90), so the D2 unit block has 4 columns, not 9; the other blocks are as registered (1 column each). Clusters: 48 windows (24 faces, 24 tiles); the 3 Lab rows of a window are one cluster. The prior rows and the anchor row enter J and the projection but carry no Z and no cluster.
- D1 `p_eff` = sum over the 144 data rows of the hat diagonal of the full Jacobian (prior rows included); df = 144 - p_eff. nu_hat: Satterthwaite per row (REML df of its primary variance, F-1 for the frame offset), then matched to the mean of the plug-in statistic, nu_hat = 2m/(m-1), m = mean of nu_i/(nu_i-2) (the sum-of-independent-estimates form of Satterthwaite made the reference too tight on a synthetic null: 37 % false positives; this form gives about 9 %, `diag/test_diag.py`). Any nu_i <= 2 or nu_hat <= 4: unsupported. REML variances per (frame, backing) can hit zero with 12 windows per group; that gives nu_hat about 0 and "unsupported", as registered.
- D3 phi_hat = r'r / (n - p_eff) of the data rows (the squared Birge ratio of D1). Delta sd: 2 sqrt(sd_point^2 + sd_opt^2) per seed (conservative, the common seeds correlate the two costs), the two seeds treated as independent. Interval ends are linear interpolations of Delta between grid points.
- Jobs (sim.yml, `app/sims/black_v_diag.sim.ts`): resid x2 (G1, G2), reeval of the optimum x2, profile pass 1 and pass 2 one job per grid point (at most 15 points per parameter, 45 in all, each pass), reruns at 2x photons only for unclear points: under 120 jobs. The optimum itself is a grid point.
- Analysis: `python3 data/measurements/scripts/black_v/diag/run_diag.py` (numpy, scipy), tests `python3 -m pytest data/measurements/scripts/black_v/diag/test_diag.py`.
