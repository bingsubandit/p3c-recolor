# Clipped solid readings: pre-registration of the simulated test (Dec 23 2026)

Written before any run and before any code of the fix exists. It becomes binding with the commit that adds the script,
if the lead approves it; until then nothing here has been run. Background, evidence and the design choice:
[card-misfit-2026-12.md](card-misfit-2026-12.md). **Synthetic evidence only: a pass allows the change to be built in, it
is not an accuracy claim.**

## Question

A solid cell whose colour lies outside linear sRGB is read as 0 (or below the model's range) in one channel. Today the
fit takes that value as exact. Does treating it as an ordinary cell instead improve the predictions of mixes that are
not on the card?

## Arms

Same readings, start, coverage gate, search (`coord`, `FIT_ROUNDS`), fit seed and planned photons in both.

- `current`: the shipped fit.
- `released`: a solid channel is **out of range** when its reading on the model scale, before the 1e-5 floor
  (`rel x (bW - bK) + bK`), is at or below 0, the smallest reflectance the model can produce. For such a channel, and
  no other, the albedo is not inverted from the reading. It starts at the estimate's albedo and is one more coordinate
  of the same search, visited after the filament's three extinctions and stepped in `u = -ln(1 - albedo)` with the search's own multiplicative steps. The solid cell stays
  in the summed dE00, compared with its floored reading, with the weight every cell has.
- `estimate` (descriptive): no calibration.

## Truth

Spectral, so that colours leave sRGB for the physical reason. The truth is not the fitted model; the error of using
three channels is therefore part of the test.

- 16 bands, 400 to 700 nm in steps of 20 nm. The engine kernel runs once per band with the generic shared terms, 60000
  photons per band and recipe, seed 20261228.
- Solid spectrum of a colour: `floor + (0.85 - floor) x shape`, floor uniform on [0, 0.05]. Shapes are the logistic
  edges of `card-misfit-2026-12/gamut_scope.py`; edge positions uniform over the ranges printed there, edge width
  uniform on [5, 20] nm. White is flat at 0.85, black flat at 0.02 (the model's own bases).
- Run `i` has set class `i mod 5`: cyan, magenta, yellow, black, white (class 0), with yellow replaced by orange (1),
  magenta by red (2), cyan by blue (3), cyan by green (4).
- The published hex is the solid's colour clipped to sRGB. Published TD: 3 for the colours, 0.6 for black, the built-in
  value for white.
- `ln mu_t(wavelength)` = the estimate's grey value + `MU_PRIOR_SD` x z, with z standard normal at 450, 550 and 650 nm,
  linear between and constant outside. Albedo per band: inverted from the solid spectrum.
- Colour: bands to XYZ (D65, CIE 1931 2 degree, white-normalised) to linear sRGB without clipping.

**Readings.** The app's card design for the set, plus K and W. Every reading gets an isotropic Lab offset of rms norm
`PHOTO_SD_DE00` before clipping; K and W are exact. Then the decoder: values below 0 become 0; then the K/W scale and
the floor of `toModelScale`.

**Targets.** Every pair at 25 % and 60 % and every triple at 40/30/30 that is not on the card (the list of
`fit_guard.sim.ts`). Error of an arm in a run: rms dE00 between its prediction (30000 photons, seed 20261229) and the
unclipped true colour.

A run is **affected** when at least one C, M or Y solid channel is out of range by the rule above. The rule sees only the
readings, never an error. No screening by result.

## Decision rules

`d` = rms(`released`) - rms(`current`), paired by run, over the affected runs.

1. **Primary:** the one-sided 95 % upper bound (Student t) of mean `d` is below 0.
2. **Tail:** the one-sided 95 % upper bound (paired percentile bootstrap over runs, 10000 resamples, seed 20261230) of
   the difference of the arms' 90th percentiles is at most the margin.
3. **No class pays for the others:** in every set class with at least 20 affected runs, the one-sided 95 % lower bound
   of mean `d` is not above 0. A class with fewer is listed as not tested.
4. **No effect elsewhere:** in every unaffected run the two arms give bit-identical optics. One difference is a bug and
   fails the test.

**Margin** = sqrt(e^2 + `PHOTO_SD_DE00`^2) - e, the rise that one photo's noise causes at the error e = 3.5 dE00 (the
full-card errors of the focus card gate were 3.15 to 3.85): 0.15 dE00. It is fixed here and not updated.

All four must hold. Rules 1 to 4 are a conjunction, so no multiplicity correction is needed. A failed or non-finite fit
is listed and fails the test. A job that dies without a file is rerun with the same seeds.

**Reported, deciding nothing:** the share of affected runs per class; the error over targets with and without the
released filament; the solid cell's own error; the released albedo against the band-averaged truth; fit time; the same
comparison with `lm`; and the arm `floor002` (the reading floored at the estimate's `TARGET_FLOOR`, 0.02, and still
inverted exactly), the cheapest rival.

## Sample size

Stage 1: runs in index order until 60 are affected. From them only the paired sd `s` of `d` is computed, blinded: no
mean, sign or per-run error is printed. Then `n` = the smallest number of affected runs, at least 60, with
`n >= ((t(0.95, n-1) + t(0.80, n-1)) s / 0.15)^2`: 80 % power to detect an improvement of the size of the margin, the
smallest one a single photo's noise would not hide. Cap: 600 affected runs. At the focus gate's paired sd of 1.1 to 1.4
this gives about 330 to 540. If the cap is reached the rules are applied as they stand; a miss then counts as not
passed. Stage 1 runs are kept in the final analysis (blinded sd re-estimation).

## Seeds

Run seed = 7000000 + `i`. Debugging uses `i` >= 90000 and at most three runs, listed here with what they changed. Fit
seeds are the app's. After the first registered run nothing changes; a bug that forces a change is recorded and uses
seeds from 7100000.

## Does this count as the one remaining fit-search selection?

**No, with a condition.** The cap in `lmeb-predeclaration-2026-12.md` is on selections made on the Prusa fitting set.
This test uses no Prusa data, compares one pre-specified correction with the shipped code, and leaves the search method,
its steps, rounds and stopping rule alone. The counter-argument: an affected fit gets one more coordinate and the
estimator of that albedo changes, so users' values change. That does not make it a search selection, but it is a fitted
change, and it needs the locked-set check below. **The condition:** if several variants (`floor002`, another step
size, another start) were compared and the best one kept, it would be a selection and would spend the cap.

## Locked-set check

1. Count out-of-range solid channels in the user-fit inputs of the locked sets (Prusa holdout, check print, model test
   print). This reads inputs, not errors.
2. No such channel in a set: the change cannot alter its fit. Show that the optics are bit-identical; the set is not
   scored and not spent.
3. Otherwise score that set once, both arms, after a pass here, and report as it comes out. A set that gets worse by
   more than 0.15 dE00 mean stops the change.

The Dec 13 card suggested the fix, so it cannot confirm it. The confirmation on real data is the next calibration card
together with an evaluation print, predictions of both arms registered before the photos.
