# ours_cal_v2: the v2 benchmark method for the Prusa sets

Code: `app/scripts/benchV2Lib.ts` (data, guard, deterministic prediction), `benchV2Cv.ts` (cross-validation), `bench_v2_holdout.ts` (the one scoring command), `app/sims/bench_v2_cv.sim.ts` (CV on GitHub Actions). Registered rule: `v2-takeover-registration.md`. Built Dec 10; the holdout was not read.

## Method

- Optics of every filament from published data only (the v1 prior): grey mu_t = s x muPrior(hex, TD); albedo per channel inverted so the single-filament swatch reproduces its hex (level 1, cap 0.97). No black patch, no dark or white role (blackModel patch with empty roles).
- Shared terms, the only fitted ones: extinction scale s (grid 0.5 .. 2) and deposit d (grid 0 .. 0.05 mm per head visit). Per-filament optics are not fitted: the holdout has other filaments, so only shared terms transfer, and the prediction of a mix depends on theta = (s, d) alone.
- Fit: theta = lowest mean dE00 over the training mixes. Variants: `d0` (d = 0) and `dfit`.
- CV: nested leave-one-filament-out on `fitting-set.jsonl` (24 filaments, 121 mixes). Outer fold: test = mixes containing the filament. Inside it, the same leave-one-filament-out over the training filaments scores both variants (pooled median dE00); the lower wins, a tie goes to d0. The outer score uses the selected variant. A two-filament mix counts once per held-out filament. Because predictions depend on theta only, a table of dE00 per (s, d, mix) is computed once and folds are row selections (exact, not an approximation).
- Final fit: variant by leave-one-filament-out on all 121 mixes, theta on all rows, written to `data/benchmark/ours_cal_v2/fit.json`.

## Swatch geometry (assumed; Prusa's print files are not published)

- Wall face at 90 degrees, no tilt (as the v1 bench). A homogeneous block of the mix, 4 mm deep, nothing behind it (backing escape).
- ColorMix alternates whole layers of 0.15 mm: ratios 3:1, 1:1, 1:1:1 repeat every q = 4, 2, 3 layers, so the stack period is q x 0.15 mm. v2 puts each component's share of one period as a sub-stack.
- Deposit: a head prints its run of layers once per period (A, then B B B), so each component gets d per period (the model's shared `deposit`). A per-layer-visit deposit would cancel exactly (d x layers is proportional to the ratio) and is not identifiable here; a 4 mm depth and the choice of one visit per run were not varied or selected on any data.
- Solvers: adding-doubling for single filaments and the albedo inversion, the 2D cell solver (CELL_FAST) for mixes; no Monte Carlo (the cell agrees with a 400k-photon kernel to 0.0005 on three mixes).

## Holdout

`SCORE_HOLDOUT=1 npm --prefix app run bench:v2-holdout` reads `fit.json`, predicts from hex, ratios and TD alone, writes `predictions.json` and its sha256, then reads the Labs and scores. Without the variable every holdout read throws. It refuses to run twice. Not run as of this note.

## CV result (fitting set only, run 48651935174 on sim/bench-v2-cv; `data/benchmark/ours_cal_v2/cv.json`)

Pooled (row, held-out filament) pairs, n = 257, dE00 median / p90 / mean:

| Rule                                     | median | p90   | mean |
| ---------------------------------------- | ------ | ----- | ---- |
| nested (variant chosen inside each fold) | 5.23   | 11.16 | 6.21 |
| d = 0 fixed (s fitted)                   | 5.15   | 11.16 | 6.20 |
| deposit fitted (s, d)                    | 5.29   | 11.17 | 6.18 |

The inner selection picked d = 0 in 23 of 24 folds. Final fit on all 121 mixes: variant d0, s = 1.4, d = 0 (in sample 5.12 / 11.05 / 6.06; inner leave-one-filament-out d0 5.15, dfit 5.29). Reference only, not comparable: v1 ours_cal on the same 121 mixes, 4-fold CV by mix with prior constants fitted on this set, 5.40 / 12.34 / 6.43 (`data/benchmark/results.md`).
