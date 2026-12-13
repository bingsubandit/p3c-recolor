# Re-fit of the built-in optics through the engine: pre-registration (Dec 13 2026)

Written and committed before any fit or locked-set run. Owner approval: refit `app/src/assets/model_cone.json` through the engine and re-bake the 90-degree column of `app/src/assets/recipes.json`; switch only if no locked set gets worse.

## Provenance of the current model_cone.json

- The optics (`mut`, `albedo`, `rback`, `ri`, `layer`, `depth`, `coneHalfAngleDeg`, `measuredBase`) equal `project/research/joint-fit/model_joint.json` exactly (checked key by key). Only the `note` text differs (edited Dec 12). Git: a96e72f/6709beb (Dec 2-3) shipped it, b05fbfb (Dec 12) edited the note.
- Procedure: `project/research/joint-fit/` (README, `scripts/fit.py`, `scripts/engine.py`, `scripts/kern.py`), "joint wall + top-down wedge fit", lambda 1, g 0, patch off, cold start (mu_t 10, Rb 0.5), coordinate search with a fixed step schedule, Python kernels (reciprocal estimator, exact boundaries, not the app kernel).
- Data (all in the repo):
  - 32 wall swatches of print 1 (`project/prototypes/samples.json`; item list in `reference/mc/photofit_cone.py` and `app/sims/globalRefitLib.ts` `p1Items`): Y+K 2..50 %K (6), K+W 5..50 %K (5), C+M+Y equal, C+Y, C+M, M+Y at 25/50/75 (9), C+W, M+W, Y+W 50/50 (3), and eight single-filament walls over a core (0.42 mm, W or K core; Y 0.84 mm over K). Each row's median sRGB is decoded to linear and scaled by 0.85 / (the row's white wall). The five pure 1.2 mm walls of row 1 are `measuredBase`, the albedo-inversion targets.
  - Wedge photo 1 (`project/research/joint-fit/results/wedge_lin.json`, `p1`): 5 rows (C, M, Y, W, K) x 6 thicknesses (0.2 to 1.6 mm) x 2 halves (over W, over K) = 60 tiles, each row normalised in two points with its bare halves, `v' = Kp + (v - vK)/(vW - vK) (Wp - Kp)` with Kp, Wp the model's own bare K and W predictions. (The joint-fit README says 72 tiles; the script and data have 60.)
  - Not used: wedge photos 2 and 3, the check print, the model test print, the quick black print, C+K / M+K photo (patch only).
- Free parameters: mu_t of 5 filaments x 3 channels (15) and the back reflector Rb. Albedo is not free: it is inverted per filament and channel so each pure 1.2 mm wall reproduces `measuredBase`. Fixed: Ri 0.6, layer 0.2, depth 1.2, g 0, camera cone, paper reflectance 0.9, wedge base 1.2 mm.
- Objective: mean wall dE76 + 1.0 x mean wedge-tile dE76.
- Not recoverable from the repo (stated, does not block the re-fit): the Python scratchpad copies of `kern.py` imports and the exact random draws; the original run's data are all in the repo, so only its Monte Carlo noise cannot be reproduced.

## What is re-fitted, and what changes

Same data, same 16 free parameters, same objective, same albedo rule. Changed: the forward model is the engine kernel (`lightmodel/v2/kernel`, the one the app's calibration fit and the bake use), the wedge tile is the app's wedge window (K|W base split, sampled 1.7 to 4.0 mm from the edge, paper 0.9), and the search is the app's. No parameter, datum or constant is added. Rb is added to the app's `fitAll` parameter list only inside this sim (`app/sims/refit/jointRefit.sim.ts`); `calibrate.ts` and its default search are untouched.

## Search

- Primary: `lmfast` = `search: 'lm'` of `calibrate.ts` (Levenberg-Marquardt in log mu_t, 2 rounds of at most 4 iterations, finite-difference step 0.1, box mu_t x [1/32, 32] around the start; `leastSquares.ts`). Rb is a 16th variable, x = ln(1 - Rb), box Rb in [0.02, 0.98]. Residuals are the Lab differences of every observation scaled so that the sum of squares is (mean wall dE76)^2-style: mean wall dE76^2 + mean tile dE76^2 (group weights 1/32 and 1/60).
- Comparison, reported only: the app's coordinate search (3 rounds, the same step sets, minimising mean wall dE76 + mean tile dE76; Rb stepped as in fit.py).
- Start (both): the app's uncalibrated hex + TD prior (`uncalibratedModel(BUILTIN_HEXES, td BUILTIN_TDS)`, Rb 0.9349 as that prior carries). Diagnostics, reported only, not used for the decision: the original's cold start (mu_t 10, Rb 0.5) with lm and with coord; lm with 12 iterations per round (convergence check); the shipped optics scored under the same engine objective (no search).
- Convergence: lmfast must lower the objective from the start and the last round must end below the previous round's objective. If it does not, stop and report (no switch).
- "Fit objective" reported for every arm: mean wall dE76 + mean tile dE76 at 100000 photons per observation on a fresh seed, albedo as fitted (no re-inversion); also the same on the fit's own planned photons, and median / p90 dE00 of the walls and tiles.

## Photon targets

Planned per observation as in `calibrate.ts` (pilot 2000 photons, then N = N0 (sd/tau)^2 in [1000, 200000]), re-planned at the start of each round, tau halving each round to the target at the last. Target `fitTarget(median observations per fitted filament)` = 0.433 sqrt(n/2) dE00 with n = 29 (counts of observations that involve C, M, Y, K, W: 22, 22, 29, 78, 74 over 32 walls, 60 tiles and 2 bare halves): 1.65 dE00 per observation. Pure walls (albedo inversion) at the same target, 4x photons for the final re-inversion. The bake: `bake90` at `BAKE_TARGET_DE00` 1.1 (`mcTarget` 1.1 is the bake default; the previous rebake's 0.43 is not used), seed 7, exactly as `app/sims/rebake/table90.sim.ts`.

## Locked sets and switch rule

Scored through the table as the bench's "Ours, calibrated" does (a recipe on the 5 % grid is read from the table, anything else simulated from the model with 4000 photons, seed 7; `app/sims/rebake/locked_table.sim.ts` logic with the model and table per arm), rows from `app/sims/enginefit/locked.json`:

1. calibration check print, paper normalisation (11),
2. calibration check print, paper-K normalisation (11),
3. quick black print (6; partly in sample for the black question),
4. model test print (28; in-sample for the shipped optics' history, marked as such).

Arms: current (shipped model_cone.json and shipped recipes.json), lmfast (new optics, 90-degree column re-baked from them, slope columns unchanged), coord (same with the coordinate search result, reported only). **Switch rule: switch to the lmfast optics and table only if, on every one of the four sets, median and p90 dE00 are no worse than the current shipped table.** Equal counts as no worse. Each set is scored once (one run, all arms); nothing is tuned afterwards. The Prusa holdout does not read the table and is not part of the rule.

## Also reported, not applied

- Slope columns (60, 30, 10 degrees) stay on the v1 kernel and the old optics. Mismatch created: 90 degrees on new optics, slopes on old. Size of the move if they were re-baked through v1 with the new optics: dE00 between the shipped slope columns and v1 at 20000 photons with the new optics on every 10th recipe (the same on the old optics as the noise reference).
- Fitted parameters old -> new, per arm.

## Disclosure

Before this note was committed the sim was smoke-tested once locally with `SEARCH=eval START=shipped` (the shipped optics scored on the fit data only: mean wall dE76 6.28, mean tile dE76 5.61, objective 11.89 at 100000 photons, fresh seed). No locked set was scored, no search was run.
