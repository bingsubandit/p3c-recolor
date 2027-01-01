# Registration: the card fit solved without Monte Carlo noise (`lmmap`, deterministic)

Written and committed before any registered run. This uses the last permitted fit-search selection on Prusa's fitting set (`lmeb-predeclaration-2026-12.md`, "Cap"). Afterwards there is none before 1.0.

## Why

The first attempt at plan step 3A.3 did not pass on R (5.25 against 1.5). On photos of that card the fit seed alone moved the prediction. Exploratory synthetic cards (truth numbers 1 to 3) showed the cause is sampling noise. The candidate was chosen on those cards; they score nothing here.

## Arms

- **T:** the fit on `main` at commit `8582fd59` (`calibrate.ts`, `lmmap`).
- **D:** the same objective, prior, bounds and start, solved by adding-doubling (single filaments) and the cell solver with adjoint slopes (mixes), coarse mesh first and fine mesh last, Marquardt damping from 1e-3, stopped when the expected remaining decrease is below (0.43 dE00)^2 / 2, at most 40 steps per stage (`app/src/lib/lightmodel/detfit/`). Not reachable from the app.
- Code of D and of the scripts: commit `c4349460` (branch `fit-det`). Mesh, cone, stop and damping are fixed there. The one exception: if gate 0 passes only with the 8 x 48 cone, D's cone becomes 8 x 48 in a further commit before parts S and P, with nothing else changed, and that commit is named in the results.
- Both arms get the same readings and the same free filaments.

## Gate 0, solver (before any fit is scored)

Every mixed card cell of five sets (brown, CMY, translucent, dark, matte) at 4 fresh parameter draws (draws 201 to 204 at mu_t x 1), plus one draw at mu_t x 0.3 (draw 205) and one at x 3 (draw 206): |solver - kernel at 3 million photons| at most max(3 standard errors, 0.5 %) per channel. If the 6 x 24 cone fails, all five sets are run at 8 x 48, once. If that fails, stop.

## Part S, synthetic

Sets: brown, CMY, translucent, dark, matte, each with black and white held. Truth numbers 101 to 104 for each: 20 cards. The card is the statistical unit.

- Truth colours come from the kernel at 3 million photons, not from D's solver.
- Two readings of each card, 1.3 dE00 noise each, on the colour cells of the app's card.
- T is fitted with seeds 20261217, 20261318, 20261419; D once.
- Predictions of both arms: kernel, 60000 photons, the same seed, 32 mixes not on the card.

Gates:

- **S1 accuracy.** Per card: mean over readings (and seeds) of the median dE00 to the truth, D minus T. Pass: one-sided 95 % t upper bound (19 df) below 0.
- **S2 stability.** Per card: median dE00 between the predictions from the two readings, T with a different seed in each reading, D minus T. Pass: same bound below 0, and D's median over the 20 cards at most 1.5 (the release gate for R). T with the same seed in both readings is reported.
- **S3 numerical error.** D against D on the next finer mesh with a stop 100 times tighter: median at most 0.43 dE00 on every card. The share of cards where a start at the truth ends more than 0.43 away is reported.
- **S4 convergence.** D stops by its tolerance on all 40 fits; none at the cap.
- **S5 time.** Median of D's 40 fits at most 90 s on one thread, dev-box scale, and at most 90 s as the median of each set.

## Part P, Prusa's fitting set only

121 mixes, 24 filaments. The holdout file is not read; the reader refuses its key.

- Rows as in the Dec 16 runs: observations are the mixes, filaments in the order of their first mix, start by the legacy rule with the published TD where there is one.
- T with seeds 20261217 + 101 s, D once. Predictions: kernel, 20000 photons, seed 7.
- Statistic: per mix, error of D minus mean error of T over its seeds; then the mean. Interval: the Dec 16 bootstrap clustered by filament (Exp(1) weights, B = 10000, seed 2027010101; a mix is weighted by the product over its filaments).
- Margin: the 95 % one-sided upper bound is at most 5.4 % of T's mean error over the same mixes in the same run. Derivation: 5.4 % is the project's accepted inflation from numerical noise (`photonBudget.ts`, sqrt(1 + 1/9) - 1). About 0.3 dE00 at the Dec 16 level of 5.5.

Gates (both must pass; lead decision of Jan 1):

- **P1, unseen combinations, accuracy no worse.** The 58 filament combinations are dealt into 6 folds by a fixed shuffle (seed 20270101). All ratios of a combination fall in one fold, so a test mix is a combination the fit never saw. The one combination with a filament found nowhere else stays in training in every fold and is not tested. T with 8 seeds.
- **P2, unseen filament, accuracy no worse.** Leave one filament out, each of the 24 in turn: every mix that holds it is a test mix, none of those trains, and its optics stay at the estimate. T with 3 seeds (20261217, 20261318, 20261419). A mix of two (or three) filaments is a test mix in two (or three) of these runs. Its error of an arm is the mean over those runs, so each of the 121 mixes counts once. Statistic, interval and margin as in P1.

P2 sees the fit of the left-out filament not at all: it asks whether D's fit of the other filaments carries over to mixes with an unfitted one.

Reported with no verdict: medians, 90th percentiles, the per-filament table of P2, and how many of D's fits on these rows did not stop by tolerance.

## Verdict

Gate 0, S1 to S5, P1 and P2 must all pass (intersection-union, each at 0.05). Run once. A crashed job is rerun unchanged; nothing else is. A job that is missing, incomplete or given twice, records from two commits, or a cone other than gate 0's give **no verdict**, never a pass.

**If all pass.** D replaces T; T's code is deleted. Then, once each and labelled NOT CLEAN: the Dec 13 card and job 1's opened cells (error), and the brown card's photo sets (R only). They decide nothing about D.

**If anything fails.** T stays, the failure is reported, nothing is tuned, and no further fit search is selected on Prusa's fitting set before 1.0. S passing with P failing means: the objective, solved exactly, is worse on real mixes than solved roughly. Then the open question is the objective, not the search.

## How the text above is read where it left room

1. Truth number n of the i-th set (brown = 1 to matte = 5) is parameter draw 1000 i + n, so the 20 cards are independent draws. Every ln mu_t of the three colours is drawn with sd ln 2 around the estimate.
2. "1.3 dE00 noise": independent normal noise in L*, a*, b* with sd 1.3 / sqrt(3) each, linear RGB floored at 1e-4 (the convention of the exploratory runs).
3. The 32 mixes: of the recipe list of five filaments, the mixes with a free colour that are not on the card, taken evenly spaced.
4. Kernel seeds: predictions 7; truth colours from 20270102, its own seed for each card cell and evaluation mix.
5. Medians of an even count are the mean of the two middle values. t quantile by the count of cards.
6. S2, T: the mean over all six ordered pairs of different seeds (same seed: the three equal pairs).
7. S3: judged on each of the 40 fits, so on every card in both readings. "Next finer mesh": cone 8 x 48 (10 x 64 if D's is 8 x 48), 8 polar by 14 azimuth directions (6 by 10), tauZ 0.1 (0.15), hz 0.02 mm (0.03), tau0 0.14 (0.2), hx 0.14 mm (0.2), solver tolerance 1e-6 (1e-5); tolerance of the fit DET_TOLERANCE / 100. The limit is 0.43 as written. Whether these reference fits stopped by their tolerance is reported, not judged.
8. The start at the truth: D's own meshes and stop, prior and bounds still centred on the estimate. A card counts if either reading ends more than 0.43 away.
9. S4 covers the 40 D fits of part S. An unconverged D fit on Prusa's rows is scored as it is and counted in the report.
10. S5, dev-box scale: every job first runs one fixed reference fit (D on the brown card, draw 1). A fit's time is multiplied by 18.9 s (that fit on the dev box, measured Jan 1 with other work running) over the job's own reference time. "One thread": the rows are solved on one thread.
11. P1's 5.4 % is the number 0.054; "T's mean error" is over the tested mixes, T's seeds averaged per mix.
12. At an "at most" limit a value equal up to rounding passes; "below 0" is strict.

## Seen before this registration

- Exploration on synthetic cards, truth numbers 1 to 3, five sets, in a private copy of the solver (8 polar nodes and cone 4 x 8 for truth and fit): today's fit lay a median 0.83 dE00 (worst 2.41) from the exact solution of its own objective over 18 fits; the exact solution was closer to the truth by 0.54 dE00 on average over 6 cards (today's fit was worse in 18 of 18 fits); the spread from the seed fell from about 0.8 dE00 to 0; two readings with 1.3 dE00 noise gave 0.40 to 1.22 (median 0.79) apart. No D or T fit has been run on Prusa's rows; their structure and the stored Dec 16 errors were read to choose folds and estimate power.
- With today's prior even noise-free readings of the dark set leave unseen mixes up to 8 dE00 from the truth. That is a property of the shared objective, affects both arms, and is not changed here.
- Rehearsal of these scripts, on truth numbers outside 101 to 104 and on invented rows of the fitting set's shape only:

  - Synthetic: truth number 1 of all five sets, both readings (truth colours at 200 000 photons, so not the registered run). S1 to S5 could all be computed: D minus T of the error to the truth negative on all 5 cards (mean -0.51), D between readings median 0.70 against T's 0.91, finer-mesh distance at most 0.06, all 10 D fits stopped by tolerance, as did all 10 reference fits. Truth numbers 2 and 3 were not rehearsed with these scripts (time).
  - Invented rows, the first fold: one T fit took 3 min on the dev box. D had not ended after 87 min and about 48 accepted steps (26 on the coarse mesh), its summed dE00 unchanged to 0.01 for the last 15 or so, and was stopped. These rows come from a crude mixing rule, so their misfit is not that of Prusa's; whether D ends by its tolerance on real rows is not known.

## Jobs

`sim.yml` on branch `fit-det`, label as the run, command `npx vitest run -c sims/vitest.sims.config.ts sims/<script>.sim.ts --disableConsoleIntercept`, at most 6 jobs at once. Gate 0 first; S and P only if it passes.

| Run (script)        | Variants                                           | Jobs | Expected each                         | Limit   |
| ------------------- | -------------------------------------------------- | ---- | ------------------------------------- | ------- |
| `fitdet-gate0`      | `SET=brown`, `cmy`, `translucent`, `dark`, `matte` | 5    | 35 min (estimate, not rehearsed here) | 180 min |
| `fitdet-synthetic`  | `SET=` the same five                               | 5    | about 2 h                             | 360 min |
| `fitdet-prusa`      | `FOLD=0` to `FOLD=5`                               | 6    | 1 to 2.5 h                            | 360 min |
| `fitdet-prusa-lofo` | `PART=0` to `PART=5` (four filaments each)         | 6    | 3 to 8 h, may not fit                 | 360 min |

The times are extrapolated from the rehearsal on the loaded dev box. The P2 row can exceed GitHub's 6 h limit per job if D behaves on Prusa's rows as on the invented ones.

Then, on any machine, over the unzipped artifacts of all runs: `FITDET_IN=<dir> npx vitest run -c sims/vitest.sims.config.ts sims/fitdet-analysis.sim.ts --disableConsoleIntercept`.

## Power

S1: exploratory difference -0.54, sd 0.34 over 6 cards; 20 cards are ample. P1: from the stored Dec 16 runs, a one-seed difference has a clustered standard error of 0.19 to 0.29. D has no seed noise and T is averaged over 8, so about 0.1 is plausible: roughly 90 % power when the two are equal. At 0.2 it is only about 45 %: an inconclusive result is a real possibility and counts as a fail. P2 has more test runs per mix but its power has not been estimated.
