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
