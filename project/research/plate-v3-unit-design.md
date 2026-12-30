# Plate v3 unit and recipe design study

> Superseded by the calibration card for new calibrations ([tracker](../tracker.md), [decisions](../decisions.md)). Kept as the record of the plate v3 geometry, whose code and registered predictions remain.

**Status: geometry A' chosen by Maia Dec 4; recipes/accept-rule reading fixed; confirmatory re-score run Dec 5 and passed (A' non-inferior to a, not better). Design chosen; predictions pre-registered in `project/test-prints/plate-v3-A/`.** The lateral-bleed result is in and is inconclusive (pre-registered; exploratory analysis only, see `project/handoff-2026-12-04.md` section 8); the box-geometry kernel is backlog. The results tables below are the study as run and are unchanged. The decision is recorded in the section "Decision of Dec 4" at the end.

## Question

Maia's three questions on the plate v3 recipes and units:

1. There are 6 black mixes but no Y+W pastel.
2. There are few CMY mixes, with little variety.
3. Do mix units need the roof/top and the K/W backing skin?

## Designs

Scripts: `app/sims/plate_design.sim.ts` and `app/sims/plateDesignLib.ts` on branch `sim/design-v3` (tip 9d1a257); notes in `project/research/plate-v3-unit-design-scripts/README.md` on that branch. Designs are defined in `plateDesignLib.ts` (`designRecipes`, `keepObs`); a removed feature is modelled by dropping its observations.

- **a**: the current plate (the generator's CMYKW plan, 18 recipe units: solos C, M, Y; C/M/Y 95/5 and 80/20 with K; K10W90, K40W60, C40K10W50, M40Y10W50, C25Y25W50, M5W95, C25M25Y50, C20M60Y20, C25M75), all observations kept.
- **b**: as a, but mix units drop roof and top observations (`!(mix && (roof || top))`).
- **b'**: as a, but all roof observations dropped (`!roof`); top kept.
- **c**: as a, but mix units without K drop skin observations (`!(mix && !hasK && skin)`).
- **d**: b and c together.
- **e'** (the researcher's provisional candidate): 27 recipes in 3 pieces of 9, units 10 mm tall without a roof, flat top kept (observations: no roof). Recipes: C, M, Y; C95K5, M95K5, Y95K5, M80K20, Y80K20; K10W90, K40W60, C40K10W50, M45Y45K10; Y50W50, Y15W85, C20W80, M5W95, M40Y10W50, C25Y25W50; C25M75, C75M25, C50Y50, C25Y75, M50Y50, M25Y75, C25M25Y50, C20M60Y20, C35M35Y30.
- **f**: as a, with C80K20 replaced by Y30W70 (adds a Y+W pastel), all observations kept.

## Method

- 64k photons. End-to-end fits (each design's observations simulated from the truth, then fitted) scored on 200 broad held-out random mixes (none in any design: 120 random, 40 pastels, 40 darks) x wall + top, mean of 2 scoring seeds.
- Truths 1-6 are seeds 11-16 with black-model terms drawn from the fit's priors. Truth 7 is misspecified (seed 11, Henyey-Greenstein g = 0.3 in every filament; the fit has g fixed at 0).
- Floor per truth (median dE00 truth vs truth at the 2 seeds): 0.360 0.354 0.449 0.384 0.307 0.326 0.396 (truths 1-7).
- Per-design fits and held-out data were generated fresh for this study; the held-out recipes were excluded from every design. The design a-vs-others comparison is a design comparison on one shared protocol. It is not a locked-test-set score of a model change, but the accept rule and the designs were set before the runs.
- Runs: fit 47181380648 (49 jobs), predictive sd 47181384693 (14 jobs). Raw RESULT lines are in `project/research/plate-v3-unit-design-data/`.

## Results: dE00 on held-out recipes, per design x truth

`med` and `p90` as in the study output (`accept-table.md`). `converged` false rows are marked.

| design | truth | med    | p90    | converged |
| ------ | ----- | ------ | ------ | --------- |
| a      | 1     | 6.356  | 14.385 | true      |
| a      | 2     | 3.710  | 6.408  | true      |
| a      | 3     | 3.307  | 6.803  | true      |
| a      | 4     | 3.959  | 11.369 | true      |
| a      | 5     | 4.707  | 9.279  | true      |
| a      | 6     | 3.732  | 5.423  | true      |
| a      | 7     | 2.819  | 5.889  | false     |
| b      | 1     | 4.260  | 6.613  | true      |
| b      | 2     | 4.259  | 6.984  | false     |
| b      | 3     | 3.715  | 8.962  | true      |
| b      | 4     | 5.418  | 15.101 | true      |
| b      | 5     | 5.329  | 8.668  | true      |
| b      | 6     | 4.210  | 7.647  | true      |
| b      | 7     | 3.937  | 8.320  | true      |
| b'     | 1     | 5.001  | 9.611  | true      |
| b'     | 2     | 7.059  | 10.172 | true      |
| b'     | 3     | 4.103  | 10.399 | true      |
| b'     | 4     | 5.571  | 14.460 | true      |
| b'     | 5     | 7.744  | 12.920 | true      |
| b'     | 6     | 4.425  | 5.905  | true      |
| b'     | 7     | 6.102  | 13.659 | true      |
| c      | 1     | 5.572  | 14.415 | false     |
| c      | 2     | 3.499  | 5.114  | true      |
| c      | 3     | 3.259  | 6.425  | true      |
| c      | 4     | 2.650  | 6.293  | true      |
| c      | 5     | 5.738  | 10.895 | true      |
| c      | 6     | 4.578  | 6.686  | true      |
| c      | 7     | 5.222  | 11.181 | true      |
| d      | 1     | 3.679  | 6.074  | false     |
| d      | 2     | 5.949  | 11.208 | true      |
| d      | 3     | 3.744  | 10.510 | true      |
| d      | 4     | 5.768  | 14.634 | true      |
| d      | 5     | 11.243 | 18.797 | true      |
| d      | 6     | 3.278  | 4.882  | true      |
| d      | 7     | 7.201  | 13.719 | true      |
| e'     | 1     | 6.033  | 12.899 | true      |
| e'     | 2     | 4.921  | 8.723  | true      |
| e'     | 3     | 5.927  | 12.189 | true      |
| e'     | 4     | 3.593  | 11.639 | true      |
| e'     | 5     | 8.735  | 13.979 | true      |
| e'     | 6     | 4.581  | 5.983  | true      |
| e'     | 7     | 4.716  | 10.117 | true      |
| f      | 1     | 3.954  | 9.236  | false     |
| f      | 2     | 3.680  | 5.971  | true      |
| f      | 3     | 3.217  | 6.757  | true      |
| f      | 4     | 2.387  | 7.788  | true      |
| f      | 5     | 4.653  | 10.026 | true      |
| f      | 6     | 3.868  | 5.720  | true      |
| f      | 7     | 3.413  | 6.696  | true      |

Five rows did not converge: (a,7), (b,2), (c,1), (d,1), (f,1).

## Accept rule vs design a (truths 1-6)

Rule (README): beats design a on mean median by more than the floor, lower median in at least 5 of 6 truths, p90 no worse. Design a: mean med 4.295, mean p90 8.944, mean floor 0.363.

Table as printed by the study (columns: design, mean med, diff vs a (negative = better), (i), (ii) truths with med below a, (ii) pass, mean p90, p90 diff vs a, (iii-a) mean p90 <= a, (iii-b) truths with p90 <= a, truth-7 median vs a):

```
design | mean med | diff vs a (neg=better) | (i) beats a by > floor | (ii) truths med<a (of 6) | (ii) pass >=5 | mean p90 | p90 diff vs a | (iii-a) mean p90 <= a | (iii-b) truths p90<=a (of 6) | med truth7 vs a
b | 4.532 | 0.237 | FAIL (-0.237 > 0.363) | 1 | FAIL | 8.996 | 0.051 | FAIL | 2/6 | 1.118 | 
b' | 5.651 | 1.355 | FAIL (-1.355 > 0.363) | 1 | FAIL | 10.578 | 1.633 | FAIL | 1/6 | 3.283 | 
c | 4.216 | -0.079 | FAIL (0.079 > 0.363) | 4 | FAIL | 8.305 | -0.640 | PASS | 3/6 | 2.403 | 
d | 5.610 | 1.315 | FAIL (-1.315 > 0.363) | 2 | FAIL | 11.018 | 2.073 | FAIL | 2/6 | 4.382 | 
e' | 5.632 | 1.337 | FAIL (-1.337 > 0.363) | 2 | FAIL | 10.902 | 1.957 | FAIL | 1/6 | 1.897 | 
f | 3.627 | -0.669 | PASS (0.669 > 0.363) | 5 | PASS | 7.583 | -1.362 | PASS | 4/6 | 0.594 | 
```

Result:

- Only **f** passes (i) (mean median better than a by more than the mean floor: diff -0.669 against floor 0.363) and (ii) (lower median in 5/6 truths).
- The p90 criterion depends on the reading, which the README leaves ambiguous. Mean over truths 1-6 (iii-a): f passes (-1.362); c also passes it but fails (i) and (ii). Per truth (iii-b): nobody passes; f is 4/6.
- e' is worse than a (mean median 5.632 vs 4.295) and is rejected by the study.
- f loses to a on truth 6 (3.868 vs 3.732) and on the misspecified truth 7 the difference to a is +0.594 as printed in the table (a's truth-7 fit did not converge).

## Predictive sd (design-sd, truths 1 and 2)

The `sd` runs give the linearised predictive sd of the held-out colours from Jacobians. These are Jacobian sd, not the floor, and are not comparable to the med/p90 above.

| design | truth | sdMed | sdP90  |
| ------ | ----- | ----- | ------ |
| b      | 2     | 5.129 | 10.973 |
| b'     | 1     | 2.54  | 5.073  |
| a      | 1     | 2.086 | 4.104  |
| f      | 1     | 2.35  | 4.747  |
| b      | 1     | 2.822 | 5.437  |
| d      | 2     | 5.405 | 11.589 |
| c      | 2     | 3.455 | 7.419  |
| f      | 2     | 3.496 | 7.461  |
| a      | 2     | 3.344 | 7.119  |
| e'     | 1     | 2.764 | 4.974  |
| e'     | 2     | 4.533 | 9.941  |
| c      | 1     | 2.158 | 4.298  |
| b'     | 2     | 4.609 | 10.501 |
| d      | 1     | 2.902 | 5.782  |

## Limitations

- 1D kernel: lateral leakage (light crossing sideways between finite-width neighbours) is not modelled; see `project/research/lateral-leakage.md`. Designs that depend on skin, roof or top patches are scored by a model that does not see this.
- The study branch predates the topGeom fix (main 030c7c6, 6 mm cavity); it ran on f1b841b.
- The sd fields are Jacobian sd, not the floor.
- Five fits did not converge (listed above); their rows are less reliable.
- Single truth draws (6 plus one misspecified) per design; the per-truth spread is large (for example design d truth 5, med 11.243).

## Open

- No design is chosen. Re-score after the lateral-bleed coupon result and a box-geometry kernel.
- Fix the p90 reading (mean over truths vs per-truth count) before re-scoring.

## Decision of Dec 4

Maia: "Let's do A. Although we want the calibration print to not be too costly, it's worse if it's inaccurate, since that ruins every future real print."

- **Geometry A'**: W reference pins 6 mm, K pins 3 mm, alternating (keeps the alternating-pin rule), 8 units per piece, two unit pieces plus the wedge piece. Reason: the exploratory bleed result (`data/measurements/README.md`, "Lateral-bleed coupon A") shows 3 mm W pins are tinted by their neighbours (1D bias 4.6-6.7 dE00 at 3 mm beside C/M, 12.8 at 1.1 mm, indistinguishable from the 1D value from 6 mm). The box kernel is backlog, so the plate must be 1D-safe.
- **Piece length**: 8 units x 10.5 mm (GEOM.UW) = 84, 9 pins ending in W pins (5 W x 6 + 4 K x 3 = 42), base margins 2 x 0.6 = 1.2: 127.2 mm, under the 130 mm limit. This equals the stated "115.2 + 4 x 3" (115.2 = 84 + 5 x 6 + 1.2), so the stated arithmetic is right. Generator note: `plate.ts` has one `PINW` (3.0), so unequal W and K pin widths need a generator change.
- **Recipes: design f minus M95K5 and Y95K5 = 16 recipes** (f = the current plate with C80K20 replaced by Y30W70). Chosen on principle before any scoring: C95K5 and K10W90 stay as dose-floor probes, M80K20 and Y80K20 stay for black optics above 10%. Roof, top and skin observations are all kept (designs b, b', c, d failed the accept rule). Skin-over-W carries a known 1D bias of 2.5-3.5 dE00 (`project/research/lateral-leakage.md`); its fit sigma is decided from that simulation and written down before photos.
- **Accept-rule reading (fixed from principle)**: criterion (iii-a) is the mean over truths 1-6 of p90, "mean p90(design) <= mean p90(a)"; criteria (i) and (ii) as already written. Rationale: (i) is already a mean, (ii) already handles consistency across truths, a per-truth count threshold was never stated, and one draw's p90 is very noisy (design a's own p90 ranges 5.423 to 14.385). Under this reading f passes all three on the existing data (diff -0.669 vs floor 0.363; 5/6 truths; p90 diff -1.362). Because the reading was fixed after seeing results, f is the best of 6 designs on the same truths, and (f,1) did not converge, f still gets one confirmatory re-score.
- **Confirmatory re-score protocol (committed before dispatch)**: designs a (as printed), f18 and f16-A'; fresh truth seeds 17-22 plus one misspecified truth (HG g = 0.3); new held-out mixes (none in any design); new scoring seeds; 64k photons. Rule: A' (f16) must be non-inferior to a (mean median not worse than a by more than the mean floor; mean p90 not worse than a), since the 1D sim cannot see the benefit of wider pins. Non-converged fits are reported and counted as failures for that truth, not dropped. One `sim.yml` dispatch on branch `sim/design-v3` (tip 9d1a257), about 21 jobs. Results are scored once and reported as they come out.

## Re-score result (Dec 5)

Run 47407822591 on branch `sim/design-v3-rescore` (head 003635f, 21 jobs, protocol as committed in "Decision of Dec 4"); results `project/research/plate-v3-unit-design-data/rescore-RESULTS.txt` (commit 7483f00); run notes in `project/research/plate-v3-unit-design-scripts/README.md`. Accept-script output (`node app/sims/plate_design_accept.mjs < rescore-RESULTS.txt`), verbatim:

```
design truth  med    p90    floor  conv  resid  (truth 7 = misspecified, g = 0.3, reported not scored)
a      1      2.050 6.205 0.346 yes  0.586
a      2      0.583 1.336 0.237 yes  0.592
a      3      3.162 4.672 0.259 yes  0.822
a      4      5.041 10.962 0.353 yes  0.683
a      5      1.806 6.030 0.405 yes  0.697
a      6      2.771 6.198 0.295 yes  0.607
a      7      3.399 8.368 0.321 yes  0.659
f      1      1.449 4.245 0.346 yes  0.670
f      2      0.879 1.335 0.237 yes  0.603
f      3      2.816 3.855 0.259 yes  0.856
f      4      4.656 9.460 0.353 yes  0.649
f      5      1.048 2.892 0.405 yes  0.661
f      6      5.167 11.088 0.295 yes  0.624
f      7      3.648 6.825 0.321 yes  0.647
f16    1      2.396 3.795 0.346 yes  0.658
f16    2      2.564 4.613 0.237 yes  0.637
f16    3      3.042 4.869 0.259 yes  0.604
f16    4      1.961 4.548 0.353 yes  0.647
f16    5      3.300 9.731 0.405 yes  0.520
f16    6      1.475 3.169 0.295 yes  0.575
f16    7      1.772 3.695 0.321 NO   0.653

f16-A' non-inferior to a (mean over truths 1-6):
  (i)  mean median diff -0.113 <= mean floor 0.316: PASS
  (ii) mean p90 diff -0.780 <= 0: PASS
  non-converged f16 fits (each a failure): none; non-converged a fits (kept as printed): none
  ACCEPT A': YES

for information, f18 vs a: mean median diff 0.100 (floor 0.316), truths with lower median 4/6, mean p90 diff -0.421, non-converged f18: none
```

Summary of the table (median / p90 dE00 on held-out recipes; truths 1-6 are scored, truth 7 is the misspecified HG g = 0.3 truth, reported only):

| design | truth 1..7 median                         | truth 1..7 p90                             |
| ------ | ----------------------------------------- | ------------------------------------------ |
| a      | 2.050 0.583 3.162 5.041 1.806 2.771 3.399 | 6.205 1.336 4.672 10.962 6.030 6.198 8.368 |
| f      | 1.449 0.879 2.816 4.656 1.048 5.167 3.648 | 4.245 1.335 3.855 9.460 2.892 11.088 6.825 |
| f16    | 2.396 2.564 3.042 1.961 3.300 1.475 1.772 | 3.795 4.613 4.869 4.548 9.731 3.169 3.695  |

Floors (truth vs truth) 0.346 0.237 0.259 0.353 0.405 0.295 0.321. f16 truth 7 did not converge (conv NO, 12 iterations): reported, not scored (truth 7 is outside the rule).

Honest reading:

- A' is **non-inferior to a, not better**. The mean median difference of -0.113 is inside the mean floor of 0.316, so it is not a measurable improvement; the mean p90 difference of -0.780 favours f16 but rests on six single draws.
- The per-truth scatter is large (f16 median ranges 1.475 to 3.300, a ranges 0.583 to 5.041; the ordering of f16 and a flips between truths). One draw per truth, so the table cannot rank the designs finely.
- The 1D simulation cannot see the benefit of the wider (6 mm) W pins; it has no pin-width parameter. The case for A' rests on the lateral-bleed coupon evidence, which is exploratory (`data/measurements/README.md`, "Lateral-bleed coupon A").
- f18 vs a, for information: mean median diff +0.100 (floor 0.316), 4/6 truths with lower median, mean p90 diff -0.421.
- Decision: the rule is passed, so geometry A' with 16 recipes goes to print. The re-score is now used; the print is a fresh test set (pre-registered in `project/test-prints/plate-v3-A/`).
