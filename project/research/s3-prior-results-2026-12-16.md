# S3 results: material-disjoint empirical-Bayes prior (Dec 16 2026)

**Superseded** by the v2 pre-declaration (`s3-prior-prereg-v2-2026-12-16.md`): the declared stop condition (non-convergence) fired; this document is otherwise unchanged.

Run exactly as declared in `s3-prior-prereg-2026-12-16.md`, once, nothing tuned or rerun. Code commit `fde891951c3c2be424e0a3e189eeb1d21242f58e`, Actions run 49745137386 (7 jobs plus merge, all success), CI on that commit green (run 49744971222). Result `s3-prior/s3_result.json`, sha256 of the committed (sudsy-formatted) file `68eb61bf61e21123af6a67b412c25860e22e9532be0b0e0c119e4dbd657512ed`, of the artifact as downloaded `d1c6ac084a5b2d0ab390daa63ebfe2aa82d81ca0c6779d2f03f786decdded3d9` (all shard hashes: `s3-prior/SHA256SUMS.txt` committed form, `SHA256SUMS-as-downloaded.txt` raw); config sha256 `da2da6fa66502b496f9a7d34e1cc794f7b869adb5b510862d5f2e04767f36930`, prediction-config file sha256 `de1bfcf471ae9710c936e24f4fbc3d589e677e4701c0de09b6c0b72d537f6888`. Prusa fitting set only; no other data read (read-stub test `app/tests/unit/s3.test.ts`). The prior is not wired into the app or the config.

## Verdict: the stop condition of the step fired, so these numbers are not adoptable

The declared fit (`lm`, 3 rounds x 4 iterations) is not a converged fit.

- **Iteration cap**: the last LM round used all 4 iterations in every full-data fit (3 of 3), every training fit (24 of 24) and the start check (1 of 1); 11 of 24 held-out fits also hit the cap. By the declared rule (stop on a tolerance before the cap) none of the multi-material fits converged.
- **Start dependence** (the declared check): the fit started from E1 against the fit started from E2, same seed, 72 (material, channel) values: rms difference of ln μt **0.653**, max **2.094**, against a seed sd of 0.147 (rms). 27 of 72 differ by more than 0.3. The large differences are the dark materials (ln μt difference, R/G/B): Galaxy Black 1.00/1.80/2.09, Jet Black (palette 2) 1.32/1.42/1.91, Jet Black (palette 1) 1.85/1.56/1.69, Gentleman's Grey 0.09/0.58/1.02. The objective is flat in those directions, so 12 iterations leave the fit near its start. The Laplace variance there is a local curvature value and understates this.
- No material is on a box bound and every JᵀJ was positive definite (0 materials at bound or singular in all 3 + 1 + 24 + 24 fits), so the failure is slow, start-dependent convergence in flat directions, not a singular design.

Consequences. (1) Every y is relative to a θ̂ that was started at E2, so E2 is favoured by construction for the weakly identified (dark) materials: y(E2) of the four dark materials above is small (about 0.0 to 0.6 in absolute value) while their E1-start fit moved by up to 2. The E1 against E2 table below is therefore biased in E2's favour and must not be read as the value of TD. (2) σ̂_p(E2) is too small for the same reason. (3) Nothing here may replace ln 2 (coverage step 5, `MU_PRIOR_SD`) until the fit is shown to converge. I stop and report as the plan's stop condition requires; I did not rerun with more iterations, which would change the declared fit.

## Moment estimates (full fit, mean of 3 seeds; DerSimonian and Laird primary; 95 % percentile bootstrap, B = 10000, seed 2026121801)

All 24 materials were usable in every channel (none at a bound, none singular). Units: ln μt.

| estimate | group  | ch  | k   | b      | 95% CI (materials) | σ_p   | 95% CI         | τ²=0 share | unweighted b, σ_p | σ_p CI (products) |
| -------- | ------ | --- | --- | ------ | ------------------ | ----- | -------------- | ---------- | ----------------- | ----------------- |
| E1       | all    | R   | 24  | 0.134  | [-0.092, 0.390]    | 0.487 | [0.213, 0.700] | 0.00       | 0.252, 0.697      | [0.154, 0.721]    |
| E1       | all    | G   | 24  | 0.211  | [-0.071, 0.548]    | 0.592 | [0.349, 0.805] | 0.00       | 0.236, 0.781      | [0.291, 0.827]    |
| E1       | all    | B   | 24  | 0.093  | [-0.228, 0.426]    | 0.625 | [0.374, 0.837] | 0.00       | 0.147, 0.836      | [0.355, 0.860]    |
| E1       | withTD | R   | 20  | 0.121  | [-0.158, 0.441]    | 0.553 | [0.241, 0.783] | 0.00       | 0.246, 0.767      | [0.173, 0.832]    |
| E1       | withTD | G   | 20  | 0.265  | [-0.077, 0.667]    | 0.699 | [0.353, 0.910] | 0.00       | 0.286, 0.835      | [0.254, 0.947]    |
| E1       | withTD | B   | 20  | 0.132  | [-0.214, 0.525]    | 0.599 | [0.239, 0.897] | 0.00       | 0.199, 0.831      | [0.181, 0.932]    |
| E2       | all    | R   | 24  | 0.064  | [-0.097, 0.221]    | 0.284 | [0.000, 0.448] | 0.12       | 0.056, 0.087      | [0.000, 0.429]    |
| E2       | all    | G   | 24  | 0.055  | [-0.059, 0.173]    | 0.152 | [0.000, 0.242] | 0.18       | 0.041, 0.000      | [0.000, 0.249]    |
| E2       | all    | B   | 24  | -0.027 | [-0.257, 0.201]    | 0.435 | [0.000, 0.633] | 0.04       | -0.049, 0.290     | [0.000, 0.647]    |
| E2       | withTD | R   | 20  | 0.025  | [-0.162, 0.221]    | 0.322 | [0.000, 0.486] | 0.11       | 0.011, 0.000      | [0.000, 0.464]    |
| E2       | withTD | G   | 20  | 0.052  | [-0.025, 0.146]    | 0.000 | [0.000, 0.106] | 0.90       | 0.051, 0.000      | [0.000, 0.110]    |
| E2       | withTD | B   | 20  | -0.006 | [-0.200, 0.137]    | 0.108 | [0.000, 0.366] | 0.49       | -0.035, 0.000     | [0.000, 0.373]    |

Reading, with the caveat above. E2 (TD used): b of order 0.0 to 0.1 with CIs that include 0; σ_p between 0 and 0.43, CI lower ends 0, truncated at τ² = 0 in 4 to 90 % of the bootstrap replicates (the TD group, green: 0.90). E1 (TD masked): b 0.09 to 0.27, σ_p 0.49 to 0.70. The unweighted moment estimate (coverage 4.3 wording) is larger than the weighted one for E1 (0.70 to 0.84) and mostly 0 for E2. The ln 2 = 0.693 placeholder lies inside the E1 CIs and above the E2 CIs, but see the verdict. Product-clustered CIs (18 clusters) are about as wide or wider.

## E1 against E2 (descriptive, no decision rule; biased toward E2 as stated)

Held-out refit y (material alone, others fixed, training b̂ from the other materials); paired difference E1 minus E2 of the mean squared log error, plain and shifted by b̂^(-m); bootstrap CI over materials. Positive means E2 is closer to the fit. Materials with a published TD (20), per channel R, G, B: plain 0.927, 1.100, 0.809 (CIs [0.142, 1.901], [0.250, 2.156], [0.187, 1.590]); shifted 0.858, 1.047, 0.821. All 24: plain 0.772, 0.916, 0.675; shifted 0.702, 0.882, 0.659. Median |y|: E1 0.345 to 0.530, E2 0.172 to 0.333. Full-fit version (no refit), TD group: 0.621, 0.771, 0.730 (CIs [0.090, 1.322], [0.183, 1.506], [0.190, 1.482]). The shift b̂^(-m) lowers the mean squared held-out error of E1 by 0.06 to 0.11 in R and G and that of E2 by 0.02 to 0.04, and raises it in B for both (E1 0.989 to 1.030, E2 0.314 to 0.372), so no adoption claim is made (S4b owns that rule, on dE00).

## Leave-one-material-out predictive check

Mean z² of the held-out materials (1 would be calibrated) and share with |z| <= 1.96, all 24, R/G/B: E1 2.23/2.63/1.72 and 0.79/0.83/0.79; E2 1.89/3.55/1.57 and 0.92/0.71/0.88. The prior is over-confident (mean z² well above 1), most for E2 green. Range over folds of b̂^(-m): E2 R 0.054 to 0.188, G -0.002 to 0.142, B -0.164 to 0.076; of σ̂_p^(-m): E2 R 0.126 to 0.488, G 0.150 to 0.413, B 0.402 to 0.731. Per-fold values in `s3_result.json` (`lomo`).

## σ_0 and ν_0 (coverage noise model)

σ_0 = 3.188 dE00 (s² per seed 9.766, 10.634, 10.090), ν_0 = 291 nominal (3 x 121 mixes minus 72 parameters; an assumption: independent residuals). Per palette σ: 3.362 (ν 81), 3.051 (93), 3.010 (66), 2.966 (51); Bartlett statistic 1.450, 3 df, p = 0.694: the palettes are homogeneous, so the nominal ν_0 is not contradicted by the palette spread. This misfit is that of an unconverged fit, so σ_0 is an upper-side value.

## Convergence counts

| fit                        | n   | LM stopped on the cap | materials on a bound or singular |
| -------------------------- | --- | --------------------- | -------------------------------- |
| full (3 seeds)             | 3   | 3                     | 0, 0, 0                          |
| E1-start check             | 1   | 1                     | 0                                |
| fold training              | 24  | 24                    | 0 in all                         |
| fold held-out (1 material) | 24  | 11                    | 0 in all                         |

Fit time on the runner: 136 s per full fit (median), 151 s median (max 198 s) per training fit, 8 s median per held-out fit.

## Post hoc (not declared, not for adoption)

Dropping the four materials with start differences above 1 (Galaxy Black, both Jet Blacks, Gentleman's Grey): DL on the remaining 20, R/G/B. E2 b 0.101/0.046/-0.009, σ_p 0.283/0.140/0.455; E1 b -0.026/-0.080/-0.128, σ_p 0.377/0.289/0.525 (E1 b changes sign, E2 σ_p barely moves). The materials were chosen after seeing the start check, so this only shows how much the dark filaments weigh.

## Open questions for the lead

1. Rerun the same estimator with a fit that converges? Options: more LM iterations per round (a change of the declared 12), a tolerance-based stop with a larger cap, or a start that does not favour either estimate. The acceptance would be: E1-start and E2-start fits agree within the seed noise (rms difference of ln μt at most about 2 x 0.147 per value, derived from the seed sd) for every material, or the disagreeing materials are removed by a stated rule.
2. The dark materials (black's μt is never freed in the plan; L3 would free a reference-role filament) are the unidentified ones. Should the prior be estimated without them, as a separate class, and the black case handled by the dose-floor model?
3. Primary estimator: the plan says Morris and DerSimonian-Laird, the coverage text describes the unweighted one. DL was declared primary; both are in the JSON.
