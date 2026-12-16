# lmeb: empirical-Bayes regularised LM, pre-declaration (Dec 2026)

Committed before any run. This reopens the fit-search question after the `lmmap` failure (`lmmap-predeclaration-2026-12.md`; that verdict stands). It is tied to an unmet gate: calibration repeatability (`repeatability-diagnosis-2026-12.md`). The Dec 13 card and the Dec 16 `lmmap` repeat-floor rerun are development data and are not used here.

## Candidate `lmeb` (`app/src/lib/lightmodel/calibrate.ts`)

Same as `lmmap` (residuals scaled to dE00 in Lab, ln μt, forward differences of 0.1, Nielsen damping, box μt0 × [1/32, 32], 2 rounds × 4 iterations, planned photons, final albedo polish), except for the objective:

    β‖r(θ)‖² + Σ_c α_c Σ_f (θ_fc − θ0_fc)²

implemented as prior rows √(α_c/β)·(θ_fc − θ0_fc).

- **α_c (one per channel):** fixed from the evidence estimate on the Prusa fitting set (below). Reason for per-channel values: the legacy start is grey, so the error of the start differs by channel, and saturated channels are weakly identified.
- **β per fit, evidence update after each round (MacKay 1992):**
  - A = βJᵀJ + diag(α);
  - γ = P − Σ_k α_k [A⁻¹]_kk;
  - β ← (N_eff − γ)/‖r‖².
  - N_eff = 3 × the number of non-pure observations in scope. Pure observations have zero residual by construction of the albedo inversion.
  - Starting value β0 = 3/PHOTO_NOISE_DE00².
- No other change, and no tuned constant.

## Evidence estimate of α_c (run A; fitting set only)

- Start: `rule: 'legacy'`. Fit seed 20011.
- Five outer iterations of {MAP fit with the current (α_c, β); then α_c ← γ_c / Σ_f(θ̂_fc − θ0_fc)², β as above}.
- γ_c = P_c − α_c Σ_{k∈c}[A⁻¹]_kk. Initial α_c = 1/(ln 2)².
- Output: JSON with α_c, β, the trajectory and the last relative change, committed with its hash before runs B and C.
- In run B, α_c is re-estimated inside each fold from that fold's training rows only.
- Never used: the Prusa holdout, the check print, the model test print, the TK prints, the Dec 13 card.

## Runs (from one commit; the SHA is recorded)

**B. Prusa fitting set.**

- Setting: `SET=prusa-fitting`, the existing row-disjoint folds 0–3, legacy start.
- Arms: `lmeb` and `coord`.
- Fit seeds 20011, 20112, 20213 for each fold and arm.
- Predictions at 20000 photons, seed 7.

**C. Synthetic test** (`e5.sim.ts`).

- `START=prior PHOTO=1.3`, realisations REAL = 3..8 (fresh).
- Fit seeds 20011 + 101 s, s = 0..2.
- Arms: `lmeb` (α_c from run A) and `coord`.
- Evaluation: every 48th recipe, 30000 photons, seed 9.
- Each fit is also evaluated at seed 10 to report the evaluation-noise floor.

## Criteria (all must pass; α = 0.05 one-sided; intersection-union test, Berger 1982)

- **D1.** Let e_i be the mean over seeds of row i's dE00, and d_i = e_i(lmeb) − e_i(coord) over the 121 rows. Statistic: the mean of d_i. Bootstrap: product-weight (Owen & Eckles 2012), Exp(1) weights per filament, B = 10000, RNG seed 2026121701. Pass if the 95th percentile of the bootstrap mean is below 0.
- **D2.** For each realisation, m = the mean over its fits and recipes of (dE00 to truth, lmeb) − (dE00 to truth, coord). Pass if a one-sided t with 5 df puts the upper bound below 0.
- **D3 (requirement).** Pooled fit-to-fit median of `lmeb` ≤ 2.36, from √2 × (release target 5 / 3): seed noise inflates the total error by at most 5.4 % at the release target if it stays ≤ T/3 (MC_SHARE convention, photonBudget.ts), and a pair of fits has √2 times the spread of one. Reported both raw and corrected for the evaluation floor; the raw value decides.
- **D4 (requirement).** Median fit time ≤ 90 s single-thread on the dev box (Dec 13, approved by the owner), with runner time scaled by `coord`'s factor in the same run.

## Outcome

**If all pass:**

- `lmeb` becomes the default.
- α_c from run A is committed with provenance.
- The Prusa holdout, check print and model test print are each scored once and reported as they come out. They are labelled not clean for the fit-search question, because they were stop conditions on Dec 13.
- The step 9 repeatability is rerun as a descriptive check.
- Predictions are pre-registered for the owner's next calibration.

**If any criterion fails:** nothing is tuned or rerun, the failure is reported, and `coord` stays.

**Cap:** at most one further fit-search selection on the Prusa fitting set before 1.0.

**Stated assumption (lead):** α_c is estimated around the legacy start, while the app starts from muPrior; the transfer is assumed to err towards a weaker prior.

**Also declared (descriptive only, no selection):** `lmeb` with anchored kernel input (anchor = the accepted point, ESS reported) on run C's seeds, to measure the Monte Carlo share of the seed spread.

**Unit tests:** a linear Gaussian case where the evidence fixed point recovers known α and β; parameter recovery as for `lm`.

**References:** MacKay (1992) Neural Comput. 4:415; Morris (1983) JASA 78:47; Efron (2010); Owen & Eckles (2012) Ann. Appl. Stat. 6:895; Berger (1982) Technometrics 24:295; Kleywegt et al. (2002); Sjöberg & Ljung (1995) Int. J. Control 62:1391.

## Results (Dec 16; appended after the runs, the declared text above is unchanged)

Run exactly as declared, once, nothing tuned or rerun. Code commit of runs B and C (both dispatched from main at one SHA): `f9e2796a571321db436f475feaeef51d4a5882bc`. Implementation commit: `7eb17f3` (merged as `30d4e17`).

**Run A** (Actions 49711986069, SHA `30d4e17`; `lmeb-runA/runA.json`, sha256 of the committed file `ebdc23822e517181348be34eebec23edf1c133df9ddbd53e14d4841d3888bf13`, of the artifact as downloaded `2e613aa26fad4e3d88c25e43b8b3be11618a8fa20424130743a7e92c315a33b5`; committed before B and C were dispatched). Prusa fitting set, all 121 rows, legacy start, seed 20011, five outer iterations:

| iteration | alpha_R | alpha_G | alpha_B | beta   |
| --------- | ------- | ------- | ------- | ------ |
| 1 (init)  | 2.081   | 2.081   | 2.081   | 0.0888 |
| 2         | 1.237   | 5.378   | 5.563   | 0.0856 |
| 3         | 1.156   | 6.647   | 6.458   | 0.0781 |
| 4         | 1.261   | 6.956   | 7.066   | 0.0800 |
| 5         | 1.320   | 6.689   | 7.089   | 0.0834 |
| output    | 1.1307  | 6.6376  | 6.9305  | 0.0834 |

Last relative change 0.144 (red channel; green 0.008, blue 0.022). The declaration states no convergence threshold; the iteration is a fixed five and reports the change, so the trajectory is reported and nothing was added. alpha_R wanders between 1.16 and 1.32 over iterations 3 to 5 (Monte Carlo noise of a fixed-seed fit at changing alpha, not a monotone drift). The estimate took 655 s on the runner.

**D1 (run B), FAIL.** Prusa fitting set, row-disjoint folds 0-3 (not filament-disjoint; every test filament also occurs in training), per-fold alpha_c estimated from the fold's training rows (seed 20011; per fold alpha_R 0.85-1.09, alpha_G 2.2-4.3, alpha_B 3.5-5.2, beta 0.085-0.112), seeds 20011/20112/20213, predictions at 20000 photons, seed 7. Per-row seed-mean dE00, 121 rows, 24 filaments: lmeb median 4.70 (mean 5.52, p90 9.43), coord median 4.78 (mean 5.48, p90 10.89). Mean of d_i = e_i(lmeb) - e_i(coord) is +0.045; product-weight bootstrap (Exp(1) per filament, row weight = product over its filaments, weighted mean, B = 10000, RNG mulberry32 seed 2026121701) 95th percentile +0.570. Needs below 0.

**D2 (run C), FAIL.** `START=prior PHOTO=1.3`, REAL = 3..8, seeds 20011 + 101 s, evaluation 30000 photons seed 9, every 48th recipe. m_r = -0.02, 0.43, 0.27, -0.11, 0.04, 0.46; mean +0.177; one-sided t upper bound (5 df, t = 2.015) +0.374. Needs below 0. Fit-to-truth median: lmeb 4.08 (p90 9.27), coord 4.15 (p90 9.02).

**D3 (requirement), pass.** Pooled fit-to-fit median of lmeb 0.93 raw (p90 1.94), limit 2.36; evaluation floor (same fit at evaluation seeds 9 and 10) median 0.56, corrected sqrt(raw^2 - floor^2) = 0.74 (the correction is this results note's formula, not declared; the raw value decides). coord: 3.33 (p90 7.81).

**D4 (requirement), pass on the pooled reading only.** coord fold 0 seed 20011: runner 88 s, dev box 127.7 s single thread, factor 1.458. lmeb fit time median 54 s on the runner over the 30 fits of B and C pooled (B 183 s, C 46 s), 78 s on the dev box. The declaration does not say over which fits the median is taken. On Prusa-sized fits alone (run B, 12 fits) the median is 183 s runner, 267 s dev-box-scaled, above 90 s; on Q4-sized fits alone 46 s, 67 s scaled. coord medians: B 100 s, C 34 s. Because D1 and D2 fail the verdict does not depend on this reading.

**Verdict: not all criteria pass, `lmeb` is not made the default, `coord` stays.** The locked sets (Prusa holdout, check print, model test print) were not scored, the step 9 repeatability was not rerun, no predictions were pre-registered, alpha_c is not set as a code constant (`LMEB_ALPHA` stays undefined; `search: 'lmeb'` needs `alpha`). Seed spread fell sharply (fit-to-fit median 0.93 against 3.33) but accuracy against truth and on held-out Prusa rows did not improve over `coord`. The fit-search cap stands: at most one further selection on the Prusa fitting set before 1.0.

**Descriptive only (anchored kernel input; no selection).** `lmeb` with the anchor at the accepted point of each round, on run C's seeds (18 fits): fit-to-fit median 1.35 (p90 2.92) against 0.93 unanchored (p90 1.94); fit-to-truth median 3.62 (p90 8.79). ESS share over the last round's evaluations: median 0.87 across fits, minimum 0.000 (a few evaluations collapse), minimum over all rounds 0.000. Fit time median 61 s on the runner. Anchoring did not reduce the seed spread here; low-ESS evaluations are one candidate reason, not tested. Anchor refreshed at the start of each LM round and fixed within it (the declaration says only "the accepted point").

Raw outputs: `project/research/lmeb-results/` (run B and C JSONs, `analysis-output.txt`), analysis script `app/sims/lmeb_analyze.mjs`. Actions runs: A 49711986069, B 49715066792, C 49715069159. Dev-box reference fit: one coord fit of fold 0 seed 20011, `SET=prusa-fitting FOLD=0 SEARCH=coord SEEDS=20011`.

**Doc correction (Dec 16).** The `prusa-fitting` folds (`bench.CV_FOLDS` strided over rows, `dump_locked.py`) are row-disjoint, not filament-disjoint: every filament of a test row also appears in training in all four folds. Material-disjoint folds of that set do not exist (`select_imagemap.py` and `benchV2Cv.ts` build their own filament-grouped folds). The wording "CV by filament" was corrected in `docs/standing-rules.md`, `docs/goals.md`, `coverage-criterion-2026-12-15.md` (step 5), `cardCoverage.ts` and the research notes that repeated it. This does not change the lmmap verdict.
