# Why the Prusa calibrated rows got worse after the MC kernel fix

_2026-12-03. Follows commit 3de9d6f (kernel fix) and 5eae668. Bench change: `tools/bench.py` photon budgets only._

## Short answer

The kernel fix did not make the Prusa calibrated rows worse. Those rows were a **seed lottery**. In fast mode the CV fit inverted albedo at 1000 photons, fitted at 500 and predicted at 2000, all with the shared seed 7 + c. At those budgets the fitting-set median moves between 6.5 and 10.7 depending on the seed alone. The move from 6.68 to 7.12 (and from 5.91 to 6.95 on the holdout) was the old kernel and the new kernel drawing different noise.

At photon budgets where the seed no longer matters, the old and new kernels score the same on the fitting set, within noise (about 5.4). So:

- The old 5.91 was **not** propped up by the bug. It was propped up by a favourable noise draw.
- The new 6.95 was an unfavourable one.

None of the three hypotheses (geometry, specular, the bias compensating for something real) is needed. The third one, "photon noise", is the cause.

## Evidence (all on Prusa's fitting set, 121 mixes, the bench's own 4-fold CV)

The harness is `scratchpad/exp/fold.mts`, a line-for-line copy of `bench_ours.ts` 'fold' plus the legacy inversion. It can load either kernel (pre-fix from a worktree at 3de9d6f~1) and override rback. It reproduces the bench rows exactly: new kernel 7.12 / 14.04 / 8.01, old kernel 6.68 / 12.90 / 7.59. With the new budgets it matches the rerun bench exactly (5.40 / 12.34 / 6.43).

**1. Kernel against rback.** The fix commit changed both the kernel and the shipped rback (0.896 → 0.935). Median, bench budgets, seed 7:

| kernel | rback | median |
| ------ | ----- | ------ |
| old    | 0.896 | 6.68   |
| old    | 0.935 | 6.46   |
| new    | 0.896 | 7.10   |
| new    | 0.935 | 7.12   |

The rback change does nothing. The entire 0.44 difference sits on the kernel switch, so the next test asks whether that difference is real.

**2. Seed spread at the bench budgets (1000 inversion / 500 fit / 2000 eval).** Median (p90). Seed = prediction and inversion seed.

| seed      | old kernel    | new kernel   |
| --------- | ------------- | ------------ |
| 7         | 6.68 (12.90)  | 7.12 (14.04) |
| 3         | 10.70 (16.50) | 9.66 (16.77) |
| 11        | 7.25 (13.69)  | 7.59 (15.07) |
| 13        | 7.14 (14.19)  | 6.49 (13.83) |
| mean of 4 | 7.94          | 7.72         |

The kernel comes out ahead on some seeds and behind on others. Across seeds the new kernel is slightly _better_ on average. The spread of 4 ΔE00 is ten times the "regression".

**3. Accurate budgets (30 000 inversion / 2000 fit / 20 000 eval).** Median (p90 / mean):

| seed | old kernel                          | new kernel          |
| ---- | ----------------------------------- | ------------------- |
| 7    | 5.36 (12.03 / 6.37)                 | 5.40 (12.34 / 6.43) |
| 11   | 5.35 (11.62 / 5.96)                 | 5.64 (11.32 / 6.56) |
| 3    | not run (stopped at the time limit) | 5.30 (11.70 / 6.10) |

The new kernel's seed spread is 0.34. The kernel effect is about +0.15, which is within that spread. Both kernels improve by about 1.5 ΔE00 over the bench budgets.

**4. Which budget matters.** All runs use the new kernel, 30 000 inversion and 20 000 eval. Fit photons were varied over seeds 7 / 11 / 3:

| fit photons | seed 7 | seed 11 | seed 3 | spread |
| ----------- | ------ | ------- | ------ | ------ |
| 500         | 6.16   | 5.06    | 6.39   | 1.3    |
| 1000        | 6.02   | 5.30    | 5.94   | 0.7    |
| 2000        | 5.40   | 5.64    | 5.30   | 0.34   |

Fit photons matter as much as inversion photons. A 500-photon objective with a fixed seed is jagged, so coordinate descent on the coarse factor grid locks onto noise.

**5. Why the old +6 % bias did not matter.** The albedo inversion and the prediction share the kernel, so the inversion absorbed the bias. With 30 000-photon inversion, every fitting-set solo wall was checked at 100 000 photons with an independent seed. Both kernels reproduce the hex targets to within about 2 % on every non-saturated channel, and the two kernels agree with each other to about 1 %. No real measurement effect, specular or otherwise, was being compensated.

**Side finding, not a cause.** In both kernels, the red channel of the four orange and yellow filaments (targets 0.92–0.97) cannot be reached at level 1 with the legacy μ: albedo saturates, giving 0.87 with the new kernel and 0.84 with the old one. The fit can partly compensate by raising μ. This is unchanged by the fix, and the new kernel actually reaches further. Prusa's hexes as absolute targets at level 1 are a separate open question (see prior-holdout-reconciliation.md §3).

## Change made (decided on the fitting set only)

`tools/bench.py`. Rule: take the cheapest tested fit budget whose 3-seed fitting-set spread is about 0.3, matching the spread accepted for the uncal rows. The cost limit is CI's 30-minute job.

- fast: `evalPhotons` 2000 → 20 000, `invPhotons` 1000 → 30 000, `fitPhotons` 500 → 2000
- full: `evalPhotons` 4000 → 20 000, `invPhotons` 3000 → 30 000, `fitPhotons` 1500 → 4000

The sweeps and the factor grid are unchanged. No model constant was touched. These three settings drive only the Prusa calibrated (CV) rows. Every ledger (own-print) row and every uncal, Bambu and Prusa ColorMix row is byte-identical in results.json.

The fast bench took 628 s locally, on 4 cores. The earlier figure was 567 s on a loaded machine.

## Before / after (fast bench, median / p90 / mean ΔE00)

| Set                                   | Calibrated, before  | **Calibrated, after**   | Uncalibrated | Prusa ColorMix (published / refit) |
| ------------------------------------- | ------------------- | ----------------------- | ------------ | ---------------------------------- |
| Prusa fitting set (121, decision set) | 7.12 / 14.04 / 8.01 | **5.40 / 12.34 / 6.43** | 5.94 / 14.33 | 6.75 / 6.63                        |
| Prusa holdout (97, scored once)       | 6.95 / 15.26 / 8.20 | **5.33 / 12.64 / 6.78** | 8.27 / 16.73 | 7.81 / 7.36                        |

The holdout was scored once, after the budgets were fixed. It was not looked at for any variant above.

## Caveats

- The new holdout number is a better _estimate_, but it still carries about ±0.3 of seed noise. On the fitting set, old and new kernels at matched budgets differ by about 0.15, within the noise.
- The bench now takes longer on CI. If it gets close to the 30-minute job limit, fit 1000 is the next step down (spread 0.7). Do not go back to 500.
