# One-step palette, step 2: gamut map, solver, medoid; decisions on seed set A (Dec 13 2026)

Everything here is seed set A (development). Seed set B was not scored, run or looked at. Design and the pre-declared order: `project/research/onestep-palette-2026-12.md` (revision 1). Raw files: `step2-pi-<candidate>-A.json` (per-case numbers), `step2-seedA-tables.md` (all tables), `step2-selection.json`, `step2-frozen-config.json`. Code: `app/src/lib/gamut.ts`, `app/src/lib/onestep/pmedian.ts`, `medoid.ts`, sim `app/sims/onestep_solve.sim.ts` (sim.yml run 49075407593, 7 jobs of about 2.5 min each; rerun `ONESTEP_MODE=dev PI=<candidate>`, then `report`, then `freeze`).

## Methods and references

- Boundary of the predictions (935 feasible recipes, effLab90): SMGBD (Morovič and Luo 2000, Color Res. Appl. 25, 394; Morovič and Sun 2003, CVIU 90, 105) with K x K equal-angle segments about the axis point at the mean lightness, segment maxima, empty segments filled from neighbours, bilinear interpolation (hue periodic, poles blend to the row mean); or the convex hull (three.js `ConvexHull`).
- Maps: HPMINDE (CIE 156:2004; Morovič 2008, "Color Gamut Mapping") in CIELAB or CAM16-UCS (Li et al. 2017; Luo, Cui and Li 2006) hue half-planes, the point of the boundary cross-section with the smallest ΔE00 (vertex scan, then golden section on the two edges at the best vertex); SCLIP (CIE 156) clipping along the straight line to a focal point on the axis; inside the gamut the identity; zero-chroma targets map along the axis. CAM16 inverse model added to `metrics.ts` (Li et al. 2017).
- Solver: lazy greedy (Minoux 1978; (1 - 1/e) by Nemhauser, Wolsey and Fisher 1978), FasterPAM eager swaps (Schubert and Rousseeuw 2021), distorted greedy for per-component cost (Harshaw et al. 2019), online lower bound (Leskovec et al. 2007). Pins and pure filaments are pre-opened facilities, never swapped out, not counted in N.
- Row target: exact weighted ΔE00 medoid of the member colours (`medoid.ts`).
- Tests: gamut 24, pmedian 9, medoid 5 (new); full vitest suite 1765 passed. They check an in-gamut colour is unchanged, hue is preserved, idempotence (<0.1 ΔE00), HPMINDE never farther than SCLIP, SCLIP continuity at the axis; the greedy against brute force (1 - 1/e bound on 160 instances), swaps never worse and swap-local optimal, pins respected, the distorted-greedy guarantee against all subsets.

## Interpretations made where the design was silent (not changed after seeing results)

1. SCLIP focal point: the gamut centre (axis point at the mean candidate lightness), the same point the SMGBD uses. SCLIP is evaluated in CIELAB only; the two boundaries give two SCLIP candidates.
2. N counts the free mixed recipes, pure filaments being free open facilities (design text). The variant "all" (no free facilities, N counts every entry) is reported next to it because B0's N counts every palette entry.
3. Criterion 2 (mean ΔE00 over all classes) = mean over N = 4, 8, 16, 24 of the six class means; criterion 1 is independent of N (largest ΔE00 jump of Π(t) between consecutive ramp steps, mean over the 8 class-4 cases); criterion 3 = class 2 hue error, mean over N. Selection runs on the "free" variant, lambda 0, greedy plus swaps.
4. K: the smallest K in {8, 12, 16, 24, 32} with held-out P95 at most 1.3 ΔE00 in both CIELAB and CAM16-UCS (candidates only, split seed 20261212): K = 8 (errors 0.18 and 0.00; K 16 gives 0.84 and 1.05, K 24 gives 0.96 and 1.54). The held-out test only measures how far held-out points lie beyond the boundary, so it favours the coarsest K (a coarse SMGBD approaches the hull); the rule was applied as written.

## Result: the order picks sclip-hull

| candidate           | class 4 ramp jump of Π(t) | mean ΔE00 all classes | class 2 hue error (deg) |
| ------------------- | ------------------------- | --------------------- | ----------------------- |
| hpminde-cam16-smgbd | 5.456                     | 8.409                 | 4.48                    |
| hpminde-lab-smgbd   | 2.424                     | 8.561                 | 9.05                    |
| sclip-smgbd         | 2.502                     | 8.790                 | 7.95                    |
| hpminde-cam16-hull  | 1.481                     | 8.499                 | 3.93                    |
| hpminde-lab-hull    | 1.489                     | 8.468                 | 8.64                    |
| sclip-hull          | **1.316**                 | 8.849                 | 8.41                    |

Criterion 1 leaves only sclip-hull (next 1.481, so no tie); criteria 2 and 3 do not enter. Chosen Π: SCLIP in CIELAB on the convex hull.

Mean ΔE00 to the original over the six class means, "free" variant, against N (and the reference rows):

| candidate           | N=4  | N=8  | N=16 | N=24 | class 2 map term | class 2 hue deg (N=16) | neutral jump |
| ------------------- | ---- | ---- | ---- | ---- | ---------------- | ---------------------- | ------------ |
| hpminde-cam16-smgbd | 8.63 | 8.36 | 8.33 | 8.32 | 10.28            | 4.4                    | 6.00         |
| hpminde-lab-smgbd   | 8.77 | 8.52 | 8.48 | 8.47 | 11.10            | 8.9                    | 6.85         |
| sclip-smgbd         | 9.02 | 8.74 | 8.70 | 8.70 | 12.29            | 7.8                    | 0.00         |
| hpminde-cam16-hull  | 8.70 | 8.46 | 8.42 | 8.41 | 12.94            | 3.7                    | 5.67         |
| hpminde-lab-hull    | 8.68 | 8.43 | 8.39 | 8.38 | 13.32            | 8.5                    | 3.91         |
| **sclip-hull**      | 9.04 | 8.81 | 8.78 | 8.77 | 14.38            | 8.3                    | 0.00         |
| none (B1, no map)   | 8.29 | 8.03 | 7.99 | 7.99 | 0                | 16.2                   | 0.00         |

Per class and N, and B0 (penalty 1 and 0) beside every candidate: `step2-seedA-tables.md`. The neutral jump is the largest ΔE00 between the map of a neutral and of a near-neutral (chroma 0.001, any hue), L 0 to 100; the HPMINDE CIELAB hull value 3.91 equals the step 1 bound, an independent check of the implementation.

## Observations (reported, not acted on)

- Declared trade: every map raises ΔE00 to the original against B1 (class 2: 12.38 without a map; 13.3 to 15.0 with one) and lowers the hue error (class 2: 16.2 degrees without a map; 3.7 to 8.9 with one) and ΔH'00 (class 2: 14.1 without a map, 3.1 to 8.8 with one). Class 1 is untouched by every candidate (map term 0.01 or less).
- Tempting but not allowed: the pre-declared order puts ramp continuity first, and the map that moves colours least is the best on it, so it picks the map with the worst ΔE00 and a class 2 hue error twice that of hpminde-cam16-hull (3.9 degrees; second on criterion 1, 1.481, and 0.35 better on criterion 2). Maia and the lead may want to revisit the order before the locked run; it is not changed here.
- The hull and K = 8 boundaries are much larger than the printable set, so mapping onto them leaves most of the distance to the quantiser (class 2 quantisation 1.9 to 3.7 against map 10.3 to 14.4); several class 4 ramps are entirely "inside" (map term 0) yet still 9.7 or more from the nearest recipe.
- Solver: greedy plus swaps equals greedy to 0.03 ΔE00 or less (the first swaps matter only at N = 4); the online lower bound gap is 0.2% on average and 3.5% at most over all free N = 16 cases (the optimum is nearly reached); the curve is flat beyond N = 16 because test cases have few distinct colours (class 6 aside, whose error is dominated by the reach floor 9.5).
- Against B0 at equal N ("all" variant, no map, B1): lower than B0 penalty 1 in every class at N = 16 by 0.07 to 0.59 (class 1 0.63 to 0.52, class 6 10.14 to 9.55); with the chosen map (sclip-hull) ΔE00 is above B0 in classes 2 to 5 and below it in classes 1 and 6 (the declared trade).
- Lambda (information only; the order chooses none): sclip-hull at N = 16, lambda in mean-ΔE00 units per component: 0.25 gives 9.30 with 2.4 distinct mixed recipes and 2.28 components per colour; 0.5: 9.62, 1.9, 2.15; 1: 10.34, 1.4, 1.97; 2: 11.85, 1.0, 1.78. Frozen lambda is 0.
- Medoid: members lie 0.1 (class 1) to 2.8 (class 3) ΔE00 from their row medoid at N = 8; the medoid is 8 to 15 from the recipe in classes 2 to 4, i.e. the row colour the user sees is the model's, and the print error is shown separately.
- Runtime on a runner: the whole seed A (48 cases, 4 N, both variants, lambda sweep, medoids) takes 141 s for sclip-hull and 146 s without a map; distance matrix up to 8.6k x 935.
- No stop condition was met: no constant missing from a paper beyond the focal point (interpretation 1), no tie, greedy within the bound on all 160 brute-force cases.
- Not done: Lagrangian bound (Beasley 1993) and coarsening above 10M matrix entries (the matrix here is up to 8M); client pinning to a row (members of locked rows) is left to the integration step.

## Frozen for the single locked run on seed set B

`step2-frozen-config.json`: Π = SCLIP, CIELAB, convex hull (SMGBD K = 8 recorded); greedy + swaps, lambda 0, N in {4, 8, 16, 24}, both variants; table sha256 `3ac1e919...bac11`; set B hash `e6b15754...6c68e`; sha256 of gamut.ts, pmedian.ts, medoid.ts, metrics.ts (the locked run refuses a changed file: `PI=frozen LOCKED_RUN=1 SET=B`); `configSha256` below.

configSha256: `ceb205c3edcaede20771b50e13ae926386cdbf2aa46348613d0b58d1e77c1ce4`

## Revision 1 (Dec 13 2026): the choice is changed to hpminde-cam16-hull

The selection order was revised after seeing the seed A results. Maia's standing preference is to keep the hue, and the pre-declared order (ramp continuity first) did not weigh it: it picked sclip-hull over hpminde-cam16-hull by a ramp gap of only 0.165 (1.316 against 1.481), at the price of a class 2 hue error of 8.41 against 3.93 degrees and 0.35 worse mean ΔE00. The new choice is **HPMINDE in CAM16-UCS hue planes on the convex hull (hpminde-cam16-hull)**. This is a decision on the development set (seed A) only; seed set B was not run and its colours were not viewed.

`step2-frozen-config.json` was re-frozen (version 2, `CHOSEN=hpminde-cam16-hull ONESTEP_MODE=freeze`). First freeze (sclip-hull) configSha256: `ceb205c3edcaede20771b50e13ae926386cdbf2aa46348613d0b58d1e77c1ce4`. New configSha256: `15399ac500d5a5c2925c7b797f048baa1f7a22158ef62d61a74825680e39776b`. Code hashes are unchanged. Declared cost: the neutral jump of this map is 5.67 ΔE00 (below L 20), against 0.00 for SCLIP.
