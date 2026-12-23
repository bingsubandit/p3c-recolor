# Flat top test print: design and pre-registration (2026-12-23)

Replaces the ramp print of stage 3B (`../s3b-tops/`, withdrawn the same day, `../s3b-tops/WITHDRAWN-2026-12-23.md`). Reason, Maia: "I also want to avoid this much depth. Can't we just print the flat square grid on black?" and, on its purpose: research prints answer our questions, the user's calibration print is designed for minimal printing time. This is the **research** print.

**Known when this was written.** No photo and no click file of this print or of the ramp print has reached the project. The Dec 13 wall card is opened development data and is used here only to fit one set of optics. No sealed file, photo or locked set was opened. No tile of this print has been read.

## 1. What a flat print can and cannot decide

| Question                                                                                                                     | Flat print                 |
| ---------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| **F1** (accuracy half of D1): is the predicted colour of the top recipe S right?                                             | Yes                        |
| **F2** (D3): which preview of a flat top is right, the layer model (adding-doubling, "AD") or today's 10 degree table entry? | Yes                        |
| **F3** (new, Maia): does a user need to print any tops to calibrate them?                                                    | Yes, for this filament set |
| D1, continuity: does S bring the top closer to the wall?                                                                     | **No.** There is no wall   |
| D2: do 45 degree faces look like walls?                                                                                      | **No.** There is no slope  |
| D4 (thin roof), seams, banding on slopes                                                                                     | **No**                     |

The lost parts go to the real-model confirmation that stage 3B already requires (`project/release-plan-v2.md`, 3B exit and the "Tops and slopes" row). That model must therefore have walls next to painted tops, and 45 degree faces, of at least as many targets as its own power calculation asks for. Until then method B is not adopted, whatever F1 says, and the 30 degree rule stays.

**Substitute, descriptive only.** For every target: dE00(R tile, predicted wall) minus dE00(S tile, predicted wall), with the frozen wall predictions. C35M35Y30 is also a cell of the Dec 13 card, so its measured wall is used as well. That wall is fit data and from another print and photo: development evidence, no claim.

## 2. The print

- One plate, 88 x 76 mm, **2.6 mm high, top face completely flat**. Black (Overture, slot 4) with 21 square tiles of 10 mm and three white strips (Bambu White, slot 5) let into it. 2 mm black lines separate everything. Three cells stay black, which shows which way round the plate lies. Picture: `plate-top-view.png`.
- **Tiles.** Nine targets, each as its wall recipe R and its top recipe S side by side, and the single filaments C, M and Y. R and S are the first three draws of each class of the seeded list in `project/research/s3b-tops-design-2026-12-17.md` section 4 (the first two of each were the ramp print's six); S is its "restricted" pick. No draw was skipped or chosen.
- **Why nine targets.** With six, F2 would find the layer model right in 33 to 47 % of cases if that model is itself off by a median 2 to 3 dE00; with nine in 74 to 85 % (screening simulation on scalar separations; the frozen simulation on the real predictions is in section 6). The three extra targets cost 8 minutes, the three single filaments 1.5 minutes (sliced).
- **References.** Beside every tile a black line and beyond it a white strip, all in the same plane, so a sheen lies equally on tile and references.

### Why 2.0 mm of colour on black

A real top is 1.0 mm of colour over a nearly empty interior, which sends some light back. Black sends none back. The same 1.0 mm on black would read too dark for see-through recipes. Thicker colour hides the black.

| Colour on black | Difference from a real top, ramp print's 12 recipes, translucent arm: median / largest dE00 |
| --------------- | ------------------------------------------------------------------------------------------- |
| 1.0 mm          | 0.97 / 3.41                                                                                 |
| 1.6 mm          | 0.56 / 1.41                                                                                 |
| **2.0 mm**      | **0.53 / 1.10**                                                                             |
| 2.4 mm          | 0.51 / 0.96                                                                                 |

2.0 mm is the thinnest of these at which the largest difference is below the noise of a reading (1.12 per axis for three photos). The translucent arm is the optics at 0.6 of the thickness, which matches the Dec 3 wedge. For the three added targets it is up to 1.63.

- **What this means for real tops.** F1 to F3 test the deposit order, the optics and the surface of a top. They do not test the 1.0 mm shell over an empty interior. For tiles whose value in either arm's own optics differs from a real top by more than 1.12 the transfer is flagged: C20Y80 (R 1.84, S 1.51 in the card arm), and the single filaments, which are references for F3 and stand for no real top.
- **White strips go down to the paper** (2.6 mm). White never becomes fully opaque: over black it would read up to 7 % darker than a real white top, on white paper it is within about 2 % in both arms. So the print must be photographed **on white paper**.
- **Sideways light loss** at the middle of a 10 mm tile, 3 mm from its edge: at most 1.4 % (Monte Carlo, white, single filaments, translucent arm). Not corrected.

## 3. Slice

`SLICE-CHECK-2026-12-23.md`. 1 h 22 m in total, 22.6 g including purge, 13 layers, 53 tool changes, no support, nothing hollow. Nothing to change in Studio.

## 4. Photos and clicks

1. Lay the print on two sheets of plain white paper. Light: daylight from a window with an overcast sky or a curtain, no lamp and no flash. Live Photo and filters off, RAW.
2. **Three photos from straight above**, the plate filling most of the frame, all four corners in the picture. Your own shadow and the phone's must not fall on it.
3. **Turn the print between the photos**, not the light: photo 1 as in the picture, photo 2 turned half way round, photo 3 a quarter turn. The half turn cancels a light gradient, and a reflection moves to other tiles.
4. **Shine check.** The black lines must look evenly black. If a part looks grey or shiny, move the phone a little sideways or turn the plate, and take it again.
5. Marking: the four outer corners of the outer white strips, in the order of the picture, then the same four once more. **8 clicks per photo, 24 in all.**

## 5. Rules

### Carried over unchanged from the ramp print (`../s3b-tops/READOUT-FREEZE.md` with its amendments 1 to 4)

Three captures per window; the mean of the passing captures; every window normalised by its own black and white only, never paper or another reference; the guards G3, G4, G5, the reference tests and the across-photo glare and back-light tests; the AMENDMENT1 inset; no constant added; reshoots and incomplete runs (AMENDMENT2); each decision on its own windows, never on fewer than all targets (AMENDMENT3); a failed window is reshot, never replaced; score once. The gate of 5 dE00, the Wilcoxon test at 0.05 and the detectable-difference formula are the design's.

### Changed because the geometry changed

- **Registration:** one homography for the whole plate, because everything lies in one plane, from its four outer white corners clicked twice (`cardHomography`, `clickSigma`, `windowCornerU` as they are). The 8-corner camera fit cannot be used: it refuses corners in one plane.
- **Windows:** tile, 3 mm from every edge (4 x 4 mm). White, the same 4 mm along the strip, 3 mm from its sides (4 mm wide). Black, the line between the tile and its white strip over the same 4 mm, inset as the K pin was.
- **Orientation check:** the three black cells must pass the black reference test; otherwise the photo was marked the wrong way round and is marked again.
- **n** = 9 targets. Repeatability is unchanged: 1.12 per axis for three photos.
- **Two arms.** `estimate`: the production estimate, as in the ramp print, on the default bases. `card`: the same start fitted by the app's own calibration to all four accepted photos of the Dec 13 wall card, on that calibration's bases (0.85 and 0.02). A user has either an estimate or a calibration, so F1 and F2 are decided for each of them.

### F1, accuracy of S

Median over the nine S tiles of dE00(prediction, measured) <= 5: the flat-top prediction of S is accurate enough for that arm. Otherwise it is not.

### F2, flat preview

Nine R tiles. Median error of the 10 degree entry minus median error of AD. At least the pooled detectable difference (1.90): that arm's flat preview changes to AD. Otherwise the 10 degree entry stays.

### F3, does a user need a top print?

`card` arm. e = dE00(prediction, measured) over the 18 mixed tiles (nine targets, R and S). The single filaments never count.

1. **Median e <= 5: no top print.** Wall-card optics predict tops to the accuracy the release plan asks for.
2. **Median e > 5: try the three single-filament tiles.** Per filament and channel, the albedo is solved so that the predicted tile equals the measured one; the extinction stays the card fit's (`solveTopAlbedo` in `app/sims/s3b_flat_tops.sim.ts`, nothing to tune). Then predict the 18 mixed tiles again, which were not used for this.
   - **A few top tiles are worth it, namely C, M and Y,** if the new median is <= 5 **and** the improvement is significant: one-sided Wilcoxon over the nine targets, each the mean of its R and S improvement, p <= 0.05.
   - **Otherwise: still no top print,** because those tiles do not cure it. The error then lies in the model of tops or in the wall calibration, and stage 3B stays open.

The default is no print. This holds for this set of filaments; a new kind of set needs its own evidence.

**A fail of F3 does not say why.** Two calibrations of this card from different photo pairs already differ by a median 4.0 dE00 on unprinted recipes (`data/benchmark/production/calibrated/run-2026-12-16b/repeatability.md`).

### Stop rule before printing

If an arm's median separation of the two previews on the R tiles is below the pooled detectable difference, F2 is not scored for it. It is not: 4.4 (estimate) and 5.1 (card) against 1.90. The ramp print's stop rule (continuity gain) no longer applies. Also: `check_3mf` not OK or a failed slice check. Both pass.

### Reported, no decision

The substitute of section 1; F2 with every colour taken relative to that method's own white; each tile's error.

## 6. What the print can detect

|                                                                  |                                                                             |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Median error of an exact prediction from photo noise alone       | 1.7 dE00                                                                    |
| Smallest pooled difference it can find (n = 9, k = 3, power 0.8) | 1.9 dE00                                                                    |
| F2 picks AD when AD is right but off by a median 3 dE00          | 74 % (screening), 90 % and 96 % (frozen predictions, estimate and card arm) |
| F2 picks AD when the 10 degree entry is right, same error        | under 0.1 %                                                                 |
| F3 says "no top print" when the true median error is 3 / 4 / 6   | about 100 / 85 / 6 %                                                        |

The screening treats errors as dE00 distances. The frozen simulation (`power` in `predictions.json`) adds them in Lab, where the same error counts less for saturated colours, so it is the optimistic one. All figures assume independent errors per tile. An error shared by all tiles, such as a wrong white, is not in them.

**Expectation, so that nobody is surprised.** On the walls of the Dec 13 card the production estimate was off by a median 9.1 dE00 (development data). F1 may well fail for the `estimate` arm. The `card` arm is the informative one.

## 7. Code needed before the photos are scored (for an implementer)

No product code is changed here. The first photo may be taken before this; **scoring may not**. It has to be on `main`, tested on synthetic plates, with its hashes in a `READOUT-FREEZE.md` in this folder, before any click file is opened.

1. `app/src/lib/calibration/tops/topsReadout.ts`: move the per-window part of `readCapture` (inset, G3, G4, G5, mean) and the reference step into functions that take a window, its face fit and its `u`. The golden test must stay bit-identical.
2. New `tops/flatReadout.ts`: geometry from `project/research/s3b-flat-tops/layout.json`; the plate fit by `fitFace(82, 70, clicks)` over the rectangle of `clicks`; every patch's corners are projections of the plate; `u` is `windowCornerU` of the plate fit. Bases as an argument (one per arm). The orientation check.
3. `combineCaptures`: take the list of window ids instead of deriving it from ramp units.
4. New `scoreFlat` with F1 to F3 and the per-decision `notScored`; move `solveTopAlbedo` into the library, without change.
5. Runner like `topsScore.ts` (hashes, committed files, one run, rehearsal refused in real mode) and a `?dev` task: four corners, two rounds, outlines drawn for confirmation. Remove the ramp task from the page.
6. Synthetic rehearsal: planted worlds for each outcome of F2 and F3, a plate marked the wrong way round, a sheen, a gradient with the half turn.

## 8. If a user top print were needed (sketch, not built)

**Best: none**, the default of F3. Otherwise, only what F3 can justify:

- One row of three 10 mm tiles, C, M and Y, with one white strip, in a 52 x 16 mm black plate. No mixes, so at most one change per filament and layer.
- As thick as here (2.0 mm on 0.6 mm): 22 m 48 s in total, 3.9 g, sliced. With 1.0 mm on 0.4 mm: 17 m 18 s, 2.2 g, sliced; but black shows through 1.0 mm, so the result would rest on the extinction from the wall card. This thin version is not tested by this print.
- About 7 minutes of each is start-up. On the wall card's own plate only the 10 to 16 minutes of printing would be added, or a little less, as the lowest layers share changes with the card's foot (**estimate**, not sliced).
- It cannot share the card's photo: the card stands upright and is photographed from the front. It needs its own photo from above, with 4 clicks.

## 9. Not checked

- Studio's window (sliced headless only) and any real print. Thin black sub-layers can print patchy (`docs/bambu-studio-notes.md`); C70M15K15, M85K15, M20Y65K15 and Y85K15 have 0.03 mm of black per layer, and G4 may refuse them.
- Gloss and line texture of tops are not in the model.
- How much the light on a real desk varies over this plate; whether three photos reach the spread assumed from print T1.
- The code of section 7 does not exist yet, so nothing has been rehearsed.

## Files

`P3C test print flat tops.3mf`, `predictions.json`, `slice.json`, `SHA256SUMS` here; `project/research/s3b-flat-tops/` (`flat_targets.json`, `flat_make.py`, `flat_read.py`, `flat_draw.py`, `layout.json`); `app/sims/s3b_flat_tops.sim.ts`.
