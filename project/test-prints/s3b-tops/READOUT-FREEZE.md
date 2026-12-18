# Stage 3B tops print: photo readout freeze (amendment of 2026-12-18)

Dated amendment to the tops pre-registration (design `project/research/s3b-tops-design-2026-12-17.md` §5, "Draft job: pre-job record").
Written before any photo of the tops print exists. No photo, click file, sealed file or colour value was opened or read for it.
After this commit the readout, the geometry and the guard are not changed once a photo exists. A change before that needs a new dated amendment here.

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
