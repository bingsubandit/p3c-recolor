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

## Amendment 1 (2026-12-13, before any set N photo is read): the core under the tower floor, and the registered psi method

Written after the first registration (commit 0fd67a6; `predictions_original.json` sha256
`088e5a501f3776a1ba7bed3d5e0d2570e9a420516c40afaf8cec6f63b56af8b9`, README at that commit
`d9229ce550e7dc60a803c7936f528d7e17fd20b825cf42e7fa725cdeceeead27`). Nothing above this heading is changed.

**Why.** The original registration modelled what lies under the 1 mm bottom shell of a tower as 1 mm K then paper, a
simplification carried over from set D. The print has, under every tower, the 4 mm K|W core halves (z 1 to 5, K and W
solid), then the 1 mm K base. Set N is unread, so correcting it is still pre-registration (lead decision, Dec 13).

**What moved.** Model: the planar top chain with a 4 mm core of K, or of W, inserted between the bottom shell and the 1 mm K
base. The cell window of a top (x 2 to 8.5 mm of the 10.5 mm unit, p30 over y 4.8 to 7.2) lies (5.25 - 2) / 6.5 = 0.5 over
the K half and 0.5 over the W half, so the registered `Rx` is the mean of the two chains' linear values (area weights; the
planar model has no lateral transport). The pin references (`RK`, `RW`), roofs and arm C' do not touch this floor, and
arm A (the v1 table) does not model it. dE00 between the original and the amended `Rx`, per arm and class:

| Arm   | tops (n 16)           | roofF, roofT (n 16 each) |
| ----- | --------------------- | ------------------------ |
| A, C' | 0.00 median, 0.00 max | 0.00, 0.00               |
| B, d  | 0.21 median, 4.26 max | 0.00, 0.00               |
| b     | 0.12 median, 3.86 max | 0.00, 0.00               |

The largest moves are single-colour or lightly pigmented tops over W (Y 4.26, C 1.77, M-Y-W 0.90, Y-W 1.33); K-bearing
mixes do not move. This is above 0.1 dE00, so the amended file replaces the original: **`predictions.json` (amended) is
the registered file from now on**; `predictions_original.json` is kept unchanged as the superseded first registration
(its tops of arms b, B and d assumed 1 mm K under the shell). The Monte Carlo items are the same shards, so nothing else
changed; `CORE=none` of `app/sims/flat_top_predict.sim.ts` reproduces the original file cell for cell. Code: commit
27037160eb1002bbe0a84445f29e40d0915760e0 (`appCommit` in `predictions.json`). The decision rule is unchanged.

**psi (registered method).** As in the set D registration, the camera psi of a photo is fitted at scoring time from the
pins and paper only (never from a unit window), and the model arms b, B, C' and d are recomputed with the same code at the
registering commit with that psi; arm A does not depend on it. This is the registered method, not a choice made after the data.

## Amendment 2 (2026-12-13, before any set N photo is read): which cells set N can score

The first registration counted 48 cells and a readable-cell threshold of 38. Set N has no top-down photo of piece A: its
only top-down photo of a row piece is APC_0023 (piece B, `app/public/dev/tasks.json`, `setn-B_T-0023`); APC_0018, 0019 and
0022 are back views and carry no task (`app/public/dev/README.md`, "Set N"). So the cells set N can score are the 8 tops
`T:top:8..15` and the 8 roofs-from-above `T:roofT:8..15` of piece B and the 16 roofs-from-the-front `F:roofF:0..15` of both
pieces (front photos: A 0025, 0026, 0032, 0033, 0034; B 0021, 0024, 0030, 0031): **32 cells**. The 16 other predictions
(`T:top:0..7`, `T:roofT:0..7`) stay in the file and are not scored. The readable-cell threshold is the registered 100 of 128
scaled to 32 cells and rounded up: **25**. Everything else (the arms, the rule, its thresholds) is unchanged. The decision
statistics pool the 32 cells; the per-class medians (top n 8, roofT n 8, roofF n 16) are reported.
