# S4a pre-declaration: continuous TD transition in the estimate (Dec 16 2026)

Declared before the implementation and before any run of the sweep (`app/sims/s4a_td_sweep.sim.ts`). Plan: `stage2-plan-2026-12-16.md` section 3 item 4, row S4a, L10. Synthetic only: no measurement, photo, card, holdout or score is read. Nothing here is selected on data.

## 1. What changes

`muPrior(hex, td)` (`app/src/lib/filaments.ts`) has two rules that differ above TD 10:

- rule A (today at TD <= 10): `mu_A` = the hex/TD prior with the dark floor (`max(mu, 14/TD)` for L* < 25).
- rule B (today at TD > 10): `mu_B = min(mu_A, 14/TD)`, the old, more transparent rule for clear or very translucent filaments.

Today the switch is hard at TD = 10 (`CLEAR_TD_OVERRIDE`): mu jumps from `mu_A` to `mu_B` between 10 and 10.0001.

## 2. Interpolation interval (explicit assumption, L10)

Interval in ln TD: `[ln 10 - ln 1.25, ln 10 + ln 1.25]`, that is TD 8 to 12.5, centred on the existing switch (ln 10 stays the midpoint) with a factor `CLEAR_TD_BAND` = 1.25 on each side.

Reasoning, all of it assumption:

- A published TD is a visual reading of a stepped swatch and is uncertain by a relative amount, so the transition should be a band in ln TD, not a point. A relative band is a band of fixed width in ln TD.
- The half-width ln 1.25 (about 22% of TD) is chosen as the smallest round factor whose lower edge (TD 8) lies above the largest TD of the Prusa fitting set (7.6 mm). With it, every filament of the fitting set (and every TD below 8) keeps today's result bit-identically, so the change cannot move any score computed on that set. This is a constraint, not a fit: no data decides the width. A wider band would change the fitting set; a narrower band approaches the hard switch.
- Prusa data stop at 7.6 mm, so no data can select the width. The band is to be validated in 3C (L10) on clear and tinted filaments, and stays an assumption until then.

## 3. Form

Weight `w(TD) = clamp((ln TD - ln 8) / (ln 12.5 - ln 8), 0, 1)`, linear in ln TD. Result `ln mu = (1 - w) ln mu_A + w ln mu_B`, then the `MU_MAX` cap as today. Geometric interpolation, so mu stays positive and the blend is a power-law mix of the two rules; no further parameter.

Properties (tested): `w` = 0 for TD <= 8 and 1 for TD >= 12.5, so the output is today's rule A at or below 8 and today's rule B (`min(mu_A, 14/TD)`) at or above 12.5, bit-identical (the branches are not evaluated through the blend). Between: `mu_B <= mu_A` and `w` is non-decreasing, and both `ln mu_A` and `ln mu_B` are non-increasing in TD, so `d ln mu = (1-w) d ln mu_A + w d ln mu_B + w' (ln mu_B - ln mu_A) <= 0`: mu is monotone non-increasing in TD, and continuous. One difference to today at TD exactly 10 and just above it: today's rule B starts at TD > 10; after the change TD in (10, 12.5) is the blend (a smaller reduction than today's full cap, which is the intended continuity).

## 4. Acceptance checks

Unit tests (`app/src/lib/sets.test.ts`, `muPrior`):

1. Bit-identical outside: for a grid of hexes (greys, saturated, dark, white, tinted) and TD in (0, 8] and [12.5, 1000], and TD undefined, `muPrior` equals a frozen copy of today's rule in the test (`toBe`, not `toBeCloseTo`).
2. Continuous: no jump in `ln mu` between adjacent points of a TD grid of step 1e-4 in ln TD across 7.5..13 larger than 1e-3 (the largest derivative of `ln mu` in ln TD is below 10, so a step of 1e-4 gives <= 1e-3); the old rule has a jump of order 0.1 at 10 in the same test (shows the test would catch it).
3. Monotone: `mu` non-increasing along the same grid, for each hex of the grid.
4. Interior: at TD 10 the result lies strictly between `mu_B` and `mu_A` whenever they differ.

Paired-seed sweep (`app/sims/s4a_td_sweep.sim.ts`, local, <10 min, engine kernel, synthetic):

- Pipeline: `modelFromSet` (engine kernel, 4000 photons, seed s) for the set [test filament at TD t, white TD 5], then `bakeSnapshotRecipes` at 90 degrees with the engine at 4000 photons and seed s, for the entries solo test filament, 50/50 and 25/75 (test/white). Test filaments: a tinted mid-tone (#9FC8F0) and a dark (#0D110E).
- TD sweeps: fine, 9.9 to 10.1 in steps of 0.01 (21 points); coarse, 7.5 to 13.5 in 25 points equally spaced in ln TD, across the whole interval.
- Dark-L sweep: grey filaments of L* from 22 to 28 in 1 step (hex by inverse of the sRGB transfer), TD 8, 10 and 12.5 (the floor `14/TD` can only bind below about TD 7.9 for a grey, so the L* boundary is inside the interval only where the floor is inactive; the sweep reports mu and the entries across it). The hard L* < 25 rule is not changed by S4a (below TD 8 it is "unchanged outside the interval").
- Paired seeds: the same seeds 1 to 8 at every sweep point (common random numbers).
- Jump at an adjacent pair (a, b): `J_ab` = dE00 of the entry between the 8-seed means at a and b (linear RGB through `linToLab`), max over entries.
- Noise: `N_null` = for each entry, dE00 between the 8-seed mean of seeds 1 to 8 and that of seeds 9 to 16 at the same point (unpaired, independent seeds, so no common random numbers help it: an upper bound for the paired noise), max over entries and points of the sweep. Pass: the largest `J_ab` of the fine sweep is at most the 95th percentile of the `N_null` values of the same sweep (all points and entries); the largest `J_ab` over the coarse sweep and over the L* sweep is reported against the same.
- Monotone: in the coarse sweep, the 8-seed mean L* of each entry is non-increasing or non-decreasing in TD (the direction of the first to last point) up to `N_null` in L* (the same noise statistic computed in L*): a violation larger than that noise fails. The per-point mu is also tabulated.
- Sanity (not an acceptance check): the same fine sweep with today's hard rule (frozen copy) shows the jump this step removes.

Other: `npm run config:write` if the manifest changes (new constants `CLEAR_TD_BAND` and the form string are listed in `predictionConfig.ts`); `benchmark:latest` only if card predictions change, reported as development data, never used to choose.

## 5. Amendment before the first completed run (Dec 16)

The first run (the full grid in one process) exceeded the 50 minute limit (3 s per model inversion plus the bake) and produced no number. The cost was cut before any number was seen; no check was changed, only the grid and how the work is split:

- one process per variant (`VARIANT` = `mid_fine`, `mid_coarse`, `dark_fine`, `dark_coarse`, `L_8`, `L_10`, `L_12.5`), four in parallel;
- coarse TD sweep: 13 points equally spaced in ln TD over 7.5 to 13 (was 25);
- the unpaired null (seeds 9 to 16) at every 4th point of the fine sweep (6 points) and every 3rd of the coarse (5 points), not at every point; the pass rule uses the p95 of the nulls available, with the maximum reported beside it;
- L* sweep: L* 24, 24.5, 25.5, 26 (was 22 to 28), null at every point;
- the Monte Carlo sanity run of the old hard rule is dropped; the old rule's jump is shown at the level of mu in the unit test (item 2), which exercises the same function.
