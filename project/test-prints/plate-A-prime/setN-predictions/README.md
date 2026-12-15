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
only top-down photo of a row piece is APC_0023 (piece B, `data/dev-marking/tasks.json`, `setn-B_T-0023`); APC_0018, 0019 and
0022 are back views and carry no task (`data/dev-marking/README.md`, "Set N"). So the cells set N can score are the 8 tops
`T:top:8..15` and the 8 roofs-from-above `T:roofT:8..15` of piece B and the 16 roofs-from-the-front `F:roofF:0..15` of both
pieces (front photos: A 0025, 0026, 0032, 0033, 0034; B 0021, 0024, 0030, 0031): **32 cells**. The 16 other predictions
(`T:top:0..7`, `T:roofT:0..7`) stay in the file and are not scored. The readable-cell threshold is the registered 100 of 128
scaled to 32 cells and rounded up: **25**. Everything else (the arms, the rule, its thresholds) is unchanged. The decision
statistics pool the 32 cells; the per-class medians (top n 8, roofT n 8, roofF n 16) are reported.

## Amendment 3 (2026-12-13, before any photo is clicked or read): class-specific tests, photo set

Lead decision. It replaces the pooled test of the decision rule; the arms, the "replaces" thresholds (median difference >= 1.3
dE00, one-sided exact Wilcoxon p, mid-ranks, zero differences dropped) and the pins-and-paper photo gates are unchanged.

**Two families of cells** (the 32 scorable cells of Amendment 2):

- **Tops**, n = 8 (`T:top:8..15`). Question: flat top at 10 degrees (A) against the planar adding-doubling top (B), and the
  engine's 10 degree Monte Carlo (C') against A.
- **Roofs**, n = 24 (`T:roofT:8..15` and `F:roofF:0..15`). Question: the 45 degree rule, A (the 90 degree wall value, the
  shipped roof weight 0) against B (the engine at 45 degrees). C' equals B on roofs.

Per family the statistic is the paired per-cell dE00 of the two arms, one-sided exact Wilcoxon, and "X replaces Y" needs the
median difference >= 1.3 **and** p below the Holm threshold. **Holm-Bonferroni, alpha 0.05, over the two families**, applied
separately to each stage: the smaller of the two p values is compared with 0.025 and, if it passes, the other with 0.05
(if the smaller fails, neither family is decided). Stages: (1) B vs A in each family; (2) b against the winner of stage 1, per
family, again as a pair of two with Holm; (3) the C' tie check at tops: "A replaces C'" is tested at an unadjusted 0.05 (the
conservative direction for a tie: a tie is declared only if A cannot be shown better even without correction). The tops family
decides tops ("flat tops from adding-doubling", "engine at 10 degrees may replace v1 at 10 degrees"); the roofs family decides
the 45 degree rule independently. d and per-class medians are reported only. With n = 8 the smallest exact p is 1/256 = 0.0039,
so the rule can fire for tops.

**Readability thresholds per family**, the registered 100 of 128 scaled and rounded up: tops ceil(100/128 x 8) = 7 of 8; roofs
ceil(100/128 x 24) = 19 of 24. A family below its threshold is INCONCLUSIVE, the other family is still decided.

**Photos (the manifest's priority tasks, chosen earlier by geometry and sharpness only).** APC_0023 (piece B from above) is the
only photo of the tops and of `roofT`. Roofs from the front: A from APC_0032, 0033; B from APC_0024, 0030. Full coverage needs
3 photos: **0023, 0024, 0032**. 0030 and 0033 are the second frames of the same views: they are clicked only if a round-1 photo
fails the pins-and-paper gates, or if the lead asks for a frame median; they add no cell. 0021, 0025, 0026, 0031, 0034 are other
frames of the same views and add no cell, so they are not clicked. 0020, 0027, 0028, 0029 are the wedge piece: no cell here.
Cell value rule: median over the passing photos of the cell's view and piece (one photo is fine).

## Amendment 4 (2026-12-13, before any set N photo is scored): the geometric mirror, arms B-geo and Cp-geo

Lead decision. Nothing above is changed; the registered `predictions.json` (sha256 in `SHA256SUMS`) keeps every arm and number.

**Why (a defect found by a numerical reference, no print data involved).** Both Monte Carlo kernels reflected the mirror backing of
a sloped face about the plane x = j w + D in the layer where a flight ends. A photon that crosses the underside of the next
layer (a back tread) was moved up to 2 w sideways instead of reflected. That is not a mirror, it is not reciprocal (the forward
walk of v1 and the reciprocal walk of the engine estimated different quantities) and the engine's value moved with the
Woodcock majorant. An independent tracer (`app/src/lib/lightmodel/verify/oracle.ts`, no code shared with `mc.ts` or
`kernel.rs`) shows it: M80/Y20, red channel, 30 degrees, rback 0.935: geometric sawtooth mirror forward 0.679, adjoint 0.678;
per-layer fold forward 0.428, adjoint 0.497 or 0.483 (by majorant). The engine now traces the sawtooth mirror geometrically
(`app/wasm/kernel.rs`, `back_face`, commit f4331d4 merged as 7556746): same optics, same call, 90 degrees and tops bit-identical
(parity fixture: only the 58 sloped-mirror cases moved). Shipped v1 (`mc.ts`), `recipes.json` and the optimiser are not changed,
so arm A still carries the fold. The inputs of this decision were the probe of the consolidation plan (v1 against the engine
on 24 recipes, no print data), the oracle and the verify suite; no set N photo, window, click or lighting statistic.

**Arms added** (`predictions_amendment4.json`, sha256 in `SHA256SUMS`; code: `app/sims/flat_top_predict.sim.ts` with
`AMEND4=1`; Actions run 49066547878 at commit 755674606a426285d6bd51f9b75932c57ee2500f, 8 shards in `shards_amendment4/`;
200000 photons, seeds 7 and 13, the same call as B and C': `{...v1ToV2(m), blackModel: 'physical', black: NO_BLACK, deposit: 0}`):

| Arm    | What it is                                                                                                                                                  | Against the registered arm of the same call                                  |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| B-geo  | B on the engine with the geometric mirror: roofs (45 degree, engine Monte Carlo), flat tops by adding-doubling                                              | identical to B in every value (Rx, RK, RW, 48 cells): dE00 0, max abs diff 0 |
| Cp-geo | C' on the engine with the geometric mirror: flat tops by the engine Monte Carlo at 10 degrees (v1 wall geometry, mirror interior), roofs as B-geo (so as B) | tops (n 16) differ from C': dE00 median 7.18, max 23.22; roofs identical     |

B-geo equals B because the 45 degree roof cells have a cavity behind the wall, a far wall and escape, and their pins are solid
slabs: no mirror terminal is reached, and flat tops by adding-doubling never meet a sloped mirror. The only registered arm that
had the fold was C' (10 degree wall geometry with the mirror interior), so Cp-geo is the arm the fix actually changes.

**Decision rule (what changes).** Everything else of the rule and of Amendments 2 and 3 is unchanged.

1. _Roofs family, B-geo against A._ It is tested exactly like B (paired per-cell dE00, one-sided exact Wilcoxon, median
   difference >= 1.3). Its 24 roof cells equal B's to the last printed digit, so its statistic and p equal B's: it is the same
   hypothesis as "B replaces A" under another name, not a second test, and the Holm family of stage 1 stays the two
   hypotheses of Amendment 3 (tops, roofs). The correction for the extra comparison is therefore none, stated: had the two
   arms differed, B-geo would have been a third hypothesis (Holm over three: smallest p against 0.05/3, then 0.05/2, then
   0.05); the scoring step will assert equality of the two arms' cell values before scoring and, if they ever differ, applies the
   three-hypothesis Holm instead.
2. _Tops, step 3 (can the engine replace v1 at 10 degrees)._ The engine at 10 degrees is now Cp-geo, so the tie check "A
   replaces Cp-geo" (unadjusted 0.05, as for C') decides that step. C' (the old fold) is kept in the file and reported against A
   and B; it no longer decides. If B is the tops winner, Cp-geo is reported against A and B and decides nothing, as C' did.
   Cp-geo is not part of the Holm stages 1 and 2 (it never replaces anything there), so it adds no multiplicity to them.
3. _Reported, no decision:_ the A-versus-Cp-geo table noise, and the dE00 of Cp-geo against C' per cell.

**Honest-evaluation status.** The model was changed because a numerical reference disagreed with it, not because of any print
or photo. No click file or score for set N exists in the repository: `data/dev-marking/clicks` holds only APC_0035 to 0046 (not
set N), and no score output exists. One pre-existing item is disclosed: `app/src/lib/calibration/v3/clicks.setn.test.ts`
(commit 50965ff, Dec 11, before the registration) holds six corner clicks of APC_0021 as a regression test of the corner
geometry (unit edges, wall-top bend, ridge). They place camera corners only, read no cell window and fed nothing in the
predictions.
