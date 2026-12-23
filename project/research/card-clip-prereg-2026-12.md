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

## Clarifications registered before the first run

No registered run existed and no error value of a registered run had been seen when these were fixed. The code is on
branch `sim-card-clip` (option `FitOptions.releaseOutOfRange`, off by default; script `app/sims/card_clip.sim.ts`).

### Decisions of the lead

- **Scale.** Debug seed 90000 showed that the truth's white wall can read below 0.85 (0.80, 0.76, 0.81), so the K/W
  scale is not the identity. Readings and true colours go through the same K/W map to the model's bases, unclipped for
  the truth: the app's predictions live on that scale and a real evaluation print is read the same way. Rejected: true
  colours unmapped (an offset no fit can remove); no map at all (drops a registered step).
- **Flag rule.** A channel is out of range when its raw reading is at or below 0 in the working space, or its scaled
  reading is. In exact arithmetic this is the registered rule. It replaces the requirement that the two flag the same
  channels, which fails only where the white wall reaches 0.85: the kernel inverts to 1e-4, and that tolerance then
  decides the sign of a scaled 0 (built-in white and black: +1.1e-6 to +1.3e-6 at 1.6 to 3 times the estimate's white
  mu_t, -1.3e-3 at 1 times). The product code does the same (`measure.ts rangeFlag`; stored readings have the scaled
  condition alone).
- **The K and W references are never released**: their strips define the scale, so a strip at raw 0 is a bad reference,
  not a colour out of range (`releaseOutOfRange.references`, tested). This matches "C, M or Y solid" above.

### Gaps filled

- Published hex: the solid's spectrum colour divided by 0.85 (the app reads a hex times `WHITE_LEVEL`), clipped, 8 bit.
  The dialog's bases are then exactly 0.85 and 0.02.
- Spectra: one floor and one edge width per colour filament; two-edge shapes draw each edge over the range spanned by
  the values in `gamut_scope.py` (green 480-500 and 570-580, magenta 490-500 and 580-600). D65 at the 16 bands.
- Truth: every kernel run (also the albedo inversion) uses 60000 photons and seed 20261228, tolerance 1e-4.
- Coverage gate: `coverageOf` on the estimate without reading errors, as `fit_guard.sim.ts`, the same for both arms.
- `lm`: the released coordinate is u itself, bounds 0 to 11.5, forward difference 0.1.
- Rules 1 and 2 use the affected runs; the margin is 0.15; percentiles are type 7.
- `floor002` floors all channels of the C, M, Y solids. `lm` and `floor002` run on affected runs only.
- "Solid cell's own error": prediction of a released filament's solid against its true colour. Band-averaged albedo:
  R 600-700, G 500-580, B 400-480 nm.
- Dispatch: there is no separate search for affected runs; each run's file says whether it is affected. Runs are
  dispatched in index ranges (4 processes per job, at most 12 jobs). Stage 1 takes the first 60 affected runs in index
  order; the analysis takes the runs from 0 to the n-th affected one and ignores any beyond.

### Open points, not part of this test

- Plan step 5 (coverage does not count a released channel as an anchor) is not implemented: a design choice for after a
  pass.
- A black or white strip that reads raw 0 has no guard of its own.
- A released solid cell is compared with the floor 1e-5. With several photos, or a black strip that read darker than
  the base, the app's own reading of that channel can lie above it. In this simulation the difference is at most the
  inversion tolerance.

### Debug runs (of at most three)

1. i = 90000 (one attempt cut off by a shell time limit, then the same run completed; 21 min): showed the white wall
   above and the cost. The script changed after it.
2. and 3. i = 90001 and 90002, one Actions job with four processes (run 51334413191, code 6da94a12): each process wrote
   its own runs' files (11 and 9 min). Both runs were affected, the released arm released the flagged colour channels and
   no fault showed, so nothing changed. Their files, renumbered and perturbed, then drove `stage1` and `merge` end to
   end (as had fabricated files before).

**Binding.** This file and `app/sims/card_clip.sim.ts` are binding as of the commit that adds this sentence. Nothing
changes after the first registered run; no debug run is left.

## Results (Dec 23 2026): FAIL

The registered tail rule is not met, so the fix is not adopted. No variant and no retuning. The option stays off and the
code stays on branch `sim-card-clip`; the locked sets were not looked at. **Synthetic evidence only.**

Binding commit 5a8cd299 (CI run 51339773468 green). Actions runs: 51343733484 (runs 0 to 191, 12 jobs of 4 processes),
51362434252 (count: 192 files without a hole, 183 affected), 51362883898 (stage 1), 51363467955 (analysis). Full output:
[card-clip-2026-12/results.json](card-clip-2026-12/results.json). The clarification commits come before 51343733484.

Stage 1: paired sd 0.599, sample size 101. The analysis takes runs 0 to 103: 101 affected, 3 unaffected, none failed.

| rule                 | number                                                                     | limit         | verdict  |
| -------------------- | -------------------------------------------------------------------------- | ------------- | -------- |
| 1 primary, mean d    | -0.298 (sd 0.631), one-sided 95 % upper bound -0.194                       | below 0       | pass     |
| 2 tail, p90 released | p90 7.261 current, 7.080 released; bootstrap upper bound of the rise 0.160 | at most 0.15  | **fail** |
| 3 classes            | lower bounds of mean d: -0.444, -0.754, -0.618, -0.528 (classes 0 to 3)    | none above 0  | pass     |
| 4 unaffected         | 3 runs, none with different optics                                         | all identical | pass     |
| all four             |                                                                            | conjunction   | **FAIL** |

Class 4 (green) had 19 affected runs and is not tested.

The tail rule misses by 0.010. The 90th percentile itself fell by 0.18; the bound is wide because it is a tail of 101
runs, and the sample size was derived for the mean, not for the tail. That does not change the verdict.

**Reported, deciding nothing** (dE00, means over the 101 affected runs):

- Share affected per class, 0 to 4, among runs 0 to 103: 21 of 21, 21 of 21, 20 of 21, 20 of 21, 19 of 20. A channel
  was released in 93 of the 101 (in the others the coverage gate left the filament at its estimate).
- rms over targets, current to released: all 5.28 to 4.98; with a released filament 5.44 to 5.06; without one 4.37 to
  4.25.
- The released filament's own solid: 4.81 to 5.43.
- Released albedo (150 channels): mean fitted 0.19 against a band-averaged truth of 0.32, mean absolute difference 0.16.
- Fit time: 29.7 s current, 32.7 s released (Actions runner, four processes).
- `lm`: all 4.15 to 3.88, mean d -0.269 (bounds -0.357 to -0.181).
- `floor002`: 5.18, against current -0.098 (bounds -0.209 to +0.014); released against it -0.201 (-0.277 to -0.124).

**Not checked:** other seeds; the per-run files (not committed, reproducible from the seeds); whether the same holds on
any print.
