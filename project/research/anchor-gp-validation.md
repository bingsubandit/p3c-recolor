# Anchor-recipe correction for the v2 bake: design and pre-registered validation

Written Dec 10 2026, BEFORE any validation or learning-curve run. The rule below is frozen: if validation fails, stop and report, do not adjust it.

## Model

For each wall angle a in {90, 60, 30} degrees and each channel c: log(cell(recipe)) = log(AD(recipe)) + delta(recipe) (additive Kennedy-O'Hagan multi-fidelity correction in log space).
AD is the adding-doubling value of the bake geometry (`adPredict`, exact only for the 1D rows); cell is the 2D cell solver (`cellSolve`, CELL_FAST) on the same kernel input.
delta is a Gaussian process on the composition vector x (fractions of all n filaments): Matern 5/2 kernel, one length scale per filament (ARD), constant mean (GLS-profiled), signal variance profiled analytically, length scales by type-II maximum likelihood (Nelder-Mead on log length scales, bounded, two starts). Noise-free (deterministic cell solver), relative jitter 1e-8 for the Cholesky.
At 90 degrees the single-filament vertices are exact (cell = AD), so delta = 0 is imposed there (kept as noise-free training points, not solved). At 60 and 30 degrees the vertices are solved like any anchor.
Tops stay exact AD (`top_lin`). The 10 degree entry is dropped from the table where `top_lin` exists (angles 90, 60, 30).
rho: the same GP with a regression term, log(cell) = rho * log(AD) + delta, rho profiled by GLS together with the constant. rho and its standard error are reported for every fit. The additive form (rho = 1) is the primary form unless the data rejects it (rule R4).

## Anchors

Printable simplex: every fraction >= lo = ceil(minFractionAt(layer) * 20) / 20 (0.15 at 0.2 mm, as `printableSpecs`).

- vertices (n);
- 5 per edge, equally spaced on [lo, 1 - lo] (0.15, 0.325, 0.5, 0.675, 0.85 at lo = 0.15);
- 6 interior per triangle: (lo, lo, 1-2lo) x3 permutations and (lo, (1-lo)/2, (1-lo)/2) x3 permutations.
  5 filaments: 5 + 50 + 60 = 115. 6 filaments: 6 + 75 + 120 = 201.
  Nested budget levels for the learning curve: L1 vertices + 1 per edge (0.5); L2 vertices + 3 per edge (0.325, 0.5, 0.675); L3 vertices + 5 per edge; L4 = L3 + 3 per triangle (the (lo,lo,1-2lo) set); L5 = L3 + 6 per triangle (full). 5 filaments: 15, 35, 55, 85, 115.

## Learning curve (design data, not the test)

Draws: seeds 301 to 304 of `drawTruth(priorModel(), seed)`, 5 filaments, CELL_FAST. 100 non-anchor recipes per draw (rule below), 3 angles. Per level: pooled p90 dE00 of interpolated against cell. Budget chosen for the validation: the smallest level whose pooled p90 is at most 1.10 times the pooled p90 of L5, else L5. Draws 301-304 are not used again.

## Validation (the test; run once)

- Draws: seeds 201 to 208 of `drawTruth(priorModel(), seed)` (5 filaments). Not used in any design decision.
- Per draw 100 recipes sampled without replacement (seeded by the draw seed) from `printableSpecs(5)` minus the singles and minus any recipe equal to an anchor, at angles 90, 60, 30: 300 (recipe, angle) pairs per draw.
- Error of the correction: dE00 (CIE2000, `deltaE00` on `linToLab` of the 3 linear channels) between the interpolated value (anchors solved with CELL_FAST) and the full cell solver (CELL_FAST) at the recipe.
- Noise of today's bake: the v2 Monte Carlo wall bake at 3700 photons (the 4-worker default), `predictRecipe`, seeds 7 and 8 form one pair and seeds 9 and 10 a second pair, same recipes and angles; seed-to-seed dE00 = dE00 between the two members of a pair (2 values per (recipe, angle)).
- Pooled p90: the 0.9 quantile (linear interpolation between order statistics, numpy default) over all 8 draws.

RULES

- R1 (pass): pooled p90 of the correction error (CELL_FAST anchors, budget from the learning curve) <= pooled p90 of the seed-to-seed MC dE00. Both pooled over the same 8 draws, 2400 (recipe, angle) pairs for the correction.
- R2 (reported, not part of the pass): the same per angle, per draw, and the median and p95.
- R3 (reported): CELL_COARSE anchors against the CELL_FAST reference, same rule, same draws. Passing R1 for FAST decides whether the bake switches to the correction; COARSE passing allows the 4x faster anchors.
- R4 (rho): the data rejects the additive form if |rho - 1| > 2 SE(rho) in more than half of the 72 fits (8 draws x 3 angles x 3 channels). If rejected, the rho form is evaluated with the same rule R1 and becomes the primary; otherwise only reported. At 90 degrees rho is identifiable only through the non-vertex anchors.
- Failure: report and stop. No change to the budget, kernel, levels, draws or metric after seeing validation numbers.

## Implementation notes

`app/src/lib/lightmodel/v2/anchorGp.ts` (design, GP, fit), `bakeCoreV2.ts` / `bakeV2.ts` (opt-in `anchorWalls` run option, default off, behind `?debug`), sims `app/sims/anchor_gp.sim.ts` (GATE=curve|valid), acceptance `app/sims/anchor_gp_accept.mjs`, bake times by `app/scripts/bake_v2_time.ts`.

## Results (Dec 10 2026)

Curve: run 48666489702, draws 301-304 (pooled p90 dE00 at L1..L5 = 4.85, 4.68, 4.51, 3.56, 2.18; MC seed-to-seed 3.27). Rule picks L5 (115 anchors).
Validation: run 48668491474, draws 201-208, level L5, scored by `app/sims/anchor_gp_accept.mjs` (raw files in `anchor-gp/`).

- R1: additive, CELL_FAST anchors: p90 2.381 against MC seed-to-seed p90 2.658. PASS. p50 0.271, p95 4.019; p90 by angle 90/60/30 = 1.90 / 2.35 / 3.77; per draw 1.57 to 4.49 (draw 208 is above the MC figure alone, informational).
- R3: CELL_COARSE anchors: p90 2.665 against 2.658. FAIL by 0.007.
- R4: rho median 0.994 (0.919 to 1.032); |rho-1| > 2 SE in 21 of 72 fits, so the additive form is not rejected. The rho form: p90 3.125 (fails).
- Bake time on 4 workers, GitHub runner (runs 48673928028 anchor, 48673947512 MC, `scripts/bake_v2_time.ts`): anchor correction 5 filaments 126.6 s (anchors and fit 116.4 s), 6 filaments 230.6 s; the 3700-photon Monte Carlo bake 61.3 s and 123.1 s.
- Before the pre-registered runs, a 4-recipe smoke test of the sim ran on draw 201 (a validation draw) on the dev box to check the plumbing (max dE00 3.8 at L5 for those 4 recipes); no decision was taken from it.
