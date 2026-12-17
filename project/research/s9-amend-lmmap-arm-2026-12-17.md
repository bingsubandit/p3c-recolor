# S9 amendment: lmmap as a third calibrated arm on job 1, and the rules for all three arms (Dec 17 2026)

Researcher, Dec 17 2026, read at origin/main bccd175, revised against the rule audit at 6cfaa56 (`rule-audit-2026-12-17.md`, P1 and rows 4 and 22). Pre-registration amendment, committed before any job-1 photo, capture set, calibration or prediction exists (no S7 sessions, no config-v1, no S10 freeze on main at this commit). Nothing is scored. No `sealed-*.json`, no photographed Bambu PLA Palette and no locked test set was opened. No colour values appear in this file. Planning inputs are development data only (named where used).

Lead decision (owner approved, Dec 17): `lmmap` joins `coord` and `lmeb` as a pre-registered calibrated arm on job 1 (2B). The rules for lmeb and lmmap are non-inferiority in accuracy against coord at the margin m, plus a repeatability criterion tied to the unmet repeatability gate.

## 0. Conclusions

This file adopts the rule audit's P1 structure, with three changes argued in §3.7: a defined path when no arm meets the 1.5 gate, the 24 seeded recipes as the primary set, and Holm only in the branch where `coord` is a valid status quo.

1. **Arms.** `coord`, `lmeb` (alpha_c from run A, frozen) and `lmmap` (sigma_p = ln 2, frozen). Same start, free set, capture sets and fit seeds; only the search differs. Nothing is fitted on job-1 data. lmmap's inclusion was prompted by seen development results (S6, its own runs): that guides what is tested and is no evidence for it.
2. **Every arm faces the same spread gate** (S_a <= 1.5, release-plan-v2.md:416), computed from predictions only and fixed at S10, before any job-1 photo. `coord` is held to it too.
3. **Burden of proof follows the gate.** If `coord` meets the gate, a challenger must show non-inferiority (NI, margin m = 0.27). If `coord` fails it, `coord` is not a valid status quo: a challenger that is better on spread switches unless harm is shown (lower bound of D above m).
4. **If no arm meets 1.5** (likely, from the Dec 13 floors), the arms shown more repeatable than `coord` (leave-one-set-out jackknife, t with 3 df) form the candidate set, with the same harm guard. Otherwise `coord` stays and the failed gate is recorded.
5. **Tie-break:** smallest point D against `coord`; an exact tie goes to lmeb.
6. **Intervals for D:** two-way (recipe x capture set) variance components with a Satterthwaite t (few clusters); the S9 two-stage bootstrap becomes a sensitivity.
7. **Calibrations:** 60 = 3 x 4 x 5. About 3.5 to 4 runner-hours, 12 parallel jobs, about 25 min of wall time, free on this public repository.
8. **Slots:** per target, the arm-weighted pooled mode of the optimizer picks (label-invariant, error-free). Arm comparisons use the 24 seeded recipes; the 28 is a sensitivity; B keeps its 28.
9. **Power, honestly:** in the NI branch, 0.10 to 0.21 for an equal challenger. In the harm-guard branch, an equal challenger switches with probability about 0.99. Harm is caught with power 0.8 only at a true loss of about 1.1 to 1.3 dE00, so a challenger truly worse by 0.5 still switches in about 84 % of cases. The margin is not changed. The release confirmation (owner R2 session) is the backstop.

## 1. What this amends, and what stays

Superseded in `s9-part2-design-2026-12-16.md` (the text there is unchanged; this file rules where they differ):

- §2.4 items 1 to 3 and the Q-L2 lead decision are replaced by §3 below: the same spread gate for every arm, then NI (if `coord` meets the gate) or a harm guard (if it does not). This adopts the rule audit's P1 (`rule-audit-2026-12-17.md`), with the changes of §3.7.
- The primary interval for D becomes a Satterthwaite t on two-way variance components. The two-stage bootstrap becomes a sensitivity.
- §1.2 to §1.4, the 2/2 coord/lmeb slot rule and the primary set of the arm comparison, are replaced by §5.
- §5, order to S10, step 5: "40 calibrations" becomes 60.

Stays frozen: `recipes-v1.json` and its hash; the 4 targets; margin m = 0.27 (§3.4 checks its derivation); the bootstrap settings (two-stage: recipes, then capture sets; B = 10000; mulberry32 seed 2026121602), now as a sensitivity; k = 4 capture sets with 5 fit seeds each; the card geometry and the plate; the B statistic and its rule (stage 2 plan §4) with coord as the calibrated arm of B; the exclusion rules (a) to (d) of the slot fill.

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

## 3. Quantities, decision rule and inference

### 3.1 Quantities

For arm a, calibration c (20 per arm: capture set s(c), seed), recipe r in the primary set R24 (the 24 seeded unseen recipes of `recipes-v1.json`):

- e(a, r, c): dE00 between calibration c's frozen prediction for r and the job-1 measurement, by the frozen scoring (1A M0-M5, D1-D6, targets-v2). E(a, r) = mean over the 20 calibrations. It already charges the calibration spread to the expected user error.
- D(a, b) = mean over r in R24 of E(a, r) - E(b, r).
- Spread S_a (the audit's definition, adopted): for each recipe, the median over the 150 cross-session calibration pairs (s(c) != s(c')) of dE00 between their predictions; S_a is the median of that over R24. It follows the gate's "independent calibrations of the same card" (release-plan-v2.md:218) and its "median variation" (:416). S_a needs no measurement, so it is computed and committed at S10, with the predictions, before any job-1 photo. The lead confirms the definition matches the gate.

### 3.2 Inference

- **Interval for D (primary).** Per (recipe, capture set), average the 5 seeds of each arm and take the difference d_rs. Fit the two-way random-effects layout without replication (recipes x sets), with mean squares MS_R (df n - 1), MS_C (df k - 1) and MS_RC (df (n - 1)(k - 1)). Var(D) is estimated by (MS_R + MS_C - MS_RC) / (n k). Its degrees of freedom come from Satterthwaite (1946). If the estimate is not positive, use (MS_R + MS_C) / (n k), which is conservative. The one-sided 95 % bounds are D -/+ t(0.95, df) se. Few-cluster reason: Cameron and Miller (2015). The S9 two-stage bootstrap (B = 10000, seed 2026121602) is reported as a sensitivity.
- **Spread comparison (used only in branch 4 of §3.3).** dS_a = S_a - S_coord. Its one-sided 95 % upper bound comes from the delete-one-capture-set jackknife: 4 replicates, each from 3 sets and 3 set pairs, with a t at 3 df (Efron and Stein 1981 for the jackknife variance; Cameron and Miller 2015, few clusters). This is "shown more repeatable" if the bound is below 0. There is no positive margin: any reduction moves toward an unmet gate, and no derived size exists.

### 3.3 Decision (declared now; m = 0.27)

Let G = the arms with S_a <= 1.5 (the point value decides, as the gate is written; intervals are reported).

1. **`coord` in G.** `coord` is a valid status quo, so the burden is on the challengers. A challenger in G switches only if it shows NI: the one-sided upper bound of D(ch, coord) is below m. With two challengers, the NI p-values (the t-distribution p-values of H0 D >= m) are combined by Holm (1979) at 0.05. If both pass, the smaller point D wins.
2. **`coord` not in G, G not empty.** `coord` fails a mandatory gate, so it is not a valid status quo, and the accuracy test becomes a harm guard. An arm in G has "harm shown" if the one-sided 95 % lower bound of D(a, coord) is above m. The bound is not corrected for multiplicity, since a correction would weaken a safety check. Among the arms in G without harm shown, the smallest point D becomes the default (the Bayes action between options of equal cost). If every arm in G shows harm, nothing switches, the gate stays unmet, and the owner decides from the numbers.
3. **G empty.** No arm meets the gate. Let C = the challengers shown more repeatable than `coord` (§3.2).
4. **G empty, C not empty.** The same harm guard as branch 2 is applied within C, and the smallest point D without harm shown becomes the default. The gate stays unmet and is recorded as such. Reason: `coord` fails the gate as in branch 2, and the only progress available is toward the gate.
5. **G empty, C empty.** `coord` stays and the failed gate is recorded.

Tie-break: equal point D goes to lmeb, then lmmap. A change of default also brings the follow-ups of stage 2 plan §6 (lmeb: alpha_c frozen, L4 uses alpha_c^(-1/2); lmmap: L4 uses ln 2).

### 3.4 Margin m (checked, unchanged)

m = T (sqrt(10)/3 - 1) = 0.27 with T = 5 (part 2 §2.1). It is the absolute increase in error at T that the project already accepts from a Monte Carlo nuisance of sd T/3. I found no error in the derivation. Its assumption (the same tolerance applies to the accuracy cost of a search switch) is kept, as the lead accepted on Dec 16 and as the audit agrees ("acceptable as a statement of acceptable loss").

### 3.5 Report (whatever the outcome)

- median and p90 per arm;
- every D with its Satterthwaite interval and the bootstrap sensitivity, per stratum too;
- every S_a with its jackknife interval, against 1.5 and against 2.36 (lmeb D3's derived counterpart);
- dS with its bound;
- the branch of §3.3 that applied;
- the realised power of the harm guard or of the NI test at m;
- the 28-recipe sensitivity;
- failed calibrations.

### 3.6 What job 1 stays clean for

- B is computed for `coord`, the declared calibrated arm of config-v1.
- If the default changes, the chosen arm's job-1 scores are labelled "used for selection" (optimizer's curse, Smith and Winkler 2006).
- The release-gate confirmation is the owner's R2 session (release-plan-v2.md:403), with predictions frozen before it.

### 3.7 Where this departs from the audit's P1, and why

- **Branch 4 (G empty) is added.** In P1, an empty P keeps `coord`. On the Dec 13 card (opened development data, descriptive), lmmap's cross-set medians were 1.80 to 3.53 against `coord`'s 2.77 to 4.50: lower in all 5 set comparisons, yet all above 1.5. So P1 would most likely keep the arm that is worse on the gate's own quantity. That is the error the audit itself names (`coord` kept by default while failing the gate). Branch 4 applies P1's own reasoning to the case where every arm fails.
- **Primary set R24, not 28** (§5.1). The audit did not address slot fairness with three arms.
- **Holm in branch 1 only.** There the status quo is valid and the error to control is a false switch over two chances. In branches 2 and 4, as the audit argues, the error to guard is undetected harm, and a correction would weaken it.
- **The audit's tie-break (smallest point D) is adopted.** My earlier tie-break by the 1.5 gate is redundant once the gate is the first filter.
- **Adopted as proposed:** the spread definition, the uniform gate for all arms, the Satterthwaite interval with the bootstrap as a sensitivity, the uncorrected harm guard, and the disclosure that lmmap's inclusion rests on seen results.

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
- Any label-invariant rule penalises the arms that agree with each other. The regularised arms (lmeb, lmmap, both pulled toward the same theta0) are likelier to agree than coord, whose picks scatter with its seed spread. That would bias the accuracy comparison against the challengers.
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
   - §3.1 to §3.3 exactly: S_a and its jackknife at S10 (before photos); D with the Satterthwaite interval and the bootstrap sensitivity after photos; the branch logic.
   - Unit tests on given data: each of the five branches; Holm in branch 1; the MS_RC fallback; S_a on a hand case (cross-set pairs only).
   - Commit it with the S10 freeze, before any photo of plate 2.
5. **Order (part 2 §5, amended):** step 5 is 60 calibrations; step 6 uses §5.2; step 7 freezes coord x 20, lmeb x 20 and lmmap x 20 with hashes, and commits S_a per arm with its jackknife interval, G, C and the branch of §3.3 that will apply, before any photo of plate 2.

**Must not change:**

- the `coord`, `lmeb` and `lmmap` code paths in `app/src/lib/lightmodel/calibrate.ts`, or any change makes an arm not the pre-registered one;
- `DEFAULT_SEARCH` stays `'coord'` until the job-1 verdict;
- `PRIOR_SIGMA` (ln 2);
- `LMEB_ALPHA` stays undefined, and alpha is passed explicitly;
- `recipes-v1.json`, targets-v2, guards and intake, card geometry, the plate 3MF beyond the 4 slots;
- m and the bootstrap seed;
- the coverage rule (legacy, shared by all arms).

## 7. Power and MDE (honest restatement)

Planning sds are from part 2 §2.2 (lmeb runs B and C, development data); lmeb's paired sds stand in for lmmap's. se(D) = sqrt(sigma_dp^2/n + sigma_dc^2/k), k = 4, n = 24. Normal approximation; Satterthwaite t widens these a little when the set component dominates.

| sigma_dp | sigma_dc | se    | NI branch: power at D = 0 (alpha 0.05 / Holm 0.025) | harm guard: P(harm shown) at D = 0 / 0.5 / 1.0 | true loss caught with power 0.8 |
| -------- | -------- | ----- | --------------------------------------------------- | ---------------------------------------------- | ------------------------------- |
| 1.47     | 0.24     | 0.323 | 0.21 / 0.13                                         | 0.007 / 0.18 / 0.73                            | 1.07                            |
| 1.6      | 0.24     | 0.348 | 0.19 / 0.12                                         | 0.008 / 0.16 / 0.67                            | 1.14                            |
| 1.88     | 0.24     | 0.402 | 0.17 / 0.10                                         | 0.010 / 0.14 / 0.57                            | 1.27                            |
| 1.6      | 1.1      | 0.640 | 0.11 / 0.06                                         | 0.019 / 0.10 / 0.31                            | 1.86                            |

- **NI branch (`coord` meets the gate).** Underpowered, as declared on Dec 16. An equal challenger passes with probability 0.10 to 0.21; power 0.8 needs a true gain of 0.5 to 0.9 dE00.
- **Harm-guard branches.** Underpowered in the other direction, and this is the cost of the burden flip. A challenger truly worse by 0.5 dE00 (about 2 m) still switches with probability 0.82 to 0.86. Harm is caught with power 0.8 only at a true loss of about 1.1 to 1.3 dE00, or 1.9 if the set component is large. The margin is not raised or lowered to change this. The backstop is the release confirmation in the owner's R2 session.
- **Spread comparison (branch 4).** Development planning only: on the Dec 13 card, lmmap minus `coord` cross-set medians were -1.52, -0.97, -0.40, -0.69 and -0.97 (mean -0.91, sd 0.41). If job 1 resembles that, the jackknife bound (t at 3 df, 2.35) is below 0. There are no real-card data for lmeb; synthetic run C (0.93 against 3.33) points the same way.
- **The gate itself.** Every Dec 13 lmmap cross-set median was above 1.5, so branch 4 is the likely path. The gate is then recorded as unmet whatever is chosen.
- **MDE of B** (`coord` against the estimate, n = 28): unchanged at 2.72 (S9 part 1).

## 8. Alternatives rejected

- **The superseded part-2 rule** (NI plus "spread <= 1.5" for the challenger only). It does not hold `coord` to the gate, and at power 0.2 it keeps a gate-failing incumbent about 80 % of the time (audit row 22).
- **NI plus comparative spread in every branch, with Holm** (an earlier draft of this file, never committed). It still kept `coord` by default when NI was not shown, although `coord` fails the gate. Replaced by the audit's burden flip.
- **The audit's P1 unchanged.** Its empty-P branch most likely keeps the arm that is worst on spread (§3.7).
- **A trade-off rate between spread and accuracy, or a positive spread margin.** Neither has a derivation. D already charges the spread to expected error.
- **The 4-cluster bootstrap as primary.** It undercovers with few clusters (about (k - 1)/k of the variance, and discrete). Kept as a sensitivity.
- **Holm or Bonferroni on the harm guard.** It weakens a safety check. **Fixed sequence (lmeb first) in branch 1.** It tests lmmap only when lmeb passes.
- **Slot rules with rotating or seeded leads.** Unequal by construction or by chance. The pooled mode is the only label-invariant rule without randomness found.
- **Fitting lmmap's sigma_p or theta0 on any data.** That would make it a new candidate, and on job-1 data it would fit on the test set.
- **Changing m.** No error was found in its derivation.

## 9. Report template additions (S10)

- At S10, before photos: S_a per arm with jackknife intervals, G, C and the branch that will apply. This is committed with the prediction hashes.
- After photos: the D table, the decision, the sensitivities, the slot-fill log, failures and the clean/not-clean labels.

## 10. Not checked, and questions

- **Not checked:**
  - What the calibration dialog shows a user when a fit fails. The "start model" substitution in §6 is an assumption to confirm.
  - lmeb's fit time on the card (assumed close to lmmap's).
  - The 3.5-4 runner-hour figure, which is an estimate and was not run.
  - Whether the optimizer's picks are concentrated enough for a clear pooled mode.
  - The paired sd of lmmap minus coord (lmeb's stands in).
  - How much shared photo offsets cancel in real paired differences.
- **Owner question (via the lead):** the release gate's 1.5 has no derivation in the repository. The project's own MC_SHARE convention gives 2.36 for a pairwise median (lmeb D3). Should the gate read 2.36? This amendment does not depend on the answer, except for which branch of §3.3 applies.
- **Rule audit:** P1 and rows 4 and 22 were read and are adopted with the changes in §3.7. Its other remedies (P2-P6) were not reviewed here.
- **Not checked:** whether the app's or any script's existing repeatability computation matches §3.1's S_a; the Satterthwaite df under the subtraction of MS_RC (conservative fallback declared).

## References

Cameron & Miller (2015) J. Human Resources 50:317; Satterthwaite (1946) Biometrics Bull. 2:110; Efron & Stein (1981) Ann. Statist. 9:586.
Berger (1982) Technometrics 24:295 (intersection-union tests); Holm (1979) Scand. J. Statist. 6:65; Wellek (2010) Testing Statistical Hypotheses of Equivalence and Noninferiority, 2nd ed.; Smith & Winkler (2006) Management Sci. 52:311 (optimizer's curse); Davison & Hinkley (1997) Bootstrap Methods, ch. 3.8 (clustered data); Westfall & Young (1993) Resampling-Based Multiple Testing.
