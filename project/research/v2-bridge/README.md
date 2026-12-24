# v2 bridge: from the like-for-like fit A0 to the joint fit (2026-12-11)

In-sample diagnostic on the fit data, never a score; no locked set touched, no site default changed. Question: which ingredient of the v2 joint fit (`fitv2/joint.ts`, `photometric.ts`) makes it worse than v1 on the 24 print-1 mixes (joint 5.50 dE00 median vs v1 3.65 in that scorer; A0 reproduces v1: 2.49 vs 2.54, `../v2-like-for-like/`).

## Method

Code: `app/sims/bridgeLib.ts`, `app/sims/bridge.sim.ts` (branch `sim-bridge`, run 48716586286, one job per level, 6 jobs, 529 evaluations each, 20 to 49 min of fit). Same coordinate search, parametrisation (mut 5x3, rback; albedo inverted from the pure print-1 walls) and scorer (`score()` of `likeForLikeLib.ts`, dE00 median / p90 on 24 mixes, 8 singles, 60 wedge tiles; mirror rows rescored at 200k photons) as A0. The objective is the joint's: per window Student-t (nu 4) norm in camera space, sigma^2 = stat^2 + (tau max(y, 0.1 scale))^2, tau per class by the joint's EM update between sweeps (`robustRho`, `irlsWeight` imported from `joint.ts`; sigma and EM copied from `JointEngine`), the photometric nuisance through `photometricSolve` itself (one grey field per photo, gain per channel, flare >= 0; no sheen: wall and top windows). This is a re-implementation of the joint objective inside the A0 harness, not a call of `JointEngine`/`runFitV2` (the engine needs raw photo windows and its own LM; running it on A0's normalised data would be a redesign). Not included: the optics priors, the absolute-level anchor, free albedo, free deposit (it sat at its bound in all earlier fits), the bleed coefficient.

Levels: L1 = A0 data (normalised as A0) with the joint likelihood, no nuisance. L2 = L1 on the RAW readings of the same windows (3 print-1 photos with the white nub as W reference, 3 W nubs added; wedge photo 1 with bare K and W halves per row, 70 windows) with the nuisance. L3 = L1 + extra datasets (V1 66 windows, V2 24, wedge photos 2 and 3 of the Dec 3 wedge 140, IMG_2768 5), readings normalised per photo by its W references. L4 = L2 + L3 (the joint fit's data and likelihood, A0's parametrisation, mirror interior for the print-1 walls; the extra windows carry their own cavity geometry). L5 = L4 with the cavity interior for the print-1 walls and ri free.

## Result (table.md; mixes median / p90 dE00)

| fit | mixes                               | singles      | wedge       | cost |
| --- | ----------------------------------- | ------------ | ----------- | ---- |
| A0  | 2.49 / 6.16                         | 3.58 / 5.61  | 3.23 / 7.81 | -    |
| L1  | 2.48 / 10.21 (start 2: 2.28 / 9.42) | 5.31 / 10.83 | 2.79 / 6.73 | 500  |
| L2  | 2.63 / 9.57                         | 3.22 / 9.57  | 3.62 / 6.52 | 517  |
| L3  | 2.55 / 11.62                        | 6.39 / 13.01 | 3.21 / 7.01 | 1692 |
| L4  | 2.94 / 9.41                         | 4.20 / 11.85 | 3.22 / 6.62 | 1821 |
| L5  | 4.25 / 8.37                         | 4.28 / 8.89  | 4.08 / 9.15 | 1813 |

(Costs differ in the number of windows and tau: comparable only for equal data.)

- The likelihood form (L1) keeps the mixes median (2.48, 2.28 from another start; the spread of starts is 0.2) but doubles the p90 (6.2 to 10.2) and worsens the singles (3.6 to 5.3 to 6.3): the robust, relative-sigma form lets tau go to 0.11 to 0.12 and gives up on the dark and over-core walls. Stop condition (L1 loses more than 1 dE00 median) not met.
- Photometric nuisance (L2) costs +0.15 on the mixes median; extra datasets (L3) +0.07; together (L4) +0.45 (2.94). Extra data raise the absolute error on the added sets too (V1 3.7, V2 5.5, wedge 2/3 4.3 absolute at L3).
- Cavity interior with ri free for the print-1 walls (L5): +1.3 on the mixes median (2.94 to 4.25), the largest single step, and the only one that moves the mixes towards the joint fit's 5.50. Items that worsen most L4 to L5: C over white core 2.8 to 7.0, Y+W 50/50 2.4 to 6.4, K+W 5%K 1.5 to 5.3, M over white core 1.4 to 4.5. The joint cost does not see it (1821 vs 1813): the in-fit residual of the nuisance-corrected readings stays 2.7 to 3.4 in every level, while the absolute error rises to 4.3 (walls) and 5.9 (V1).
- So the loss is mainly the cavity interior in the joint objective (the like-for-like A1 found the cavity cost +2 dE76 on the shared objective but kept the mixes median; here, with the joint data and a heavy-tailed objective, it does not), with a smaller share from the nuisance plus the extra data together. The extra data do not by themselves hurt the mixes. Residual per added group at L4 (in-fit dE00 median): V1 3.0, V2 2.9, wedge 2/3 2.8, IMG_2768 2.9; V2 has the largest absolute error (6.0), then wedge 2/3 (4.8).

## Fitted terms and K

rback 0.943 to 0.967 (mirror levels; A0 0.959), ri 0.6 (L5: the coordinate search never accepted a move of ri, unlike A2's 0.76; so L5 is not at its optimum in ri). tau: wall 0.09 to 0.13, wedge 0.09 to 0.15, pinW 0.06 to 0.10, pinK 0.05 to 0.11 (the joint fit's own tau was 0.037 to 0.047: here the harness has no free albedo and the relative sigma absorbs more). K albedo (inverted from the pure wall, identical in every level) 0.278 / 0.279 / 0.310; the joint fit's free K alb 0.296 / 0.280 / 0.289. K mut (r/g/b): A0 16.7/16.9/13.1, L1 17.4/21.3/20.1, L2 16.9/16.2/12.0, L3 22.3/16.5/10.3, L4 13.7/13.1/10.4, L5 14.4/13.2/10.4 (joint fit 31.9/33.8/26.3, frozen 28/26/20). L4 and L5 nuisance (L4): gains 0.36 to 0.80 (photo scale), fields u 0.11 to 0.16, flares 0 to 0.02.

## Caveats

Single start for L2 to L5, two for L1 (spread 0.2 on the mixes median, so steps of 0.1 to 0.5 are at the edge of noise; the +1.3 of L5 is well above it); coordinate search, not LM; L5 ri not moved; re-implemented objective (above); the extra windows are scored at fit fidelity (Monte Carlo routes at 20k photons); the A0 scorer normalises by A0's white-normalised readings, not the joint's per-window absolute scorer, so 5.50 / 3.65 are not directly comparable to this table (see the like-for-like README).
