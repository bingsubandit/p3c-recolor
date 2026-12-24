# S3 pre-declaration: material-disjoint empirical-Bayes prior on ln μt (Dec 16 2026)

Declared before any run of `app/sims/s3_prior.sim.ts` on the real data. Plan: `stage2-plan-2026-12-16.md` section 3 item 3, row S3, lead decisions L1 to L4; method source `coverage-criterion-2026-12-15.md` section 4.3 and step 5. This is an estimation (kind E), not a selection. Data: the Prusa FITTING set only (`data/benchmark/prusa/fitting-set.jsonl`, 24 materials, 121 mixes, and `filament-td.json`). Never read: the Prusa holdout, the check print, the model test print, the TK prints, the Dec 13 card, any sealed file. A read-stub test (`app/tests/unit/s3.test.ts`) fails if the S3 code asks for any other path or names another data set.

The prior is NOT wired into the app or the config here (S4b and S8 decide that).

## 1. Model and estimands

Per material f and channel c: y_fc = θ̂_fc − ln μ_est,f, with θ̂_fc the unregularised fitted ln μt and μ_est the estimate. Model y_fc = b_c + η_fc + e_fc, η ~ N(0, σ_p,c²), e_fc ~ N(0, v_fc), v_fc known (Morris 1983; DerSimonian and Laird 1986). Estimands: b_c, σ_p,c per channel, and σ_0, ν_0 for the coverage noise model (the scaled-inverse-χ² prior of coverage 4.1).

- **E2** = the production estimate: `muPrior(hex, published TD)` (4 materials have no published TD and take the default TD, so E1 = E2 there).
- **E1** = the same physics with TD masked for every material: `muPrior(hex, no TD)`.
- E1 and E2 share ONE fitted θ̂ (so they differ only in the subtracted constant); μ_est is grey, the channel differences come from the fit.

## 2. The fit, and why

- **Search `lm`**, `lmRounds` 3 and `lmIters` 4 (the plan's "lm with 12 iterations", the sample-size growth of `leastSquares.ts`: photon target halves per round, last round at `fitTarget`), planned photons, no prior rows, box and tolerances as in the shipped code. No `lmeb`, no `lmmap`.
- **Why lm and not coord × 5 seeds**: the moment estimator needs the sampling variance v_fc of θ̂_fc. `lm` already builds the Jacobian; the Gauss-Newton information at its accepted point gives Var(θ̂) = s² (JᵀJ)⁻¹ with s² = RSS/ν (misfit-as-noise, ν = 3 × non-pure rows − parameters, pure cells exact; Seber and Wild; coverage 4.1). `coord` gives no covariance, and 5 seeds would give only the seed spread, not the sampling variance, at 5 times the cost. The diagnostic is the new `FitOptions.laplace` of `calibrate.ts` (additive: the fit is bitwise unchanged without it, tested).
- **Start**: the production estimate E2 (`modelFromSet`, engine kernel, BAKE_TARGET 1.1, TD where published). The albedo is re-inverted from each material's own solo cell (as every fit does). Start dependence is checked by one full fit started from E1 (section 8).
- Observations: every solo and mix at 90 degrees, measured Lab to linear RGB, absolute (as the Prusa sets are used elsewhere); slots ascending.
- **Convergence** of a fit: the last LM round stopped on a tolerance before its iteration cap (`iterations < maxIter`). **Per material**: usable in channel c iff its ln μt is not on a bound of the box μt0 × [1/32, 32], JᵀJ is positive definite there, and v_fc is finite and positive.
- Photons are planned, so seeds enter only through the observation seeds (`seed + 7 i`).

## 3. Runs (GitHub Actions, `sim.yml`, dispatched from main; one job per group)

- **full**: joint fit on all 121 mixes plus the 24 solos, E2 start, seeds 20261216, 20261317, 20261418; θ̂ = mean over the 3 seeds, v = mean Laplace variance + (sample variance over seeds)/3 (the seed term is the Monte Carlo share of the fit). Plus one fit from the E1 start, seed 20261216.
- **fold m** (24 folds, leave one material out, in 6 jobs of 4): remove every mix containing m; drop the solo of m and of any material left with no mix (an orphan: Pristine White removes Marble Grey; no other fold has one). Training fit with seed 20261216 gives θ̂^(−m) and v for the other materials. Held-out fit: m alone is fitted on its own mixes and solo with every other material fixed at its training value (an orphan's albedo is inverted from its own solo), so θ̂_m is out of sample for the moment estimates of that fold; v_m uses the training s².
- Plumbing smoke on palette 1 at 1500 photons, 2 × 2 iterations was run once locally before this commit; its numbers are discarded and not reported.

## 4. Estimators and intervals

- **Primary (declared)**: DerSimonian and Laird method of moments per channel: w = 1/v, Q = Σ w (y − ȳ_w)², τ² = max(0, (Q − (k − 1)) / (Σw − Σw²/Σw)), b̂ = Σ w* y / Σ w*, w* = 1/(τ² + v); σ̂_p = √τ². Precision-weighted because v spans orders of magnitude (weakly determined materials such as black).
- **Secondary, reported beside it**: the plain moment estimate of the coverage write-up (mean of y; variance of y minus mean v, truncated at 0). The plan says "Morris and DerSimonian-Laird"; the coverage text describes the unweighted one; both are given, the weighted one is the declared primary.
- **Groups**: all usable materials, and the materials with a published TD (where E1 and E2 differ).
- **Bootstrap CI**: percentile, 95 %, B = 10000 resamples of materials (each material its own cluster), mulberry32 seed 2026121801. Sensitivity: the same over products (same product in several palettes is one cluster, 18 clusters), seed 2026121802. The share of replicates truncated at τ² = 0 is reported.
- **Leave-one-material-out check**: per fold the same estimator on the training materials gives b̂^(−m), τ̂²^(−m); for the held-out m, z = (y_m − b̂^(−m)) / √(τ̂²^(−m) + v_m + se²(b̂^(−m))). Reported: mean z², the share |z| ≤ 1.96, the range of b̂^(−m) and σ̂_p^(−m) over folds.

## 5. E1 against E2

Per channel, over the materials with a published TD (20) and, separately, all usable materials: the paired difference E1 − E2 of the mean squared held-out log error, plain (y_m²) and shifted ((y_m − b̂^(−m))²), with bootstrap CI over materials (seeds 2026121803 to 2026121805), and the same on the full-fit y. Medians of |y| are given. There is no decision rule and nothing is selected here (S4b owns the rule on dE00); these are parameter-space descriptions.

## 6. σ_0, ν_0

σ_0² = RSS/ν of the full fit, averaged over the 3 seeds (residuals in dE00, ν = 3 × 121 minus 72 parameters minus 0 for the pure cells = nominal). ν_0 is the nominal ν of that fit, stated as an assumption: it counts the residuals as independent, which overstates the prior strength if the misfit is clustered. Reported beside it: σ per palette with its ν and Bartlett's homogeneity test over the 4 palettes (a significant test says the nominal ν_0 is too large). Pure-cell inversion noise is not in v (the pure cell is treated as exact), so σ̂_p is, if anything, too large.

## 7. Provenance

Each result file carries the commit, the run id, the seeds, the sha256 of the canonical JSON of the declared constants (`S3_CONFIG` in `s3Data.ts`) and the sha256 of `config/prediction-config-v0.json`; the committed result JSON gets its own sha256 in the results document.

## 8. Stop conditions

A fit that does not converge for more than 2 materials; a failed run twice; an ambiguous choice that changes the result. In each case report. Reported always: counts of LM-not-converged fits, materials on a bound or singular per fit, the unusable materials per channel, the start check (rms of the difference of ln μt between the E1-start and E2-start fits against the seed sd).

## 9. Not done here

Scoring on any holdout or test set; changing coverage code or the config; S4a, S4b; opening any sealed file.
