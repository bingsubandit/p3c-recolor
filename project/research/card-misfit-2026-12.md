# Why the fits leave 5 to 6 dE00 per cell on the Dec 13 card (diagnosis, Dec 23 2026)

**Development data only.** The Dec 13 card is opened. Nothing here is an accuracy claim, nothing is selected, and no
product code, constant or fitted value changed. No locked set, sealed file or photo was opened. All dE00 are means per
mixture cell. Script: `app/sims/card_misfit.sim.ts`; numbers per cell: `card-misfit-2026-12/results.json`.

## 1. Result

1. **A clipped reading is a real cause.** The solid yellow cell lies outside sRGB, so the decoder clips its blue channel
   to 0 in all four photos. The fit takes that 0 as exact. Every mix with yellow then comes out wrong in blue, and the
   other filaments are bent to compensate.
2. **It explains about 1 dE00, not the whole gap.** Releasing that one channel lowers the error of cells the fit has not
   seen by 0.9 (converged fit), 0.8 (`lm`) and 0.4 (`coord`). No other solid channel comes near this with `lm` or
   the converged fit. With `coord` the gain does not stand clearly above the controls.
3. **The search is the larger part for the default.** With the same model and readings, `coord` leaves 7.6, `lm` 5.5
   and a converged fit 4.5. The converged fit with the channel released leaves 3.4.
4. **About 3.4 dE00 stays unexplained** (section 7).

**Correction to the first report of this diagnosis.** It said the app's fit cannot reach the owner's misfit because it
must match the solids exactly. That is only true at the owner's extinctions. A converged fit reaches 4.5, close to the
owner's 4.2, by moving the extinctions and missing the solid yellow by 8.

## 2. Decomposition

Fixed optics, no fitting. Same cells, photons, seeds and readings; mean of the six photo sets (range).

| extinctions | shared terms | solids matched to                         | mixtures             | solids C, M, Y |
| ----------- | ------------ | ----------------------------------------- | -------------------- | -------------- |
| estimate    | generic      | the card                                  | 11.0 (9.0 to 12.1)   | 2.1            |
| estimate    | owner        | the card                                  | 10.9 (9.1 to 11.9)   | 0.7            |
| owner       | owner        | owner's older prints                      | 4.2 (3.8 to 4.7)     | 5.1            |
| owner       | owner        | the card                                  | **8.4** (8.0 to 9.1) | 0.8            |
| owner       | owner        | card, yellow's blue from the older prints | **5.0** (4.4 to 5.7) | 1.8            |
| owner       | generic      | the card                                  | 8.8 (8.2 to 9.5)     | 6.7            |
| owner       | generic      | card, yellow's blue from the older prints | 5.5 (4.8 to 6.3)     | 7.2            |

- **Priors:** none in `coord` or `lm` (read from code). Ruled out.
- **Shared terms:** 0.4 to 0.5 at the owner's extinctions. They matter more for the solids: with the generic back
  reflection the solid yellow cannot get as bright as it was read.
- **Comparison with the fit-guard note:** its owner figure (3.6 to 4.4) used the owner's own black base for the
  readings. On the dialog's bases it is 3.8 to 4.7. Neither counts the solids, which the owner's optics miss by 5.
- **Search:** section 3.

## 3. Releasing one solid channel, judged on left-out cells

Each fit was repeated with every mixture cell left out in turn (76 left-out predictions: 13 recipes, six photo sets).
The released channel is no longer inverted from its reading; its solid cell still counts in the misfit. Controls:
the same for each of the other eight C, M, Y solid channels.

- `coord`, `lm`: the app's own search, one fit seed. The released channel takes the best of four other targets or the
  original one, chosen without the left-out cell.
- Converged: Levenberg-Marquardt to its tolerance (41 of 984 fits stopped at the 15-iteration cap), the channel's
  albedo a free parameter.

| fit       | all cells fitted: before, after | left-out cell: before, after | change on left-out cells (90 % interval over recipes) | the eight controls |
| --------- | ------------------------------- | ---------------------------- | ----------------------------------------------------- | ------------------ |
| `coord`   | 7.59, 6.67                      | 9.7, 9.2                     | -0.4 (-0.9 to 0.0)                                    | -0.30 to +0.07     |
| `lm`      | 5.50, 4.33                      | 7.2, 6.4                     | **-0.8** (-1.5 to -0.3)                               | -0.27 to +0.12     |
| converged | 4.47, 3.41                      | 6.8, 5.9                     | **-0.9** (-1.6 to -0.4)                               | -0.28 to +0.07     |

Change on left-out cells by photo set:

| fit       | pair A | pair B | 0056  | 0057  | 0059  | 0060  |
| --------- | ------ | ------ | ----- | ----- | ----- | ----- |
| `coord`   | -0.91  | -0.37  | +0.07 | -0.63 | -0.01 | -0.57 |
| `lm`      | -1.45  | -0.44  | -0.18 | -1.18 | -0.22 | -1.28 |
| converged | -1.61  | -0.66  | -0.57 | -0.75 | -0.62 | -0.97 |

- With all cells fitted, `coord` and `lm` improve on all six sets. The converged fit improves on five; on 0056, which
  lacks the yellow+black cell, it goes from 3.2 to 3.7 (it minimises squares, solids included, and can stop in
  another local minimum).
- The gain sits where the mechanism predicts it. Converged, by left-out recipe: magenta+black -3.9, yellow+black -3.4,
  magenta+yellow+black -2.4, cyan+black -1.0. The other nine change by -1.0 to +0.3.
- **The sets are not independent.** They are four photos of one print, and the pairs reuse the singles. The interval
  treats the 13 recipes as the sample; it says nothing about other cards or filaments.

## 4. The bug and how common it is

**Path (read from code).** `raw/dng.ts:687` clips negative linear sRGB to 0. `cardMeasure.ts:188` tests only the upper
clip. After the black and white scaling the value is negative, `measure.ts:134` floors it to 1e-5, and
`lightmodel/calibrate.ts` (`pureTarget`, `invertCh`) inverts the albedo to match it. The reading's standard error is 0, because
every pixel is 0.

**Which colours (simulation with idealised spectra, `gamut_scope.py`).** Logistic edges, 0.85 ceiling, D65, CIE 1931.
Share of cases with a negative linear sRGB channel, by the lowest reflectance of the spectrum:

| colour  | channel | floor 0.02 | floor 0.05 | floor 0.10 |
| ------- | ------- | ---------- | ---------- | ---------- |
| yellow  | blue    | 10 of 16   | 6 of 16    | 0 of 16    |
| orange  | blue    | 16 of 16   | 6 of 16    | 0 of 16    |
| red     | green   | 4 of 12    | 0 of 12    | 0 of 12    |
| magenta | green   | 1 of 12    | 0 of 12    | 0 of 12    |
| green   | red     | 9 of 12    | 8 of 12    | 4 of 12    |
| blue    | red     | 15 of 16   | 11 of 16   | 6 of 16    |
| cyan    | red     | 12 of 16   | 11 of 16   | 9 of 16    |

So it can hit any clean, saturated filament except most magentas, and greens, blues and cyans most of all. The spectra
are assumed shapes; no filament was measured spectrally. On the Dec 13
card only yellow's blue is affected.

**Published colours** cannot show it, because a hex is inside sRGB by definition. A channel of exactly 0 is a hint: 36 %
of the saturated yellows in OpenPrintTag have one, 21 to 26 % of the greens, cyans and blues, 9 % of the oranges. The
estimate does not have the bug: it floors its target at `TARGET_FLOOR` (`filaments.ts:564`).

**Photo formats (read from code).**

- **JPEG or HEIC, sRGB canvas:** the browser or camera has already clipped to 0. Same wrong value.
- **JPEG or HEIC, Display P3 canvas** (`photoLoad.ts`, where supported): negatives survive decoding, then hit the same
  1e-5 floor. Same wrong value. P3 holds yellow and orange a little better, but clean blues and cyans still fall outside.
- **Two or more photos:** `combine.ts` averages logarithms, so one photo at the floor drags the combined value towards
  0 even when the others read above it.

**Swatch-photo corrections** use the same measurement, so they store the same floored value. The harm is small: a
correction only replaces the prediction of the printed recipe, no fit runs, and nothing spreads to other mixes. For the
idealised spectra the clipped colour is off by a median of 1 to 6 dE00, which a screen could not show anyway.

**Saved calibrations.** The wrong albedo is in the stored optics, in the baked table and in the filament library, so
it follows the filament into other sets. Nothing repairs it by itself. Calibrations that kept their readings
(`calibration/readings.ts`) hold `rel` and the scale bases, so an affected channel can be recognised (its scaled value
is at or below 0) and the fit repeated without photos. No app code does this today. Older calibrations without readings
need the photos again. I did not check how many users are affected.

## 5. Fix options (paper only)

The physical limit decides this: an albedo cannot be negative, so a reflectance below 0 is outside what a
three-channel sRGB model can produce. The reading is not only missing its value; the model cannot match it at all.

| option                                            | fixes the cause?                                                                                                                                | frozen v1 model                                                                                                                        | JPEG and HEIC                              | saved readings                                                      |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------- |
| (a) keep negatives in the DNG decoder             | **No.** The 1e-5 floor follows, and without it the inversion still ends at albedo 0. Useful only for the detection and an honest standard error | unchanged                                                                                                                              | no help on sRGB                            | old ones keep the 0                                                 |
| (b) censored reading, not an exact target         | **Yes**, for the fit                                                                                                                            | unchanged: same optics, table and prediction code                                                                                      | works, the flag needs only "at or below 0" | flag can be computed from `rel` and the bases; refit without photos |
| (c) wider working space (Rec. 2020 or camera RGB) | **Yes**, at the root: with a floor of 0.02 none of the idealised spectra is negative in Rec. 2020                                               | **breaks it**: optics, tables, bases, the hex estimate and corrections are all per sRGB channel, and a matrix cannot convert an albedo | sRGB files are already clipped             | `rel` can be converted only where nothing was clipped               |

**On (b).** The established form is the censored (Tobit) likelihood (Tobin 1958; Amemiya 1984): the reading says "at or
below L". With only the pixel noise as its spread it would push the albedo to 0 again, because L is below anything the
model can produce. The likelihood has to carry the model error as well. In that range its one-sided term is close to an
ordinary squared residual against the limit. In the app's objective this is simple: **the solid cell counts like every
other cell, and only its exact inversion is dropped.** The rule needs no constant: a channel is out of range when its
scaled reading is at or below 0. This is the errors-in-variables treatment already proposed as cause 3 of
[repeatability-diagnosis-2026-12.md](repeatability-diagnosis-2026-12.md), limited to the channels where the exact
constraint is known to be false. It is also what section 3 tested.

**Recommendation: (b).** It leaves calibrations without an out-of-range channel bit-identical, covers every photo
format and can repair saved calibrations that kept their readings. (a) can be added later for a better solid residual;
it changes readings, so it needs targets-v3. (c) is the right long-term form together with more colour bands, but it is
a new model.

**What an implementer would do, once approved:**

1. `measure.ts`: return, beside `lin`, which channels are at or below 0 before the floor. Nothing else changes there.
2. `combine.ts`: a channel out of range in any used photo is out of range in the combination; do not average its floor.
3. `Observation`: an optional list of out-of-range channels, filled by `buildObservations` and `refitInputs`.
4. `calibrate.ts`: for such a channel of a solid cell, skip `invertCh`; start at the estimate's albedo; add one
   coordinate in `u = -ln(1 - albedo)`. The final re-inversion skips it too. `lm` gets the same parameter.
5. `cardCoverage.ts`: do not count that channel as a noise-free anchor.
6. Tests: a card without such a channel gives bit-identical optics; a synthetic out-of-gamut yellow recovers its albedo
   better than now.
7. Run the pre-registered test. Only on a pass: the locked-set check, then a notice or refit for saved calibrations.

`targets-v2` stays frozen and unchanged. Option (b) does not need new targets.

## 6. Pre-registration

[card-clip-prereg-2026-12.md](card-clip-prereg-2026-12.md): simulated cards with a spectral truth, seeds from 7000000,
current fit against the released one, paired. It passes only if the mean error on unseen mixes falls (one-sided 0.05),
the 90th percentile does not rise by more than 0.15, no colour class gets worse, and unaffected cards are
bit-identical. The sample size follows from the paired spread (80 % power for 0.15 dE00).

**Is it a fit-search selection? No, on one condition.** It uses no Prusa data and compares one fixed correction with the
shipped code. But an affected fit gains a coordinate, so "leaves the search alone" is not quite true: the method, steps
and rounds stay, the set of parameters does not. If several variants were compared and the best kept, it would spend the
one remaining selection. The locked sets are checked for out-of-range solids first; a set without any cannot change and
is not scored.

**A caution from section 3:** with the default search the gain on left-out cells is only 0.4 and hardly above the
controls. The test may miss its bar with `coord` even though the correction is right.

## 7. The remaining 3.4 dE00, ranked (judgement; not pursued)

Residuals of the converged fit with the channel released, mean of the six sets.

| rank | candidate                                                                                                                                                                      | sign of it here                                                                                                      | test                                                                                                 |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| 1    | **Black's dose response.** The two grey cells miss in opposite directions: 15 % black about 4 L* too dark, 45 % about 7 L* too light. No single extinction for black fits both | largest and most systematic residual; hardly changes when channels or shared terms are freed                         | black-in-white ladder with at least five doses on one card, predictions registered first             |
| 2    | **Reading noise and lighting.** The same mixture differs between two photos by a median of 1.5 dE00, one grey cell by up to 7.6                                                | sets a floor of roughly 1 to 2 dE00; part of rank 1 may be this                                                      | the planned S7 session (repeat captures)                                                             |
| 3    | **Back and top light through translucent solids.** Solids differ between photos by up to 9.9, mostly in 0057                                                                   | solid yellow is still missed by 8                                                                                    | S7: black occluder behind and above the card                                                         |
| 4    | **Shared terms fixed at generic values** (back and internal reflection)                                                                                                        | freeing both lowers the fitted cells from 3.4 to 3.1 and the solids from 4.3 to 1.3, left-out cells by a further 0.2 | after S7, since leak light and back reflection look alike; then a print with black and white backing |
| 5    | **Three broad channels instead of a spectrum**                                                                                                                                 | cyan+black stays too weak in blue                                                                                    | the spectral truth of the pre-registered test measures it without a print                            |
| 6    | **Other solids as exact targets**                                                                                                                                              | controls gain at most 0.3 on left-out cells                                                                          | same simulated test, as its own registered question                                                  |
| 7    | **Wall geometry** (model 1.2 mm)                                                                                                                                               | sliced ratios match the intended ones in all 16 cells; line width not checked                                        | read the wall line widths from the G-code, no print                                                  |

## 8. Runs, and what was not checked

- Actions runs: 51221081903 (fixed optics), 51226926328 (`coord` and `lm`, released channels), 51241012201,
  51245615148 and 51249973585 (converged). The first run was cancelled: the test runner overwrites the variable `MODE`,
  so its control and left-out jobs repeated the main one. Its finished fixed-optics results are used; the unfinished
  fits after them are not. The variable is now `TASK`.
- `coord` and `lm` used one fit seed for the left-out runs. The seed changes these fits by about as much as the
  effect (fit-guard note), so single sets should not be read on their own.
- Not checked: photos or raw pixels (the clip follows from saved readings and code); other cards; the locked sets for
  out-of-range solids; whether the fix helps on any new print.

References: Tobin 1958, Econometrica 26, 24-36. Amemiya 1984, J. Econometrics 24, 3-61. Wyman, Sloan and Shirley 2013,
JCGT 2(2), 1-11.

Note (Dec 24, added later): the black-in-white ladder of rank 1 is **dropped** (lead). Five doses in white were already printed on Dec 1 (model test print); see `project/evidence-index.md`.
