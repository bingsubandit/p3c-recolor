# Stage 2 of the v2 fair test: leave-one-fold-out refits (2026-12-11)

Held-out scores of 5 arms (R0, J, T-a, T-c, T-c+S) over the 6 folds, per `project/research/v2-fair-test-plan.md` sections 2, 3, 7 and the settings of section 14 (written and pushed before any dispatch, commit 90b9de9). Nothing was tuned after a held-out number was seen. No locked set was read.

Code: `app/sims/fair_stage2.sim.ts`, `app/sims/fairLib.ts` (branch `sim-fair-stage2`; `buildObjective` got the `hold` argument, `commonScore` got an extra per-window output, the scored numbers are unchanged). Runs on `sim.yml`: T-c 48882464358, J 48882603714, R0 48888856935, T-a 48888860162, T-c+S 48888863422 (one job per arm and fold, 4 starts in parallel). Job time summed: 22.1 runner-hours (T-c 5.2, J 0.7, R0 4.1, T-a 5.9, T-c+S 6.2), under the 30 h budget. Files: `fair2_<arm>_<fold>.json` (chosen start, all four starts, per-window dE00, per-photo K/W reference diagnostics) and `_s0` to `_s3` per start; `table.md` and `results.json` made by `make_table.py` (two-level paired bootstrap, 10 000 draws, seed 20261211).

Fold mechanics (section 14, item 6): no window of the held-out fold trains (its sample and K windows), fold weights 1/5, LM cap 200 (J keeps 30 + 60), start = lowest training objective of the fold, the held-out fold scored by the Stage 1 common scorer with the fitted optics.

## Result: held-out M and P (chosen start), median / p90 per fold

| arm   | M    | P     | P1r1         | P1r2          | P1r3        | WDG          | V1           | V2           |
| ----- | ---- | ----- | ------------ | ------------- | ----------- | ------------ | ------------ | ------------ |
| R0    | 4.87 | 8.76  | 4.22 / 10.78 | 7.66 / 10.86  | 4.63 / 5.31 | 4.74 / 8.79  | 3.95 / 10.42 | 4.05 / 6.43  |
| J     | 5.44 | 9.19  | 3.01 / 9.01  | 10.70 / 13.45 | 3.98 / 5.80 | 4.34 / 9.30  | 4.27 / 7.84  | 6.31 / 9.76  |
| T-a   | 6.04 | 10.75 | 4.76 / 10.60 | 6.63 / 13.31  | 7.83 / 8.51 | 5.69 / 10.07 | 4.91 / 12.07 | 6.41 / 9.96  |
| T-c   | 5.27 | 10.17 | 4.21 / 10.92 | 8.04 / 10.65  | 3.46 / 7.15 | 5.00 / 10.01 | 4.08 / 12.03 | 6.86 / 10.24 |
| T-c+S | 4.71 | 9.73  | 4.46 / 10.91 | 6.97 / 12.57  | 3.89 / 7.08 | 5.02 / 9.91  | 4.04 / 12.05 | 3.90 / 5.83  |

For scale, the in-sample Stage 1 M was 3.72 (R0), 4.35 (J), 5.11 (T-a), 3.24 (T-c), 3.52 (T-c+S): every arm is 1.2 to 2.0 dE00 worse held out.

## Rule verdicts (section 7: M_B <= M_A - 0.3; 90 % bootstrap interval of M_A - M_B excludes 0; P_B <= P_A + 0.5; no fold worse by more than 1.0)

| B vs A       | M_A - M_B | 90 % interval  | P_B - P_A | worst fold | B beats A |
| ------------ | --------- | -------------- | --------- | ---------- | --------- |
| T-c vs R0    | -0.40     | [-1.17, +0.38] | +1.40     | +2.80      | no        |
| J vs R0      | -0.56     | [-1.83, +0.49] | +0.43     | +3.04      | no        |
| T-a vs R0    | -1.16     | [-2.12, -0.29] | +1.99     | +3.21      | no        |
| T-c+S vs R0  | +0.16     | [-0.27, +0.54] | +0.96     | +0.28      | no        |
| R0 vs T-c    | +0.40     | [-0.38, +1.17] | -1.40     | +1.17      | no        |
| J vs T-c     | -0.16     | [-1.28, +0.57] | -0.98     | +2.66      | no        |
| T-a vs T-c   | -0.77     | [-2.15, +0.23] | +0.59     | +4.37      | no        |
| T-c+S vs T-c | +0.56     | [-0.19, +1.28] | -0.44     | +0.43      | no        |

No arm beats the baseline R0 and no arm beats T-c by the rule. By the order of section 12 the T-c base stands against T-a and T-c+S (neither beats it); R0 does not beat T-c either (its interval includes 0 and one fold, P1r3, is 1.17 worse); J does not. The rule thus gives "no difference" everywhere, with T-c as the registered base. The numbers lean to R0 and T-c+S (M 4.87 and 4.71) over T-c (5.27), J (5.44) and T-a (6.04), but every interval except T-a-worse-than-R0 includes 0, and that interval is on the wrong side (T-a is worse). The Stage 2 drop rule of section 6 (worse than the best by more than 1.0 on all of P1r2, WDG, V1) drops no arm.

## Start spread, rback (not used to choose)

M if every fold used start k (k = 0 cold, 1 v1 parameters, 2 and 3 seeded perturbations; held-out, so this is the start noise made visible):

| arm   | start 0 | start 1 | start 2 | start 3 | chosen (lowest training objective) |
| ----- | ------- | ------- | ------- | ------- | ---------------------------------- |
| R0    | 33.63   | 4.56    | 4.90    | 4.73    | 4.87                               |
| J     | 5.44    | 5.43    | 5.56    | 5.54    | 5.44                               |
| T-a   | 36.30   | 5.38    | 6.27    | 5.08    | 6.04                               |
| T-c   | 6.20    | 4.87    | 5.19    | 4.54    | 5.27                               |
| T-c+S | 5.24    | 4.70    | 4.95    | 4.70    | 4.71                               |

- The start noise on M is 0.2 to 0.8 for the arms that converge (T-c 4.54 to 6.20, T-a 5.08 to 6.27, R0 4.56 to 4.90), larger than the plan's 0.1 (section 7), and larger than the margin 0.3. On single folds it is up to 3 dE00 (T-c V2 3.36 to 6.86, T-c+S V2 3.62 to 7.80). The chosen start is not the best held-out start in most folds (selection by training objective is a weak guard, as Stage 1 had warned): the margin of 0.3 on M is inside the start noise, which is why the rule returns "no difference".
- rback of the chosen start, per fold (P1r1, P1r2, P1r3, WDG, V1, V2): R0 0.989, 0.987, 0.987, 0.960, 0.988, 0.988; J 0.928, 0.955, 0.960, 0.990, 0.929, 0.934; T-a 0.919, 0.708, 0.697, 0.727, 0.803, 0.798; T-c 0.989, 0.528, 0.913, 0.908, 0.930, 0.835 (P1r2 and V2 chose the cold start); T-c+S 0.987, 0.849, 0.916, 0.937, 0.938, 0.910. See `table.md` for every start. The ratio forms leave rback weakly determined (T-c 0.50 to 0.99 across starts of one fold; T-a 0.70 to 0.95).
- Start 0 (cold, mut 10, albedo 0.5) failed in all 6 folds for R0 (first step rejected, objective 11 to 19, held-out median 18 to 51) and in all 6 for T-a, and ended away from the others for T-c (rback 0.50 to 0.63 in 5 folds). The lowest training objective chose the cold start for T-c in two folds: P1r2 (rback 0.528, held-out 8.04 against 7.08 to 7.31 for the other starts) and V2 (rback 0.835, held-out 6.86 against 3.36 to 5.91); these two folds cost T-c about 0.7 on M against the best start of each (selection by training objective, not tuned). Fit failures of a start (objective more than 1.5 x the fold's best): R0 6 of 24, T-a 4 of 24 (the cold ones; T-a P1r2 also hit the cap of 200 on three starts), J, T-c, T-c+S 0. Under a third in every arm: the stop condition did not trigger.

## Reference check (held-out photos, K/W reading ratio against the optics' own prediction; full table in `table.md`)

The predicted K/W ratio of the fitted optics against the measured y_K / y_W of the held-out photo: T-c predicts 0.0437 on WDG against 0.0204 to 0.0434 measured over the three photos, and 0.043 to 0.051 on the P1 rows against 0.024 to 0.028 measured; J predicts 0.017 to 0.030 against 0.020 to 0.050; T-a 0.056 to 0.085 (K and W optics closer to each other); R0 0.033 to 0.047. No arm tracks the photo-to-photo variation of the measured ratio (WDG p1 0.043, p2 0.020, p3 0.023), which is flare and lighting that only J models.

## Caveats and open items

- Section 14 settings were fixed from in-sample Stage 1 results, disclosed there. The 6 folds had been seen in-sample before (plan section 0): these scores are selection evidence, not a test score; the winner, if any, needs the next print.
- J's iteration cap is its own 30 + 60 (all starts converged in 0 to 3 iterations of the last stage); J's four starts end within 0.1 of M. Its large P1r2 median (10.70) and V2 (6.31) are the main reason it loses to R0.
- The scorer is the Stage 1 `commonScore`, unchanged; the per-window values for the bootstrap are an added output. The held-out K windows were excluded from training (an arm-independent choice of section 14 item 6).
- Needed for identifiability profiles (out of scope here): the deterministic objective and `fitOne` in `fairLib.ts` already return the Jacobian; a profile job needs a fixed-parameter option in `fitOne` (the box bounds `lowerB` and `upperB` would be set equal), one job per grid point and arm, and the fold fits above as the cluster-robust sandwich input. The start noise found here (0.2 to 0.8 on M) says profiles should be run with more than the 4 starts, at least for T-c and T-a.
