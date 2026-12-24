# Fit guard: does the app notice a calibration fit that stopped too early? (pre-registered simulation)

The default fit search (`coord`, 2 rounds) can stop far from the best fit
([fit-search-selection-2026-12.md](fit-search-selection-2026-12.md),
[repeatability-diagnosis-2026-12.md](repeatability-diagnosis-2026-12.md)). The solver stays: this note asks how real
cards behave (part 1, diagnosis), tests a check the app could run after the fit (part 2, pre-registered) and drafts a
rescue (part 3, not run). Script: `app/sims/fit_guard.sim.ts`. No fitted value changes, and no locked set is used.

## Part 1: real cards (diagnosis on development data, nothing selected, no accuracy claim)

**Which card.** The Dec 13 calibration card is the only real print in the ledger with the app card's layout. Input: the
committed per-photo readings of APC_0056, 0057, 0059 and 0060 (`targets-v2`), as four single photos and two pairs
(cells 6 and 7 of APC_0056 are unreadable and left out). Path: the dialog's clean start, bases, coverage gate and
`coord` with 2 rounds, with 8 fit seeds. The dialog also hands the K and W references to the fit, and the gate then
frees all five filaments. The benchmark's calibrated arm leaves the references out and frees three, so its earlier seed
spread is not the dialog's.

Misfit is the mean dE00 per mixture cell at a confirmation seed. Seed spread is the dE00 between the predictions of two
fit seeds on the 80 recipes of `recipes-v1.json` (the 16 card recipes and a random 64 of the 1905 in the table), as
median / 90th percentile over all seed pairs. Actions run 51164203463.

| readings | estimate | `coord` | `coord` repeated | `lm` | spread `coord` | spread repeated | spread `lm` |
| -------- | -------- | ------- | ---------------- | ---- | -------------- | --------------- | ----------- |
| pair A   | 11.64    | 8.07    | 6.11             | 5.28 | 2.26 / 5.25    | 2.02 / 4.66     | 1.73 / 3.95 |
| pair B   | 12.22    | 7.82    | 6.11             | 5.75 | 2.68 / 6.73    | 2.19 / 4.74     | 1.56 / 3.28 |
| 0056     | 10.16    | 6.37    | 4.69             | 4.80 | 2.42 / 5.80    | 2.09 / 4.85     | 1.71 / 3.78 |
| 0057     | 12.08    | 8.73    | 5.81             | 5.65 | 2.32 / 4.94    | 1.71 / 3.97     | 1.77 / 4.05 |
| 0059     | 12.53    | 8.16    | 6.48             | 5.73 | 2.50 / 5.53    | 2.45 / 5.58     | 1.58 / 3.45 |
| 0060     | 11.58    | 8.08    | 6.07             | 5.78 | 2.20 / 5.05    | 1.84 / 4.78     | 2.03 / 4.41 |

(Misfits are medians over the 8 seeds.) Repeating the same search lowered the misfit in 46 of the 48 fits, so on this card
the default search stops early as a rule. The better searches still leave a median of 5 to 6 dE00 per cell, far more than photo noise and
the stated model error of 1 dE00 explain.

**The owner's calibration** (`project/calibrations/owner-p3c-2026-12-10.json`) was not made from an app card or by the
app's fit. It is the Dec 3 joint fit of 32 wall swatches and 60 wedge tiles (`project/research/joint-fit`, Python,
its own coordinate search; [refit-2026-12/README.md](refit-2026-12/README.md)), with its table baked again on Dec 10. On
its own data its objective is 11.89; continuing from it gives 11.94 with the coordinate search and 11.87 with `lm`
(Actions run 51164208414). It does not look stalled. On the Dec 13 card its misfit is 3.6 to 4.4 per cell, below every median in the table; its shared terms differ from the generic ones the app starts from, so this does not show that the search
alone is to blame.

## Part 2: the guard

### Statistic

Let `r` be the residual of the mixture cells at the fitted optics (Lab difference scaled to dE00, three values per
cell), predicted with fresh photons. Its covariance `V` uses only stated quantities, as in `cardCoverage.ts`:

- per cell: photo noise `PHOTO_SD_DE00`, the reading's own standard error (`readingSes`), the stated model error
  `SIGMA_MODEL_PRIOR.sigma` and the Monte Carlo variance of this prediction, a third of the sum per Lab axis;
- the reading error of a solid cell, which reaches every mixture of its filament through the albedo;
- for a filament the coverage gate leaves at its estimate, that estimate's error (`MU_PRIOR_SD`).

`J` is the derivative of the predictions in ln mu_t of the freed filaments, with the albedo following the solid cell
(`sensitivityRows` at the fitted optics). After whitening with `V`, `r` splits into the part inside the column space of
`J` (squared length `q1`, `p` = rank of `J`) and the rest (`q2`, `nu` = 3 x mixture cells - `p`). `q1` is misfit the
free optics could still remove; `q2` is misfit they cannot remove, to first order.

1. **Misfit test**: `q2` against the chi-square distribution with `nu` degrees of freedom (Pearson's goodness of fit
   with known variances and fitted parameters).
2. **Stationarity test**: `(q1 / p) / (q2 / nu)` against `F(p, nu)`: the relative offset criterion of Bates and Watts
   (1981, Technometrics 23, 179-183). At a least-squares optimum `q1` is 0. It fires when the point where the search
   stopped lies outside the confidence region of the best fit. It needs no value for the model error, because `q2`
   supplies the noise scale.

Each test runs at `GUARD_ALPHA` / 2 (Bonferroni; `GUARD_ALPHA` = 0.05, `guards.ts`). The guard fires when either does.
With `nu` <= 0 it cannot judge and has to say so. There is no other constant.

### What it can and cannot catch (from the construction)

- **Stopped short on a slope:** caught by the stationarity test.
- **Stuck in a local minimum with a large misfit:** `q1` is small; only the misfit test can catch it.
- **A wrong optimum with a good misfit:** not caught by either test. The card holds no information against it.
- **One bad cell:** caught by the misfit test only if the other cells contradict it. The guard does not name the cell.
- **A wrong filament on the card:** mostly not caught. The fit adapts to whatever was printed, its solid cell included.
- **Few cells for many free optics:** `nu` counts this, so the limit adapts, but the power falls with `nu`.
- **A model error above the stated one:** fires the misfit test although the search did its job.

### Simulated runs

Run `i` = 0 to 599, seed 6000000 + `i`; no earlier simulation used these seeds. The set is the built-in CMYKW with slot
`i mod 5` replaced (0: none) by an invented filament (tables in the script). The card, coverage gate, start and fit are
the app's. Truth and noise are those of the focus card gate: ln mu_t off the estimate by N(0, `MU_PRIOR_SD`^2) per
filament and channel, solid walls at the published colour, a Lab error of rms 1 dE00 per mixture, photo noise
`PHOTO_SD_DE00` per reading, exact K and W. The error of a model is its rms dE00 over all pairs at 25 % and 60 % and all
triples at 40/30/30 that are not on the card.

- **User fit:** the default search from the estimate. **Harmful** when its error is above the estimate's.
- **Converged fit:** `lm` started at the true optics with the app's planned photons, so it starts in the right basin.

### Pass rules

1. **False alarms:** the exact one-sided 95 % upper bound (Clopper-Pearson) of the guard's rate on the 600 converged
   fits is at most `GUARD_ALPHA` = 0.05, the rate the guard claims.
2. **Catch rate:** the exact one-sided 95 % lower bound of its rate on the harmful user fits is at least 0.80, the power
   this project plans its tests for.

The guard passes only with both. Rule 1 allows 20 alarms in 600; at a true rate of 0.025 it passes with probability
0.92. The focus card gate had 79 of 872 full-card fits (9 %) worse than the estimate, so about 54 harmful fits are
expected; rule 2 then needs 49 caught and passes with probability 0.95 at a true catch rate of 0.95. If too few harmful
fits occur to reach the bound, rule 2 fails: no evidence is not a pass.

**Reported, deciding nothing:** the rate over all user fits; over stalled user fits (sum of squared dE00 above that of
the converged fit of the same run); each test alone; and, in runs 0 to 99, over the default search started at the true
optics, over converged fits to a card with two mixture cells read for one another, and over converged fits to a card
printed with another colour in one slot.

A failed run is listed and fails both rules (`complete` false). A job that dies without a file is rerun with the same
seeds. After the first run nothing changes; a bug that forces a change is recorded here and uses fresh seeds.

**Seen before the freeze:** the part 1 results, and three development runs (`i` = 9000, 9001, 9003) used to debug the
script. They led to one change: the converged reference was first the default search started at the truth, which left
the truth for a worse misfit in 2 of 3 runs, and is now `lm`. In all three the guard fired on the user fit and stayed
quiet on the converged fit, while the user fit was better than the estimate each time. The guard therefore measures "not
finished", which is not the same as "harmful". The tests, their level and the pass rules were not adjusted to these runs.

**Expected on real cards:** the best fits of part 1 leave far more misfit than the stated errors explain, so the misfit
test should fire on every fit of that card, finished or not. Only the stationarity test can tell the two apart there.
The guard is applied to the part 1 fits in a separate descriptive run (`GATE_MODE=cardguard`), started after the freeze.

**Known favour to the guard:** it is told the true noise and model error of the simulated card. On a real card the model
error is a stated value.

## Results of part 2 (synthetic, run once as registered): not passed

Script and rules at `ee35cff4` (branch `sim-fit-guard`), Actions run 51179448154. 600 runs, none missing, none failed,
no change after the first run.

| rule            | fits                      | fired           | bound        | needed        | verdict        |
| --------------- | ------------------------- | --------------- | ------------ | ------------- | -------------- |
| 1. false alarms | 600 converged             | 70 (11.7 %)     | upper 14.0 % | at most 5 %   | **not passed** |
| 2. catch rate   | 5 worse than the estimate | 5 (2 by misfit) | lower 54.9 % | at least 80 % | **not passed** |

Rule 2 failed for lack of cases: only 5 of 600 user fits were worse than the estimate, where about 54 were planned for.
The focus card gate scored only mixes with the swapped filament and saw 9 %; the two shares are not comparable.

Reported, deciding nothing:

| fits                                      | n   | fired | by misfit | by stationarity |
| ----------------------------------------- | --- | ----- | --------- | --------------- |
| all user fits                             | 600 | 593   | 37        | 592             |
| stalled user fits (599 of 600)            | 599 | 592   | 37        | 591             |
| default search started at the true optics | 100 | 18    | 0         | 18              |
| two mixture cells read for one another    | 100 | 100   | 100       | 6               |
| another colour printed in one slot        | 100 | 9     | 0         | 9               |

Error on unseen mixes, mean / 90th percentile dE00: estimate 9.02 / 11.87, user fit 3.40 / 5.42, converged fit
1.25 / 1.55.

**On the part 1 fits of the real card** (Actions run 51179478236): the misfit test fired on all 144, as expected. The
stationarity test fired on 48 of 48 `coord` fits, 44 of 48 repeated ones and 40 of 48 `lm` fits.

Reading it:

- In simulation the default search stopped early in 599 of 600 fits. The calibration still beat the estimate in 595, but
  its mean error was 2.7 times that of a converged fit.
- All 70 false alarms come from the stationarity test. A likely reason, not tested: the reference `lm` fit stops after at
  most 8 iterations on limited photons and is itself not quite at the optimum. By the registered rule they are false
  alarms.
- The misfit test gave no false alarm, but the simulated errors are drawn in Lab and judged in dE00, which makes it
  stricter to fire here than its level says (`q2 / nu` averaged 0.53 on converged fits, not 1).
- **The guard is not supported as a warning.** It would show on nearly every calibration, good ones included, and on this
  real card it does not separate finished from unfinished fits.
- For part 3 a trigger is of little use when almost every fit sets it off. If the rescue is tested, always continuing the
  search is the simpler design. Continuing alone did not settle the real card's fits in part 1.

## Part 3: draft of a rescue (not run)

Trigger: the guard fires. The rescue then runs before anything is applied.

1. Continue the same search from where it stopped, with the same options, until the misfit at a confirmation seed that no
   fit has seen stops falling.
2. If the guard still fires, run the search again from the clean start with a second fit seed, and continue it likewise.
3. Among all end points, the first fit included, keep the one with the lowest misfit at a second fresh confirmation seed.
4. If the guard still fires on that one, apply it and say plainly that the calibration did not settle. If only the
   misfit test fires, name the cells with the largest standardised residuals and ask for a new photo.

Continuing comes first because it keeps the progress made; a restart is for a local minimum, where continuing does
nothing. The rule adds no constant: the stop is "no longer falls" and the choice is a minimum. A second confirmation seed
is needed because the lowest of several misfits on the seed that chose it is biased low.

**Draft pre-registration.** Paired runs on seeds from 6100000, same sets and truth as part 2. Arms: the first fit, the
rescue, and the estimate.

- Primary: the share of runs worse than the estimate, first fit against rescue (exact McNemar test, one-sided 0.05).
- Guard rails: the one-sided 95 % upper bound of the paired difference (rescue minus first fit) is at most 0 for the
  90th percentile of the error (bootstrap over runs) and for the mean.
- Reported: median, 90th percentile, worst run, share still firing, fit time on the development machine, and the share
  above each error level as a curve, so that no level is singled out.
- Sample size: from the discordant pairs of a separate pilot.
- Then the locked sets are scored once through the user-fit path, as in the earlier search selections. A set that gets
  worse stops the change.

**Does it count as the one remaining selection?** Yes, in the author's judgement. The solver's steps stay the same, but
the values a user gets change, and the choice between end points is a new search rule (it is close to the `multistart`
candidate of the first selection). `lmeb-predeclaration-2026-12.md` allows at most one further selection on the Prusa
fitting set before 1.0. Testing on synthetic seeds alone does not touch that set, but shipping the rescue changes the
default fit and needs the locked-set check that the cap protects. Spending it is the owner's decision.
