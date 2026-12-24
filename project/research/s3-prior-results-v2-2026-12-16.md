# S3 v2 results: converged fit, midpoint start, identifiability by profile (Dec 16 2026)

Run as declared in `s3-prior-prereg-v2-2026-12-16.md`, once, nothing tuned or rerun. Stage A (fits and folds): Actions run 49757567174 at `42f444a938a554ffde4291caea9a1722d67ee3c6`, 17 jobs, all success. Stage B (24 profile jobs and the merge): run 49760518837 (main had moved to d32e9fb; the sims are unchanged), all success. CI on 42f444a green (run 49757346680). Result `s3-prior-v2/s3v2_result.json`, sha256 of the committed (sudsy-formatted) file `b860a5e07b1e136b0357ec642e4fb7fb86cdbb76ca3025b76ace1737ea9936ec`, of the artifact as downloaded `3f7b47c2eebac61f778477f7dec9c1cbf0e87bb275f04164287bdaf73ecd56a5`; shard hashes in `s3-prior-v2/SHA256SUMS.txt`. Config sha256 `ba93f54e8297731290871a6aeab794d7c5ddad254c2a47755487364b3f942aa7`. Prusa fitting set only; nothing wired into the app or the config; `MU_PRIOR_SD` (ln 2) unchanged.

## Verdict: the fit converged, but a stop condition fired (6 identified values fail the start check, limit 3)

- **Convergence**: every fit stopped on the derived tolerance, none on the 50-iteration cap. Last-round iterations: full fits 5, 5, 6; start-check fits 4, 4; fold training median 4 (max 9); held-out refits median 1 (max 5). Stop reasons: tolerance 53 of 53, stall 0, cap 0. No material on a box bound or singular in any fit. The objective's Monte Carlo sd (8 seeds, observation and albedo-inversion seeds) is large against the objective (cost about 1300 to 1500): median 94.8 before the last round and 84.5 after for the full fits (71 to 115 across seeds). That sd is the tolerance, so the tolerance is loose in absolute terms; the declared rule was followed.
- **Start check** (E1 start against E2 start, same seed; 47 identified values): pooled seed sd per channel 0.111 / 0.111 / 0.114, tolerance 3 sqrt(2) s = 0.473 / 0.472 / 0.482. **6 failures**: Jet Black (palette 1) B -1.706; Jet Black (palette 2) R -2.011, G -1.981; Prusa Galaxy Black R -2.053; Prusa Orange (palette 2) B +0.568; Pineapple Yellow G +0.499. rms difference of ln μt 0.608, max 2.053. With the per-value seed sd instead of the pooled one, 10 fail. So the dark materials are still start dependent although the profile calls most of their channels identified.
- Why the profile misses them: the cut is chi2_1(0.95)/2 x s2 = 17.6 (s2 = 9.156, nu 291), smaller than the objective's seed noise sd of 70 to 120; the refit objective at a bound cannot be told apart from the optimum at that noise level, and each side is one refit. The classification is therefore not trustworthy as a convergence guarantee. I stop here as the conditions require.

## Identifiability (profile at the box bounds; unidentified values excluded per channel)

Unidentified: R 6, G 8, B 11 of 24.

- R: Jet Black (1), Marble Grey (2), Simply Green (3), Lipstick Red (3), Azure Blue (3), Gentleman's Grey (4).
- G: Yellow (1), Magenta (1), Jet Black (1), Galaxy Black (2), Simply Green (3), Lipstick Red (3), Azure Blue (3), Gentleman's Grey (4).
- B: Magenta (1), Jet Black (2), Galaxy Black (2), Prusa Orange (3), Simply Green (3), Lipstick Red (3), Army Green (3), Prusa Orange (4), Pineapple Yellow (4), Simply Green (4), Opal Green (4).
  Outcome for the dark materials (not pre-judged): most of their channels are unidentified (Jet Black 1: R, G; Jet Black 2: B; Galaxy Black: G, B; Gentleman's Grey: R, G; Army Green: B), but some stay "identified" and fail the start check. This supports handling black through L3 and the dose floor; that is a note, not a decision. The colour channels of non-dark materials are unidentified more often than expected too (blue and green), which fits the weak sensitivity of a translucent wall to mu_t where a channel is nearly saturated.

## Moment estimates (DL, identified values only; 95 % CI bootstrap over materials, B = 10000)

| estimate | ch  | k   | b      | CI              | sigma_p | CI             |
| -------- | --- | --- | ------ | --------------- | ------- | -------------- |
| E2       | R   | 18  | 0.089  | [-0.197, 0.306] | 0.424   | [0.000, 0.676] |
| E2       | G   | 16  | 0.151  | [0.017, 0.269]  | 0.151   | [0.000, 0.272] |
| E2       | B   | 13  | -0.030 | [-0.425, 0.353] | 0.689   | [0.165, 0.960] |
| E1       | R   | 18  | 0.170  | [0.033, 0.336]  | 0.226   | [0.000, 0.353] |
| E1       | G   | 16  | 0.111  | [-0.065, 0.322] | 0.322   | [0.114, 0.463] |
| E1       | B   | 13  | 0.054  | [-0.309, 0.398] | 0.663   | [0.205, 0.950] |

Unweighted moment estimate beside it, b and sigma_p (R, G, B): E2 0.064, 0.122, -0.038 and 0.522, 0.125, 0.613; E1 0.203, 0.121, 0.060 and 0.328, 0.352, 0.593. TD-only group (E2, sigma_p R, G, B): 0.480, 0.000, 0.388. These carry the caveat of the verdict: four identified dark values are start dependent.

## sigma_0, nu_0

sigma_0 = 3.056 dE00 (s2 per seed 9.156, 9.295, 9.576); nu_0 = 291 nominal (3 x 121 mixes minus 72 parameters; independent residuals assumed). Per palette sigma 2.944, 2.792, 3.227, 3.054; Bartlett 1.715, 3 df, p = 0.634 (homogeneous).

## E1 against E2 (descriptive; the start now favours neither)

Held-out refit, paired difference E1 minus E2 of the mean squared log error (positive = E2 closer), plain; all identified: R -0.037 [-0.273, 0.202], G 0.109 [-0.036, 0.320], B -0.140 [-0.462, 0.061]; shifted by the leave-one-out b: -0.133 [-0.462, 0.142], 0.132 [0.020, 0.309], -0.115 [-0.404, 0.088]. TD materials only: plain -0.047, 0.124, -0.182 (CIs include 0). Median |y| E1 0.296 / 0.182 / 0.499, E2 0.353 / 0.161 / 0.320. Full-fit version: -0.119 [-0.402, 0.083], 0.101 [-0.011, 0.285], -0.021 [-0.149, 0.113]. With the biased start of v1 removed, the large E2 advantage of v1 (0.7 to 1.1) is gone: E1 and E2 are not distinguishable here except possibly green (shifted).

## Leave-one-out calibration (no inflation of sigma_p, S5 decides)

Mean z2 and share |z| <= 1.96, R/G/B: E2 2.13 / 3.02 / 4.05 and 0.89 / 0.88 / 0.77; E1 2.09 / 2.27 / 4.26 and 0.94 / 0.81 / 0.85. Over-confident (z2 above 1), most in blue. Range of b over folds, E2: R 0.014 to 0.290, G 0.047 to 0.288, B -0.117 to 0.079; sigma_p: R 0.233 to 0.607, G 0.000 to 0.251, B 0.280 to 0.739.

## Open questions for the lead

1. The remaining start dependence sits in four dark values the profile calls identified. Options: treat the black materials as a separate class (L3 and the dose floor) and estimate the prior without them, or replace the one-refit-per-side profile by a grid/likelihood-ratio test with fixed seeds common to all refits (the objective noise across seeds, 70 to 120, exceeds the cut of 17.6; with common random numbers the refit-to-refit noise is smaller, but that was not measured).
2. The tolerance (sd of the objective over seeds) is much larger than the profile cut. Should the stop rule use the noise of differences under common random numbers instead?
