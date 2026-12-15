# Partial-bake export vs a solve on the full estimate (2026-12-15)

Question: how far is the export of `Sets.finishEstimate(needed)` (e064402: bake only the recipes the assignment asks for, iterate to a fixed point, everything else keeps its quick value) from solving on the full estimate? Measurement only; no app behaviour changed.

Script: `app/sims/partial_export.sim.ts` (vitest in node; `npx vitest run -c sims/vitest.sims.config.ts sims/partial_export.sim.ts`, env `PHOTONS`, `CASES`, `OUT`). It calls the app's own `Sets.saveSet`, `Sets.finishEstimate(needed)` and `solve` (same seed, `workers: 0`). `needed` is the forced solve of the palette, as `App.requestExport`. (b) is `finishEstimate()` on a second copy of the set. Analysis: `analyse.py`; raw rows `results.jsonl`; summary print `analysis-output.txt`.

Setup: photons fixed at 2000 (the floor of `photonsFor`; the app uses 2000..6000 by core count), so noisier than a fast machine's estimate, but identical for (a) and (b); entries of (a) equal the full table's (`partialMatchesFull` true on every row). Cases (5-filament sets, P3C, 3-component mixes, 1905 recipes): three CMYKW forks with one slot swapped (seeded from the shipped table as in the app: Y -> Bambu Jade White; W -> Polymaker Sunrise Orange td 2.9; K -> Polymaker Army Purple td 0.2) and two fresh custom sets (Prusament Lipstick Red/Opal Green/Royal Blue + Army Purple + Jade White; Prusa Orange/Azure Blue/Ms. Pink/Galaxy Purple + Jade White, TD 4 to 6.6, no black). Palettes (6 per case, 37 colours): bundled painted_cube.3mf, textured_cube.glb (5 colours), sphere_vertex_colors.ply (6), and synthetic 4, 8 and 12 random colours (fixed LCG seeds). The in-repo models are the fixtures of the tests; no third-party model.

Definitions: per colour, exported = the recipe the solve gives with the table of the fixed point; full = the forced solve with the full table. "Changed" = different recipe. Improvement = dE00(true colour of exported, target) - dE00(true colour of full recipe, target), true colour from the full table, the 90 degree colour the optimiser uses. The full solve is a joint, area-weighted choice, so a single colour can be worse (negative improvement). 1.0 dE00 is a reporting convenience, not a decision rule.

## Results (185 colours, 129 changed = 70%)

| case                      | colours changed | median / p90 improvement          | share of changes < 1.0          | partial export (s, mean of 6) | full (s)  |
| ------------------------- | --------------- | --------------------------------- | ------------------------------- | ----------------------------- | --------- |
| CMYKW Y -> Jade White     | 30 / 37         | 1.28 / 5.38                       | 14 of 30                        | 6.7                           | 119       |
| CMYKW W -> Sunrise Orange | 18 / 37         | 0.76 / 1.43                       | 13 of 18                        | 7.6                           | 101       |
| CMYKW K -> Army Purple    | 20 / 37         | 0.52 / 1.41                       | 15 of 20                        | 4.6                           | 47        |
| custom R G B P W          | 29 / 37         | 2.53 / 5.20                       | 8 of 29                         | 17.1                          | 142       |
| custom high TD            | 32 / 37         | 4.50 / 10.66                      | 3 of 32                         | 10.0                          | 254       |
| all                       | 129 / 185       | 1.66 / 6.12 (mean 2.60, max 15.1) | 53 of 129 = 41% (57% below 2.0) | 9.2                           | 47 to 254 |

- 18 of the 129 changes have the full recipe worse for that colour (min -3.56); counted in the below-1.0 share.
- dE00 between the predicted colours of the two recipes: median 6.41, p90 16.51 (the recipes are often different colours, not near-equivalents).
- Quick vs true: of 185 exported recipes, 24 (13%, all among the changed colours) have a true dE00 to target above what their quick value suggested; median excess 1.60, max 9.12.
- Timing: partial export 3 to 26 s per palette (includes the optics preparation), full 47 to 254 s; measured with three runs sharing the 4-core box, so absolute times are inflated, the ratio is what counts (roughly 10 to 25x).
- Targets of the high-TD case (no black) and synthetic random colours are often far out of gamut (dE00 to target 10 to 35 either way); the improvement there is about choosing among poor matches. CMYKW forks are the closest to real use; their changes are smaller (median 0.5 to 1.3).
- Caveat: one run per cell, 2000 photons; Monte Carlo noise of the table is not separated from the quick-vs-true effect.

Decision (lead, Dec 15): partial export removed; see commit 2879dfd.
