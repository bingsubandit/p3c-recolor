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

## Implementation notes before the first run (no registered run exists)

The code is on branch `sim-card-clip` (option `FitOptions.releaseOutOfRange`, off by default; script
`app/sims/card_clip.sim.ts`, a draft until the question below is decided).

### Open question for the lead: the truth's white wall does not reach the model's base

"White is flat at 0.85" cannot be met: at debug seed 90000 the truth's white wall reads 0.80, 0.76, 0.81 (black reads
0.02000). So the K/W scale of the readings is not the identity, and the text does not say on which scale the true colour
of the score is. Three readings of it give different errors:

1. **One scale for both (recommended; what the draft does).** Readings and the true colour of the score go through the
   same K/W map to the model's bases, as the app maps a card. The score's "true colour" is then the mapped one.
2. Literal: readings are mapped, the score uses the unmapped truth. Both arms then carry a constant brightness offset
   of about 0.85 / 0.80 that no fit can remove.
3. No scale (as `fit_guard.sim.ts`): K and W readings are the truth's walls, nothing is mapped. This drops "then the
   K/W scale".

The out-of-range rule itself flags a clipped channel in all three.

### Gaps filled (they apply once the question is decided)

- Published hex: the solid's spectrum colour divided by 0.85 (the app reads a hex times `WHITE_LEVEL`), clipped, 8 bit.
  The dialog's bases are then exactly 0.85 and 0.02.
- Spectra: one floor and one edge width per colour filament; two-edge shapes draw each edge over the range spanned by
  the values in `gamut_scope.py` (green 480-500 and 570-580, magenta 490-500 and 580-600). D65 at the 16 bands.
- Truth: every kernel run (also the albedo inversion) uses 60000 photons and seed 20261228, tolerance 1e-4.
- Coverage gate: `coverageOf` on the estimate without reading errors, as `fit_guard.sim.ts`, the same for both arms.
  Plan step 5 (coverage does not count a released channel as an anchor) is NOT implemented: its form is a design choice,
  and the registered test could not exercise it.
- `lm`: the released coordinate is u itself, bounds 0 to 11.5, forward difference 0.1.
- Rules 1 and 2 use the affected runs; the margin is 0.15; percentiles are type 7.
- `floor002` floors all channels of the C, M, Y solids. `lm` and `floor002` run on affected runs only.
- "Solid cell's own error": prediction of a released filament's solid against its true colour. Band-averaged albedo:
  R 600-700, G 500-580, B 400-480 nm.

### Debug runs used (of at most three)

1. i = 90000 (one attempt cut off by a shell time limit, then the same run completed; 21 min): showed the white wall
   above and the cost. About 15 min per run per core (truth about 12 min, five fits about 2.5 min), so 1000 runs are
   about 250 core-hours. The script changed after it (the K/W scale) and has not been run since.

## Lead's decision on the open question, and the flag rule (no registered run exists; no error has been seen)

- **Scale: option 1.** Readings and true colours go through the same K/W map to the model's bases, unclipped for the
  truth, because the app's predictions live on that scale and a real evaluation print is read the same way. Options 2
  (an offset no fit can remove) and 3 (drops a registered step) are rejected. Decided before any error was seen.
- **Flag rule asked for:** out of range when the raw reading is at or below 0 in the working space, or the scaled
  reading is. The product code does this (`measure.ts rangeFlag`; stored readings have the scaled condition alone).
  Condition: in this simulation it must flag exactly the channels of the registered (scaled) rule, else stop.

### Result of that condition: the two rules differ. Stopped.

For a raw 0 the scaled value is `bK - K (bW - bK) / (W - K)`, which is at or below 0 exactly when `W / K <= bW / bK`.
In exact arithmetic that holds here (W at most 0.85, K = 0.02), with equality where the white wall reaches 0.85. The
kernel inverts each wall only to 1e-4, so there the sign is decided by Monte Carlo tolerance. Shown with the built-in
white and black (no run seed), K inverted to 0.019998923:

| white mu_t x estimate | W        | scaled value of a raw 0 | scaled rule flags |
| --------------------- | -------- | ----------------------- | ----------------- |
| 1                     | 0.800164 | -1.3e-3                 | yes               |
| 1.6                   | 0.850008 | +1.3e-6                 | no                |
| 2                     | 0.850006 | +1.2e-6                 | no                |
| 2.5                   | 0.850006 | +1.2e-6                 | no                |
| 3                     | 0.850002 | +1.1e-6                 | no                |

The truth draws white mu_t at a factor of 2 to a standard normal per knot, so white reaches 0.85 in a sizeable share of
runs (not counted). There a clipped channel is flagged by the raw condition and not by the registered computation.
