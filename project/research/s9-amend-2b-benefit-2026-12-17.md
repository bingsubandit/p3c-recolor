# Pre-data amendments from the rule audit: 2B benefit rule (P2), S7 leak threshold (P3), prior comparators (P4) (Dec 17 2026)

Researcher, Dec 17 2026, read at origin/main a119b6e, together with `s9-amend-lmmap-arm-2026-12-17.md` (branch `s9-amend-lmmap-arm`, being landed; called "the three-arm amendment" below). Pre-registration amendment, committed before any photo of the Dec 2026 photo session (S7), any job 1 capture set, calibration, prediction or photo exists. Nothing is scored. No `sealed-*.json`, no photographed Bambu PLA Palette and no locked test set was opened. No colour values appear in this file.

These amendments were prompted by the rule audit (`rule-audit-2026-12-17.md`, remedies P2, P3, P4 and rows 10, 20, 23). The audit read no new data: it re-read committed rules and already published figures. Planning numbers below are development data (named where used), as allowed for design.

## 0. Conclusions

1. **P3 (S7 leak).** The leak is a one-signed mean shift, so it is a bias and gets a linear budget: the leak matters if the median size over the translucent cells is at least m_L = T (sqrt(10)/3 - 1) = 0.27 dE00 (was T/3 = 1.67). Its between-session variation is real too, but it is judged by the spread gate itself (S_a at S10, from the same sessions), so here it is reported only. Text: `project/calibration/photo-session-2026-12/preregistration.md`, "Amendment (pre-data), Dec 17 2026". Code change: section 4.1.
2. **P2 (2B benefit).** Calibration earns its cost if the one-sided 95 % lower bound of B is above R = S_coord, the spread of the calibrated arm of B, fixed at S10 before any job 1 photo. The p90 route is dropped (reported only). The dark stratum counts as a regression only if harm beyond m is shown.
3. **P4 (prior comparators).** Two estimate-only comparator arms, frozen at S10 and reported only: the estimate without the dark floor, and the estimate with the Dec 3 hex-to-TD regression for filaments without a published TD. No decision is attached. Production constants and the production default path stay bit-identical.

## 1. What this amends, and what stays

- `stage2-plan-2026-12-16.md` section 4, the bullet "Calibration earns its cost if ... above 1 dE00, or the p90 improvement is at least 2, with no regression in the dark stratum": replaced by section 2 below.
- `stage2-plan-2026-12-16.md` section 4 "Photo session", the rule bullet, and section 7 L7 ("the card-design rule is T/3 = 1.67"): replaced by the preregistration amendment (P3).
- The 2B arm list of stage 2 plan section 4 gains the two reported-only comparators of section 3.
- **Stays:** the B statistic (median over the 28 recipes of e_est,r minus the mean over calibrations of e_cal,r,c; part 2 section 1.4), its 28 recipes as primary and the 24 seeded as sensitivity, the two-stage bootstrap (recipes, then capture sets, B = 10000), `coord` as the calibrated arm of B (three-arm amendment section 3.6), the release figures reported, the three-arm decision rule (three-arm amendment section 3.3), m = 0.27, `recipes-v1.json`.

## 2. P2: the 2B calibration-benefit rule

### 2.1 The gate it serves

`release-plan-v2.md:409`: "require a paired benefit over the estimate beyond repeatability on the prespecified challenge set, or an explicit documented decision that the estimate is already close enough." The repeatability of calibration is the gate's "median variation across repeated fits" (`:416`), defined for job 1 as S_a (three-arm amendment section 3.1: per recipe, the median over the 150 cross-session calibration pairs of the dE00 between their predictions; S_a the median over the 24 seeded recipes).

### 2.2 Rule (declared now)

- **Quantities.** For each calibrated arm a: B_a, the frozen B statistic with e_cal from arm a's 20 calibrations (a failed fit is replaced by the start model's predictions, as in the three-arm amendment section 6). R_a = S_a, the point value committed at S10 with the predictions, before any job 1 photo.
- **Main test (the clean 2B verdict).** Arm `coord`. "Calibration earns its cost" if the one-sided 95 % lower bound of B_coord (the 5th percentile of the two-stage bootstrap, B = 10000, mulberry32 seed 2026121703, declared here; the value carries no information) is above R_coord. Otherwise: "benefit beyond repeatability not shown". The plan's other branch (an owner decision that the estimate is close enough, or that calibration is kept for another stated reason) then applies.
- **Dark stratum (regression check).** Dark = the recipes among the 28 that contain black (slot 4; the S9 part 1 stratum rule applied to all 28, so optimizer cells with black count), listed at S10. b_rs = e_est,r minus the mean over the 5 seeds of capture set s of e_cal,r,c. B_dark = the mean over the dark recipes of the mean over sets of b_rs. Its interval: the two-way recipe x capture-set decomposition with a Satterthwaite t, exactly as for D in the three-arm amendment section 3.2 (including its conservative fallback). **Regression** only if harm is shown: the one-sided 95 % upper bound of B_dark is below -m (m = 0.27). If regression is shown, the verdict is "earns its cost, except a shown regression in dark mixes", and the dark stratum is labelled as such in the app's uncertainty notes. The check is underpowered (section 5) and the report says so.
- **The p90 route is dropped** as a decision route (section 6 gives the derivation). The p90 of e_est and of the per-recipe mean e_cal, and their difference with its two-stage bootstrap 90 % interval, are reported.
- **Other arms.** B_a and the lower bound against R_a are reported for `lmeb` and `lmmap`. No decision attaches to them. If the three-arm rule changes the default to arm a*, B_a* against R_a* is reported and labelled "used for selection" (the choice used job 1's errors). The claim for the shipped arm is confirmed in the owner's R2 session, where the same rule (lower bound of B above that arm's own spread) is pre-registered before its predictions are frozen.
- **Reported with it:** R_coord's jackknife interval (three-arm amendment section 3.2) and, as a sensitivity, whether the lower bound of B also clears the upper jackknife bound of R; B on the 24 seeded recipes against the same R; per-stratum B.

### 2.3 Why R = S_a, the pairwise spread

- It is the gate's own repeatability quantity, already defined and fixed before photos. No new constant enters.
- A pairwise figure is the established form of a repeatability limit: ISO 5725-6 defines it on the difference of two results under repeatability conditions. A benefit below the typical difference between two users' calibrations of the same card cannot be told apart, by a user, from recalibrating.
- R is a point value, as the gate is written. Its sampling uncertainty is shown by the jackknife sensitivity; it does not decide.

## 3. P4: reported-only comparator arms of the estimate

### 3.1 Why, and what they can and cannot show

The dark floor (mu at least 14/TD for near-black hexes, full below L* 20 and ramped out by L* 30 since S4b, `app/src/lib/filaments.ts:426-438`) was added after it was checked on the model test print, and the hex-to-TD regression was rejected because of the check print (`prior-holdout-reconciliation.md:83-87`). Both were therefore decided with test sets (audit row 10). Job 1 is the first fresh print on which both can be shown. The standing rules also ask that a rule that exists for a model limit be reported with and without it (`docs/standing-rules.md`, "No band-aids").

They are descriptive. No decision, default or constant follows from them. Any adoption needs its own declared rule, confirmation on data not used to choose it (job 1 would then be "used for selection"), and the 2A selection budget of L1 (`stage2-plan-2026-12-16.md:133-137`) if it touches the Prusa fitting set.

### 3.2 Definitions (frozen now)

Both arms are the production estimate arm (`benchmark/arms.ts` `estimateArm`: `buildSetTable` on the shipped path, `REFERENCE_PHOTONS`, `ESTIMATE_SEED`, `predictedLin` at the region angle), with one input changed. Same photons and seed as the estimate arm, so the paired difference isolates the prior change (common random numbers).

- **`estimate-nofloor`**: every filament's grey mu_t is `muPriorAt` with the dark-floor block skipped (the clear-TD transition and MU_MAX still apply). On the frozen set this changes only filaments with L* below DARK_L_MAX + DARK_L_BAND (black, slot 4).
- **`estimate-tdreg`**: every filament without a published TD gets td = exp(-1.01 + 0.021 L* + 0.013 C*) (natural log; L* and C* = hypot(a*, b*) from `hexToLab` of its hex), then the unchanged production path, including the dark floor. Coefficients as published in `precalibration-prior.md:44` (fitted Dec 3 on 378 HueForge PLA entries by `precalibration-prior-scripts/tdreg.py`, external data, no job 1 or test-set input). Filaments with a published TD are unchanged. On the frozen set this changes C, M and Y. Note: the Dec 3 trial used the then-current 14/TD family; this arm applies the regression to today's muPrior, so it is the regression as it would ship now, not a replay.

### 3.3 Report

Per arm: median and p90 on the 28 recipes and per stratum (the dark stratum for `estimate-nofloor`, all strata for `estimate-tdreg`); the per-recipe paired difference against the production estimate with its mean, median and a two-sided 90 % interval (t over recipes; the estimate has no capture-set component); the same against the calibrated `coord` arm, descriptively. Labelled "reported only, no decision" in the S10 freeze and in the result.

## 4. What the implementer changes

One step each; none changes a production constant or the default output. Commit all of it with or before the S10 freeze, and section 4.1 before the S7 intake is run.

### 4.1 P3: `app/src/lib/benchmark/photoSession.ts` and its tests

- `LEAK_THRESHOLD = RELEASE_TARGET * (Math.sqrt(10) / 3 - 1)` (0.2705); comment: linear budget for a one-signed mean shift, the S9 margin m, preregistration amendment Dec 17. Keep `RELEASE_TARGET`. Add `SPREAD_GATE = 1.5` and `VARIATION_SHARE = SPREAD_GATE / 3` (reported only).
- `decideCondition`: the order of checks stays as it is; only the constant changes.
- `CellChange` gains `pairwiseDE00` (median over session pairs s < s' of `dE00Rel(base + delta_s, base + delta_s')`, per-session raw paired differences, NaN with fewer than 2 sessions). `TypeSummary` gains `medianPairwiseDE00`; `ConditionDecision` gains `variationMedian` (over the translucent cells) and `variationShare: VARIATION_SHARE`. None of these is read by the verdict.
- `renderDecision`: the header names the threshold as "m_L = T (sqrt(10)/3 - 1) = 0.27 dE00 (linear budget, amendment Dec 17)"; one line per occluder with the variation median against 0.5, "reported, not part of the rule"; a column for the per-type pairwise median. Still no colour values.
- Tests (`photoSession.test.ts`): rename the describe "the T/3 rule"; existing assertions keep their meaning (they use `LEAK_THRESHOLD` by name). Add: (a) `LEAK_THRESHOLD` equals 5 (sqrt(10)/3 - 1) to 1e-12 and rounds to the declared 0.27; (b) a constant leak whose median size lies between 0.27 and 1.67 gives "leak matters" (it gave "below threshold" before the amendment); (c) a session-varying leak gives a positive `variationMedian`, and the verdict is unchanged when the variation fields are ignored; (d) `pairwiseDE00` is NaN with one session. Stop condition: if the null control ("no change at all") stops being "below threshold" at the new threshold, stop and report to the lead; do not change its fixture noise.
- `importGraph.test.ts` keeps `photoSession.ts` predictor-free (no new import beyond `../color`).

### 4.2 P2: S10 analysis script (the one the three-arm amendment section 6 item 4 asks for)

- B per arm with the frozen bootstrap (seed 2026121703) and R_a = S_a; the main verdict for `coord`; B_dark with the Satterthwaite interval (reuse the D code on b_rs); the p90 figures, reported.
- At S10, before photos: commit R_a per arm, the dark recipe list and the power of the main test at R_coord (section 5 formula).
- Unit tests on given data: the verdict flips exactly at lower bound = R; dark regression only below -m; the p90 route never changes the verdict.

### 4.3 P4: comparator arms

- `app/src/lib/filaments.ts`: `muPriorAt(tmax, lstar, td, opts: { darkFloor?: boolean } = {})`, the floor block run unless `opts.darkFloor === false`; `muPrior` passes `opts` through. `ModelFromSetOptions` gains `prior?: { darkFloor?: boolean }`, passed to `muPrior` in `modelSteps` (the async variant too); `buildSetTable` already forwards `modelOptions`. Unit test: the default is bit-identical to the current output over a grid of (tmax, L*, TD including undefined) and on `modelFromSet(BUILTIN_SET)`; the existing `muPriorDark.test.ts` and `predictionConfig.test.ts` pass unchanged (no constant moves, so the config hash is unchanged).
- `app/src/lib/benchmark/arms.ts`: `EstimateOptions` gains `modelOptions`; `estimateArm` gains an `id` and an optional `modelOptions` and an optional set transform. New `priorComparatorArms(set, piece)` returns `estimate-nofloor` (modelOptions `{ prior: { darkFloor: false } }`) and `estimate-tdreg` (a set copy with td filled by `tdFromHexRegression` for filaments without td). `tdFromHexRegression` lives in a benchmark module with its coefficients and provenance, imported by no app code. Unit tests: the transform leaves filaments with td untouched; `estimate-nofloor` equals `estimate` for a set without a dark filament.
- The job 1 prediction step freezes and hashes both comparator prediction sets with the others at S10, family `comparator`, label "reported only".

## 5. Power (honest; planning values from development data)

- **Main B test.** Power 0.8 needs a true B of about R + MDE, MDE = 2.486 sqrt(sigma_d^2/n + sigma_c^2/k) = 2.72 (n = 28, k = 4, sigma_d = 5, sigma_c = 1.1; S9 part 1). R_coord is known only at S10. On the Dec 13 card (opened development data, descriptive) `coord`'s cross-set medians were 2.77 to 4.50 (three-arm amendment section 3.7), so the claim needs a true B of roughly 5.5 to 7.2. The old bar of 1 needed about 3.7. The stricter bar is the plan's requirement ("beyond repeatability"); it is not lowered to reach power. If calibration helps less than that, the result says so and the plan's documented-decision branch applies. A more repeatable chosen arm lowers its own bar (reported, confirmed at R2).
- **Dark stratum.** With 4 dark recipes, sigma_d = 5 and sigma_c = 1.1, se is about 2.6 and the Satterthwaite df about 3 (t 2.35). Harm is shown with power 0.8 only at a true dark loss of about 8 to 9 dE00. Absence of shown harm is not evidence of no harm; the report says so.
- **P3.** Not computed: it needs the session's pixel and between-session scatter, which do not exist yet. The predicted pure-cell share (+0.57) suggests a leak far above 0.27 if the mechanism holds.

## 6. Alternatives rejected

- **P3, keep T/3.** It is a quadrature budget for zero-mean noise; the leak is one-signed (audit row 23; part 2 section 2.3).
- **P3, a second trigger on between-session variation** (Cochran's Q of the paired changes against pixel error, budget 0.5). Rejected: pixel error understates real capture scatter (the reason targets-v2 pools tau), so the test would fire on capture scatter; no cell type is a control at the translucent cells' reading level; and S_a at S10 already holds the leak's variation to the gate. Gating it on a shown mean leak makes it unreachable at k = 4 (a mean significant at alpha/3 with V at least 0.5 implies a mean far above 0.27).
- **P3, an upper confidence bound below m_L for "below threshold".** dE00 is not negative and noise inflates it, so an equivalence bound is biased; the point value with the significance condition, as before, is kept.
- **P2, bar 0 (plain superiority).** Not "beyond repeatability".
- **P2, bar S_a / sqrt(2)** (one calibration's distance from the mean). Smaller than the gate's own quantity, without a derivation; it would ease the claim.
- **P2, keep the p90 route with alpha split 0.025 / 0.025.** It raises the main test's MDE by (1.960 + 0.842) / (1.645 + 0.842) = 1.13 (2.72 to 3.07). The p90 of 28 recipes rests on about three recipes; bootstrap intervals for an extreme sample quantile at that n are discrete and undercover, because the bootstrap distribution of a sample quantile takes only a few distinct values. Its derived bar would be the same R, so its power is lower than the median route's. The release gate's p90 of at most 8 stays reported as its own requirement.
- **P2, dark regression at an upper bound below 0** (the audit's wording). A loss within m is the project's declared acceptable loss; the three-arm harm guard uses m; the same margin is used here.
- **P2, the median for the dark stratum.** With 4 recipes no distribution-free 95 % interval for a median exists (the widest covers 87.5 %); the mean with Satterthwaite is used.
- **P4, comparators via a set with fixed `optics`.** That skips the albedo inversion, so it would change more than the prior.
- **P4, editing the constants or exposing a debug toggle in the app.** Not needed; the option defaults to production and only benchmark code passes it.

## 7. Not checked

- Whether the S7 noise floor (pixel and between-session scatter) lets a 0.27 median size reach significance; whether the null-control fixture stays "below threshold" at 0.27.
- The numerical effect of either comparator on any set (nothing was run).
- Whether `buildSetTable`'s `modelOptions` reaches `modelSteps` on every path (read, not traced); the async and worker variants of `modelFromSet`.
- That the regression's coefficients in `precalibration-prior.md:44` are rounded from `tdreg.py`'s output; the published rounded values are frozen.
- ISO 5725-6 was cited from its known definition of the repeatability limit, not re-read.
- `project/decisions.md` was not edited (the three-arm branch edits it); the lead adds the ledger row.

- Clarification (pre-data, Dec 17, lead): the dark list of the P2 rule is the recipes with black among the primary 24 seeded recipes (three-arm amendment, change 2); the 28-recipe list is a sensitivity. Slot cells are not in it; `darkSlotRecipes` is reported separately. The S10 freeze manifest carries `darkRecipesPrimary24` and `darkRecipesOf28Sensitivity`.

- Consistency with the three-arm amendment's Amendment 2 (pre-data, Dec 17; the selection no longer uses a spread gate): the main verdict stays B_coord against R_coord, declared for a fixed arm and so unaffected by the selection. If the chosen arm a* differs from `coord`, B_a* against R_a* = S_a* is reported as "the shipped arm, used for selection" and confirmed at R2 and stage 5. Every arm also reports whether the lower bound of B_a is above 0, as input to the documented-decision branch; it never changes the verdict. The bar R stays: this is a claim test with a defined non-blocking outcome, the bar is the plan's own "beyond repeatability", and it uses the claimed arm's own spread (Amendment 2, A2.7).
