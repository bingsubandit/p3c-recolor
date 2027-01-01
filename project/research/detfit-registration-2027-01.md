# Registration: the card fit solved without Monte Carlo noise (`lmmap`, deterministic)

Written and committed before any registered run, and changed after a review, also before any run ("Changes after review" at the end), and amended on Jan 1 after the first run of gate 0, before any fit was scored ("Gate 0"). This uses the last permitted fit-search selection on Prusa's fitting set (`lmeb-predeclaration-2026-12.md`, "Cap"). Afterwards there is none before 1.0.

## Why

The first attempt at plan step 3A.3 did not pass on R (5.25 against 1.5). On photos of that card the fit seed alone moved the prediction. Exploratory synthetic cards (truth numbers 1 to 3) showed the cause is sampling noise. The candidate was chosen on those cards; they score nothing here.

## Arms

- **T:** the fit on `main` at commit `8582fd59` (`calibrate.ts`, `lmmap`).
- **D:** the same objective, prior, bounds and start, solved by adding-doubling (single filaments) and the cell solver with adjoint slopes (mixes), coarse mesh first and fine mesh last, Marquardt damping from 1e-3, stopped when the expected remaining decrease is below (0.43 dE00)^2 / 2, at most 40 steps per stage (`app/src/lib/lightmodel/detfit/`). Not reachable from the app.
- Code of D and of the scripts: commit `3ebe96c7` (branch `fit-det`). Mesh, cone (8 x 48, see gate 0), stop and damping are fixed there. Gate 0's run at 8 x 48, part S and part P run on one commit, the head of `fit-det` that holds this text; nothing is pushed to the branch between the first of these jobs and the last.
- Both arms get the same readings and the same free filaments.

## Gate 0, solver (before any fit is scored)

Every mixed card cell of five sets (brown, CMY, translucent, dark, matte) at 4 fresh parameter draws (draws 211 to 214 at mu_t x 1), plus one draw at mu_t x 0.3 (draw 215) and one at x 3 (draw 216): |solver - kernel| per channel within a limit. Draws 201 to 206 are not used: a cell of draw 201 (translucent, cell 5) was computed in a rehearsal. Every record names its commit.

### First run, 6 x 24 cone: FAIL (stays a FAIL)

Run 53127078466 on commit `1dd6f424`, Jan 1: kernel at 3 million photons, limit max(3 standard errors, 0.5 %). 6 of 390 cells failed (brown 0, CMY 0, matte 1, translucent 3, dark 2); largest miss 1.18 %, every failing channel a dark one; mean of difference / standard error over the 1170 comparisons -0.52 (the solver reads low on average).

Worst channel of each failed cell:

| Set         | Draw | mu_t x | Cell | Filaments | Ratios        | solver - kernel | standard error | in standard errors |
| ----------- | ---- | ------ | ---- | --------- | ------------- | --------------- | -------------- | ------------------ |
| matte       | 215  | 0.3    | 10   | 2+3       | 0.85/0.15     | -1.16 %         | 0.27 %         | 4.3                |
| translucent | 215  | 0.3    | 3    | 1+2+3     | 0.35/0.5/0.15 | -0.95 %         | 0.27 %         | 3.5                |
| translucent | 215  | 0.3    | 6    | 1+3       | 0.85/0.15     | -1.18 %         | 0.32 %         | 3.7                |
| translucent | 215  | 0.3    | 9    | 0+1+2     | 0.35/0.35/0.3 | -0.59 %         | 0.16 %         | 3.7                |
| dark        | 215  | 0.3    | 13   | 0+1+2     | 0.15/0.2/0.65 | -0.72 %         | 0.23 %         | 3.1                |
| dark        | 216  | 3      | 13   | 0+1+2     | 0.15/0.2/0.65 | -0.56 %         | 0.17 %         | 3.3                |

### Amendment of Jan 1 (lead decision), and the run at 8 x 48

The first rule was flawed as a test: with 1170 comparisons at max(3 standard errors, 0.5 %) a solver without any error expects 1.2 failures among them and fails the gate with about 70 % probability. Amended before any fit was scored, for the one run at the 8 x 48 cone:

- kernel at 12 million photons a cell (was 3 million), which halves the standard error;
- limit max(k standard errors, 0.5 %), k from a two-sided 5 % over all comparisons together (Bonferroni), computed in code from their count (`gate0Sigmas`; 4.09 for 1170).

The amendment does not rescue the 6 x 24 result: under the corrected factor one of its cells (matte, 4.3 standard errors) still fails. The largest allowed miss falls from 1.08 % to about 0.74 %. The draws and kernel seeds are those of the first run.

All five sets are run at 8 x 48 once. If any cell fails, stop.

### Outcome of the run at 8 x 48, and the owner's decision (Jan 1)

Run 53135748822 on commit `ffb4c717`: **FAIL by the rule above.** 3 of 390 cells, all translucent, 0.52 %, 0.55 % and 0.61 % against 0.5 %; the other four sets have no failing cell. Over all cells the solver reads 0.06 % low on average; the largest colour difference is 0.125 (CIE76, all cells), the median 0.03.

The owner decided to count gate 0 as passed: the difference is too small to see. Decided before any part of S or P was started; no fit had been scored. So "gate 0 passed" in later reports means "accepted by the owner", and the analysis script still prints FAIL for it. No limit, statistic or margin of S, P1 or P2 changes. They run on `ffb4c717`. The cause of the difference is being looked for separately and does not change that commit.

## Part S, synthetic

Sets: brown, CMY, translucent, dark, matte, each with black and white held. Truth numbers 101 to 104 for each: 20 cards. The card is the statistical unit.

- Truth colours come from the kernel at 3 million photons, not from D's solver.
- Two readings of each card, 1.3 dE00 noise each, on the colour cells of the app's card.
- T is fitted with seeds 20261217, 20261318, 20261419; D once.
- Predictions of both arms: kernel, 60000 photons, the same seed, 32 mixes not on the card.

Gates:

- **S1 accuracy.** Per card: mean over readings (and seeds) of the median dE00 to the truth, D minus T. Pass: one-sided 95 % t upper bound (19 df) below 0.
- **S2 stability.** Per card: median dE00 between the predictions from the two readings, D and T. Pass, all of: (a) T with a different seed in each reading: one-sided 95 % t upper bound of D minus T below 0; (b) T with the same seed in both readings, which is what users have because the app uses one fixed seed: D is no worse, the same upper bound of D minus T at most 5.4 % of T's value (the mean over the cards of T's same-seed distance); (c) D's median over the 20 cards at most 1.5 (the release gate for R).
- **S3 numerical error.** D against D on the next finer mesh with a stop 100 times tighter: median at most 0.43 dE00 on every card. The share of cards where a start at the truth ends more than 0.43 away is reported.
- **S4 convergence.** D stops by its tolerance on all 40 fits; none at the cap.
- **S5 time.** Median of D's 40 fits at most 90 s on one thread, dev-box scale, and at most 90 s as the median of each set. The 40 D fits of part S run on one thread.

## Part P, Prusa's fitting set only

121 mixes, 24 filaments. The holdout file is not read; the reader refuses its key.

- Rows as in the Dec 16 runs: observations are the mixes, filaments in the order of their first mix, start by the legacy rule with the published TD where there is one.
- T with seeds 20261217 + 101 s, D once. Predictions: kernel, 20000 photons, seed 7.
- Statistic: per mix, error of D minus mean error of T over its seeds; then the mean. Interval: the Dec 16 bootstrap clustered by filament (Exp(1) weights, B = 10000, seed 2027010101; a mix is weighted by the product over its filaments).
- Margin: the 95 % one-sided upper bound is at most 5.4 % of T's mean error over the same mixes in the same run. Derivation: 5.4 % is the project's accepted inflation from numerical noise (`photonBudget.ts`, sqrt(1 + 1/9) - 1). About 0.3 dE00 at the Dec 16 level of 5.5.

Gates (both must pass; lead decision of Jan 1):

- **P1, unseen combinations, accuracy no worse.** The 58 filament combinations are dealt into 6 folds by a fixed shuffle (seed 20270101). All ratios of a combination fall in one fold, so a test mix is a combination the fit never saw. The one combination with a filament found nowhere else stays in training in every fold and is not tested. T with 8 seeds.
- **P2, unseen filament, accuracy no worse.** Leave one filament out, each of the 24 in turn, one job each: every mix that holds it is a test mix, none of those trains, and its optics stay at the estimate. T with 3 seeds (20261217, 20261318, 20261419). A mix of two (or three) filaments is a test mix in two (or three) of these runs. Its error of an arm is the mean over those runs, so each of the 121 mixes counts once. Statistic, interval and margin as in P1.

P2 sees the fit of the left-out filament not at all: it asks whether D's fit of the other filaments carries over to mixes with an unfitted one.

Reported with no verdict: medians, 90th percentiles, the per-filament table of P2, and how many of D's fits on these rows did not stop by tolerance.

## Verdict

Gate 0, S1 to S5, P1 and P2 must all pass (intersection-union, each at 0.05). Run once. A crashed job is rerun unchanged; nothing else is. A job that is missing, incomplete or given twice, or a record of another cone or commit than gate 0's run at 8 x 48, give **no verdict**, never a pass. Records of the first run of gate 0 may be given too, at commit `1dd6f424` only.

## Threads and time limit

- D's rows are solved on the runner's 4 cores by node worker threads through D's `solveRows` option (`sims/lib/fitdetPool.ts`); the result is the same byte for byte as on one thread (`tests/fitdet/fitdetPool.test.ts`). Used for D in P1 and P2, and in part S for the fits of S3 (finer mesh, start at the truth). Not for the 40 D fits of S, which S5 times, nor for the reference fit. T and the kernel run as in the app.
- A D fit still running after 5 h ends at its best point (test runs only; D has no limit by default). It is scored like a fit at the 40-step cap: unconverged, stop `deadline`, and counted in the report. In part S it fails S4; in P1 and P2 its errors are used as they are.

**If all pass.** D replaces T; T's code is deleted. Then, once each and labelled NOT CLEAN: the Dec 13 card and job 1's opened cells (error), and the brown card's photo sets (R only). They decide nothing about D.

**If anything fails.** T stays, the failure is reported, nothing is tuned, and no further fit search is selected on Prusa's fitting set before 1.0. S passing with P failing means: the objective, solved exactly, is worse on real mixes than solved roughly. Then the open question is the objective, not the search.

## How the text above is read where it left room

1. Truth number n of the i-th set (brown = 1 to matte = 5) is parameter draw 1000 i + n, so the 20 cards are independent draws. Every ln mu_t of the three colours is drawn with sd ln 2 around the estimate.
2. "1.3 dE00 noise": independent normal noise in L*, a*, b* with sd 1.3 / sqrt(3) each, linear RGB floored at 1e-4 (the convention of the exploratory runs).
3. The 32 mixes: of the recipe list of five filaments, the mixes with a free colour that are not on the card, taken evenly spaced.
4. Kernel seeds: predictions 7; truth colours from 20270102, its own seed for each card cell and evaluation mix.
5. Medians of an even count are the mean of the two middle values. t quantile by the count of cards.
6. S2, T: different seeds is the mean over all six ordered pairs of different seeds, same seed the mean over the three equal pairs. (b)'s 5.4 % is the number 0.054.
7. S3: judged on each of the 40 fits, so on every card in both readings. "Next finer mesh" (`finerCell`): cone 10 x 64, 8 polar by 14 azimuth directions (D: 6 by 10), tauZ 0.1 (0.15), hz 0.02 mm (0.03), tau0 0.14 (0.2), hx 0.14 mm (0.2), solver tolerance 1e-6 (1e-5); tolerance of the fit DET_TOLERANCE / 100. The limit is 0.43 as written. Whether these reference fits stopped by their tolerance is reported, not judged.
8. The start at the truth: D's own meshes and stop, prior and bounds still centred on the estimate. A card counts if either reading ends more than 0.43 away.
9. S4 covers the 40 D fits of part S. An unconverged D fit on Prusa's rows is scored as it is and counted in the report.
10. S5, dev-box scale: every job of part S first runs one fixed reference fit (D on the brown card, draw 1, on the 6 x 24 cone whatever D's cone is, so a change of cone cannot move the scale). A fit's time is multiplied by 18.9 s (that fit on the dev box, measured Jan 1 with other work running) over the job's own reference time. "One thread": the rows are solved on one thread.
11. P1's 5.4 % is the number 0.054; "T's mean error" is over the tested mixes, T's seeds averaged per mix.
12. At an "at most" limit a value equal up to rounding passes; "below 0" is strict.

## Seen before this registration

- Exploration on synthetic cards, truth numbers 1 to 3, five sets, in a private copy of the solver (8 polar nodes and cone 4 x 8 for truth and fit): today's fit lay a median 0.83 dE00 (worst 2.41) from the exact solution of its own objective over 18 fits; the exact solution was closer to the truth by 0.54 dE00 on average over 6 cards (today's fit was worse in 18 of 18 fits); the spread from the seed fell from about 0.8 dE00 to 0; two readings with 1.3 dE00 noise gave 0.40 to 1.22 (median 0.79) apart. No D or T fit has been run on Prusa's rows; their structure and the stored Dec 16 errors were read to choose folds and estimate power.
- With today's prior even noise-free readings of the dark set leave unseen mixes up to 8 dE00 from the truth. That is a property of the shared objective, affects both arms, and is not changed here.
- Rehearsal of these scripts, on truth numbers outside 101 to 104 and on invented rows of the fitting set's shape only:

  - Synthetic: truth number 1 of all five sets, both readings (truth colours at 200 000 photons, so not the registered run). S1 to S5 could all be computed: D minus T of the error to the truth negative on all 5 cards (mean -0.51), D between readings median 0.70 against T's 0.91, finer-mesh distance at most 0.06, all 10 D fits stopped by tolerance, as did all 10 reference fits. Truth numbers 2 and 3 were not rehearsed with these scripts (time).
  - Invented rows, the first fold: one T fit took 3 min on the dev box. D had not ended after 87 min and about 48 accepted steps (26 on the coarse mesh), its summed dE00 unchanged to 0.01 for the last 15 or so, and was stopped. These rows come from a crude mixing rule, so their misfit is not that of Prusa's; whether D ends by its tolerance on real rows is not known.
  - Gate 0 at 6 x 24: the table above.
  - The rehearsals above ran D at the 6 x 24 cone. At 8 x 48 one D fit of the brown card on one thread took 40 s on the dev box, against 19 to 23 s at 6 x 24.
  - After the review, the same fold with the worker threads on the 4-core dev box: the same 26 coarse steps in about 2 min (5 min on one thread), fine steps from about 25 s, and a D fit with the limit set to 5 min ended at 311 s with stop `deadline`, scored as unconverged. T took 3 min.

## Jobs

`sim.yml` on branch `fit-det`. Gate 0 first; S and P only if it passes, on the same commit. At most 6 jobs at once: one dispatch after the other. Every dispatch sets `timeout=360`:

```
S=sims/vitest.sims.config.ts
run() { gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=fit-det \
  -f "inputs[label]=$1" -f "inputs[timeout]=360" -f "inputs[variants]=$2" \
  -f "inputs[command]=npx vitest run -c $S sims/$1.sim.ts --disableConsoleIntercept"; }
SETS='["SET=brown","SET=cmy","SET=translucent","SET=dark","SET=matte"]'
run fitdet-gate0 "$SETS"
run fitdet-synthetic "$SETS"
run fitdet-prusa '["FOLD=0","FOLD=1","FOLD=2","FOLD=3","FOLD=4","FOLD=5"]'
# four dispatches: PART=0..5, 6..11, 12..17, 18..23
for a in 0 6 12 18; do run fitdet-prusa-lofo "$(seq $a $((a + 5)) | sed 's/.*/"PART=&"/' | paste -sd, | sed 's/.*/[&]/')"; done
```

| Run                 | Jobs              | Expected each                                                                        | Sum        |
| ------------------- | ----------------- | ------------------------------------------------------------------------------------ | ---------- |
| `fitdet-gate0`      | 5 (per set)       | 1 to 3.5 h (four times the kernel photons of the first run, which took 13 to 53 min) | 13 h       |
| `fitdet-synthetic`  | 5 (per set)       | 1.5 to 3 h (the kernel's truth colours are the larger part)                          | 12 h       |
| `fitdet-prusa`      | 6 (per fold)      | 1.5 to 2.5 h                                                                         | 9 to 15 h  |
| `fitdet-prusa-lofo` | 24 (per filament) | 1 to 2.5 h                                                                           | 24 to 60 h |

About 60 to 100 runner hours. Gate 0 is extrapolated from its first run, the rest from rehearsals on the loaded dev box, with the 8 x 48 cone taken as up to twice the time of a D fit. No job is split further: the longest expected gate-0 job is under 4 h, the limit is 6 h, and the worst case the 5 h limit of D allows is about 5.5 h for a P job.

Change while running (Jan 1, 19:22 UTC, before any result of S, P1 or P2 was read): P1 and P2 run in two lanes, so up to 13 jobs at once instead of 6, to save waiting time. P1 starts before the last job of S (translucent) has ended. The commit, commands, job contents and limits are the same, and every job has its own machine, so its timings do not depend on the others.

S5's limit stays 90 s. The largest set medians of the rehearsal at 6 x 24 were about 31 dev-box seconds (dark, matte), so about 60 s is expected at 8 x 48.

Then, on any machine, over the unzipped artifacts of all runs: `FITDET_IN=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/fitdet-analysis.sim.ts --disableConsoleIntercept`.

## Power

S1: exploratory difference -0.54, sd 0.34 over 6 cards; 20 cards are ample. P1: from the stored Dec 16 runs, a one-seed difference has a clustered standard error of 0.19 to 0.29. D has no seed noise and T is averaged over 8, so about 0.1 is plausible: roughly 90 % power when the two are equal. At 0.2 it is only about 45 %: an inconclusive result is a real possibility and counts as a fail. P2 has more test runs per mix but its power has not been estimated.

## Changes after review

All from a review of this text and the scripts before any registered run; no gate, statistic or margin was changed after seeing a result.

1. P2 runs one filament a job (was four), and the analysis reads job numbers of two digits.
2. The reference fit of S5 stays on the 6 x 24 cone.
3. Gate 0 uses draws 211 to 216 (was 201 to 206).
4. One definition of the finer mesh of S3; the script's cone for 8 x 48 was 10 x 96 against the text's 10 x 64.
5. Gate-0 records name their commit and the analysis checks it.
6. D's rows on 4 worker threads, and the 5 h limit of a D fit.
7. S2 has a second condition, against T with the same seed (stricter on D; lead decision).

After the first run of gate 0, before any fit was scored: the gate's rule (above), D's cone 8 x 48 in one commit with it, and so a finer mesh of 10 x 64 for S3 and one commit for the whole run.

## Outcome (Jan 1, 23:10 UTC): FAIL by the rule, on S4

All runs are on commit `ffb4c717`: 53135748822 (gate 0), 53166122319 (S), 53187247053 (P1), 53187272977, 53196879469, 53199989211 and 53205940525 (P2). The analysis was run once.

| Gate | Result | Limit | |
|---|---|---|---|
| 0 | 3 of 390 cells fail | none | FAIL, accepted by the owner before S and P |
| S1, D minus T | -0.496, upper bound -0.363 | below 0 | pass |
| S2a, different seeds | -0.330, upper bound -0.257 | below 0 | pass |
| S2b, same seed | -0.106, upper bound -0.033 | at most 0.052 | pass |
| S2c, D median | 0.834 | at most 1.5 | pass |
| S3, largest median distance | 0.158 | at most 0.43 | pass |
| S4, D fits ended by tolerance | 39 of 40 | 40 | **FAIL** |
| S5, median time | 35.7 s, worst set 56.6 s | at most 90 s | pass |
| P1, D minus T | -0.473, upper bound 0.138 | at most 0.321 | pass |
| P2, D minus T | -0.400, upper bound 0.283 | at most 0.412 | pass |

P1 and P2 show that D is not worse than T on Prusa's fitting rows, not that it is better: both upper bounds are above 0.

The failing fit is translucent, truth 2, second reading. It ended by `stall` (no further step lowered the cost) after 765 s, against 33 to 73 s for the other seven fits looked at in that set. Its predictions are a median 0.13 (CIE76) from the finer mesh's, which stalled too, so its answer looks sound, but a calibration that takes 13 minutes is a real fault for a user. In part P, 3 D fits did not end by tolerance (P1 2, P2 1), none at the time limit.

By the rule above T stays and nothing is tuned. Any other course is the owner's decision, made after seeing these results, and has to be reported as such.
