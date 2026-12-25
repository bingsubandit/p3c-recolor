# Clipped-solid fix: may it be tested again, and in what order with a finished search? (Dec 23 2026)

> **Result (Dec 25 2026): PASS on all four rules** (section 8). The option stays off and unmerged; adoption is Maia's
> decision, after job 1. Synthetic evidence only.

**Paper only.** No simulation was run, no code changed, nothing dispatched. The first test's verdict stays **FAIL**
([card-clip-prereg-2026-12.md](card-clip-prereg-2026-12.md)). A second test and the use of the last fit-search
selection are the owner's decisions; section 6 is a draft for the first.

Labels: **[M]** measured in a committed result, **[C]** read from code or a committed document, **[A]** arithmetic of
this note on the committed per-run errors of runs 0 to 103, **[J]** judgement. The surplus runs 104 to 191 were not
opened. No locked or sealed set, photo or DNG was read.

## 1. Recommendation

1. **One second test of the unchanged fix is defensible, as the last one**, at the stricter level 0.025 instead of 0.05
   for the two rules that can be tightened, with fresh seeds and **2112 affected runs**, about 550 to 620 core-hours.
   The chance of wrongly adopting the fix over both attempts is then at most 7.5 %. It cannot be brought back to 5 %.
2. **Fix first, search unchanged, nothing combined.** Keep the last fit-search selection unspent. The real-data
   decision between searches is already registered: job 1.
3. **Decide the fix before job 1's first photo or leave it out of job 1.** Job 1 forbids changes to the fit code of its
   arms after registration. This is the real deadline.
4. **Show a measured solid as measured.** The fix makes the solid's own prediction slightly worse on average. This is
   separate from the test and needs its own decision.

## 2. Is a second test legitimate?

### What went wrong the first time

The sample size was derived for the mean only. For the tail rule the test was weak from the start [A]:

| true change of the 90th percentile | chance that 101 runs pass the tail rule |
| ---------------------------------- | --------------------------------------- |
| as observed (-0.18)                | about 0.38 to 0.45                      |
| -0.10                              | about 0.29                              |
| none                               | about 0.13                              |

So the FAIL says little either way: it was the likelier outcome even for a fix as good as this one looked. That is a
reason to test properly, not a reason to read the first result as a pass. The verdict also does not hang on the
bootstrap seed: 9 % of the resampled changes lie at or above the margin, against the 5 % allowed.

### Family-wise error over two attempts

For any one rule that is truly violated, the chance of adopting the fix is the chance of passing at the first attempt
plus that of failing it and passing at the second.

| level of attempt 2 | independent attempts | upper bound |
| ------------------ | -------------------- | ----------- |
| 0.05 (unchanged)   | 0.0975               | 0.10        |
| **0.025**          | **0.0738**           | **0.075**   |

**Correction: 0.025 one-sided at attempt 2** (Bonferroni over two attempts). Had both attempts been declared at 0.025,
the family-wise error would be 0.05, and attempt 1 would have failed under that level too. But it was run at 0.05 and
would have been accepted at 0.05, so the honest figure is 0.075. No choice at attempt 2 restores 0.05. The bound covers
rules 1 and 2. It assumes the bootstrap bound holds its level; the check below gives 0.017 at a nominal 0.025.

**There is no third attempt.** Otherwise the bound means nothing.

### What stays and what changes

| must stay identical                                                              | may change                                                              |
| -------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| the fix: code at 5a8cd299, option `releaseOutOfRange`, references never released | run seeds, truth, scoring and bootstrap seeds: all fresh                |
| search `coord`, rounds, photons, fit seeds                                       | sample size, fixed in advance and derived for all rules                 |
| synthetic cards, noise, K/W scale, targets, error measure                        | level of rules 1 and 2: 0.05 to 0.025 (stricter)                        |
| the four rules, the conjunction, the margin 0.15                                 | the arms that decide nothing (`lm`, `floor002`) are dropped             |
| definition of "affected"; a failed fit fails the test                            | no stage 1: the size is fixed, so there is no interim look at any error |

The first test's runs, both the analysed ones and the surplus, are never pooled with the new ones.

### Is every rule still the right one?

- **Rule 1, mean below 0: keep.** With this sample it is almost sure to pass if the first estimate was near the truth.
  It is no longer the question.
- **Rule 2, 90th percentile: keep, margin included.** It is the reason for the second test, so changing it would be
  moving the goalposts. The margin is not neutral, though. Its formula at the error it was derived for (3.5) gives 0.15;
  at the measured mean error (5.28) it gives 0.10 and at the measured 90th percentile (7.26) 0.07 [A]. The registered
  value is therefore the generous one. Tightening it now would also be a change after seeing data, so it stays, and the
  result must be reported against 0.07 as well, deciding nothing.
- **Rule 3, no class pays: keep, at 0.05.** This rule fails only on proven harm, so a level of 0.025 would make it
  _easier_ to pass. It was weak with about 20 runs per class. With about 420 it becomes a real check, and all five
  classes get tested. A class with exactly no effect fails it by chance in 5 % of tests.
- **Rule 4, bit-identical when unaffected: keep.** The first test had only 3 such runs; the second has about 60 to 100.
- **What none of the rules says:** single cards can get worse. In the first test 24 of 101 did, 14 by more than 0.15,
  one by 2.7 [A]. That share must be reported beside the verdict.

## 3. Sample size for all rules

**Method [A].** The spread of the change of the 90th percentile comes from the paired bootstrap of the 101 published
pairs (100000 resamples): standard error 0.245 at n = 101, so sigma = 0.245 x sqrt(101) = 2.46. The standard error
falls as 1/sqrt(n). For 80 % power at the one-sided level 0.025:

`n = ((1.960 + 0.842) x 2.46 / (0.15 - D))^2`, with `D` the true change of the 90th percentile.

| assumed true change `D` | n at level 0.05 | n at level 0.025 | runs, about | core-hours, about |
| ----------------------- | --------------- | ---------------- | ----------- | ----------------- |
| **none (0)**            | 1663            | **2112**         | 2240        | 550 to 620        |
| half the observed       | 650             | 825              | 870         | 215 to 240        |
| as observed (-0.18)     | 342             | 434              | 460         | 115 to 125        |

**Choice: `D` = 0, n = 2112.** This is how the focus card gate planned its non-inferiority rule. It does not lean on the
favourable estimate that prompted the second test. With n = 434 the test passes in only about 25 % of cases if the fix
leaves the tail unchanged, and there is no further attempt to repair that.

**Uncertainty.** One tail of 101 runs determines sigma poorly. Repeating the first test from its own smoothed data gives
sigma between 1.7 and 3.8 (5 to 95 %), hence n between about 970 and 5100. The power at n = 2112:

| true change | sigma 1.67 | sigma 2.46 | sigma 3.82 |
| ----------- | ---------- | ---------- | ---------- |
| none        | 0.98       | 0.80       | 0.44       |
| -0.10       | above 0.99 | above 0.99 | 0.85       |
| -0.18       | above 0.99 | above 0.99 | 0.98       |

So the size is safe if the fix helps the tail at all, and uncertain only if the change is exactly nil. n is not
re-estimated during the test.

**Check of the method [A].** The registered bootstrap rule was applied to artificial tests drawn from the smoothed 101
pairs (2000 per row, 1000 resamples each, n = 2112 up to one run). At level 0.025 it passed in 0.84 with no change,
above 0.99 at -0.10, 0.50 at +0.05, and 0.017 at the margin itself. Without smoothing the 90th percentile jumps between
single runs and the power at small n is lower (at n = 400: 0.52 instead of 0.84), one more reason against 434.
Smoothing is an assumption.

**Other rules at n = 2112.** Rule 1 needs far fewer runs (the first test was planned with 101). Rule 3 passed in every
artificial test at the observed effects. Rule 4 has no sampling error. If the tail does not change, the whole test's
power depends on how the mean and the classes behave; the first test cannot tell.

**Cost.** Measured [M]: 789 job-minutes on 4 cores for 192 runs, 16.4 core-minutes per run. Dropping the three arms that
decide nothing saves about 1.8 minutes [A, from the fit times]. The runners are free for this public repository. In 40
jobs of 56 runs a job takes about 4 to 5 hours, under the limit of 6; with 12 jobs at a time the test takes most of a
day, unattended.

### The case against this recommendation

- **The retry was chosen after seeing a near miss in the good direction.** Had the 90th percentile risen, nobody would
  propose a second test. The correction limits the error rate; it does not remove that asymmetry.
- **The first registration said that a miss counts as not passed.** Retrying whenever a guard fails narrowly teaches the
  project that its guards are negotiable.
- **More synthetic runs give certainty about the generator, not about cards.** The expected gain is 0.3 dE00 at an error
  of 5.3. The larger unknown is whether it helps on a print, and no number of runs answers that.

**Why the recommendation still stands [J].** The failed rule had less than even odds of passing at the effect that was
observed, a documented planning error rather than an unlucky result. The second attempt is stricter, larger and final.
The mechanism was seen on a real card before the first test. If the owner weighs the third point more, the
honest alternative is **no second test**: leave the fix off and register its predictions as a descriptive extra on
the next real evaluation print.

## 4. Order: fix, search, or both together

### Facts that decide it

- **In simulation the fix does not gain more with a better search** [M]: -0.30 with `coord`, -0.27 with `lm`. The larger
  gain with a converged fit (0.9 against 0.4) comes from one real card, development data, with wide intervals.
- **Better searches already win on synthetic cards** [M]: `lm` against `coord` 4.15 to 5.28 here, and also in the
  first search selection and the fit guard. Another synthetic win would add nothing.
- **The obstacle is real data** [C]. `lmfast` improved the check print (9.69 to 5.69) but worsened the Prusa holdout
  (4.12 to 5.40). The decision ledger marks that holdout **spent for this question**. `lmmap` and `lmeb` then failed
  their own registered criteria.
- **Job 1 already decides the search on a fresh print** [C]: `coord`, `lmeb` and `lmmap`, lowest expected error ships.
  It selects on neither the Prusa set nor synthetic cards.
- **"A finished search" is not yet one method.** The rescue in the fit-guard note (part 3) is a draft with restarts and
  a choice among end points. It would have to be specified before any test.

### The options

| option               | how the cap stays honest                                                                                                                                                                               | for                                                                 | against                                                                                                                                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Fix first**        | nothing spent: one fixed correction against shipped code, no Prusa data, no variants                                                                                                                   | independent question; unaffected cards cannot change                | the gain with the shipped search is the smaller one on the real card                                                                                                                                                                      |
| Search first         | spends the last selection. Must be specified first, then pass the locked sets once; the holdout is no longer clean for it                                                                              | the larger effect                                                   | collides with job 1; a failure leaves nothing for later; the fix would then need a new test against a new baseline, no longer the identical one                                                                                           |
| Combined 2x2 (cards) | spends the last selection as soon as a search cell may be adopted. If the search cells decide nothing, it is free, but then it adds no decision. Needs a correction over the cells that may be adopted | cheap to add: most of a run is computing the truth, which is shared | the fix would no longer be tested alone; synthetic cards cannot settle the search; the interaction (0.03 in the first test) is far too small to detect; a search failure on the locked sets would leave the fix's status open to argument |

**Recommended: fix first.** If a finished search is tested later, the fix, if adopted, is on in **both** of its arms,
so that the test again compares one thing. The first test's `lm` figures suggest the fix carries over; they do not
prove it.

### Interaction with job 1

- The job-1 amendment lists "any change" to the `coord`, `lmeb` and `lmmap` code paths as making an arm not the
  registered one. The Dec 13 card, whose solid yellow is clipped, is its calibration card, so the fix **would** change
  all its calibrations.
- If the fix passes everything before the first job-1 photo, the lead can amend job 1 to switch it on **for all three
  arms alike**. The branch supports `coord` and `lm` only [C]; `lmmap` and `lmeb` would need code and tests first.
- Otherwise job 1 runs as registered, with the fix off. **Do not delay the photo session for this fix [J].**

## 5. The solid got worse and the albedo is too low: a flaw a user would notice?

**The solid: yes, a real side effect, small on average and possibly large on a single card.**

- Mechanism [C]: today the albedo is inverted until the solid matches its reading exactly. The fix gives up that match
  in one channel, so the mixes can improve while the solid drifts.
- Size [M]: the solid's error rises from 4.81 to 5.43 on average, less than one photo's noise (1.04). Mixes with the
  same filament improve from 5.44 to 5.06. No interval, class or worst case was reported for the solid.
- Both values are against the true colour, which lies outside sRGB. Part of either error is a colour no screen can
  show; how much was not computed.
- On the Dec 13 card the converged fit with the channel released still missed the solid yellow by about 8 [M]. That
  would be visible, for example in a pure yellow part. It could also make the optimizer choose or avoid the pure
  filament wrongly.

**The albedo: not by itself a flaw [J].** 0.19 against 0.32 is not a like-for-like comparison. The "truth" is a plain
average over the wavelengths of a band. The model's channel is linear sRGB, which subtracts other wavelengths; that is
why the reading is 0 in the first place. One effective channel must therefore sit below the band average. Two further
pulls act downwards: the solid cell is still compared with a floor near 0, and the search starts from the estimate and
stops early. The exact inversion of today drives the same albedo towards 0, further from the truth. The number does show
that the fix is a repair inside a three-channel model, not a recovery of the filament's physics.

**How the app should show a solid whose reading we have:** show the reading, not the model.

- For the one-filament recipe, the direct measurement beats the model. With a photo noise of 1.04 and a model error of
  about 5.4, the best weighted average gives the reading 96 % of the weight [A].
- A clipped channel means "at or below 0". Showing it as 0 is right on a screen. Say it in words: "Measured on your
  card. The real colour is a little more saturated than a screen can show."
- `corrections.ts` already does this for one recipe: the observed colour replaces the prediction, and other angles shift
  by the same difference [C]. Card readings do not reach it today [C]. Feed them in as a separate source, not as a user
  correction; the user's own correction wins.
- Keep the model's own error visible. The calibration table compares readings with `predictedLin`, which includes
  corrections [C]; it must switch to the uncorrected prediction or solids will always show an error of 0.
- Limits: the card measures walls only, so tops stay an assumption. A solid and a mix with very little of a second
  colour may show a small jump.
- No fit runs and no other mix changes, so this is not a search selection. It must stay **out** of the second test,
  whose fix has to be identical, and the benchmark must keep scoring the model without it. It helps today's calibrations
  as well, where the model cannot get as bright as the reading.

If the fix is adopted, this display change should ship with it [J].

## 6. Pre-registration of the second test

> **APPROVED by the owner on Dec 23 2026** (size 2112 affected runs, overall risk of a wrong pass up to 7.5 %). Binding,
> with the additions below the section, as of the commit that says so at their end. Nothing of this test had run then.

**Status.** Second and last attempt. The first failed its tail rule and stays a FAIL. The second was proposed after
its results were seen. Its size was derived from them. Whatever the outcome, both attempts are reported together.
**Synthetic evidence only: a pass allows the change to be built in, it is not an accuracy claim.**

**Question, arms, truth, readings, scale, flag rule, targets, error.** As in
[card-clip-prereg-2026-12.md](card-clip-prereg-2026-12.md) including its registered clarifications, unchanged. Arms:
`current` and `released`, both with `coord` (`lm` and `floor002` are reported only,
see the additions). The product code is that of commit 5a8cd299. Before registration it is
shown that both arms are byte-identical to that commit on the test fixtures. If main has changed the fit since, the
test still runs on 5a8cd299 and the difference is stated.

**Decision rules.** `d` = rms(`released`) - rms(`current`), paired by run, over the affected runs.

1. **Primary:** the one-sided **97.5 %** upper bound (Student t) of mean `d` is below 0.
2. **Tail:** the one-sided **97.5 %** upper bound (paired percentile bootstrap over runs, 10000 resamples, type 7
   percentiles) of the difference of the arms' 90th percentiles is at most **0.15 dE00**.
3. **No class pays for the others:** in every set class with at least 20 affected runs, the one-sided 95 % lower bound
   of mean `d` is not above 0. (Not tightened: a higher confidence would make this rule easier to pass.)
4. **No effect elsewhere:** in every unaffected run the two arms give bit-identical optics.

All four must hold. A failed or non-finite fit is listed and fails the test. A job that dies without a file is rerun
with the same seeds.

**Error rate.** At most 0.05 + 0.025 = 0.075 over both attempts for rule 1 or rule 2. No third attempt, on any seeds, of
this fix or of a variant of it, on this synthetic design.

**Sample size.** n = 2112 affected runs: 80 % power for rule 2 at no true change, level 0.025, sigma 2.46 (section 3).
Fixed: no stage 1, no interim look, no extension. Runs are analysed in index order from 0 to the 2112th affected one.
Dispatch: indices 0 to 2239, the affected share so far being 183 of 192. If they hold fewer than 2112 affected runs, the
next indices are dispatched in order. The `count` task is the only one that may run before the analysis; it prints no
error value. Runs beyond the 2112th affected one are ignored and never read.

**Seeds.** Run seed = 7200000 + `i`. Truth 20270101, scoring 20270102, bootstrap 20270103. Fit seeds are the app's. No
run of the first test is used. Debugging: `i` >= 90000, at most one run, only to show that the reduced script writes a
complete file; its errors are not read.

**Script.** `app/sims/card_clip.sim.ts` of 5a8cd299 with these changes only: the seeds; the level of rules 1 and 2; the
fixed n in place of stage 1; the added reports below. Before registration, a unit test
feeds the `merge` task made-up run files and checks each rule on both sides of its limit.

**Reported, deciding nothing.**

- Share of runs that get worse, share worse by more than 0.15, and the largest worsening.
- The tail bound against 0.07, the margin formula at the first test's 90th percentile.
- The solid's own error per class: mean, 90th percentile, worst; and the same with true colour, reading and prediction
  clipped to sRGB, as a screen shows them.
- Share of affected runs per class; error with and without the released filament; fit time.
- The released albedo is not compared with the band average again (section 5).

**The cap.** This test does not use the one remaining fit-search selection: one fixed correction, no Prusa data, search
unchanged, no variants, no search arm. Adding any of these voids that statement.

**After the verdict.**

- **Fail:** the fix is dropped in this form. The option stays off. No retuning.
- **Pass:** the locked-set check of the first registration, unchanged. Count out-of-range solids in the inputs only; a
  set without any must give bit-identical optics and is not scored; otherwise score it once, both arms; a set that gets
  worse by more than 0.15 mean stops the change. Then the job-1 question of section 4. Confirmation on a real card and
  evaluation print follows, predictions of both arms registered before the photos.

### Additions at approval (before any run of this test)

**Changed on the lead's instruction with the approval:** `lm` (both arms) and `floor002` are run on the affected runs and
reported, as in the first test. They decide nothing and no search or variant is ever chosen from them, so they spend
nothing of the fit-search cap (section 4: search cells that decide nothing are free). This replaces the dropping of those
two arms and reads "no search arm" above as "no search arm that could be adopted".

**Gaps filled.** Every clarification of the first registration holds (the K/W map for readings and true colours; flag
rule "raw at or below 0, or scaled at or below 0"; K and W references never released). Further:

- The solid's own error: the solids of the released filaments. "Clipped to sRGB" clips each linear channel to 0 to 1 on
  the model scale (where the app holds colours) before Lab. The reading's error is the solid observation's value against
  the true colour, both clipped. Per class means set class 0 to 4; statistics are mean, median, 90th percentile, maximum.
- Shares of worse runs are over the 2112 affected runs; "worse" is d above 0, "by more than 0.15" d above 0.15.
- The rules are in `app/sims/lib/cardClipRules.ts`, split from the script so that
  `app/tests/unit/cardClipRules.test.ts` can feed them made-up runs (each rule on both sides of its limit).
- **Batches.** One dispatch of `sim.yml` with 80 jobs, job k running indices 28k to 28k + 27 in 4 processes, at most 10
  jobs at once (`max-parallel: 10`, added to the workflow on this branch only). A dead job is dispatched again with the
  same indices. If indices 0 to 2239 hold fewer than 2112 affected runs, further jobs k = 80, 81, ... follow, four at a
  time, until they do.
- Then `count` (no error value) and `merge`, once.

**The fix is unchanged.** `git diff 5a8cd299 -- app/src app/tests/fixtures` is empty; the golden fits, `fitParity` and
the release tests pass. main has changed since (tops readout, set and trust code); none of it under `lightmodel` or in the
card measurement and fit, and the test runs on the branch's product code, that of 5a8cd299.

**Before the runs.** Merge and analysis on 2240 made-up files (8.9 MB): 9 s, results file 56 kB. One debug run
(i = 90003) on Actions with the job command, completeness only.

**Debug run used** (the only one): i = 90003, run 51424468128 at d95eb196, 686 s. The file is complete (all five arms,
all added figures, finite); no error value was read.

**Binding.** This registration, `app/sims/card_clip.sim.ts`, `app/sims/lib/cardClipRules.ts` and `sim.yml` are binding as
of the commit that adds this sentence. Nothing changes after the first run.

## 7. Plan for an implementer (only after approval)

1. Owner decides the points of section 8. Lead moves section 6 into its own file with the approved numbers.
2. On a new branch from `sim-card-clip`: the script changes listed above and the unit test of `merge`. No change under
   `app/src`.
3. One debug run on Actions; check that the file is complete, not its errors.
4. Commit script and text as binding; record the hash; CI green.
5. A runner dispatches 40 jobs of 56 runs (4 processes each), then `count`, then `merge` once.
6. Append the results to the registration as they come out. Pass or fail, stop and report to the lead.
7. Separately, if approved: the display of measured solids (section 5) with unit and component tests.

## 8. Decisions for the owner

1. Second and last test of the unchanged fix, yes or no? Accepting that the overall risk of a wrong "yes" is up to 7.5 %.
2. If yes, the size: 2112 (recommended) or 434, which is a fifth of the computing time but would probably fail a fix that
   simply leaves the worst cards as they are.
3. Keep the last search selection unspent and let job 1 decide the search (recommended)?
4. Show measured solids as measured, as a separate change?

## 9. Not checked

- Whether the locked sets contain out-of-range solids (their inputs were not opened).
- The per-run files, hence the solid's error by class or its worst case.
- Whether the shape of the tail beyond 101 runs resembles the smoothed data used in section 3.
- How much work the fix needs in `lmmap` and `lmeb`.
- Any claim about a real print. The generator's spectra are assumed shapes.

## 8. Result of the second test

**PASS.** Binding commit 79e6b529 (CI green); runs: Actions 51432461912 (80 jobs, all succeeded at the first attempt,
about 630 core-hours), count 51765402107, analysis 51765723977. Full figures: `card-clip-2026-12/results-second.json`.
2240 runs, 2151 affected; analysed once: the 2200 runs up to the 2112th affected one, no failed fit. d is the released
arm's mean dE00 minus the current arm's (negative is better).

| Rule                              | Limit        | Measured                                                       | Verdict |
| --------------------------------- | ------------ | -------------------------------------------------------------- | ------- |
| 1: upper bound of mean d (97.5 %) | below 0      | mean -0.268, sd 0.611, bounds -0.294 to -0.242                 | pass    |
| 2: upper bound of p90 difference  | at most 0.15 | p90 6.877 current, 6.563 released; upper bound -0.188          | pass    |
| 3: no set class worse (95 %)      | lower <= 0   | mean d -0.304, -0.318, -0.244, -0.292, -0.178 (classes 0 to 4) | pass    |
| 4: unaffected runs                | identical    | 88 runs, none differs                                          | pass    |

Reported, deciding nothing:

- 27.1 % of affected runs are worse, 16.8 % by more than 0.15; the largest worsening is 2.55. The tail bound is also
  below the first proposal's 0.07.
- Mean dE00, current to released: 5.060 to 4.792 (`coord`), 4.155 to 3.860 (`lm`, d -0.295, bounds -0.314 to -0.275).
  `floor002` 4.916: 0.143 better than current, and released is 0.125 better than it.
- **The released solid itself gets worse** (3204 solids, mean / p90 / worst): 4.81 / 8.08 / 16.05 current, 5.40 / 8.48 /
  16.52 released; clipped to sRGB 2.02 / 3.98 / 12.33 and 2.28 / 4.09 / 12.65. Released mean by class 4.84, 6.08, 5.28,
  5.67, 4.50 against 4.32, 5.41, 4.69, 5.19, 3.80. The gain is in the mixes, not in the solid. The clipped reading
  itself is 0.46 from the clipped true colour (p90 0.89).
- Mixes with the released filament 5.24 to 4.88, without it 4.07 to 3.93. Fit time 29 s to 33 s.

**Locked-set input count** (inputs only; no fit, error or score). Out-of-range solid channels: Prusa holdout 0 (97 rows,
no solid), check print 0 (11 rows, no solid; its predictions are fitted on the model test print), model test print 0 (28
rows, 4 solids, none within 0.001 of 0). The rows are those of `app/sims/enginefit/locked.json`, equal to a fresh
`dump_locked.py`. By the first registration's step 2 no set is scored or spent, so the locked sets say nothing about the
fix. No solid is flagged, so no channel is released and the fit is the released arm's unaffected case; bit-identical
optics were not shown by a separate fit of each set.
