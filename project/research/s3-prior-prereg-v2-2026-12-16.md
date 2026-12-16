# S3 v2 pre-declaration: converged fit, midpoint start, identifiability by profile (Dec 16 2026)

Declared before any run of the v2 sims (`app/sims/s3v2_*.ts`). Supersedes `s3-prior-prereg-2026-12-16.md` (v1); everything not changed here is as in v1 (model, data, folds, estimators, bootstrap, E1 against E2, σ_0 and ν_0).

## Why a rerun

The rerun is justified because the declared stop condition of v1 (non-convergence of the fit) fired, not because of the v1 numbers. In v1 every full and training fit used all iterations of its last LM round, and the E1-start and E2-start fits differed by rms 0.653 in ln μt against a seed sd of 0.147 (`s3-prior-results-2026-12-16.md`, marked superseded for this reason, otherwise unchanged). No v1 estimate is used to choose anything below. Data: the Prusa FITTING set only (read-stub test `app/tests/unit/s3.test.ts`, extended to the v2 files). The prior is not wired into the app or the config.

## 1. Convergence

- Fit: `lm`, 3 rounds; rounds 1 and 2 run 4 iterations each (the sample-size growth of v1, to reach the neighbourhood); the last round runs until the **predicted decrease** of the objective (the linear model's decrease for the step, objective 1/2 |r|², dE00 units) is **below the Monte Carlo sd of that objective**, with a **hard cap of 50 iterations** (a safety limit, not a tolerance). No `lmeb`, no prior rows.
- The objective's noise sd is measured at the accepted point before the last round: the objective is re-evaluated under **8** other photon seeds (observation seeds and albedo-inversion seeds both shifted; the albedo is re-inverted each time) and the sample sd is taken. It is measured again at the converged point and both are reported; the pre-round value is the tolerance used. The sd covers the Monte Carlo noise of the predictions at the planned photons and of the albedo inversion; it does not include measurement noise.
- A fit "converged" if the last round stopped on a tolerance (the predicted-decrease rule, or the existing step and gain tolerances of `levenbergMarquardt`) or stalled with no descent step in 12 dampings; "not converged" if it hit the cap. Stop reasons are counted per fit.
- **Start**: the midpoint of E1 and E2 in ln μt (grey, per material; equal to both where no TD is published). The box is μt0 × [1/32, 32] centred on that midpoint for EVERY start (so the start check changes only the start, not the box). The start check runs the E1 start and the E2 start as well (one seed each).
- **Primary fits**: full-data fit from the midpoint, seeds 20261501, 20261602, 20261703; start-check fits seed 20261501. Folds (24, each a training fit and a held-out fit) from the midpoint, seed 20261501, as in v1.
- **Start-check acceptance**, per identified (material, channel): |θ̂(E1 start) − θ̂(E2 start)| ≤ 3 √2 s, with s the seed sd of that channel. 3 is the level carried from the old rule; √2 because it is the difference of two runs. s is the **pooled** seed sd per channel (rms over the identified values of the per-value sample sd of the three primary seeds): a per-value sd has 2 degrees of freedom and can be small by chance. The count with the per-value sd is reported beside it.

## 2. Identifiability by profile

- For each (material, channel) the parameter ln μt is pinned at each bound of its box (lo and hi) in turn, all other parameters are refitted by the same fit (starting at the accepted point of the first primary fit), and the objective C = 1/2 rss is recorded.
- Noise scale s² = rss_opt / ν_opt of the first primary fit (misfit as noise; ν = 3 × non-pure rows − parameters). The 95 % profile interval is {C − C_opt ≤ χ²₁(0.95) / 2 × s²}: the likelihood-ratio statistic 2 (C − C_opt) / s² is asymptotically χ²₁, so the cut is C − C_opt = χ²₁(0.95) s² / 2, χ²₁(0.95) = 3.8415. The value is **unidentified** when the interval reaches a bound, i.e. C(bound) − C_opt ≤ that cut on either side. Assumption: the profile is unimodal on each side, so the bound value decides; one refit per side, not a grid.
- Unidentified values enter neither the DerSimonian-Laird estimate nor the bootstrap of that channel (also not the leave-one-out training estimates); counts and materials are reported per channel. No material list is used. Whether the dark materials are unidentified is an outcome. If they are, that supports handling black through L3 and the dose floor; that is a note, not a decision.
- The profile objective is measured on a refit with its own noise (tolerance above): the cut is far above that noise unless s² is tiny.

## 3. Estimators (unchanged choice)

DerSimonian-Laird primary (standard, uses the sampling variances), unweighted moment estimate secondary (the coverage text uses it; one line added to the open items of `coverage-criterion-2026-12-15.md` for S5). Bootstrap B = 10000, seed 2026121901 (material clusters; +1 products; +2, +3, +4 for the paired comparisons), 95 % percentile.

## 4. Leave-one-out calibration

LOO mean z² and the share |z| ≤ 1.96 are reported again as in v1. σ_p is NOT inflated here to repair any over-confidence; S5 decides any calibration factor.

## 5. Stop conditions

More than 3 identified values failing the start check; the Actions run failing twice; the derived tolerance needing the full 50 iterations in more than 2 primary fits (a primary fit that caps affects every material of it). In each case report. Runs: GitHub Actions `sim.yml` from main, stage A (fits and folds, one job per fit or fold group), stage B (one profile job per material, reading stage A's first primary fit), merge job with `s3v2_analyze.ts`. Provenance and sha256 as in v1. A plumbing smoke on palette 1 at 1500 photons was run locally before this commit; its numbers are discarded.
