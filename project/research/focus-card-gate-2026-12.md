# Focus calibration card: build gate (pre-registered simulation)

Written and committed before the first gate run. Script: `app/sims/focus_card_gate.sim.ts`. **Simulated evidence on
synthetic data only. A real print is still needed for any claim about accuracy.**

## Question

A filament of a calibrated set is swapped. Is a reduced "focus" card (6 cells for each new filament), pooled with the
readings of the earlier full card, as accurate as printing the full card again, and better than printing nothing?

## Arms

Every fit is the production code: coverage gate (`coverageOf`) on the set's clean estimate, clean-estimate start for
the filaments it frees (`cleanStartModel` behaviour; the others keep the stored fit, or the estimate for a new
filament), `fitAll` with `FIT_ROUNDS` and planned photons; estimates by `modelFromSet` at `ESTIMATE_SEED`.

- `full`: the new set's full card (the app's material-space design, up to 16 cells, plus K and W).
- `pooled`: the old card's readings of the recipes without a swapped filament, plus the focus cards' readings of the
  recipes with one. Fit as above, on the pooled list.
- `fixed` (descriptive, decides nothing): focus cards only, only the swapped filaments free, no coverage gate.
- `estimate`: no new print: the stored fit for the unchanged filaments, the estimate for the new ones.

A focus card has 6 cells and the K and W references. Colour `f`: `f` solo, 40 % and 20 % `f` in white, 30 % black in
`f`, and 50/50 with each of the two colours that follow `f` in the card's canonical hue order. Black: 15, 30 and 45 %
black in white and 15 % black in each of the first three colours. Two swapped colours: one focus card each (12 cells).

## Classes (each decided on its own, no multiplicity correction)

Run `i` of a class (hex and TD are invented; see the script's tables):

1. `swap1`: CMYKW, colour slot `1 + i mod 3` replaced by entry `floor(i/3) mod 3` of that slot's three colours.
2. `translucent`: the same slot rotation, replaced by a TD 12 cyan, red or yellow.
3. `swap2`: slot pair (1,2), (1,3), (2,3) by `i mod 3`, each replaced as in `swap1`.
4. `black`: black replaced by entry `i mod 3` of three opaque blacks (TD 0.6, 0.4, 1.2).
5. `eight`: CMYKW + orange, green, blue; colour slot `[1,2,3,6,7,8][i mod 6]` replaced (entry `floor(i/6) mod 3`).

## Ground truth, noise, targets

- Per filament name and channel, ln mu_t of the truth = the estimate's + N(0, `MU_PRIOR_SD`^2) (ln 2, the estimate
  error the coverage code assumes). The albedo is re-inverted so that the solid wall shows the published colour. An
  unchanged filament has one truth for the old and the new card. Truth simulation: 60000 photons, seed 20261222.
- Model error: every mixture (cells and targets alike) gets one Lab offset, isotropic with rms norm
  `SIGMA_MODEL_PRIOR.sigma` = 1 dE00 (the coverage code's prior). Solid walls get none, as in that code.
- Photo noise: every reading gets an isotropic Lab offset with rms norm `PHOTO_SD_DE00`; K and W references are exact.
- All draws are keyed by (run seed, filament names and ratios), so the same mixture read in two arms' cards gets the
  same draw (common random numbers: it lowers the variance of the paired difference and leaves its mean unchanged).
  The same mixture printed on two focus cards gets two independent photo draws.
- Targets (unseen): every swapped filament with every other one at 25 % and 60 %, and in every triple at 40/30/30,
  without any mixture that is on the old, full or focus cards. Error of an arm in a run: rms dE00 over the targets
  between the model (30000 photons, seed 20261223) and the truth including model error. The error against the truth
  without the targets' model error is reported, and decides nothing.
- Known simplification: the published colour of every solid wall is exact. This helps `estimate` (and so makes rule 2
  harder to pass). No glare, lighting gradient, or cell rejection is simulated.

## Rules

`d = rms(pooled) - rms(full)` and `e = rms(pooled) - rms(estimate)`, paired by run.

1. Non-inferiority: the one-sided 95 % upper bound (Student t) of mean `d` is <= the margin **0.2058 dE00**.
   Derivation: `PHOTO_SD_DE00` = `PHOTO_NOISE_DE00` / `chi3MedianOverRms()` / sqrt 2 = 1.3 / 0.888 / 1.414 = 1.0351
   (`photonBudget.ts`: 1.3 is the median difference of two photos; `cardCoverage.ts`: per-photo rms). Added in
   quadrature to the pilot's full-card error 2.5: sqrt(2.5^2 + 1.0351^2) - 2.5 = 0.2058.
2. Better than no print: the one-sided 95 % upper bound of mean `e` is below 0.

Classes 1 to 4 pass only with both rules. Class `eight` passes by rule 2 alone: its full card is cut at 16 cells and is
not expected to determine the swapped colour, so it is not a reference there. `d` is still reported.

The build decision follows class by class; a class that does not pass is not supported by this evidence.

## Sample size

Stage 1: runs 0 to 19 of every class. Then, once, from the paired sd `s` of `d` over those runs only (no mean is
computed or printed; run logs hold no error values): classes 1 to 4 take the smallest `n >= 20` with
`n >= ((t(0.95, n-1) + t(0.80, n-1)) s / 0.2058)^2` (80 % power at a true difference of 0), at most **400**. Stage 2
runs 20 to n-1. Class `eight` has n = 20 (rule 2 only). If 400 is reached, the rules are applied to the 400 runs as
written; a class that then fails rule 1 is inconclusive and counts as **not passed**.

## Seeds

Run seed = 5000000 + 10000 k + i, k = 0 `swap1`, 1 `translucent`, 2 `swap2`, 3 `black`, 4 `eight`:
5000000-5000399, 5010000-5010399, 5020000-5020399, 5030000-5030399, 5040000-5040019. The pilot used 1000-1103. One
timing smoke run used seed 5009000 (`swap1`, i = 9000), outside every range; its errors were not read.

## Failures and exclusions

A fit that throws or yields a non-finite error, and a run that throws before the arms, is a failure. It is listed, and
any failure of `full`, `pooled` or `estimate` fails its class (a failure of `fixed` is only listed); means and bounds are
then reported over the remaining runs. A run whose job died without a result file is rerun with the same seed
(deterministic); a class with a missing run cannot pass. Nothing else is excluded.

## Freeze

After the first gate run, the rules, seeds, arms and script are not changed. If a bug forces a change, it is recorded
here, the affected runs are discarded and fresh seeds are used.

## Results (synthetic, Dec 22)

Run once as registered: script and rules at `2ae9479` (branch `sim-focus-card`), Actions `sim.yml` runs 51101771789
(stage 1) and 51113311051 (stage 2 and the final merge). 892 runs, no missing run, no failed fit, no change after the
first gate run. Per-run errors: `focus-card-gate-2026-12.json` (`[class, run, full, pooled, fixed, estimate]`).

Sample sizes from the stage-1 paired sd: 1.12, 1.26, 1.39 and 1.08 gave n = 184, 234, 282 and 172. Mean rms dE00 over
the unseen mixes, the paired differences and their one-sided 95 % upper bounds:

| class            | n   | full | pooled | fixed | estimate | pooled - full (upper) | pooled - estimate (upper) | verdict        |
| ---------------- | --- | ---- | ------ | ----- | -------- | --------------------- | ------------------------- | -------------- |
| `swap1`          | 184 | 3.49 | 2.98   | 2.92  | 6.48     | -0.50 (-0.26)         | -3.49 (-3.20)             | **pass**       |
| `translucent`    | 234 | 3.15 | 3.04   | 2.94  | 5.63     | -0.11 (+0.05)         | -2.58 (-2.30)             | **pass**       |
| `swap2`          | 282 | 3.55 | 2.91   | 2.86  | 7.37     | -0.64 (-0.47)         | -4.46 (-4.23)             | **pass**       |
| `black`          | 172 | 3.85 | 4.60   | 3.97  | 7.55     | +0.76 (+0.96)         | -2.94 (-2.49)             | **not passed** |
| `eight` (rule 2) | 20  | 5.48 | 5.30   | 4.94  | 6.96     | -0.18 (+0.55)         | -1.66 (-0.78)             | **pass**       |

The coverage gate freed every swapped filament in both arms, except the full card in `eight` (14 of 20 runs).

Reading it, with what the rules do not cover:

- A swapped colour (also a very translucent one, or two at once) is supported by this evidence; a swapped black is
  not: the pooled focus card is worse than a new full card there.
- The full-card error here is 3.15 to 3.85, not the pilot's 2.5 that the margin was derived from (the run differs from
  the pilot in several ways, among them model error on the targets and planned fit photons; which matters is not tested). The same derivation at 3.5 gives 0.15; no verdict
  would change.
- The standard deviation of `d` over all runs was larger than in stage 1 for `swap1` (2.00); its bound passes anyway.
- `fixed` has a lower mean than `pooled` in every class. It was registered as descriptive, so it supports no decision.
- `eight` passes only against printing nothing, at an error of 5.3 dE00; it says nothing about parity with a full card.
- All of this is simulation with the light model as the truth up to the stated model error. A real print is still needed
  for any accuracy claim.
