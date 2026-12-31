# Stage 3B tops print: photo readout freeze (amendment of 2026-12-18)

Dated amendment to the tops pre-registration (design `project/research/s3b-tops-design-2026-12-17.md` §5, "Draft job: pre-job record").
Written before any photo of the tops print exists. No photo, click file, sealed file or colour value was opened or read for it.
After this commit the readout, the geometry and the guard are not changed once a photo exists. A change before that needs a new dated amendment here.

_2026-12-31: code removed from main Dec 31; run it from commit 6855e68f._

## Frozen files (sha256, `SHA256SUMS` next to this file)

| File                                              | sha256                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------ |
| `app/src/lib/calibration/tops/topsReadout.ts`     | `23ae721cb6fffd425b2c53a621585cb616719d2a3a965adf8a30704c0d9e18b7` |
| `app/src/lib/calibration/tops/topsGeometry.ts`    | `5a08647c4519083cf59b87a3d48f7854407384041035b22c51a89b99f60ac320` |
| `app/src/lib/calibration/tops/topsGeometry.json`  | `82f797ab90d215c160980e4741b18e4ea1fe6443d579e44342ad3373862cf232` |
| `project/research/s3b-tops/job_layout_draft.json` | `980c8d1264871a7d1c69ba9f16895802d55897926cb89eb9005f625cab1545cd` |

The geometry JSON is derived from the layout by `app/scripts/tops_geometry.ts`; `topsGeometry.test.ts` checks that the committed JSON equals the derivation from a byte copy of the layout (`app/tests/fixtures/s3b-tops/`).
The layout is still the draft (design §5 stop rules: `check_3mf` and the slice come before the print); if the job is regenerated and the layout changes, this freeze is void and is redone.

## Registration: one homography per measured face, no edge registration

For every face in a photo (unit and pin faces of the view: overhead = top and 20 degree, frontal = wall, perpendicular = 45 degree) the user clicks the 4 corners twice. The face's in-plane rectangle (mm) is mapped to the mean of the two clicks by a 4-point DLT (`cardHomography`). Windows are mapped through that homography. `edgeRegister.ts`, set N and branch `amend8-wip` play no part.

## Windows (design :162, :165-168, :233), measured in the face plane

- Unit top and 20 degree slope: one window per half, 3 mm from every face edge and from the A|B split. Derived sizes: top half 3 x 4 mm; 20 degree half 3 x 1.31 mm (face length 7.31 mm).
- Unit wall: z 1-3 mm above the base, across both halves, 3 mm from the side edges (12 x 2 mm). Unit 45 degree face: across both halves, 3 mm from every edge (12 x 1.07 mm; face length 7.07 mm).
- Pin windows (lead decision, Dec 18). Along the pin length: the same v range as the unit's window of that face (so the same angle and place). Across the pin width: inset by the pin material's own lateral transport length, because bleed from the neighbouring units is carried through the pin's material.
  - W: 2 mm, the design's diffusion length (:233): a 2 mm wide window on the 6 mm pin.
  - K: `1 / sigma_eff`, `sigma_eff = sqrt(3 mu_a (mu_a + mu_s'))`, `mu_a = mu_t (1 - albedo)`, `mu_s' = mu_t albedo (1 - g)`, g = 0. Black's fitted optics are `mut[3]` = 21.29, 24.47, 16.98 /mm and `albedo[3]` = 0.2711, 0.2770, 0.3034 of the Dec 3 joint fit (`app/tests/fixtures/historical/model_cone.json`; the same table that gives white its "2 to 3 mm" in `project/research/deterministic-rte-nonflat.md`). Per channel 0.032, 0.028, 0.041 mm; the longest, 0.0407 mm, is the inset (conservative). The K window is 2.92 mm wide on the 3 mm pin.
  - A pin window of zero width or less stops the derivation (`topsGeometry.test.ts`).
- The wall window's top edge (z = 3 mm of the 4 mm wall) is 1 mm below the top face, inside the 2 mm diffusion length. This is a limit the design accepted; the window is not changed.

## Normalisation

Per window, mean linear RGB. Each unit window is normalised by the K pin window and the W pin window of the same face angle beside its unit (one on each side; `UnitGeom.pinK`, `pinW`): `(raw - K) / (W - K)` per channel (`relativeToRefs 'kw'`), then mapped to the model scale with the default bases (`normalizeLin`). Never paper, never another pin: if a reference window fails, the unit windows that use it are reshot.

## Window guard (reshoot, never substitute)

A window is reshot when any of these fails, in the photo that failed; all attempts are kept.

1. Registration, G3 containment (`guards.ts` `containment`, `containmentZ`): the window's corner inset inside its face (px) must be at least `z u + 2 px`. `u` is the largest 1-sigma semi-axis of a window corner's position error. It comes from the repeated click: the 8 differences of the two click sets give `sigma^2 = sum d^2 / 16`, the mean of the two clicks has `sigma / sqrt(2)`, propagated through the homography (central differences over the 8 coordinates, `propagate2`, `maxSemiAxis`). This replaces the earlier "1 mm" rule, which was derived wrongly.
2. Straddle, glare and shadow edges: G4 homogeneity (`windowGuards.ts`, `guards.ts` `homogeneity`): ring against core, and a step test along both window axes.
3. Clipping: G5 (`clippingTest`, sRGB level `QUALITY.clipLevel` 250 in any channel).
4. References: the K pin black test and the W pin clipping and contrast test (`measure.ts` `diagnoseBands`: K brighter than `MAX_NUB_BLACK` is glare; W clipped or not clearly brighter than K).
5. Across captures: back light and glare by `readingZ` against the other captures (`SIGMA_B_PRIOR`, `backGlareLimits`, drop the most significant reading and retest, as `combine.ts`; glare needs three readings).

No new constants: every limit above is an existing, derived one. The readout adds only the design's own numbers (3 mm, wall z 1-3 mm, W 2 mm, k = 3) and the numbers derived from them above.

## Averaging and scores (design §5)

A window's value is the mean of its k = 3 passing captures (normalised linear RGB), fewer passing captures: reshoot. D1 accuracy (median over the 6 solid-unit B tops of dE00(frozen prediction, measured) <= 5), D1 continuity (exact one-sided Wilcoxon signed-rank on d_i, p <= 0.05, zeros dropped), D2 (rule against engine, lower median |error| wins, difference under the pooled MDE keeps the rule) and D3 (AD top against the 10 degree entry on the half A tops, difference under the pooled MDE keeps the 10 degree entry, the app's current preview, as the incumbent) are in `scoreTops`. The repeatability numbers (sigma_1 = 3.00 / chi_3 median = 1.95, MDE 2.9 and 2.3, per-target 6.9 and 5.6, single-reading limit 5.5 and 4.5) are computed in `repeatability` and checked against the design's values in the tests. D4 is reported descriptively.

## Known limits (open, to decide before the print is photographed)

- With the K pin inset at 0.0407 mm, G3 (needs at least 2 px plus `z u` of margin) cannot be met at any practical photo scale: it needs about 50 px/mm or more, and more with click noise. As frozen, every K pin window is reshot on G3 and so every unit window. The synthetic tests pass only with a larger K inset (`topsReadout.test.ts`, which also asserts the frozen failure). Options: set the pin's across-width inset to the larger of the transport length and the G3 need in mm, or accept a K inset that is stated in pixels. This needs a decision and a new dated amendment before photos.
- The predictions are not frozen here (see `PREDICTIONS-NOT-FROZEN.md`).

---

# AMENDMENT1 (2026-12-18): window insets cover positioning uncertainty (K pin and every window)

Dated amendment by lead decision, Dec 18. Written before any photo of the tops print exists; no photo, click file, sealed file or colour value was opened. It resolves the first "Known limits" item above. The text above stays as frozen and is superseded only where this section says so (the pin and window insets). The geometry (`topsGeometry.ts`, `.json`), the layout, G3 to G5, normalisation, averaging and scores are unchanged.

## Rule

A window edge on a face edge must cover both the physical bleed and the positioning error. For every window, per photo and per face, each edge that lies on a face edge sits at least

    inset = max(design inset, G3 need in mm)

inside the face, where the design inset is the frozen one (3 mm for unit windows, wall z 1-3 mm, W 2 mm, K `1 / sigma_eff` = 0.0407 mm across the pin) and

    G3 need (mm) = (z u + 2 px) / s

- `z u + 2 px` is the existing G3 need (`guards.ts` `containment`, `CONTAIN_MARGIN_PX` = 2), with `z = containmentZ(N windows)` and `u` the largest 1-sigma semi-axis (px) of a window corner's position error from the measured repeated click (`windowCornerU`, as frozen). No new constant.
- `s` is the face homography's local scale for that photo: the smallest singular value (px per mm) of the Jacobian of the mean-click homography at the window's four corners. A shift of d mm in the face plane moves a point at least `s d` px, so `inset_mm >= need_px / s` guarantees `inset_px >= need_px`. The smallest value is the conservative one.
- `u` depends on where the window corners are, and they move with the inset: the rule is the fixed point, found by iterating `amendWindow` (`topsReadout.ts`; `u` kept at its running maximum, so the window only shrinks). The A|B split is not a face edge and is not moved.
- If the window has zero width or height (u1 <= u0 or v1 <= v0) after this, the face is reshot (reason "narrow", all attempts kept). That includes a K pin whose 3 mm width cannot hold twice its need; a face with a large click disagreement is now reshot as "narrow" where the superseded rule reported G3.
- The same `max()` applies to every window, so no window can sit inside its own positioning uncertainty. Where the design inset already exceeds the need (unit windows at practical scales: 3 mm against roughly 0.1 to 0.3 mm), the window is the frozen one exactly (test "design window where the design inset already exceeds the need"). It changes in effect only the K pin, whose frozen 0.04 mm inset was inside its own uncertainty, and W only when its 2 mm is not enough.
- G3 itself (`containment`, the 2 px and `z u` test on the amended window) still runs on every window and is unchanged.

## Code and tests

`readCapture(geom, capture, pinLateral?, amended = true)` applies the rule. `readCaptureSuperseded` is the frozen-text rule (no `max()`), kept only so `topsReadout.test.ts` still asserts that it fails every K pin (the test is labelled "SUPERSEDED RULE" and its assertions are unchanged). New tests: the amended rule passes the synthetic pipeline with no pin override at three camera scales (about 5, 7 and 10 px/mm), leaves unit windows unchanged, and reshoots a K pin too narrow for its click uncertainty (4 px click noise).

## Frozen files after AMENDMENT1

Only `topsReadout.ts` changed; its hash in `SHA256SUMS` is now `064b5e48f13cf518d0214c498c969beab5af492ad539fcc97edee13b15913fb4`. The other three hashes in the table above are unchanged and still in force.

---

# AMENDMENT2 (2026-12-23): reshoots, incomplete runs, one unreadable face, visible banding

**Known when this was written.** No photo of the tops print and no click file has reached the project; no `scores.json` exists. No photo, sealed file or locked set was opened. The windows, guards, normalisation, averaging, criteria and predictions are **unchanged**, and so is every hash in `SHA256SUMS`. This amendment fills procedures the text above leaves open. No new limit is introduced.

## State of the registration at 5495f58a

- All seven hashes in `SHA256SUMS` hold (the 3MF through its LFS id, and the copy sent to the owner has the same sha256).
- The frozen predictions were computed again at 5495f58a into a scratch folder. Every value is identical; only the recorded commit differs. The engine fix of Dec 22 (3650e3ce, sloped walls thinner than one step) does not touch this print's faces.
- The code the readout calls was not in `SHA256SUMS`. `guards.ts`, `measure.ts`, `v3/windowGuards.ts`, `v3/sample.ts`, `color.ts` and the DNG decoder have not changed since the freeze (7b54fee). `cardMeasure.ts` has, but not in the two functions used here (`cardHomography`, `project`).
- **From now on the scorer is run from a checkout of 5495f58a**, or of the commit that adds the code change named under "One unreadable face", if that lands before the first photo.

## Reshoots

- A reshoot repeats the view of the piece that failed, with 3 new photos, numbered on: `P1_perp45_4.dng`, `_5`, `_6`.
- **All attempts go into the same manifest.** A window's value is the mean of all its captures that pass, as `combineCaptures` does; "its k = 3 passing captures" above means at least 3. The detectable differences stay those of k = 3.
- The `?dev` page and the manifest builder know only the photo numbers 1 to 3. For a reshoot, choose the slot by hand on the page and rename the exported file at once (`tops_P1_perp45_4.clicks.json`), because the page names it like one of the first three. The scorer matches it to the photo by hash. Write the manifest entry by hand with the real number. The scorer accepts any whole number from 1.
- Reasons for a reshoot come only from the guards, which never see an error or a decision.

## An incomplete run

The scorer writes `scores.json` even if a window is missing. Such a file has `complete: false` and holds no error and no decision, only the list of missing windows and the guards' reasons. It would still block the next run and show the print as scored on the status page.

- It is renamed to `scores-incomplete-<n>.json` and committed, and the run is repeated after the reshoot or the new clicks.
- This is the only case in which the scorer runs again. A file with `complete: true` is final.

## One unreadable face

As coded, `scoreTops` scores nothing until all 24 windows of the six solid units are read. One 45 degree face that never passes would block D1, although D1 does not use it. The guards have only been tested on evenly coloured synthetic faces. A printed slope has steps (0.28 mm apart along the 45 degree face, 0.58 mm along the 20 degree one), and whether G4 takes them for a shadow edge on a real photo is not known.

- **Each decision needs only its own windows, for all six solid units.** D1: tops A and B, and walls. D2: 45 degree faces and walls. D3: tops A.
- Units are never dropped, and a decision is never computed on fewer than six.
- If windows stay unreadable, the lead stops the reshoots **before any error is computed**. The decisions whose windows are complete are scored. The others are reported as "not decided", and what the app does today stays: the 30 degree rule for D2, the 10 degree entry for D3.
- **This needs a code change that is not made here:** `scoreTops` has to return each decision on its own, with unit tests for a missing 45 degree window and a missing top. The hash of `topsReadout.ts` then changes and is recorded in a further dated amendment. It has to be on `main` before the first photo. Without it the rule above cannot be applied, and an unreadable face means more reshoots.
- The 20 degree slope is reported only and never holds up a decision.

## Extra photos with the grey card

They are kept in a separate folder: the manifest builder refuses a folder with other DNG names. They are not scored, and they are never a reason to drop or correct a photo.

## Visible banding (descriptive, decides nothing)

The plan asks for a check of visible banding and seams, and design section 5 lists both as descriptive; neither says how. No code exists for this. It can be written after the photos because everything is fixed here and no decision depends on it.

- **Input:** the captures and windows that pass the readout, with their homographies; wall, 20 degree, 45 degree and top windows, and the same faces of the two pins beside each unit.
- **Statistic:** the linear Rec. 709 luma in the window, minus its least-squares plane (which takes out the lighting gradient). Averaged along the layers this gives a profile across them, one value per photo pixel. **Banding = the standard deviation of this profile divided by the window's mean luma.**
- **Comparison:** the same number on the pins, which have the same steps but a single filament. Reported per unit and face: the unit's value, both pins' values, the mean and range over the captures. There is no pass or fail.
- **Resolution:** a pattern needs at least two pixels per period (Nyquist). Periods are one layer: 0.2 mm on the wall, 0.28 mm on the 45 degree face, 0.58 mm on the 20 degree face. The report gives the pixels per period for each photo. Below two, the face is reported as "not resolved", not as free of banding.
- **Windows that fail G4** are listed with their reason. They are not evidence of banding, because glare and shadow edges fail the same test.
- **Seams** (between halves A and B, and the rim of the wall's top layer) lie outside the windows. They are described in words from the photos, unmeasured.

---

# AMENDMENT3 (2026-12-23): each decision is scored on its own windows

**Known when this was written.** The repository holds no photo and no click file of the tops print and no `scores.json`; none was opened. This makes the code change that AMENDMENT2, "One unreadable face", calls for. No threshold, prediction, window definition, estimator, decision rule or pass mark changes. The text above stays as written.

## Why

`scoreTops` scored nothing until all 24 windows of the six solid units were read, so one unreadable 45 degree face blocked D1 and D3, which do not use it.

## What changed (commit ac6d64a7)

- Windows per decision, on all six solid units (from AMENDMENT2): D1 `top/A`, `top/B`, `wall/AB`; D2 `slope45/AB`, `wall/AB`; D3 `top/A`.
- `scoreTops` takes `reshootsStopped` (default false). Without it an incomplete run is as before: `complete: false`, the missing windows, no error and no decision. It is handled as under "An incomplete run".
- With it (the lead has stopped the reshoots; run with `STOP_RESHOOTS=1`), each decision whose windows are all read is scored. Every other one is left out and listed with its unreadable windows under `notScored`; it is "not decided" as AMENDMENT2 says. The file has `complete: false` and `reshootsStopped: true`. **It holds errors, so it is final**: it is not renamed and the scorer does not run again.
- D4 (descriptive) is reported only when both of its windows are read.
- With all 24 windows read the output is that of the earlier code to the last bit, with or without the switch (test on synthetic values; the rehearsal's two `scores.json` differ from those of the earlier code only in the readout's hash).

## Frozen files after AMENDMENT3

Of the hashed files only `topsReadout.ts` changed; its hash in `SHA256SUMS` is now `009c8bb2b3acb4ecd28d098bb979766aa03f841713401121fec237366ef6bab5`. All other hashes there are unchanged. `topsScore.ts` and `s3b_tops_score.sim.ts` (runner files, not hashed) pass the switch through. **Run the scorer from a checkout of ac6d64a7 or a later commit with the same hashes.**

---

# AMENDMENT4 (2026-12-23): the camera is fitted from 8 clicked corners; the other corners are computed

**Known when this was written.** No photo and no click file of the tops print has reached the project, and no `scores.json` exists; none was opened. No threshold, prediction, window definition, estimator, decision rule or pass mark changes. The text above stays as written and is superseded only where this section says so ("Registration", and the source of `u` in guard 1 and AMENDMENT1).

## Rule

- In each photo the user clicks 8 fixed corners of the piece once (table in `topsResection.ts`). The click is used as placed.
- A pinhole camera with 7 unknowns (focal length, rotation, position; principal point at the image centre) is fitted by least squares. A lens entry in the DNG is applied if there is one.
- Each face's four corners are the projections of the frozen geometry. The homography, the windows and every later step are as before.
- `u` of a window corner is the largest semi-axis of `s^2 (I + J C J^T)`. `s^2` is the residual sum of squares over its 9 degrees of freedom, `C` the inverse normal matrix of the fit, `J` the derivative of the projected point. It replaces the `u` from the repeated click in G3 and in the AMENDMENT1 inset.
- 8 points because `2N - 7` must be at least 8, the degrees of freedom of the repeated click it replaces.
- There is no limit on the reprojection error. A poor fit raises `u`, and the photo fails when a window cannot keep area and meet G3.
- **The amended window must meet G3 as G3 computes it.** The AMENDMENT1 inset converts px to mm with the face scale at the window's corners; on a foreshortened face that can leave the window a little short of G3. For camera resection the face edges then move further in until G3 holds. G3 is not loosened and has no tolerance. AMENDMENT1's sentence that the mm inset guarantees the px inset does not hold on such faces.

## If a photo fails

If any window of the photo has no area left or misses G3, or the outlines drawn on the photo do not sit on the edges, the photo is marked as first registered: every face, 4 corners, twice. This is decided before any colour is read. Both files are kept, and the full marking is the one scored. Failures of G4, G5 and the reference tests are reshot, as before.

## What this gives up, and what it does not change

A face is no longer measured on its own. An element that sits away from its designed place and has no clicked corner is caught only by the outlines, by G4 and by the window's distance from the edge. In return, an error made the same way in both rounds is now visible; before, it was not.

The registered marking is unchanged and reads to the last bit as before (`topsReadoutGolden.test.ts`, rehearsal). The shortfall above exists there too: with click noise of several px a window can miss G3 by some tenths of a px, and its face is reshot, as before.

## Validation

`app/sims/s3b_tops_resection.sim.ts` (nine cases, 1200 synthetic photos each) and the 8-corner worlds of `app/sims/s3b_tops_rehearsal.sim.ts`; rules and tables in `project/research/s3b-tops-resection-validation-2026-12-23.md`.

- **First** (commit f95693c5, run 51411815811): FAIL. Rules 1 to 3 passed; in rehearsal world A two K pin faces missed G3 by under 0.0001 px (40 of 42 windows read).
- **Second** (commit 8ca160ad, run 51423557596), after the repair above, new seeds, approved as the last attempt: **PASS**. All four rules: largest upper 95 % bound 0.0220 (limit 0.05), no unit-window corner outside its face, all upside-down photos rejected, both worlds give the planted decisions with 42 of 42 windows read.

## Frozen files after AMENDMENT4

`topsReadout.ts` (`9bbddd38b0de3ee784c9f0282b97b08083faa62fbd1facdf311aa6e822b1f942`) and the new `topsResection.ts` (`ed392af2ebf0eb69fb2ae0cb4f0fd8d19a2c5e03b74e51aa80d570ac71d44b2f`). All other hashes are unchanged. `topsScore.ts`, `devTops.ts` and the sim entry (runner files, not hashed) and the called camera code (`v3/camera.ts`, `v3/registration.ts`) are as committed with this amendment. **Run the scorer from a checkout of 8ca160ad or a later commit with the same hashes.**

---

# WITHDRAWN (2026-12-23)

The print is withdrawn before any photo; see `WITHDRAWN-2026-12-23.md`. The text above is unchanged and is no longer in force for any print. The flat print in `../s3b-flat-tops/` has its own registration.

## Note (2026-12-23): topsReadout.ts was split for the flat print

The print stays withdrawn. For the flat print (`../s3b-flat-tops/`, section 7 items 1 and 3) the per-window part and the reference step of `readCapture` became functions, `meanLin` is exported and `combineCaptures` takes the window ids. The ramp readout reads as before to the last bit (`topsReadoutGolden.test.ts`). `SHA256SUMS` now lists `topsReadout.ts` as `2aa9579c62d96b10a2bb99ac964e4349e4c6ff989f82a61937e317c78a2e4088`.
