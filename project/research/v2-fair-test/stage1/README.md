# Stage 1 of the v2 fair test: full-data fits (2026-12-11)

IN-SAMPLE fits on all windows of the 6 folds (161 scored windows plus their K and W reference windows; 339 windows with the references), as in `project/research/v2-fair-test-plan.md` section 6, stage 1 and the amendment in section 12 (T-b out, T-c+S in). **Nothing here is a selection result and no setup was chosen from it**: every window was in every fit, and the in-sample score of the common scorer only describes each fit. No locked set (Prusa holdout, calibration check print, translucent black prints including the TK wedge) was read; plate A' set N stays unread; no site default changed. Readings: the Stage 0 manifest (`../stage0/manifest.json`, P3-corrected JPEG medians, RAW V1 and V2).

Code: `app/sims/fairLib.ts`, `app/sims/fair_stage1.sim.ts` (branch `sim-fair-stage1`, merged to main with these results). Runs: 48831515757 (R0, Ta_literal, Tc, TcS, Tc_b, Tc_c, TcS_b, TcS_c, 8 jobs), 48831520922 (J), 48870250977 (Ta, the fixed form). Total 12.5 runner-hours (about 1 h per job on 4 cores for the T fits, 0.2 h for J, 3.5 h for the degenerate T-a). Tables: `table.md` (made by `make_table.py`), per-fit files `fair1_<id>.json` (chosen start, all four starts, optics, field terms, sensitivity rows).

## What was fitted

Common: mirror interior (rback free in [0.5, 0.99]), mut (5 x 3) and albedo (5 x 3) free, shared deposit d in [0, 0.05], ri = 0.5711 from n = 1.46 (Saunderson diffuse internal reflectance with the hemispherical Fresnel average 0.0859), deterministic route only (adding-doubling for 143 distinct predictions, the cell solver for 6; mirror walls through adding-doubling by the new opt-in `forceAd`). 4 starts per fit: cold (mut 10, albedo 0.5, rback 0.9), the v1 parameters (shipped model), two seeded perturbations (seeds 20261211 + 7919 s); the start with the lowest TRAINING objective is the fit.

- R0: v1 footing. P1 rows one-point 0.85 y / y_W (K wall as data), wedge and V two-point with the model's own K and W; no field. Objective: mean over the 6 folds of the fold mean dE00.
- T-c: stage 1 from the W references only (grey field exp(a u + b u^2) per photo, terms = min(2, distinct W positions - 1) with one intercept per reference kind; P1: none, a constant per row); stage 2 one-point ratio y / y_Wref against R / R_Wref(optics) at the fixed footing W0 q (W0 = 0.85); K windows are ordinary data. No absolute level (anchor (a) of plan section 5).
- T-c anchors: (b) the same data compared at absolute level (R against W0 q: "0.85 fixed"); (c) T-c plus the wedge p1 W top against 0.9 x (W top reading / mean paper cell), the five stored JPEG paper cells (5 extra windows).
- T-c+S (and its anchors): every prediction (samples and references) R_total = s + (1 - s) R_kernel with s = Fresnel(n 1.46, view angle). The kernel injects photons inside the face (no entry loss, no external term: Stage 0), so the standard Saunderson form is a first-surface reflection s plus the entering share (1 - s) of the kernel result; the amendment text "plus" is read this way. The kernel's internal conventions are unchanged (ri still acts inside), so the stop condition on the Saunderson term did not arise. No per-photo view angle is recorded: every photo takes 0 degrees (the registered views are at normal to about 20 degrees where s is flat at 0.0350); the angle dependence is in the code (`fresnel`, `VIEW_DEG`) but is not exercised.
- T-a: the stage 1 of T-c; samples through the two-point map R_K + q (R_W - R_K) with the model's own references (P1 rows with the photo-wide K wall r1_4); the K windows stay ordinary ratio data. See the finding below.
- J: the joint photometric likelihood of `fitv2/joint.ts` as shipped through `fitV2Sync` (Student-t, tau by EM, field, gain, flare per photo, optics priors of the engine), coarse 30 + fine 60 iterations, deterministic route, ri fixed.

Optimiser of R0 and T: Levenberg-Marquardt on the residuals sqrt(W_i d_i), so |r|^2 is the objective (mean-fold-mean dE00, smoothed with sqrt(d^2 + 0.02^2)), analytic Jacobians (finite-difference adding-doubling derivatives, adjoint cell derivatives, checked against finite differences of the objective), box bounds with an active set, a ridge 1e-4 per z^2 towards the shipped values (sd 0.7 in ln mut, 1.5 in logit albedo) that only keeps flat directions regular. The Jacobian is computed at accepted points only. Hand constants of this harness (bounds ln mut in [ln 0.05, ln 300], the ridge, the smoothing 0.02, the cap of 120 iterations) are numerical safeguards, not model choices.

## Result 1: findings that change the plan

1. T-a as written (two-point only, K and W references define the footing and K albedo is free) is degenerate: K = W optics make every residual zero. The literal fit (`ta_literal/`, `Ta_literal` in the code) ended at objective 0 (cold start: five identical filaments, never moved), 0.047 (start 2, common-scorer M 38) and 2.4 and 2.6 (starts 3 and 1, M 9.7 and 8.5), against 3.2 to 3.5 for the fixed form. The fit reported as T-a keeps the K windows as ordinary ratio data, which is how the plan's table reads it ("as T-c, plus the two-point map"). Plan section 12 should say so.
2. rback is not determined by this data in the ratio forms: at equal training objective (T-c 3.998 to 4.060) rback ends between 0.74 and 0.935 over the four starts (T-c+S 0.89 to 0.93, T-a 0.67 to 0.86, R0 and the (b) anchors 0.97 to 0.99, J 0.94 to 0.96). So the held-out P1 folds of Stage 2, whose walls are the only data the mirror interior enters, will depend on the start through rback; the start choice by training objective is a weak guard there.
3. Question C (plan section 5) in-sample: T-c without an anchor puts the pure 1.2 mm W wall at luminance 0.843 and the bare W top at 0.826 (the 0.85 level is not contradicted); with the paper anchor (c, R_paper 0.9) 0.846; with 0.85 fixed (b) 0.891. rback is 0.935 (a), 0.936 (c) and 0.985 (b): the forced level pushes rback to the 0.985 end, a weak sign for C, but the flat rback (point 2) means the data cannot settle it; the s profile of stage 4 is needed.
4. T-c+S: the surface term replaces K albedo (K albedo 0.06 / 0.06 / 0.18 against 0.37 / 0.37 / 0.42 for T-c; with the paper anchor 0.003 / 0.001 / 0.09, on the lower bound) because the K reference windows read only 2 to 5 % of white and s alone is 3.5 %. In-sample objective 4.103 against 3.998 and common-scorer M 3.52 against 3.24 for T-c; this says nothing about held-out accuracy and is not the section F test, but T-c+S starts 0.3 behind in-sample, and the K photos of the JPEG sets (negative implied flare in Stage 0) are what it fits worst.
5. LM stopped on 'rejects' (ten rejected steps in a row, i.e. no step lowers the cost by 1e-4 relative) in most fits and on the cap of 120 iterations in 7 of the 32 starts of the non-J fits (T-a 2 of 4, T-c 1, T-c (b) 2, T-c (c) 1, T-c+S (b) 1); only J ended on its convergence test. The costs of the four starts differ by 0.1 to 0.5 % for every fit but the failed cold starts. This is the practical optimum of a flat objective, not a certified one. Stage 2 should keep 4 starts and the lowest-training-objective rule, and the maxIter cap should be raised to 200 for T-a.
6. Cold starts (mut 10, albedo 0.5) failed for R0 and T-a: the first step was rejected ten times (objective 15.8 and 4.9, common-scorer M 36); the T-c family worked from the same start. These two are dropped by the lowest-objective rule, as the plan intends; they do not count as a fit failure (the other three starts of each converge).

## Result 2: in-sample, common scorer (NOT a selection result)

M = mean of the six fold medians (dE00), P = mean of the fold p90s, section 2 footing (K0 = 0.0255). Footing sensitivities are in `table.md`.

| fit       | training objective (not comparable across fits) | M    | P    | P1r1 | P1r2 | P1r3 | WDG  | V1   | V2   |
| --------- | ----------------------------------------------- | ---- | ---- | ---- | ---- | ---- | ---- | ---- | ---- |
| R0        | 3.707                                           | 3.72 | 7.13 | 3.73 | 4.57 | 3.85 | 4.02 | 4.01 | 2.17 |
| J         | 2246 (Student-t cost)                           | 4.35 | 7.64 | 3.54 | 8.52 | 3.35 | 4.15 | 3.53 | 3.04 |
| T-a       | 3.234                                           | 5.11 | 7.46 | 4.08 | 8.69 | 5.95 | 5.12 | 4.19 | 2.65 |
| T-c       | 3.998                                           | 3.24 | 7.01 | 2.77 | 3.41 | 2.40 | 4.39 | 3.69 | 2.77 |
| T-c+S     | 4.103                                           | 3.52 | 6.68 | 2.57 | 4.28 | 2.99 | 4.63 | 3.97 | 2.68 |
| T-c (b)   | 3.939                                           | 3.45 | 7.03 | 3.48 | 3.77 | 2.65 | 4.30 | 3.69 | 2.79 |
| T-c (c)   | 3.988                                           | 3.26 | 7.02 | 2.77 | 3.40 | 2.43 | 4.44 | 3.73 | 2.77 |
| T-c+S (b) | 4.043                                           | 3.48 | 6.73 | 3.18 | 4.39 | 2.98 | 4.27 | 3.42 | 2.64 |
| T-c+S (c) | 4.105                                           | 3.55 | 6.88 | 2.90 | 4.24 | 3.20 | 4.33 | 3.86 | 2.79 |

Start spread of M over the four starts (the failed cold starts excluded): R0 3.72 to 3.79, T-c 3.24 to 3.54, T-c+S 3.52 to 3.72, T-a 4.37 to 5.11, J 4.18 to 4.35. Compare with the margin 0.3 of the decision rule: the in-sample start noise of M is 0.1 to 0.3 here (0.7 for T-a), larger than the plan's 0.1.

## Result 3: fitted values of the chosen start

rback, deposit, K mut and K albedo (r/g/b); the predicted pure 1.2 mm W wall and bare W top reflectance are luminance. All optics are in `table.md` and the JSON files.

| fit       | rback | deposit | K mut              | K albedo              | W wall | W top |
| --------- | ----- | ------- | ------------------ | --------------------- | ------ | ----- |
| R0        | 0.988 | 0.0105  | 24.0 / 27.0 / 26.1 | 0.357 / 0.360 / 0.423 | 0.954  | 0.866 |
| J         | 0.957 | 0.0030  | 28.7 / 30.2 / 24.0 | 0.201 / 0.202 / 0.214 | 0.859  | 0.816 |
| T-a       | 0.674 | 0.0195  | 17.6 / 19.9 / 19.2 | 0.344 / 0.377 / 0.493 | 0.484  | 0.509 |
| T-c       | 0.935 | 0.0117  | 22.3 / 25.5 / 25.8 | 0.371 / 0.370 / 0.415 | 0.843  | 0.826 |
| T-c+S     | 0.927 | 0.0044  | 22.8 / 25.8 / 26.8 | 0.062 / 0.057 / 0.181 | 0.889  | 0.873 |
| T-c (b)   | 0.985 | 0.0101  | 23.5 / 26.6 / 27.8 | 0.385 / 0.378 / 0.436 | 0.891  | 0.830 |
| T-c (c)   | 0.936 | 0.0121  | 22.1 / 25.2 / 25.6 | 0.373 / 0.372 / 0.415 | 0.846  | 0.827 |
| T-c+S (b) | 0.968 | 0.0059  | 20.3 / 23.1 / 23.5 | 0.041 / 0.029 / 0.134 | 0.868  | 0.827 |
| T-c+S (c) | 0.920 | 0.0123  | 15.5 / 17.8 / 17.8 | 0.003 / 0.001 / 0.091 | 0.855  | 0.845 |

T-a has no absolute level (the footing is relative to its own references): its W wall sits at 0.48, so its K mut and deposit are not comparable with the others. Deposit is above 0 in every fit (0.003 to 0.02); ri is derived (0.5711) in all of them; K mut is 22 to 30 per mm in the fits with a level, as in the earlier joint fit (31.9 / 33.8 / 26.3 for J there).

Stage-1 photometric terms (field exp(a u + b u^2), T-a, T-c and T-c+S share them: they come from the W references only): WDG p1 a 0.069 b -0.170; p2 -0.025, -0.087; p3 0.065, -0.017; V1 F -0.038, 0.063; V1 T 0.014, 0.036; V2 T 0.062, 0.075; P1 rows none (one W nub each). J's own terms: flares F2.0 0.006, F3.0 0.013, F4.0 0.005, wedge photos 0.021 / 0.004 / 0.000, V1 F 0.032, V1 T 0.022, V2 T 0.027 (the prior sd is 0.01: the three V photos exceed 2 sd, as in the earlier joint fit), model-error scales tau wall 0.047, pinK 0.029, pinW 0.039, wedge 0.040.

## Not done and caveats

- The Hessian and sandwich identifiability of plan section 4 are not in this stage's output (the stage 1 line of section 6 lists them; they need the fold refits and the profile jobs, stages 2 to 4). The start spreads above are the only identifiability evidence so far.
- The V2 DNG is now in the repository: `data/photos/APC_0039.dng` (Git LFS, GPS, XMP and Apple maker note stripped, sha256 722f7da6a5f3e7cc78ece0ec2eeba9b9afed6546a1b5a14c3680a96efa95ead9; the original had e6429fda...ba56b). The stage 0 paper cells (`../stage0/paper.json`, V2 T) are identical when read from it.
- No Haiku `runner` was available to this agent (no Agent tool): the dispatch, the monitoring and the collection were done directly with `gh`.
