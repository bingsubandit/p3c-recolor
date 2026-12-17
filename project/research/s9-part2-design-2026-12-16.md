# S9 part 2: optimizer slots, lmeb vs coord margin, card layout, cost (Dec 16 2026)

Researcher, Dec 16 2026, read at origin/main 58c11bd (fresh clone without LFS). Design only: nothing is scored, nothing sealed was opened (no `sealed-*.json`, no photographed Bambu PLA Palette), no locked test set was read. Inputs used are development data only: the lmeb run B and run C artifacts (`project/research/lmeb-results/`), the Dec 13 card's slice summary and layout (`project/test-prints/card-2026-12-13/`), the frozen list's metadata (strata, counts; not its target colours). No colour values appear in this file.

## 0. Conclusions

1. **Optimizer slots:** each arm (coord, lmeb) contributes, per frozen target, the recipe a user of that arm most often receives (the mode of the optimizer's pick over the arm's 20 calibrations). The 4 slots are filled from a fixed priority queue that gives each target one slot and each arm two leads (targets 1 and 3 coord first, 2 and 4 lmeb first), then the second arm's picks. The rule reads model outputs only, never an error.
2. **Margin:** m = T (sqrt(10)/3 - 1) = 0.27 dE00, the linear counterpart of the project's 5.4 % tolerance at the release target. The paired-difference sds come from lmeb runs B and C: sigma_dp 1.5 to 1.9, sigma_dc 0.24. The test cannot reach useful power at that margin. With k = 4, sigma_dc^2/k alone exceeds (m/2.486)^2, so no number of recipes is enough. Planned power is 0.17 to 0.23. The test is declared anyway. Its fallback is also declared: coord stays the default unless non-inferiority is shown, and Dbar with its interval is reported descriptively. T/3 = 1.67 is rejected as a margin (§2.3).
3. **Layout:** two cards, each identical in geometry to the Dec 13 card (16 cells of 10 x 10 mm, 6 mm deep, hollow, process walls and infill, 5 K and 4 W full-height strips, black foot 123 x 14 x 1.5 mm). They sit on one plate as two separate pieces, each with its own references. The 32 cells are split into two height bands by one slot (fewer tool changes per layer). They are then dealt to cards A and B, stratified and seeded. A new calibration card (if S7's rule fires) does not share this plate. It must be printed and photographed first, because the optimizer slots and every calibrated prediction depend on its photos.
4. **Cost and time (ESTIMATE, not sliced):** one plate with two cards takes about 3 h 40 m to 4 h 00 m and about 41 to 44 g. Two separate one-card jobs take 4 h 40 m and 52 g. This is over the "about 2 h is too long" rule, so it is an owner question (§6). The implementer must slice a provisional 3MF (§4.3).
5. **Blocked on S7/S8:** the card design (back skin, top cap), the k = 4 capture sets, config-v1, the 40 calibrations, the optimizer recipes, recipe list v2, the final 3MF. The order to S10 is in §5.

## 1. Optimizer-slot fill rule (fixed now, before any prediction exists)

### 1.1 What a slot represents

Each calibrated arm has 20 calibrations (k = 4 capture sets x 5 fit seeds; stage 2 plan §4). Each is an equally likely user outcome by design. The shipped optimizer (`optimizeColor`, `app/src/lib/optimizer.ts:457`) picks from a discrete recipe table. Given a model, it is deterministic. So an arm does not have one pick per target. It has a distribution over at most 20 recipes. The slot is meant to measure "target-to-print error of the optimizer-chosen recipes" (stage 2 plan §4) for a user of that arm. The single recipe that best stands for that is the **mode** of the distribution: the recipe the largest share of users would get. This is a point summary of an empirical distribution. It is not a tuned choice.

Definitions:

- M(t, a) is the modal recipe of arm a for target t over its 20 calibrations. Each calibration runs the shipped optimizer with config-v1's defaults: sub-layer mode on, 0.2 mm, the floor `minFractionAt(0.2)`, the default switch-count setting and the frozen 5-filament set.
- Ties in frequency are broken by the smallest `recipeKey` (lexicographic). This is deterministic and carries no information about error.
- M2(t, a) is the second most frequent pick, with ties broken the same way. It is used only if the queue runs short.

### 1.2 The rule

Arm order per target is fixed now. Target i is the i-th entry of `reservedTargets` in `recipes-v1.json`. Targets 1 and 3 have coord first. Targets 2 and 4 have lmeb first. The balance is the reason (§1.3). Using order by index needs no random draw.

Priority queue Q, in this order:

1. M(t1, coord), M(t2, lmeb), M(t3, coord), M(t4, lmeb) (round 1: each target's lead arm);
2. M(t1, lmeb), M(t2, coord), M(t3, lmeb), M(t4, coord) (round 2: the other arm);
3. M2 in the round 1 order, then in the round 2 order (only if fewer than 4 slots are filled after rounds 1 and 2).

Walk Q and take an entry into the next free slot unless one of these applies:

- (a) it is already taken;
- (b) it is one of the 24 unseen or 4 repeat recipes of `recipes-v1.json`;
- (c) it is one of the 16 Dec 13 card recipes or the 64 `sample` recipes (the S9 part 1 exclusion sources);
- (d) it fails `recipeFeasible` at 0.2 mm with sub-layers on.

Stop at 4. Every skipped entry is recorded with its reason. For (b), the target-to-print error of that pick is read from the cell that already holds the recipe. For (c), it is reported as "not measured on job 1" (a card recipe is fit data for the calibrated arms). If Q runs out before 4 slots are filled, the remaining cells are printed as blanks in the base filament and are not measured. That reduces n, and the S10 MDE line for n = 24 to 27 applies.

### 1.3 Why this rule

- **Independent of error.** The rule reads only the optimizer's choices, which are model outputs. It reads no measurement and no prediction error. It can be applied mechanically once the 40 calibrations exist.
- **Balance between the arms.** A recipe an arm picked because its prediction lands near the target tends to have a prediction error in the favourable direction for that arm. This is selection on the predicted value, so regression to the mean penalises the picking arm when it is scored. Two leads per arm make that penalty symmetric in the lmeb vs coord comparison. When the arms agree, the slot is shared and round 2 refills the freed slot.
- **Every target is covered first.** Round 1 gives one slot per target before any target gets a second. Four targets with one recipe each spread the target-to-print check over the frozen draw. Pairs on two targets would leave half of the targets unmeasured.

### 1.4 Declared with it (sensitivity, no selection)

The benefit B and the lmeb vs coord statistic are computed on all 28 unseen-plus-optimizer recipes (primary, as in part 1), and also on the 24 seeded recipes alone (sensitivity). Both are reported as they come out. The primary does not change.

Rejected alternatives:

- Union capped by a seeded draw over the union. This is unbalanced between arms by chance.
- One arm per target by a seeded coin. Same problem, and arm agreement wastes slots.
- Picks from one "reference" calibration (capture set 1, seed 1). This is not representative of the arm and is sensitive to that calibration's noise.
- Adding the estimate arm's picks. The lead's framing names only coord and lmeb. This is listed as lead question Q-L1.

## 2. lmeb vs coord: margin and sds

### 2.1 Margin m (derivation)

The project's tolerance for a component of error is the MC_SHARE convention. It is used in L7, in lmeb's D3 and in `photonBudget.ts`. A nuisance that stays at or below T/3 inflates the total error at the release target T = 5 by at most sqrt(1 + 1/9) - 1 = 5.4 %. That bound holds for an independent, zero-mean nuisance that adds in quadrature.

Switching the search from coord to lmeb is not such a nuisance. A difference in mean per-recipe error Delta adds linearly to the arm's mean error. Holding the same 5.4 % tolerance at T and applying it linearly:

    m = T x (sqrt(10)/3 - 1) = 5 x 0.05409 = 0.2705 dE00   (declared: 0.27)

Stated assumption: the tolerance the project accepts for Monte Carlo noise is the tolerance it accepts for the accuracy cost of the search switch. No data sets m.

### 2.2 Paired-difference sds (sources: development data only)

The quantity is d = e_lmeb - e_coord per recipe (and per capture set), each the seed-mean dE00. Computed in this step from the committed artifacts with a 40-line script (not committed; it is reproducible from the files named here):

- **Run B** (Prusa fitting set, 121 rows, row-disjoint folds, 3 fit seeds, `lmeb-results/runB/`). The sd over rows of the seed-mean d is 1.88 (mean +0.045). This includes seed noise / 3.
- **Run C** (synthetic Q4 card, 6 photo-noise realisations, 40 evaluated recipes, 3 fit seeds, `lmeb-results/runC/`). A two-way decomposition of the seed-mean d gives these components:

  - recipe component sigma_dp = 1.47;
  - realisation (capture-set analogue) component sigma_dc = 0.19, and the sd of the realisation means is 0.24;
  - interaction 0.89 at 3 seeds, 0.83 rescaled to 5 seeds;
  - variance of a single-seed difference 3.4.

  Correcting run B's 1.88 for seed noise with that variance gives about 1.6 at job 1's 20 calibrations per recipe.

- **Planning values:** sigma_dp in 1.5 to 1.9 and sigma_dc = 0.24, both from development data.
  - Limits: run C's photo noise is synthetic, isotropic and independent per nub. Real capture sets share offsets (the coord between-set rms is 1.57 per arm). How much of that cancels in a paired difference is not measured anywhere usable.
  - Sensitivity: sigma_dc = 1.1 (the per-arm figure) and 1.56 (sqrt(2) x 1.1, an upper bound at non-negative correlation).
  - No sealed data, no locked set and no Dec 13 card residual is used.

### 2.3 What the margin can and cannot do

The statistic is from part 1: se(Dbar) = sqrt(sigma_dp^2/n + sigma_dc^2/k), n = 28, k = 4, one-sided alpha 0.05.

| sigma_dp | sigma_dc | se   | m_min = 2.486 se | power at m = 0.27 (true Delta = 0) | power at 1.67 |
| -------- | -------- | ---- | ---------------- | ---------------------------------- | ------------- |
| 1.88     | 0.24     | 0.38 | 0.93             | 0.18                               | 1.00          |
| 1.6      | 0.24     | 0.33 | 0.81             | 0.21                               | 1.00          |
| 1.47     | 0.24     | 0.30 | 0.75             | 0.23                               | 1.00          |
| 1.88     | 1.1      | 0.66 | 1.63             | 0.11                               | 0.82          |
| 1.88     | 1.56     | 0.86 | 2.13             | 0.09                               | 0.62          |

- At k = 4, sigma_dc^2/k = 0.0144 already exceeds (m/2.486)^2 = 0.0118. No n reaches power 0.8 at m = 0.27 without more capture sets. A third card (n = 44) gives 0.22 to 0.28.
- **T/3 = 1.67 is rejected as the margin.** It bounds the sd of a zero-mean nuisance in quadrature. Read as a mean shift, it accepts a 33 % inflation of the error at T, six times the project's tolerance. It is powered only because it is large.
- A fraction of the active-control effect (ICH E10 / FDA 2016 M1/M2) is also rejected. M1 here is the calibration benefit B, which job 1 itself measures. The only earlier figure is in-sample on the Dec 13 card, which is fit data.
- A margin sized to reach power is rejected. A margin is a statement of acceptable loss, not of feasibility.

### 2.4 Declared rule (fixed before predictions)

1. **NI test.** Declare non-inferiority if the 95th percentile of the two-stage bootstrap of Dbar is below 0.27. The bootstrap resamples recipes, then capture sets, B = 10000, RNG mulberry32 seed 2026121602. Dbar is the mean over the 28 recipes of the mean over that recipe's 20 calibrations of e_lmeb - e_coord.
2. **lmeb becomes the default only if** (1) holds and lmeb's median spread across calibrations is at or below 1.5 (the stage 2 report figure).
3. **Otherwise coord stays the default.** The report states "non-inferiority not shown; planned power 0.17-0.23 at the derived margin". It gives Dbar, its two-sided 90 % interval, the per-stratum means and both arms' spreads, descriptively. Nothing is rerun or re-margined.
4. **Lead question Q-L2.** A decision that credits lmeb's repeatability (fit-to-fit 0.93 against 3.33 in run C) needs a stated trade-off between spread and accuracy, declared before predictions. This design does not invent one.

## 3. Card layout

### 3.1 Geometry: the Dec 13 card, unchanged

Each evaluation card has the same geometry as the Dec 13 card (`docs/bambu-studio-notes.md`, "User calibration card"; `card-2026-12-13/legend.md`):

- 2 rows x 8 cells, each face 10 x 10 mm, depth 6 mm, hollow;
- the cells use process walls and infill (3 arachne walls, 5 % gyroid, top 5 / bottom 3, `CARD_SETTINGS {}`);
- strips K 3 mm | cell | W 6 mm | cell | K ..., 5 K and 4 W strips at full height, so every cell has its own K and W beside it;
- card face 119 x 20 mm, black foot 123 x 14 x 1.5 mm.

Reasons:

- The production detector and the frozen intake (`cardMeasure.ts`, guards G1-G6, `W_BLEED`, the row white line) read this format end to end. This is the S9 premise ("existing 16-cell card format").
- The slice was checked: S2 found the sliced composition equal to the intended one, and the outer walls carry only the cell's own tools.
- The owner printed it on Dec 15.

Any change (a cell size or depth, a marker on the face) would need new validation. None is proposed.

**One conditional exception.** If S7's rule fires, config-v1's card design gains a back skin and/or top cap. The evaluation cards then get the same change, so the measured cells are the same physical object as the calibration cells. Otherwise the benefit would be confounded with a geometry change. This is blocked on S7.

### 3.2 Pieces and references

- **Two pieces**, card A and card B, each on its own foot with its own 5 K and 4 W strips, 123 x 14 mm.
- They are placed front and back, `CARD_GAP` 8 mm apart (`buildCardsPrint`, `card.ts:676`), with a bounding box of 123 x 36 mm. That is within 130 mm on both axes, and `check_3mf.py` measures the whole object.
- Each card is photographed alone, with paper in frame, MAX_PHOTOS photos per card (frozen in S8).
- **Telling A from B:** card A is the front piece on the plate. The legend asks the owner to write "A" or "B" on the underside of each foot with a marker after removal. Nothing in the geometry changes.
- Both card plans are embedded in the 3MF and in the legend. `buildCardPrint` embeds one `CARD_PLAN_FILE`, so the implementer adds `Metadata/p3c_card_plan_A.json` and `_B.json` (or one file with both plans) and records both `cardPlanId`s.

### 3.3 Assignment of the 32 cells (metadata only, deterministic)

1. **Height bands.** A layer passes through row 1 of both cards at once, so tool changes depend on the union of slots per height band, not per card. Split the 32 cells with the `arrangeRows` criterion at 16 per band: take the slot whose "without" group is closest to 16. The band without that slot is the upper row of both cards. This mirrors the Dec 13 card, whose upper row has no cyan.
   - Do not use `arrangeGrid` with 4 rows and a card cut. It optimises per card, which does not reduce changes on a shared plate.
2. **Cards.** Within each band, deal the 16 cells to A and B, 8 each, stratified. Order each band's cells by stratum, in the priority order of part 1 (repeat and optimizer cells as two extra strata). Within each stratum, permute with mulberry32 seed 20261216 + 2. Deal alternately A, B, A, B over the ordered list. Every stratum is then split as evenly as its count in the band allows. Each card's photo offsets do not line up with one stratum.
3. **Columns.** Within each card row, permute the 8 cells with the same stream. Position effects along a row are then not aligned with strata. The per-cell K/W normalisation is the main defence; this is the secondary one.
4. The assignment is a function of the recipe list alone. It is written in the generator, committed, and hashed with recipe list v2 before any photo.

The 4 repeats are deliberate duplicates of Dec 13 recipes, measured for print-to-print repeatability (lead decision, part 1). They are not repeats within this print, so the "no repeats" rule for minimal prints is not broken.

### 3.4 The new calibration card does not share this plate

- If S7 fires, the k = 4 capture sets must come from the new calibration card, not the old one. The 40 calibrations, the optimizer slots and every calibrated prediction then depend on photos of that card, and those must be frozen before job 1's evaluation cards are printed (the optimizer recipes are printed on them).
- A shared plate makes that order impossible. So job 1 becomes two plates:
  - plate 1: the new calibration card, printed, photographed in k = 4 sessions, fitted;
  - plate 2: the two evaluation cards, printed after the S10 freeze.
- References would stay valid on a shared plate, since each card has its own strips. The sequencing is the blocker, not the references.
- If S7 does not fire, job 1 is plate 2 alone.

### 3.5 Checklist pass (`docs/bambu-studio-notes.md`, "Test-print design checklist", and the standing print rules)

| item                                               | status                                                                                                                                                                                                                |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every surface type the question needs              | Vertical 90 degree wall only. 2B scores the wall, as the calibrated route does. Tops and roofs are stage 3B, not this print.                                                                                          |
| Filament under test only where it has a reason     | Cell interiors are in the cell's own recipe by design (a face sees a model-like interior); strips are slot 4 or 5 alone; the foot is the base slot (black), as on the Dec 13 card.                                    |
| A base to handle by                                | 123 x 14 mm foot per card.                                                                                                                                                                                            |
| Rows at most about 130 mm; pieces at most 130 mm   | 119 mm face, 123 mm foot; plate object 123 x 36 mm. Run `check_3mf.py`.                                                                                                                                               |
| White reference in every photo                     | 4 W strips per card plus paper in frame (photo protocol).                                                                                                                                                             |
| Removing a feature drops no needed measurement     | Nothing removed from the validated card.                                                                                                                                                                              |
| Tall units casting shadows                         | None: a uniform 20 mm wall.                                                                                                                                                                                           |
| Flush into infill, objects and support off         | `TEST_PRINT_PROJECT_OVERRIDES`; `check_3mf.py` errors otherwise. The cells keep process infill by design (as on Dec 13, which passed check_3mf).                                                                      |
| Thin black sub-layers patchy                       | Dark and low-dose cells at a 12-15 % black share are 0.024-0.03 mm sub-layers. The frozen guards and window statistics apply, and within-window spread is expected to be 2-3 times that of a solid. No design change. |
| Check the slice                                    | §4.3: `card_slice_check.py` (outer wall tools per cell) and `tools/gcode_check.py --cells` (sub-layer heights).                                                                                                       |
| Which black                                        | Overture opaque black in slot 4, to be stated in the legend.                                                                                                                                                          |
| Process                                            | Default "0.20mm CMYK" on P3C, sub-layer mixing on, slot 6 empty.                                                                                                                                                      |
| Every piece has its own white and black references | Yes, the strips.                                                                                                                                                                                                      |
| About 2 h is too long                              | Over it: owner question Q-O1.                                                                                                                                                                                         |

## 4. Cost and time

### 4.1 Method

Start from the Dec 13 card's headless slice (`slice_result.json`):

- total 8386 s (2 h 19 m 46 s);
- model time (`main_predication`) 4863 s;
- the rest, 3523 s, is tool-change overhead (flush 1987 s + prime tower 1102 s + tool-change macro 420 s = 3509 s);
- 15.2 g in the model and 26.1 g in total, so purge plus tower is 10.9 g;
- 453 tool changes over 108 layers.

Then split by what scales:

- **Model time and model grams scale with part volume and travel.** Two cards of the same geometry give a factor of 2. Travel may grow a little more, between pieces.
- **Overhead time and purge grams scale with tool changes.** With sub-layers, each tool prints once per layer across the whole plate. Changes per layer are bounded by the tools present in a height band, at most 5. The Dec 13 card averaged 4.2. The factor is between 1.0 (same tools per band) and 540/453 = 1.19 (all 5 tools in every layer).

### 4.2 First estimate (ESTIMATE: not sliced, about ±15 %)

| plate                                   | time                                                   | grams         | note                                                                        |
| --------------------------------------- | ------------------------------------------------------ | ------------- | --------------------------------------------------------------------------- |
| 2 evaluation cards, one plate           | 3 h 41 m to 3 h 52 m, about 4 h 00 m with extra travel | 41 to 44 g    | 9725 s model + 3523 to 4192 s overhead; 30.4 g model + 10.9 to 13.0 g purge |
| 2 separate one-card jobs                | 4 h 40 m                                               | 52 g          | 2 x the Dec 13 slice                                                        |
| new calibration card (only if S7 fires) | at least 2 h 20 m                                      | at least 26 g | plus the back skin or cap volume, not estimated                             |

Cross-check: the swatch cards grew from 15 to 40 cells at 3 h 12 m to 7 h 10 m on taller cards (`bambu-studio-notes.md`, "Project swatch card"). That is a factor of 2.2 for 2.7 times the cells, consistent with a factor of about 1.6 to 1.7 for twice the cells when overhead is 42 % of the time.

### 4.3 Slicing step for the implementer

1. Build a **provisional** 3MF now:
   - the two-card plate from §3 with the 28 frozen recipes;
   - each of the 4 reserved slots as a placeholder: a 3-component recipe at or above the floor that adds no slot to its band (cost is nearly insensitive to the recipe);
   - generator under `app/sims/` or `project/test-prints/eval-2b/`, using `planCardGrid` and `buildCardsPrint`.
2. Run `python3 tools/check_3mf.py FILE`. It must print OK, with no piece warning.
3. Slice headless with `bambu-studio-cli` 02.09.02.62, default "0.20mm CMYK" process. Copy the file to `/tmp` and run from a scratch directory: the wrapper binds only `/tmp` and `/root`.
4. Read `slice_result.json`:
   - `total_predication`, `main_predication`;
   - flush and prime tower times;
   - per filament `total_used_g` and `main_used_g`;
   - layers and tool changes.
5. Read the G-code:
   - `project/test-prints/card/card_slice_check.py plate_1.gcode layout.json` for each card: the outer-wall tools of every cell equal the cell's recipe tools, K strips use T4 only, W strips T5 only;
   - `python3 tools/gcode_check.py FILE --cells layout.json`: sub-layer heights are ratio x 0.2 mm per cell. Select layers by `; Z_HEIGHT:`, not by move Z.
6. Commit a cost table: time, grams per filament, purge, changes, and the estimate against the slice. If the slice differs from §4.2 by more than 15 %, say why.
7. **After S10**, rebuild with the 4 real optimizer recipes and repeat steps 2-5. If the time exceeds what the owner approved by more than 10 %, re-ask before printing.

### 4.4 Provisional plate, sliced (Dec 16, SLICED)

Generator `app/sims/eval2b_card_export.sim.ts` (reuses `planCardGrid`, `buildCardsPrint`, design `card-slot-v1`; geometry not forked). Output `project/test-prints/eval-2b-job1/`: `p3c_eval2b_provisional.3mf` (LFS, like the Dec 13 card), `assignment.json` (recipe list sha256, slots, ratios, strata per card row; no colours), `layout_A/B.json` and `cells_A/B.json` for the checkers. The 4 optimizer cells are PLACEHOLDERS (3-component recipes of slots 1, 2, 5, ratios 0.4/0.3/0.3, labelled `PLACEHOLDER optimizer slot n` in the part names); the band split slot is 3 (upper row has no slot 3), so the placeholders sit in the upper band and add no slot to it. Every number below that depends on grams per filament is provisional until S10.

`check_3mf.py`: `OK`, one object of 52 parts, bbox 123 x 36 x 21.5 mm, no piece warning. Slice: `bambu-studio-cli` 02.09.02.62, default process, exit 0, slice about 2 s of wall time here.

| quantity                         | sliced (provisional recipes)                                                                       | estimate of §4.2     | Dec 13 card (slice) |
| -------------------------------- | -------------------------------------------------------------------------------------------------- | -------------------- | ------------------- |
| total time                       | 13608 s = 3 h 46 m 48 s                                                                            | 3 h 41 m to 3 h 52 m | 8386 s              |
| model time                       | 10085.5 s (2 h 48 m 6 s)                                                                           | 9725 s               | 4863 s              |
| overhead (flush + tower + macro) | 3522.5 s (1987 + 1101 + 420 = 3508)                                                                | 3523 to 4192 s       | 3523 s              |
| grams total / in model           | 41.37 g / 30.50 g                                                                                  | 41 to 44 g / 30.4 g  | 26.1 g / 15.2 g     |
| purge plus tower                 | 10.87 g                                                                                            | 10.9 to 13.0 g       | 10.9 g              |
| tool changes, layers             | 453 T commands, 108 layers                                                                         | 453 to 540           | 453, 108            |
| g per slot (total / model)       | S1 4.81 / 2.76; S2 5.48 / 3.43; S3 3.72 / 2.69; S4 (black) 14.76 / 11.09; S5 (white) 12.61 / 10.52 |                      |                     |

Slice against estimate: total time +0.4 % of the middle of the range, grams in range, tool changes equal to the Dec 13 card (factor 1.0, the lower end of §4.1's bound). The estimate holds (inside 15 %). Still over the "about 2 h" rule: owner question Q-O1 stands.

Checks on the slice: `card_slice_check.py` run once per card (`layout_A.json`, `layout_B.json`): ALL CELLS OK for both cards (outer-wall tools equal each cell's recipe tools; K strips T4 only, W strips T5 only). `gcode_check.py --cells` (made per card on Dec 17): the plate has two cards, so each is read with `--y-front` set to its layout's `yFace` (card A 114, card B 136); the front face is the wall row nearest that y and the back face the row nearest y + the card depth (6 mm), an error when no row lies within 0.5 mm. Without the option the tool behaves as before (lowest and highest y of the whole plate, single card). The pass criteria are unchanged (sliced tools and ratios equal the recipe; K strips T4 only, W strips T5 only). Result on the re-sliced provisional plate (same slice as above, 02.09.02.62, exit 0): card A front and back, card B front and back each give all 16 cells equal to intended (largest deviation in any ratio 0.0000) and all 9 strips correct, so all 32 cells are measured on both faces, and front equals back in all 25 regions of both cards. The earlier whole-plate reading (card A front, card B back only) found the same, so no earlier conclusion changes. Regression test: `tools/tests/test_gcode_check.py` (single-card default unchanged, whole-plate default, per-card faces, missing face). `card_slice_check.py` works per card through the layout's `yFace`.

## 5. Blocked on S7/S8, and the order to S10

**Not blocked (now):** the generator and provisional 3MF, check_3mf, slice and cost table (§4.3). This design's declared rules (§1.2, §2.4, §3.3) are committed with this file.

**Blocked:**

| item                                                                                                           | blocked on                                                |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Card design (back skin, top cap) for both the calibration and evaluation cards                                 | S7 rule                                                   |
| k = 4 capture sets                                                                                             | S7 sessions (old card), or a printed new card if S7 fires |
| config-v1 (search default, alpha_c from run A for the lmeb arm, photons, sliced-recipe prediction, MAX_PHOTOS) | S8                                                        |
| 40 calibrations (2 arms x 4 sets x 5 seeds)                                                                    | S7 + S8                                                   |
| Optimizer recipes, slot fill, recipe list v2 and its hash                                                      | the 40 calibrations                                       |
| Final 3MF and arrangement                                                                                      | recipe list v2                                            |

**Order:**

1. Implementer: the provisional 3MF, check_3mf, slice, cost table (§4.3).
2. Lead: one batched owner message (after S7's protocol commit):
   - photo sessions, MAX_PHOTOS, back skin;
   - job 1 approval with the cost table and Q-O1 to Q-O3.
3. S7: intake and decision. If it fires: the owner prints the new calibration card (plate 1), the k = 4 sessions are taken on it, and the provisional 3MF is regenerated in the new design and re-sliced.
4. S8: freeze config-v1 (manifest hash).
5. Runner on Actions: the 40 calibrations from the k = 4 capture sets, under config-v1, with hashes.
6. Implementer: optimizer picks per calibration; slot fill by §1.2 mechanically (record skips); `recipes-v2.json` (32 cells and the §3.3 assignment) committed with sha256 before any prediction is computed for the 4 new recipes.
7. S10: freeze every arm's predictions for all 32 cells, with hashes:

   - estimate;
   - coord x 20 and lmeb x 20;
   - the empirical comparator;
   - E0;
   - Prusa and Bambu.

   Recompute the MDE with the final n. Commit the declared statistics, including §2.4.

8. Implementer: final 3MF, check_3mf OK, slice and G-code checks; time within the approved figure + 10 %.
9. Owner prints plate 2, marks A and B, photographs. Intake, score once, report as it comes out. No rerun.

## 6. Questions

**Owner (via the lead's batched message):**

- **Q-O1.** Job 1's evaluation plate is about 3 h 45 m (estimate, to be sliced) on one plate, or 2 x 2 h 20 m as two jobs. Both are over the "about 2 h" rule. Recommendation: one plate. It is shorter in total, uses about 9 g less purge, and prints both cards with the same spools on the same day.
- **Q-O2.** If S7 fires, a separate calibration-card print (at least 2 h 20 m) comes first, and its photo sessions come before the evaluation plate.
- **Q-O3.** Mark the A and B feet underneath with a marker after removal. No geometry change.

**Lead:**

- **Q-L1.** Should the estimate arm's optimizer pick also compete for the 4 slots? The estimate is the route of uncalibrated users. If yes, it needs a third round in Q and the balance argument changes.
- **Q-L2.** lmeb's repeatability gain cannot enter an NI test at the derived margin. Crediting it needs a declared trade-off between spread and accuracy, or acceptance that the default decision is effectively descriptive on job 1.

## Not checked

- Superseded by §4.4 for the provisional plate (sliced Dec 16); the real optimizer recipes (S10) will change grams per filament, and must be re-sliced (§4.3 step 7).
- Whether the shipped optimizer's pick is stable enough across the 20 calibrations for a clear mode (a flat distribution makes the mode tie-broken).
- How much shared photo offsets cancel in the paired lmeb - coord difference (sigma_dc on real capture sets).
- `gcode_check.py --cells` reads per card with `--y-front` (Dec 17, §4.4).
- The back skin's backing physics (S7).

## Lead decisions (Dec 16)

- **Q-L1: no.** The estimate arm's picks do not compete for the optimizer slots. The slots test the calibrated arms' optimizer; the 2/2 split stays.
- **Q-L2:** the declared fallback in §2 is the pre-declared trade-off: lmeb becomes the default only if non-inferiority holds AND its spread is at most 1.5; otherwise coord stays the default, with Dbar and a 90 % CI reported descriptively. No other credit is given for repeatability.
- **Margin m = 0.27** is accepted with the derivation as written. The underpowered status (planned power 0.17 to 0.23) is accepted and is reported as it is; the margin is not raised to buy power.
- The kit brief's "No prints" is superseded by plan v2 and the stage 2 plan (the owner said the repo plan wins).
- **Owner questions Q-O1 to Q-O3** go into the batched owner message with the job 1 approval. They are not asked separately.
