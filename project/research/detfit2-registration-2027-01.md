# Registration: the repaired card fit, D2

Frozen Jan 2 2027, before any deciding job was dispatched. An independent reviewer checked the scripts against this text in three rounds (last at `79c6be62`) and approved the run on the condition that the 40 seen cards came back good, which they did ("Seen before this registration"). Changes after that review are text only and listed at the end.

## Why, and what came before

- The first test of D (`detfit-registration-2027-01.md`, commit `ffb4c717`; its outcome is on branch `fit-det-record`) was **not passed**: S4, 39 of 40 fits ended by tolerance, one stalled after 765 s. Its gate 0 also failed (3 of 390 cells); the owner accepted that before S and P were run. It stays recorded as not passed.
- The owner decided on Jan 2, **after seeing those results**, to repair the stall and go on.
- The cause: the tied albedo reaches its bound at a computable mu_t, where the slope of the residual jumps. The repair treats that place as a temporary bound. With it the fine mesh of the solver was made better, for the cells that failed gate 0.
- The repair and the better mesh were chosen on cards and gate-0 draws already seen. The 40 cards of the first test are development data and score nothing here. Neither do the draws 211 to 216.

## Arms

- **T:** the fit on `main` at commit `f8cf326b` (`calibrate.ts`, `lmmap`; the light model there is that of `8582fd59`, the T of the first test).
- **D2:** D of the first test with
  - the crease rule: `detfit/marquardt.ts` (the search), `detfit/albedo.ts` (`tieCrease`). Same objective, prior, bounds, start, damping, tolerance and caps; `stall` still means not converged. A crease on a search bound has only its side inside the box;
  - the stop rule: the expected remaining decrease is the least of the current piece's quadratic within the search box (and, for a parameter on a crease, on either side of it), held parameters being released until none gains (`remainingDecrease`). No estimate is given, and the search goes on, when that least lies beyond a crease not yet reached: the slopes behind it are not known there. **A limit remains:** an end by tolerance can leave more than the tolerance. Mostly it is then a true local minimum, and rarely an early stop (a least just before a crease says nothing of a steeper slope behind it). In the reviewer's harsh random problems (64000, generator not committed) 82 ends left more: 77 were true local minima, 5 early stops. With the committed generator (`kinked` in `detfit/marquardt.test.ts`, seeds 1 to 8000, tolerance 0.0939, left = the cost at the end minus what a descent going only downhill reaches from there) 2 of 8000 ends are early stops, leaving at most 18.5 in units of the cost. Of the card fits, only the start-at-truth arm looks for this: it covers 20 of the 60 cards and only reports;
  - the fine mesh `DET_FINE`: 12 polar by 14 azimuth directions, camera cone in disk coordinates (64 nodes along z split at zero slope, 2 across), z elements graded from both faces of each sub-layer (first 0.05 optical depths, growth 2), tau0 0.2, hx 0.2 mm, solver tolerance 1e-5. The coarse mesh is unchanged.
- Code of D2 and of the scripts: commit `fbc3c73e` (branch `fit-crease`).
- All new jobs (E0, the cards, P1, P2) run on one commit, the head of `fit-crease` that holds the reviewed text. Nothing is pushed to the branch between the first and the last of these jobs.
- Both arms get the same readings and the same free filaments.

## E0, solver against kernel (before any card is fitted)

Every mixed card cell of the five sets (brown, CMY, translucent, dark, matte) at 4 new parameter draws (221 to 224 at mu_t x 1), one at mu_t x 0.3 (225) and one at x 3 (226). Kernel at 12 million photons, limit per channel max(k standard errors, 0.5 %), k from a two-sided 5 % over all comparisons together (`gate0Sigmas`, 4.09 for 1170). Each record names its draws, and the analysis checks them. If any cell fails, E0 and the check fail: no card and no row is fitted.

## Cards

- 60 new cards: 24 translucent, 9 each of brown, CMY, dark, matte, each with black and white held. Truth numbers from 301, so new truths and new noise seeds.
- Truth colours from the kernel at 3 million photons. Two readings of each card with 1.3 dE00 noise, on the colour cells of the app's card.
- D2 fits all 120 readings on one thread.
- The first 4 cards of every set (truth 301 to 304, 20 cards) are also fitted with T (seeds 20261217, 20261318, 20261419), with D2 on the finer mesh with a stop 100 times tighter, and with D2 started at the truth.
- Predictions of all arms: kernel, 60000 photons, the same seed, 32 mixes not on the card.
- The finer mesh (`FINER_CELL`): 16 by 20 directions, disk cone 3 x 96, first z element 0.035 optical depths, growth 1.6, at most 0.02 mm, tau0 0.14, hx 0.14 mm, solver tolerance 1e-6.

Gates:

- **E1, ending.** All 120 D2 fits stop by tolerance. One stall, cap or time-out fails it, whatever else is missing or stopped.
- **E2, the crease was tested.** At least one of the 120 fits ends with a parameter held on a crease. Otherwise no verdict: the run then says nothing about the repair. **In that case the overall result is "no verdict", D2 does not land, no second set of cards is drawn, and the owner decides.**
- **E3, time.** Dev-box scale, one thread: the median of the D2 fits at most 90 s, overall and in each set; every fit at most 180 s. One fit over 180 s fails it, whatever else is missing. **180 s is an assumption**: twice the accepted median of 90 s, not derived from a user study.
- **E4, accuracy against T** (20 cards). Per card: mean over readings (and seeds) of the median dE00 to the truth, D2 minus T. Pass: one-sided 95 % t upper bound (19 df) below 0.
- **E5, stability** (20 cards). Per card: median dE00 between the predictions from the two readings. Pass, all of: (a) T with a different seed in each reading: upper bound of D2 minus T below 0; (b) T with the same seed in both readings: upper bound of D2 minus T at most 5.4 % of T's value (mean over the cards); (c) D2's median over the cards at most 1.5.
- **E6, numerical error** (20 cards). D2 against D2 on the finer mesh: median dE00 at most 0.43 in each of the 40 fits. No pass where a finer reference did not converge: then no verdict, unless a fit against a converged reference is over the limit, which fails.

## Time limits, lost jobs and reruns

A fit that runs into a limit ends at its best point, not converged: **a time-out is a failure of that fit.**

- A D2 card fit: 360 dev-box seconds (on the runner's clock: 360 s times the job's reference time over 18.9 s). That is twice E3's 180 s, so it only ends a fit that has already failed E3. **An assumption**, like the 180 s.
- The card job's other D fits (the time reference, the finer mesh, the start at the truth): 1200 s each.
- T has no limit of its own: its rounds and photons are fixed (the longest seen on a card took 39 s).
- A card job starts no fit after 5 h and then ends as failed, its record uploaded and marked incomplete, before the runner's 6 h.
- A D2 fit on Prusa's rows: 5 h.

Only an infrastructure fault may be rerun, unchanged: a lost runner, or a failed download or install, with no fit result produced because of it. **A job that ends without its result in any other way counts as a failure.** A job whose own code ends it (the 5 h budget, a reference fit not ended by tolerance, any error) writes why into its record, and the analysis fails on that record, listed as replaced or not. A job that died without writing why, and not of an infrastructure fault, is named in `FITDET_FAILED`.

The partial record of a rerun job is given to the analysis as `FITDET_REPLACED`. It is accepted only if it is unfinished, carries no such reason, has this run's commit and mesh, and has a finished rerun; any other record there fails the check. Bad fits and failed cells in an accepted one still count. **The report lists every GitHub job of the run with its conclusion, and for each rerun cites the log line that shows the infrastructure fault.**

## P1 and P2: Prusa's fitting set, a repeat on seen rows

D2 is run on the whole of P1 (6 folds of filament combinations) and P2 (each of the 24 filaments left out) as registered in the first test, and compared with the **stored T results** of that test (runs 53187247053 for P1; 53187272977, 53196879469, 53199989211 and 53205940525 for P2; commit `ffb4c717`). Same rows, folds, start, predictions (kernel, 20000 photons, seed 7), statistic (per mix, error of D2 minus mean error of T over its seeds, then the mean), bootstrap clustered by filament (seed 2027010101, B = 10000) and margin (the 95 % one-sided upper bound at most 5.4 % of T's mean error).

**This repeats a measurement on rows that have been seen.** D's results on them are known, and the three fits that did not end are among them. It cannot prove anything new. It is a guard: if either upper bound goes over its margin, D2 does not land. Nothing is inferred from the first test's passes. The Prusa holdout stays closed; the reader refuses every key but `prusa-fitting`.

- **P3, ending on real rows.** Every D2 fit of P1 and P2 stops by tolerance. One that does not fails the check: real measurements are what users have.

Reported, no verdict: errors by arm, the per-filament table of P2.

## Verdict

E0, E1 to E6, P1, P2 and P3 must all pass (intersection-union, each at 0.05). **Any failed gate makes the overall result FAIL, whatever else is missing;** E0 failing alone is FAIL. Without a failed gate, a gate without verdict makes the overall result "no verdict". Run once. A job that is missing, incomplete or given twice, or a record of another mesh, draw or commit, gives the gates that need it no verdict, never a pass. If E1 or P3 fails, D2 does not land and the failure is reported. If anything else fails, T stays, the failure is reported and nothing is tuned.

**If all pass.** D2 replaces T in one change (T's code is deleted) and lands **before** the second attempt with the brown card. Then, once each and labelled NOT CLEAN: the Dec 13 card and job 1's opened cells (error), and the brown card's photo sets (R only). They decide nothing about D2.

## How the text is read where it left room

1. Truth number n of the i-th set (brown = 1 to matte = 5) is parameter draw 1000 i + n. Every ln mu_t of the three colours is drawn with sd ln 2 around the estimate.
2. "1.3 dE00 noise": independent normal noise in L*, a*, b* with sd 1.3 / sqrt(3) each, linear RGB floored at 1e-4. Noise seeds from set, truth number and reading.
3. The 32 mixes: of the recipe list of five filaments, the mixes with a free colour that are not on the card, evenly spaced.
4. Kernel seeds: predictions 7; truth colours from 20270102, its own for each card cell and evaluation mix.
5. Medians of an even count are the mean of the two middle values. At an "at most" limit a value equal up to rounding passes; "below 0" is strict.
6. E5: different seeds is the mean over the six ordered pairs of different seeds, same seed the mean over the three equal pairs.
7. E6: the start-at-truth fits are reported (a card counts if either reading ends more than 0.43 away), with how they ended, as are the endings of the finer-mesh fits.
8. E2 counts the parameters the fine stage ends with held on a crease (`heldCreases`).
9. E3, dev-box scale: every card job first runs one fixed reference fit (D2 on the brown card, draw 1, on the mesh 6 x 10 directions with cone 6 x 24, whatever D2's mesh is). A fit's time is multiplied by 18.9 s (that fit on the dev box, measured Jan 1 with D) over the job's own reference time. The 18.9 s were measured with the first test's stop rule; with the old and the new code the reference fit takes the same 2 coarse and 1 fine steps.
10. The limits on fits exist in test runs only; the app has none.

## Seen before this registration

- All of the first test's results (its registration, "Outcome").
- The repair's research on seen cards and on invented rows (private notes of Jan 2): the failing card ends by tolerance; 21 of 21 seen fits ended by tolerance on the old mesh, with card colours from the solver on the better mesh, not from the kernel (at most 0.55 % apart on the failing card); predictions of fits that were fine a median 0.008 to 0.110 dE00 from the old ones.
- The fine mesh was chosen on 8 gate-0 channels of draws 211 to 216 (3 of them from the failing cells) against a converged solver, after refining one thing at a time (polar nodes, azimuths, z elements and the cone each mattered; uniform finer z elements and clustered azimuths were rejected), and then looked at on all of that gate's rows. There is no record of how the individual numbers were picked beyond this.
- The 40 seen fits refitted with the final code (run 53263677341, commit `79c6be62`): 40 of 40 ended by tolerance, one with a parameter held on a crease (translucent, truth 102, reading 1: the fit that had stalled). Movement against the old fit, dE00 over the 32 mixes: the median of the fits' median distances 0.013, the largest of them 0.091; the median of the fits' largest single colour 0.052. One fit moved more than 0.43 on a single colour: brown, truth 104, reading 0, by 0.767 at its worst colour with a median of 0.055. It is also the slowest fit (86 dev-box seconds; the median fit 37). E6's 0.43 is a limit on a fit's median distance, not on single colours.
- Rehearsal of these scripts at `79c6be62`, not the registered run: one card of each set (truth 1, truth colours at 200000 photons; run 53263677341) and one fold of P1 and one filament of P2 on invented rows (runs 53263679033, 53263680849; T's fits taken out of a copy given as the new records). The analysis ran without error. E1 passed (10 of 10), E3 to E6 passed, E2 had no verdict (no fit held a crease), E0 had none (no gate-0 records), P1 to P3 none (one job of 6 and of 24), each naming what was missing. With one seed set for the P records the stored job 0 is accepted; that seed setting does not fit the cards' three seeds, so no single call takes both. The stored records of the first test are accepted under the registered settings, and relabelled copies of its own D fits give its registered P1 and P2 numbers again.
- Longest card job expected from these times: five brown truths, about 3 h (3.5 h with every truth at the slowest seen), against the budget of 5 h.

## Why these counts

No failure among n gives a one-sided 95 % upper bound of the failure rate of 1 - 0.05^(1/n): below 5 % from 59 cards, below 2.5 % from 119 fits. Two readings of a card are not independent, so the card figure is the strict one; it holds for this mix of sets. Many translucent cards because 1 of the 8 seen translucent fits ended on a crease and none of 13 others, so E2 should not come out empty. 20 cards for accuracy because the first test's difference was -0.50 with a standard deviation of about 0.34 per card.

## Jobs

`sim.yml` on branch `fit-crease`. E0 first; the rest only if it passes, on the same commit. At most 18 jobs at once (each has a machine of its own, so the number does not change a time or a result). Every dispatch sets `timeout=360`.

```
S=sims/vitest.sims.config.ts
run() { gh api -X POST repos/bingsubandit/p3c-recolor/actions/workflows/sim.yml/dispatches -f ref=fit-crease \
  -f "inputs[label]=$1" -f "inputs[timeout]=360" -f "inputs[variants]=$3" \
  -f "inputs[command]=npx vitest run -c $S sims/$2.sim.ts --disableConsoleIntercept"; }
run fitdet2-gate0 fitdet-gate0 '["SET=brown","SET=cmy","SET=translucent","SET=dark","SET=matte"]'
run fitdet2-cards fitdet-synthetic '["JOB=brown-301","JOB=brown-303","JOB=cmy-301","JOB=cmy-303","JOB=translucent-301","JOB=translucent-303"]'
run fitdet2-cards fitdet-synthetic '["JOB=dark-301","JOB=dark-303","JOB=matte-301","JOB=matte-303"]'
run fitdet2-cards fitdet-synthetic '["JOB=translucent-305","JOB=translucent-310","JOB=translucent-315","JOB=translucent-320"]'
run fitdet2-cards fitdet-synthetic '["JOB=brown-305","JOB=cmy-305","JOB=dark-305","JOB=matte-305"]'
run fitdet2-prusa fitdet-prusa '["FOLD=0","FOLD=1","FOLD=2","FOLD=3","FOLD=4","FOLD=5"]'
# four dispatches: PART=0..5, 6..11, 12..17, 18..23
for a in 0 6 12 18; do run fitdet2-lofo fitdet-prusa-lofo "$(seq $a $((a + 5)) | sed 's/.*/"PART=&"/' | paste -sd, | sed 's/.*/[&]/')"; done
```

| Run   | Jobs | Expected each | Sum        |
| ----- | ---- | ------------- | ---------- |
| E0    | 5    | 1 to 3.7 h    | 14 h       |
| cards | 18   | 1 to 3.5 h    | about 30 h |
| P1    | 6    | 0.3 to 2 h    | about 6 h  |
| P2    | 24   | 0.2 to 1.2 h  | about 13 h |

About 65 runner hours, from the job times of the first test.

Then, on any machine: `FITDET_IN=<new artifacts> FITDET_STORED=<the stored runs' artifacts> npx vitest run -c sims/vitest.sims.config.ts sims/fitdet-analysis.sim.ts --disableConsoleIntercept`. The stored artifacts expire 14 days after their runs (about Jan 15); a copy is kept outside the repository.

## Changes after the review (text only)

- The results of the seen cards and the rehearsal, and the expected job times, filled in from their runs.
- The stop rule's limit in the reviewer's words, with a number that can be reproduced from the committed generator.
- At most 18 jobs at once instead of 6: order and content of the jobs are unchanged.
