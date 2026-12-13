# Plate A' set N: pre-registered flat-top and roof predictions

Registered 2026-12-13, **before any set N photo (APC_0018 to APC_0034) is read, clicked or measured, and before any set N
lighting script is run.** Nothing in this folder may be edited after the first set N window is read; a correction goes in a
dated erratum at the end that changes no number above it. `predictions.json` is the registered file, its sha256 is in
`SHA256SUMS` and in the registering commit message.

## What is predicted

The 48 top and roof cells of plate A' (`project/test-prints/plate-v3-A/legend.md`): 16 flat tops (`T:top:i`), 16 roofs seen from
the front (`F:roofF:i`) and 16 roofs seen from above (`T:roofT:i`), i = 0..15 the 16 recipes of the plate. Walls, skins and
wedge are not part of this registration. For every cell and arm: `Rx` (the cell), `RK` and `RW` (the arm's own prediction of
the black and white reference pins of the same geometry), linear sRGB. Camera: nominal (psiF = psiT = 0), as in the set D
registration; the 45 degree roof cells carry psi 45 / -45 in the geometry.

| Arm | What it is                                                                                                                                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A   | v1 as shipped: `recipes.json` through the optimiser (`predictedLin`): flat face -> the 10 degree entry, 45 degree roof -> the 90 degree wall entry (shipped roof weight 0). The table carries its own baking noise.                                                                                                 |
| B   | the shipped optics (`model_cone.json`) in the v2 engine, exactly `{...v1ToV2(m), blackModel: 'physical', black: NO_BLACK, deposit: 0}` (`app/scripts/flat_top_lin.ts`): flat tops by adding-doubling (exact) in the planar top geometry below; roofs by the engine's Monte Carlo. (Called candidate c in the plan.) |
| C'  | the same model as B; flat tops by the engine's Monte Carlo at 10 degrees (the v1 wall geometry at 10 degrees, mirror interior), 200000 photons, seeds 7 and 13; roofs identical to B.                                                                                                                               |
| b   | the frozen v2 fit `project/research/v2-takeover-fit/parameters.json`, cavity interior, physical black model with no terms (the fit had none), deposit 0.0084 and ri as fitted; tops by adding-doubling, roofs by Monte Carlo.                                                                                       |
| d   | routing: roofs (angles of 30 degrees and more) from A, flat tops from B.                                                                                                                                                                                                                                            |

Monte Carlo items: 200000 photons per channel, seeds 7 and 13, mean of the two (as the set D registration). Adding-doubling
items are deterministic. Run: GitHub Actions `sim.yml` (15 shards of `app/sims/flat_top_predict.sim.ts`, see the
commit message), merged with `PMODE=merge` (shard files in `shards/`). Run: Actions run 49045340295 at commit 6f168d2291d3dfb7bf44d6dab94c35467f998045 (`appCommit` in the file).

## Geometry as sliced (checked, not assumed)

The plate A' 3MF (`project/test-prints/plate-v3-A/print/`) sliced with `bambu-studio-cli` (Dec 12): the 16 towers have
`sparse_infill_density` 0 %, 3 walls, top 5 and bottom 5 shell layers (model_settings.config). In the G-code of tower U01
(z 5.2 to 13.0, layers 25 to 64) the tower prints only walls, the roof's "floating vertical shell", the internal solid
layers and the top surface (z 13.0): no sparse infill above z 5.0. The tower is hollow, so the planar cavity chain of the
observation builder applies: flat top = 5-layer shell of the recipe, cavity 6 mm, 1 mm far wall (bottom shell) of the recipe,
1 mm K, paper 0.9. Roofs: 45 degree face, 3 loops (1.26 mm), cavity 5.48 mm, escape. The sub-layers of a mixed slot are
sliced split, the higher slot on top, also in the last (top) layer (`docs/bambu-studio-notes.md`, "Top layer of a static
mixed slot is split"), which is the stack order the model uses. One known simplification, carried over from the set D
registration: under the tower floor the print has the 4 mm K|W core halves (skin over K and over W), the builder models
1 mm K then paper.

## Honest-evaluation status

Set N is the same physical print as set D (same geometry, other light). Set D was read and scored (verdict PRINT
UNUSABLE, `project/test-prints/plate-v3-A/RESULTS.md`), so the top and roof cells of the print have been seen under the shipped
model; the unread set N photos are untouched. Candidate B and arm d were chosen after the exploratory T1 cap scoring (T1 is not held out), which also
chose the planar cavity; arm b was frozen before. No set N photo, window, click or lighting statistic was used for any choice here.

## Photo-quality requirement (committed before scoring)

Before any top or roof window of set N is read, each photo must pass the plate A' controls that need **only pins and paper**
(`project/test-prints/plate-v3-A/predictions.md`, "Controls"), computed per photo and piece:

1. K pins dark and clean: mean K-pin reading over mean W-pin reading <= 0.08;
2. at least 3 usable W pins and 3 usable K pins per piece and photo (the app's `refProblem` filters);
3. paper strip evenness: every paper cell within 3 % of the straight line in x;
4. W pin against its neighbours: median <= 3 % and maximum <= 7 % (failure of this one only makes the photo INCONCLUSIVE, as registered).

A photo that fails 1, 2 or 3 is dropped whole. No unit window (wall, top, roof, skin) is read until the photos that pass
are fixed. The measured value of a cell is the per-channel median, over the passing photos of its view and piece, of the
pin-pair value `v = RK + q (RW - RK)` of the arm being scored (q from the photo's own pins, as the app does). The cell
windows are those of the app (`layout.ts`, p30 for tops and roofs; the 2 px readability gate of the set D registration);
camera psi is the fitted one (measuring the geometry is not tuning) and the model arms are recomputed with the same code at
the registering commit with that psi; arm A does not depend on it. If fewer than 38 of the 48 cells are readable
(the registered 100 of 128, scaled to 48 cells and rounded up) the result is INCONCLUSIVE and no replacement decision is made.

## Decision rule (score once)

Per cell and arm: dE00 (D65, Lab from linear sRGB, channels floored at 1e-4) between the arm's `Rx` and the measured value on
the arm's footing. The unit of analysis is the cell (48, or the readable ones). Medians are over the cells. The test is the
one-sided exact Wilcoxon signed-rank test on the paired per-cell dE00 (zero differences dropped, tied absolute differences
get mid-ranks, the p value is the exact proportion of the 2^n sign assignments with a statistic at least as large).

"X replaces Y" means: median(Y) - median(X) >= 1.3 dE00 **and** the one-sided exact Wilcoxon p <= 0.05 for "X is lower".

1. **B vs A.** If B replaces A, the winner is B: flat tops come from adding-doubling (`top_lin` of `flat_top_lin.ts`).
   Otherwise the winner is A.
2. **Frozen v2 (b).** b replaces the winner only by the same rule.
3. **Can the consolidated engine replace v1 at 10 degrees (C').** If A is the winner of step 1 and C' ties it (A does not
   replace C' by the rule: not [median(C') - median(A) >= 1.3 and p <= 0.05 for "A lower"]), the engine's Monte Carlo at 10
   degrees replaces the v1 kernel at 10 degrees (same optics, same result within the rule). If B is the winner, C' is
   reported against A and B but decides nothing.
4. **Routing (d)** and the per-class medians (top, roofF, roofT) are reported, no replacement is decided from them.
5. **Tops ship in the optimiser** under the pre-registered rule of the plan (on the R recipes of the later T-tops print), not
   from this set. This set decides steps 1 to 3 only.

Reported alongside, no decision: p90, mean, every cell value, per-class medians, the A-versus-C' table noise (the baked
table against 200000 photons of the same optics).
