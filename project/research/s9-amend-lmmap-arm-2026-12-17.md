# S9 amendment: lmmap as a third calibrated arm on job 1, and the rules for all three arms (Dec 17 2026)

Researcher, Dec 17 2026, read at origin/main bccd175 (fresh clone). Pre-registration amendment, committed before any job-1 photo, capture set, calibration or prediction exists (no S7 sessions, no config-v1, no S10 freeze on main at this commit). Nothing is scored. No `sealed-*.json`, no photographed Bambu PLA Palette and no locked test set was opened. No colour values appear in this file. Planning inputs are development data only (named where used).

Lead decision (owner approved, Dec 17): `lmmap` joins `coord` and `lmeb` as a pre-registered calibrated arm on job 1 (2B). The rules for lmeb and lmmap are non-inferiority in accuracy against coord at the margin m, plus a repeatability criterion tied to the unmet repeatability gate.

## 0. Conclusions

1. **Arms.** `coord` (incumbent default), `lmeb` (alpha_c from run A, frozen) and `lmmap` (sigma_p = ln 2, frozen). All three are frozen as pre-declared, start from the same clean estimate, use the same coverage free set, the same capture sets and the same fit seeds. They differ only in the search. Nothing is fitted on job-1 data.
2. **Rule per challenger A (lmeb, lmmap).** A replaces coord only if BOTH hold: (NI) accuracy no worse than coord by m = 0.27 dE00, and (R) strictly more repeatable than coord on the gate's own quantity. The two are combined as an intersection-union test (Berger 1982), so each is tested at the full level. The two challengers are combined by Holm (1979) at one-sided alpha 0.05.
3. **Decision.** Neither passes: coord stays. One passes: it becomes the default. Both pass: the one that meets the release repeatability figure (1.5) if exactly one does; otherwise the one with the lower mean error difference against coord; an exact tie goes to lmeb.
4. **Calibrations.** 60 = 3 arms x 4 capture sets x 5 seeds (was 40). About 3.5 to 4 runner-hours in 12 parallel jobs, about 25 min of wall time; standard runners are free for this public repository.
5. **Slots.** Per target, the recipe with the highest arm-weighted frequency among the 60 calibrations' optimizer picks (each arm weighs 1/3). The rule is invariant under permuting arm labels and reads no error.
6. **Primary recipe set for the arm comparisons** changes from 28 to the 24 seeded unseen recipes (the 28 becomes a sensitivity). Reason: with three arms and four slots, no slot rule balances the optimizer's-curse penalty between arms (§5.1). The benefit B (estimate against coord) keeps its declared 28.
7. **Power.** NI is underpowered, as before. For a challenger that is truly equal to coord, power is 0.10 to 0.21 under Holm. For one truly 0.5 dE00 better, it is 0.48 to 0.77. The R test is expected to be well powered: on the Dec 13 card, lmmap was below coord in every set comparison. The margin is not changed. The descriptive fallback stays.

## 1. What this amends, and what stays

Superseded in `s9-part2-design-2026-12-16.md` (the text there is unchanged; this file rules where they differ):

- §2.4 item 2 and the Q-L2 lead decision. "lmeb becomes the default only if NI holds and its spread is at most 1.5" is replaced by §3 below. "No other credit is given for repeatability" is replaced by criterion R.
- §2.4 item 1. The unadjusted 95th-percentile NI rule for lmeb becomes the Holm-adjusted rule of §3.4 (same margin, same bootstrap, same seed).
- §1.2 to §1.4, the 2/2 coord/lmeb slot rule and the primary set of the arm comparison, are replaced by §5.
- §5, order to S10, step 5: "40 calibrations" becomes 60.

Stays frozen: `recipes-v1.json` and its hash; the 4 targets; margin m = 0.27 (§3.3 checks its derivation); the bootstrap (two-stage: recipes, then capture sets; B = 10000; mulberry32 seed 2026121602); k = 4 capture sets with 5 fit seeds each; the card geometry and the plate; the B statistic and its rule (stage 2 plan §4) with coord as the calibrated arm of B; the exclusion rules (a) to (d) of the slot fill.

**Verdicts unchanged.** lmmap failed its pre-declaration (`lmmap-predeclaration-2026-12.md`, all three criteria). lmeb failed D1 and D2 of its pre-declaration. Both verdicts stand, and nothing here re-reads their selection data. Job 1 is a fresh print. Testing a candidate there, under a rule declared before the data exist, is confirmation, not reopening. The Dec 16 ledger said S6 "does not reopen lmmap". That concerned adoption on S6's evidence, which still does not happen. S6 only motivated which hypotheses to test on fresh data. The Prusa fitting-set selection cap is not touched, because job 1 is not the fitting set.

**S6 caveat (why S6 is not evidence for lmmap).** In S6, lmmap was the most accurate arm, 0.7 to 1.0 dE00 below fit-all (`s6-results-2026-12-16.md`, rule 1 table). That result favours lmmap by construction:

- S6 drew its truths as ln mu_t = ln mu_est + sigma_c z with z standard normal and the bias b = 0 (`s6-prereg-2026-12-16.md` §3-4). That is exactly lmmap's prior family, centred exactly on lmmap's theta0, the estimate.
- In the `ln2` and `disc` cells, sigma_c equals lmmap's sigma_p, so lmmap is the MAP estimator under the true generating prior.
- In the other cells only the width differs.

Real filaments do not scatter around the estimate without bias. The estimate's card errors are recipe-specific and largest in the dark stratum (stage 2 plan §2). A prior centred on a biased start pulls toward that bias. So S6 says nothing about the size of lmmap's real advantage. That is what job 1 measures.

## 2. Arms (all frozen before any job-1 data)

All three arms:

- start from the clean estimate of config-v1 (`calibratedStart`), the dialog's bases and fit options (`calibrationInputs`);
- use the coverage free set computed once per capture set by the production rule (`rule: 'legacy'`, arm-independent), the same `cov.calibrated` for all three arms;
- use the same capture set, the same five fit seeds and the same bake and prediction route (`fitAndBake`, then `optimizer.predictedLin` at 90 degrees, config-v1 photons).

| arm   | search            | prior                                                                                                                                                                                                                                                                                                                                 | frozen by                                                                                           |
| ----- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| coord | `search: 'coord'` | none                                                                                                                                                                                                                                                                                                                                  | config-v1 `defaultSearch`                                                                           |
| lmeb  | `search: 'lmeb'`  | alpha_c per channel from run A (`lmeb-runA/runA.json`, sha256 in `runA.sha256.txt`), passed explicitly as `alpha`; beta by the per-fit evidence update as declared                                                                                                                                                                    | `lmeb-predeclaration-2026-12.md`; config-v1 records the runA.json hash                              |
| lmmap | `search: 'lmmap'` | prior rows (theta - theta0) / sigma_p on every ln mu_t, sigma_p = ln 2, passed explicitly as `priorSigma: Math.LN2`. theta0 is the arm's starting estimate, which is the same clean estimate as the other arms. Data rows in dE00 units, as declared. LM: 2 rounds x 4 iterations, forward step 0.1, Nielsen damping, box [1/32, 32]. | `lmmap-predeclaration-2026-12.md`; config-v0 already carries `priorSigma` 0.69314718056 in its hash |

How lmmap's prior is fixed: sigma_p = ln 2 is the pre-declared value (a factor-2 spread of TD-based extinction estimates, coverage write-up D-a), and theta0 is the declared "starting estimate". Neither is estimated from any data, so nothing in lmmap can absorb job-1 information. S3's empirical-Bayes sigma_p (not adopted) is not used.

Fit seeds (paired across arms, common random numbers): 20261217 + 101 s, for s = 0 to 4, the same five seeds in every capture set and every arm. They are declared here because the pairing needs identical seeds. The value of a seed carries no information.

## 3. Hypotheses, statistics and the decision

### 3.1 Quantities

For arm a, calibration c (20 per arm: capture set s(c), seed), recipe r in the primary set R24 (the 24 seeded unseen recipes of `recipes-v1.json`):

- e(a, r, c): dE00 between calibration c's frozen prediction for r and the measured target, by the frozen scoring (1A M0-M5, D1-D6, targets-v2).
- ebar(a, r) = mean over c of e(a, r, c).
- Dbar_A = mean over r in R24 of (ebar(A, r) - ebar(coord, r)), for A in {lmeb, lmmap}. This is the declared statistic of part 2 §2.4, on R24.
- v(a, r) = mean over all pairs (c, c') with s(c) != s(c') of dE00(pred(a, c, r), pred(a, c', r)). At k = 4 and 5 seeds that is 150 cross-set pairs.
- V_a = median over r in R24 of v(a, r).
- dV_A = V_A - V_coord.

V is the gate's quantity. Release plan v2 defines repeatability as "predictions for a fixed recipe list after independent calibrations of the same card". The gate is "median variation across repeated fits ≤1.5". The measurement that showed it unmet was the pair-A against pair-B median of about 4.0 (`repeatability-diagnosis-2026-12.md`). Independent calibrations are ones with different photos and different seeds, so only cross-set pairs count. V needs no measurement, only predictions.

### 3.2 Hypotheses per challenger A

- NI_A: H0 Delta_A >= m against H1 Delta_A < m, where Delta_A is the expected Dbar_A (A worse by at least the margin).
- R_A: H0 dV_A >= 0 against H1 dV_A < 0 (A is not more repeatable).
- A passes only if both H0 are rejected: an intersection-union test (Berger 1982). It has level alpha with each component at alpha, without adjustment.

### 3.3 Margin m (checked, unchanged)

m = T (sqrt(10)/3 - 1) = 0.27 with T = 5 (part 2 §2.1). The project accepts a Monte Carlo nuisance of sd T/3, which in quadrature raises the error at T from 5 to 5 sqrt(10)/3 = 5.27. m is that same absolute increase, applied to a mean shift. The derivation is internally consistent, and I found no error. Its stated assumption is that the Monte Carlo tolerance is also the tolerance for the accuracy cost of a search switch. It is kept as accepted by the lead on Dec 16.

### 3.4 Criterion R: derivation, and why it has no constant

- **Accuracy already prices the spread.** ebar averages a user's error over the 20 calibrations, so the expected-error cost of a large spread is already inside Dbar and the NI test. R does not need to re-price accuracy. Its job is the separate product requirement, the repeatability gate: a user who recalibrates should get the same predictions.
- **The gate is unmet by the incumbent** (coord: about 4.0 on Dec 13). Any reduction of V moves toward it, so the null that matches "more repeatable" is dV_A >= 0. A positive required improvement would be a constant that nothing in the repository derives.
- **The absolute gate is not the switching criterion.** Requiring V_A <= 1.5 (the superseded §2.4 rule) demands more than "no worse and more repeatable". On the Dec 13 card (opened development data, descriptive, `repeat-floor-lmmap.md` and `repeat-floor-coord.md`), lmmap's cross-set medians were 1.80 to 3.53 against coord's 2.77 to 4.50, lower in all 5 set comparisons, yet every one was above 1.5. Under the superseded rule, an arm better than the incumbent on both counts would be refused while the worse incumbent kept the default.
- **Where 1.5 sits.** It is the release plan's proposed gate value. The repository gives no derivation for it. The only derived counterpart is lmeb's D3: sqrt(2) x T/3 = 2.36 for a pairwise fit-to-fit median, from the MC_SHARE convention. 1.5 is used here only as a reported release figure and in the tie-break (§3.6). It is never a pass condition for switching. Whether the gate should read 2.36 is an owner question (§10). This file does not change it.

### 3.5 Test procedure (declared)

1. One set of bootstrap draws, B = 10000, mulberry32 seed 2026121602, shared by all arms (paired). Each replicate:
   - draws 24 recipes of R24 with replacement;
   - draws 4 of the 4 capture sets with replacement;
   - weights every calibration by its set's multiplicity.
2. Dbar*_A is the multiplicity-weighted statistic.
3. v*(a, r) uses only pairs whose two calibrations come from distinct original capture sets, weighted by the product of the two sets' multiplicities. A replicate that draws a single distinct set has no such pair. It counts as dV*_A >= 0 for both challengers. This is conservative and bounds p_R at 1/64 or more.
4. p_NI,A = #{Dbar*_A >= m} / B and p_R,A = #{dV*_A >= 0} / B. p_A = max(p_NI,A, p_R,A).
5. Holm at alpha = 0.05 (one-sided) over {p_lmeb, p_lmmap}:
   - order them so that p_(1) <= p_(2);
   - if p_(1) <= 0.025, arm (1) passes, and then arm (2) passes if p_(2) <= 0.05;
   - if p_(1) > 0.025, neither passes.
   - Equal p-values are ordered lmeb first.
6. Reported for every arm, descriptively, whatever the outcome:
   - Dbar_A with its two-sided 90 % percentile interval;
   - V_a with its 90 % interval, against 1.5 and against 2.36;
   - the within-set (seed-only) spread;
   - per-stratum means;
   - the same statistics on the 28 (24 + 4 optimizer cells) as a sensitivity;
   - the counts of failed calibrations.

### 3.6 Decision table (declared now)

| lmeb passes | lmmap passes | default after job 1                                                                                                                                                                                |
| ----------- | ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| no          | no           | coord stays. The report says "non-inferiority with better repeatability not shown; planned power 0.10-0.21 at Delta = 0" and gives the §3.5 item 6 figures. Nothing is rerun or re-margined.       |
| yes         | no           | lmeb. The follow-ups of stage 2 plan §6 "lmeb passes" apply: alpha_c from run A stays frozen; L4 uses sigma_p = alpha_c^(-1/2).                                                                    |
| no          | yes          | lmmap. sigma_p = ln 2 stays frozen; L4 uses ln 2 per channel.                                                                                                                                      |
| yes         | yes          | Tie-break, in order: (1) if exactly one of the two has V <= 1.5 (point value, as release medians are read), that arm; (2) else the lower Dbar_A; (3) an exact tie goes to lmeb (registered first). |

The tie-break does not touch the error rate. Both arms have already passed against coord under Holm. Order (1) comes first because a release needs the gate and an arm that meets it dominates for release. Otherwise accuracy decides.

### 3.7 What job 1 stays clean for after the decision

- The B statistic and its rule are computed for coord, the declared calibrated arm of config-v1, as declared.
- If the default changes, the new default's B and release figures on job 1 are reported but labelled "arm selected on this print": winner's curse (Smith & Winkler 2006, the optimizer's curse).
- Job 1 is then not held out for the default-search question.
- The confirmatory figures for a new default come from the next fresh print (the owner's R2 calibration and the stage 3 jobs). Their predictions are frozen before printing.

## 4. Calibrations and cost

- **Count:** 3 arms x 4 capture sets x 5 seeds = 60 calibrations (40 before this amendment). Each calibration produces a baked table, frozen predictions for all 32 cells, and the optimizer picks for the 4 targets.
- **Time per calibration (development measurements):**
  - `fitAndBake` on the card, 2800 photons, 3 workers: 189 s (`run-2026-12-16/runs/run-pairA-2800.json`, `msFitAndBake`).
  - Card-sized fit alone on the runner: coord 25 s, lmmap 28 to 32 s (`repeat-floor/*pairA*`, `repeat-floor-lmmap/floor-pairA-lmmap.json`).
  - lmeb is assumed similar to lmmap, since run C's ratio of lmeb to coord fit time was 1.35.
  - The bake dominates, so per calibration about 3.3 to 3.5 min.
- **Actions:**
  - one job per (arm, capture set), 12 jobs of 5 seeds each, about 17 to 20 min each including setup;
  - 12 jobs run in parallel under the free tier's 20-job concurrency, about 25 min of wall time;
  - about 3.5 to 4 runner-hours in all (about 2.5 for 40);
  - standard runners are free for public repositories (the repository is public, checked through the REST API).
  - ESTIMATE, not run.
- **Print cost:** unchanged. The plate and the 32 cells do not depend on the number of arms.

## 5. Primary recipe set and optimizer-slot fill rule

### 5.1 Why the arm comparison moves to the 24 seeded recipes

- The optimizer's curse applies to the arm that picked a slot's recipe. A recipe is picked when its predicted value lands near the target, so the picking arm's prediction error on it tends to be larger (part 2 §1.3).
- Part 2 neutralised this with 2 leads per arm. With three arms and four slots, equal leads are impossible.
- Any label-invariant rule penalises the arms that agree with each other. The regularised arms (lmeb, lmmap, both pulled toward the same theta0) are likelier to agree than coord, whose picks scatter with its seed spread. That would bias NI and R against the challengers.
- The 24 seeded recipes were drawn before any arm existed, so they carry no arm-dependent selection.
- The price is n = 24 instead of 28 (§7: power 0.21 becomes 0.19 at Delta = 0 and alpha 0.05).
- The 28 stays as a declared sensitivity. B keeps its declared 28.

### 5.2 Rule (fixed now; reads only optimizer outputs)

1. For each target t (index order in `reservedTargets`) and each arm a, collect the shipped optimizer's pick of each of a's successful calibrations (config-v1 defaults: sub-layers on, 0.2 mm, floor `minFractionAt(0.2)`, default switch count, the frozen 5-filament set). Use the arm's frequency share f(t, a, r) = count / number of a's successful calibrations.
2. The pooled score is F(t, r) = sum over the three arms of f(t, a, r) / 3. Each arm weighs one third, even if an arm has failed calibrations.
3. For each target in index order, walk its recipes by decreasing F, breaking ties by the smallest `recipeKey`. Take the first recipe not excluded by part 2's (a) to (d):

   - (a) already taken;
   - (b) one of the 24 unseen or 4 repeat recipes of `recipes-v1.json`, whose error is then read from the cell that already holds it;
   - (c) one of the 16 Dec 13 card recipes or the 64 `sample` recipes: "not measured on job 1";
   - (d) fails `recipeFeasible`.

   Every skip is recorded with its reason.

4. If a target's list runs out, its cell is a blank in the base filament and is not measured.

Properties:

- **Fair:** permuting the arm labels leaves the result unchanged, which a unit test checks.
- **Error-free:** the function takes no measurement and no prediction error.
- **Coverage:** each target gets one slot.
- The slot is the recipe that the largest share of calibrated users would get, averaged over arms.
- The estimate arm does not compete (Q-L1 stands).

Reported per arm and target, descriptively: the target-to-print error of the arm's own modal pick M(t, a) wherever that recipe is printed on the plate; otherwise "not measured".

## 6. What the implementer changes

1. **Job-1 calibration runner** (new, `app/sims/eval2b_calibrations.sim.ts`, dispatched through `sim.yml`, one variant per `ARM` x `SET`):
   - Same route as `app/benchmark/calibrated.bench.ts` (clean estimate, `calibrationInputs`, `runCoverage`, `fitAndBake`, `predictedLin` at 90 degrees), on the k = 4 job-1 capture sets from S7.
   - Loop the 5 declared seeds (§2).
   - Pass the search explicitly: `{ search: ARM }`. For lmeb, add `alpha` read from `lmeb-runA/runA.json`, checking its committed sha256. For lmmap, add `priorSigma: Math.LN2`.
   - Record `search`, `alpha` source hash, `priorSigma`, seed, capture-set hashes, the config-v1 hash, the commit, and fit and bake times. Do not record `defaultFitSearch()`.
   - Write the 32-cell predictions and the 4 optimizer picks per calibration, hashed before anything reads them.
   - Failed fits are recorded with status. The analysis substitutes the start model's predictions for a failed fit (the user keeps the estimate; not checked against the dialog, see §10). Stop and report to the lead if any arm has more than 1 failure in 20.
2. **`app/src/lib/benchmark/arms.ts`** (or `calibratedArm.ts`, where the step-9 calibrated route lives):
   - A calibrated-arm definition parameterised by search: ids `cal-coord`, `cal-lmeb`, `cal-lmmap`.
   - The fit options built from one function, so the three arms differ only in `search`, `alpha` and `priorSigma`.
   - Unit test: for the same inputs, the three option objects are equal except for those keys.
   - `resetOptimizerState` runs between arms, as now.
3. **Slot fill** (`fillOptimizerSlots`, pure function):
   - §5.2 exactly.
   - Unit tests: invariance under arm-label permutation; tie break by `recipeKey`; skips (a) to (d) with reasons; blank when the list runs out; the signature accepts no prediction error or measurement.
4. **S10 analysis script:**
   - §3.5 exactly, with shared bootstrap draws.
   - Unit tests on given data: a known IUT/Holm outcome; the single-distinct-set replicate counted against the challenger; Dbar and V on a hand case.
   - Commit it with the S10 freeze, before any photo of plate 2.
5. **Order (part 2 §5, amended):** step 5 is 60 calibrations; step 6 uses §5.2; step 7 freezes coord x 20, lmeb x 20 and lmmap x 20 with hashes.

**Must not change:**

- the `coord`, `lmeb` and `lmmap` code paths in `app/src/lib/lightmodel/calibrate.ts`, or any change makes an arm not the pre-registered one;
- `DEFAULT_SEARCH` stays `'coord'` until the job-1 verdict;
- `PRIOR_SIGMA` (ln 2);
- `LMEB_ALPHA` stays undefined, and alpha is passed explicitly;
- `recipes-v1.json`, targets-v2, guards and intake, card geometry, the plate 3MF beyond the 4 slots;
- m and the bootstrap seed;
- the coverage rule (legacy, shared by all arms).

## 7. Power and MDE (honest restatement)

NI power at m = 0.27, se(Dbar) = sqrt(sigma_dp^2/n + sigma_dc^2/k), k = 4. Planning sds are from part 2 §2.2 (lmeb runs B and C, development data). No lmmap-specific paired sd exists, so lmeb's values stand in for it. "alpha 0.025" is the Holm first step and "alpha 0.05" the second.

| n   | sigma_dp | sigma_dc | se    | power, Delta = 0 (alpha 0.05 / 0.025) | power, Delta = -0.5 (0.05 / 0.025) | Delta at power 0.8 (0.05 / 0.025) |
| --- | -------- | -------- | ----- | ------------------------------------- | ---------------------------------- | --------------------------------- |
| 24  | 1.47     | 0.24     | 0.323 | 0.21 / 0.13                           | 0.77 / 0.66                        | -0.53 / -0.64                     |
| 24  | 1.6      | 0.24     | 0.348 | 0.19 / 0.12                           | 0.72 / 0.60                        | -0.60 / -0.70                     |
| 24  | 1.88     | 0.24     | 0.402 | 0.17 / 0.10                           | 0.61 / 0.48                        | -0.73 / -0.86                     |
| 24  | 1.6      | 1.1      | 0.640 | 0.11 / 0.06                           | 0.33 / 0.22                        | -1.32 / -1.52                     |
| 24  | 1.88     | 1.56     | 0.869 | 0.09 / 0.05                           | 0.22 / 0.14                        | -1.89 / -2.17                     |
| 28  | 1.6      | 0.24     | 0.325 | 0.21 / 0.13                           | 0.76 / 0.66                        | -0.54 / -0.64                     |

- A challenger that is truly equal to coord passes NI with probability 0.10 to 0.21. The test is underpowered, as declared on Dec 16. Adding a second challenger lowers each one's power further, from the single-test 0.17-0.23 to 0.10-0.21 at Delta = 0. That is the price of controlling the chance of a false switch at 0.05 across two candidates instead of 0.10.
- NI reaches power 0.8 only if a challenger is truly 0.5 to 0.9 dE00 more accurate (sigma_dc = 0.24). The synthetic S6 gap (0.7 to 1.0) is in that range, but §1 explains why it cannot be trusted as an effect size.
- The margin is not inflated to buy power. If NI is not shown, coord stays and Dbar is reported descriptively (§3.6 row 1).
- **R power (planning only, development data):**
  - On the Dec 13 card, lmmap minus coord cross-set medians were -1.52, -0.97, -0.40, -0.69 and -0.97: mean -0.91, sd 0.41 over the set comparisons.
  - If job 1 resembles that, dV is several of its bootstrap se below 0, and R is not the binding test.
  - For lmeb there is no real-card spread. Synthetic run C (fit-to-fit 0.93 against 3.33) suggests the same.
  - The single-distinct-set floor (1/64) is below the Holm first step (0.025).
  - So the joint (IUT) power is about the NI power.
- **k = 4 limitation:** a cluster bootstrap with 4 clusters understates the between-set variance by about (k - 1)/k and is coarse. It is kept as declared. The report must say so.
- **MDE of B** (estimate against coord, n = 28): unchanged at 2.72 (S9 part 1).

## 8. Alternatives rejected

- **Keep "spread <= 1.5" as a switching condition.** It demands more than "no worse and more repeatable" and would refuse an arm that is better on both counts (§3.4).
- **Credit repeatability through a trade-off between spread and accuracy** (an exchange rate). That needs a constant nothing derives. Accuracy already includes the spread's effect on expected error (§3.4).
- **A positive repeatability margin** (for example dV < -0.5). It has no derivation.
- **Bonferroni across the two challengers.** Holm is uniformly more powerful at the same family-wise level.
- **Hochberg** needs positive dependence (Simes), not shown here. **Westfall-Young min-p** on the shared bootstrap could gain power from the correlation between arms, but it adds a resampling-under-the-null construction for a 2-hypothesis family. It was rejected for simplicity, with a possible small loss.
- **Fixed sequence (lmeb first, then lmmap).** It keeps lmeb's earlier level but tests lmmap only in the roughly 0.2 of cases where lmeb passes. That is unfair to lmmap and against the lead's intent.
- **No multiplicity adjustment.** It allows a family-wise false-switch probability up to 0.10.
- **Slot rules:**
  - rotating leads (one arm gets 2 leads), unequal by construction;
  - a seeded draw of the arm with 2 leads, unequal by chance;
  - one slot per arm plus one by draw, same problem.
  - The arm-weighted pooled mode is the only rule found that is label-invariant without randomness. It feeds only descriptive and B uses, not the arm tests.
- **Fitting lmmap's sigma_p** (for example S3's DerSimonian-Laird values) **or theta0 on any data.** That would make it a new candidate, not the pre-registered one. On job-1 data it would also be fitting on the test set.
- **Raising m.** No error was found in its derivation (§3.3).

## 9. Report template additions (S10)

- One table per challenger: p_NI, p_R, p_A, the Holm step, pass or fail.
- Dbar and V with 90 % intervals, coord included.
- The decision row of §3.6 that applied.
- The sensitivity on the 28.
- The slot-fill log.
- The failure counts.
- The clean/not-clean labels of §3.7.

## 10. Not checked, and questions

- **Not checked:**
  - What the calibration dialog shows a user when a fit fails. The "start model" substitution in §6 is an assumption to confirm.
  - lmeb's fit time on the card (assumed close to lmmap's).
  - The 3.5-4 runner-hour figure, which is an estimate and was not run.
  - Whether the optimizer's picks are concentrated enough for a clear pooled mode.
  - The paired sd of lmmap minus coord (lmeb's stands in).
  - How much shared photo offsets cancel in real paired differences.
- **Owner question (via the lead):** the release gate's 1.5 has no derivation in the repository. The project's own MC_SHARE convention gives 2.36 for a pairwise median (lmeb D3). Should the gate read 2.36? This amendment does not depend on the answer, except for tie-break step (1).
- **Parallel work:** the rule audit (`rule-audit-2026-12-17.md`, another researcher) was not read; it did not exist at this commit.

## References

Berger (1982) Technometrics 24:295 (intersection-union tests); Holm (1979) Scand. J. Statist. 6:65; Wellek (2010) Testing Statistical Hypotheses of Equivalence and Noninferiority, 2nd ed.; Smith & Winkler (2006) Management Sci. 52:311 (optimizer's curse); Davison & Hinkley (1997) Bootstrap Methods, ch. 3.8 (clustered data); Westfall & Young (1993) Resampling-Based Multiple Testing.
