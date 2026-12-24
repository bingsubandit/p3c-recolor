# Plate v3 A': results of the first real print (photos of Dec 6, 2026)

Scored against `predictions.md` / `predictions.json` (registered Dec 5, before any photo). Nothing in the registration was edited. Everything not in the registration is marked **exploratory** or **secondary**. Fresh test set: the verdict uses the primary normalisation (pin pair) only.

**Outcome, as the scorer prints it: `PRINT UNUSABLE (control failed; not a verdict)`.** Controls 1, 3 and 4 fail (numbers below); control 2 holds; 128 of 128 observations are readable. There is no model verdict for this photo set. The class medians are listed below because the registration says to report the table as measured, not because they are a verdict.

## Photos and labels

Originals (GPS removed with `data/measurements/scripts/strip_gps_dng.py`, pixel data unchanged, 154 metadata bytes differ) are in `data/photos/` (Git LFS). Slot 4 = opaque Overture black as instructed (no EXIF or note said otherwise). All images are decoded by the app's DNG reader at max 2400 px (1512 x 2112 portrait, 2112 x 1512 landscape; the decoder keeps a masked sensor border of 96 px, visible as a black bar).

Set D (artificial white diffuse light, the registered conditions):

| File           | Piece            | View                                                                                           | Use                                        |
| -------------- | ---------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------ |
| APC_0010       | A, B, C together | T (top-down, 3 pieces side by side, wedge rotated 180 degrees: x runs up, K half on the right) | T frame 1                                  |
| APC_0011       | A, B, C together | T, closest, **primary A_T, B_T, C_T**                                                          | T frame 2                                  |
| APC_0012       | A, B, C together | T                                                                                              | T frame 3                                  |
| APC_0013       | C                | oblique about 60 degrees, close                                                                | extra, not a registered view, not measured |
| APC_0014       | A                | F (front, camera slightly above wall height)                                                   | **primary A_F** (only frame)               |
| APC_0015, 0016 | B                | F                                                                                              | extra frames                               |
| APC_0017       | B                | F, closest                                                                                     | **primary B_F**                            |

Frame choice (not by score): T frame = lowest summed camera-fit reprojection error over the three pieces (D11 1.64/1.25/1.42 px against D10 1.38/2.68/2.66 and D12 1.32/1.01/1.38 at the app's principal point; the choice is close). B_F = D17, the closest and sharpest; its fit error (0.25 px) is not independent evidence, see deviation 2.

Set N (natural light, non-optimal on purpose, labelled by eye; **not measured**, see the end):

| File             | Piece, view                                                               | Light (description)                             |
| ---------------- | ------------------------------------------------------------------------- | ----------------------------------------------- |
| 0018, 0019, 0022 | A, A, B seen from the back (units reversed), about 35 to 45 degrees above | dim blue shade                                  |
| 0020             | C top-down, K half down                                                   | bright even blue shade                          |
| 0021, 0024       | B front, about 20 and 50 degrees above                                    | bright blue shade                               |
| 0023             | B top-down, x runs up                                                     | even shade, strong falloff on the left          |
| 0025, 0026       | A front, about 40 and 35 degrees above                                    | bright shade                                    |
| 0027, 0028, 0029 | C top-down (0027, 0029 W end left, K up; 0028 C end left, K down)         | bright even shade; 0029 with a vignette         |
| 0030, 0031       | B front low angle (about 25 degrees)                                      | a lit hot spot below the piece, gradient across |
| 0032, 0033, 0034 | A front low to medium angle                                               | same hot spot, 0034 closest                     |

## Measurement (what was done)

`app/sims/plate_a_measure.sim.ts` runs the app's pipeline (`fitCamera` pinhole, `layoutBoxes`, `quadPixels`/`statOf`, `qualityV3`) from six clicks per piece and photo (`data/measurements/plate_v3_A/clicks_D.json`, sha256 `1ed574be213ba995ba5431eb8ad045c9ecacaafa1e2cc43f97d320013ecdacb4`; the clicks were frozen before any score was computed except a 3000-photon debug run of the primary set to test the scorer code, after which no click changed). The per-window readings of all 13 photo-pieces are in `data/measurements/plate_v3_A/D_centre/*.json` and in `data/measurements/measurements.json` (print "Plate v3 A' ...", set D, 560 records, with raw reading, readability, pair-normalised value, prediction, dE00 per frame set and the paper value). Overlays: `project/measurements/overlays/plate_v3_A/`. Scoring: `app/sims/plate_a_score_multi.sim.ts` (same model, seeds, photons 200000, thresholds imported from `plate_a_score.sim.ts`; GitHub runs 47688015286 and 47688017142), post-processing `data/measurements/scripts/plate_v3_A/analyse.py`, outputs in `data/measurements/plate_v3_A/scores/`. The dE00 of the post-processing equals the simulator's to 6e-14.

Registration of the click points: the four base corners of the A and B pieces come from straight-line fits to the dark base edges (`base2.py`); the elevated ridge corners, the wedge corners and every F corner were read by eye from 7 to 10 times magnified crops (the wedge top-right corner is invisible on white paper and was set by the parallelogram rule plus a 1.6 mm parallax shift).

## Controls (primary photo set: T = APC_0011, A_F = APC_0014, B_F = APC_0017)

| Control                              | Rule                                                       | Measured                                                                                                 | Result              |
| ------------------------------------ | ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | ------------------- |
| 1 K pins dark and clean              | K/W mean reading <= 0.08                                   | pinMid 0.097, pinTop 0.100                                                                               | **FAIL**            |
| 2 references usable                  | >= 3 W and >= 3 K usable pins per piece, photo and feature | 5 W and 4 K everywhere                                                                                   | pass                |
| 3 paper evenness                     | every strip within 3% of a straight line                   | max residual F A 22.1%, F B 21.8%, T A 12.8%, T B 27.2%, T C 11.0% (brightest/dimmest cell 1.26 to 1.79) | **FAIL** (all five) |
| 4 W unit control (INCONCLUSIVE rule) | W-pin luminance vs neighbours: median <= 3%, max <= 7%     | median 4.5%, max 31.1% (n = 12)                                                                          | fail                |

The other three frame sets fail control 1 as well (pinMid up to 0.216) and control 3 (max residual 8.5% to 27.2%). The strip positions are mine (deviation 4); control 3 measures the lamp falloff on the paper, which is strongly non-linear in all frames (a hot spot is visible on the paper in the F photos).

## Per-class table (primary, pin pair), dE00, shipped model, measured psi

Not a verdict (controls failed). Overall median 6.11, p90 14.21, mean 7.50, n = 128.

| Class (E_c)       | n   | median | p90   | mean  |
| ----------------- | --- | ------ | ----- | ----- |
| wall (2.0)        | 16  | 4.61   | 11.62 | 5.97  |
| roof (2.0)        | 32  | 6.15   | 11.85 | 7.10  |
| top (2.2)         | 16  | 4.25   | 8.02  | 4.99  |
| skin over K (1.2) | 16  | 5.97   | 12.72 | 7.08  |
| skin over W (3.6) | 16  | 5.64   | 12.51 | 7.04  |
| wedge (2.1)       | 32  | 8.13   | 18.08 | 10.36 |
| W pin check (3.3) | 30  | 4.34   | 7.72  | 4.73  |
| K pin check (1.5) | 20  | 7.08   | 12.25 | 7.12  |

For information only: had the controls held, the words of the rule would read MISFIT (overall median above 4.0 and every class above 1.5 x E_c). The K pin check (7.08) says the K pin reads far brighter than the model's K reference (ratio 0.097 against 0.027 predicted), which moves every pair-normalised value; its cause is not separated here (photo blur and glare on 3 mm pins, or the model). Per-recipe medians and all 128 observations: `scores/score_P.json`.

**Paper strip (secondary, pair-free, pieces A and B only; the wedge piece has no W pin to anchor, so it is not on this path):** overall 9.07 (p90 22.64, mean 10.56, n = 96); wall 8.50, roof 9.36, top 4.53, skin over K 7.59, skin over W 9.81. Worse than the pair path, as the failed control 3 predicts.

**Sensitivity of the camera model (exploratory):** with the principal point at the centre of the active sensor area instead of the image centre, the overall median is 6.03 and the classes 4.63 / 6.06 / 4.33 / 5.96 / 5.65 / 8.22 (same verdict). Camera-fit error was 14.19 px summed over the nine T pieces against 14.74 px.

## Frames (secondary, labelled; Maia's request)

The registration asks for one front and one overhead photo per piece (`legend.md`: "One front and one overhead photo per piece ... 5 photos"), so the primary above is one frame per name. Secondary: score every frame set (T frame i with the B_F frame i; A_F has one frame).

Class medians (dE00), pin pair: wall / roof / top / skin K / skin W / wedge / overall

| Set                      | wall | roof | top  | skin K | skin W | wedge | overall |
| ------------------------ | ---- | ---- | ---- | ------ | ------ | ----- | ------- |
| S1 T=0010, B_F=0015      | 4.91 | 7.20 | 4.54 | 10.54  | 7.74   | 7.32  | 6.89    |
| S2 T=0011, B_F=0016      | 4.94 | 6.32 | 4.25 | 9.59   | 8.02   | 8.13  | 7.19    |
| S3 T=0012, B_F=0017      | 4.61 | 6.21 | 4.54 | 5.97   | 5.64   | 7.35  | 6.14    |
| primary T=0011, B_F=0017 | 4.61 | 6.15 | 4.25 | 5.97   | 5.64   | 8.13  | 6.11    |
| range over S1-S3         | 0.33 | 0.99 | 0.29 | 4.57   | 2.38   | 0.81  | 1.05    |
| frame average            | 4.18 | 6.32 | 4.50 | 8.79   | 7.74   | 7.49  | 6.65    |

Frame average: per window, the mean over the three frames of the model-footing values v and of the predictions (each frame registered independently), then dE00; n = 128, p90 14.2, mean 8.0. Median frame-to-frame dE00 of the same window's v (pairwise): wall 0.39, roof 2.16, top 1.52, skin K 1.40, skin W 0.34, wedge 2.65.

What differs between frames: the **overhead frames** agree well for wall, top and wedge (medians within 0.3 to 0.8) and moderately for roofs (1.0), so framing and exposure are not the limit there. The **front frames of B** differ strongly in the skin classes (skin over K 5.97 to 10.54): the skin windows sit 2 to 4 mm above the base in a soft image whose vertical registration rests on hand-placed z levels, and the K/W pin ratio in the front photos moves between 0.097 (APC_0017) and 0.2 (APC_0015, APC_0016), so the F pin readings are not stable between frames. Exposure and light: all frames fail control 3; the hot spot moves with the camera. **Averaging does not change any verdict-relevant number**: every control still fails, and the class medians stay above 1.5 x E_c. It lowers the wall median (4.61 to 4.18) and raises the skin ones, because the weaker B_F frames enter.

## Deviations and caveats (registered procedure, applied as written unless listed)

1. **Photo selection**: the registration fixes five photos, not which frame to take; see "Frame choice". A further frame set is reported as secondary.
2. **Clicks by eye**: the six clicks per piece were placed by eye, not in the app; the F clicks of B frames and the z = 9 click of A_F were set from a measured px/mm scale between the eye-read end edges, so the F camera residuals (0.25 to 0.79 px) are not independent; A_F has 5.28 px (the app would warn: `camera-fit`, `yaw`). Registration error of a few pixels moves the skin windows (2 to 4 mm above the base) most. This may account for part of the failures; it cannot be separated from them with these photos. A re-click in the app with its overlay is the clean check.
3. **Principal point**: the app default (image centre) is the primary; the masked sensor border makes the active-area centre differ by 48 px; see the sensitivity line above.
4. **Controls**: control 2 uses the app's `refProblem` thresholds. Control 3: the registration does not say where the 8-cell strip lies; I put it beside each piece (A left, B and C right in T; below the base in F; positions in `clicks_D.json`). A shadow in a strip would add to the residual.
5. **Readability gate**: implemented as a window of at least 30 pixels whose pixel centres are at least 2 px inside the projected outline of the window's own face (pin, unit half, roof, top or tile). No window failed it.
6. **Paper path**: the wedge piece is left out (no W pin for the anchor).
7. **Scorer**: the registered `plate_a_score.sim.ts` takes one measured set; `plate_a_score_multi.sim.ts` (new) reuses its model, photons, seeds, scoring and `THRESH`, adds control 2 and per-observation outputs. Its verdict order is the registered one (controls first, then INCONCLUSIVE conditions, then the words).
8. A 3000-photon debug run of the primary set was looked at before the final run (clicks unchanged afterwards). The final numbers are at 200000 photons.
9. Checked by the coordinator with the sliced G-code: the black and white cores and pins are solid (100% infill labelled "sparse"); no print deviation.

## Set N (natural light): not measured

Set N is labelled above and the DNGs are in the repo, but no windows were read: the photos are mostly elevated or rear views (35 to 60 degrees, a different geometry from the registered F and T views), with soft edges and strong vignetting, and placing six corner clicks by eye per piece was not reliable enough to say anything about lighting. This needs the app's click tool with its overlay, or a corner-assist tool, run on 0020, 0027 to 0029 (wedge, top-down) and 0030 to 0034 (front, low angle) first. No robustness conclusion is drawn.

## Next steps

The leave-one-recipe-out fit (registered, script not written) is the next step. Given the failed controls, the photos should first be redone or re-registered: a retake with a clearly linear lamp or a strip beside the piece, and clicks placed in the app.

## Addendum (2026-12-06): set D re-processed after a decoder fix, controls only

**Set D re-processed after a decoder fix found while diagnosing set D's control failures: post hoc, not a fresh test set, exploratory; the registered outcome PRINT UNUSABLE stands.**

What changed: the app's DNG decoder skipped the required lens-vignetting opcode of the phone DNGs (OpcodeList3, FixVignetteRadial: gain 1.66 at r = 0.5 and 3.98 at the corners) and kept the 192 zero padding columns of the raw (ActiveArea 0,0,3024,4032 of 4224 columns). It now applies the opcode and crops to the ActiveArea (`app/src/lib/calibration/raw/dng.ts`, `docs/raw-photos.md`). Everything in the sections above was decoded without it: the K pin and W pin readings, the paper strips and the principal point (decoded image 1512 x 2112, now 1512 x 2016, so the image centre moved by 48 px in T). The frozen clicks are unchanged (ActiveArea starts at 0,0, so no click moves). The paper strips follow the erratum rule of `predictions.md` (plate mm, from the fitted camera, never by hand) instead of the hand-placed quads. Per-window readings of the re-processing: `data/measurements/plate_v3_A/D_vigfix/*.json` (measurement `app/sims/plate_a_measure.sim.ts` with `PAPER_RULE=1`); controls: `app/sims/plate_a_controls.sim.ts`, output `data/measurements/plate_v3_A/controls_D_vigfix.json`. **No dE00 and no class median was computed from the corrected readings, on purpose.** The controls code reproduces the old numbers from the old readings exactly (K/W 0.097 and 0.100; strips 22.1, 21.8, 12.8, 27.2, 11.0%; control 4 4.5% and 31.1%, n = 12).

Controls, primary photo set (T = APC_0011, A_F = APC_0014, B_F = APC_0017), as printed, before (RESULTS above) and after:

| Control                                | Before                                                            | After (decoder fixed, strips by the rule)                                                                                                                                                |
| -------------------------------------- | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1 K/W mean reading (<= 0.08)           | pinMid 0.097, pinTop 0.100                                        | pinMid 0.085, pinTop 0.094: **FAIL**                                                                                                                                                     |
| 2 usable pins                          | pass                                                              | pass                                                                                                                                                                                     |
| 3 paper strip within 3% of a line      | F A 22.1%, F B 21.8%, T A 12.8%, T B 27.2%, T C 11.0% (hand-made) | F A 33.2% (8 cells), F B 84.7% (8 cells), T A 4.3% (8 cells): **FAIL**; T B: **not evaluable, retake** (0 of 8 cells: all within 0.0 mm of the base of piece A); T C 1.7% (8 cells) pass |
| 4 W-pin neighbours (median 3%, max 7%) | median 4.5%, max 31.1% (n = 12)                                   | median 5.4%, max 9.0% (n = 12): fail                                                                                                                                                     |

Reading of the numbers (exploratory): the vignette explains most of the paper falloff in T (T A 12.8 to 4.3%, T C 11.0 to 1.7%, falloff max/min 1.35 to 1.15 and 1.26 to 1.04) and most of the outlier of control 4 (max 31.1 to 9.0%), but K/W stays above 0.08 (0.085 to 0.094, so black still reads brighter than 2x the bleed-coupon K pin) and control 4 still fails. T B has no evaluable strip: the strip in front of B lies where piece A stands in that photo. The two F strips are not trustworthy as a lighting measure: the strip is 6 mm deep on the bed at a grazing angle (about 1 px tall in APC_0017, with 9.5x brightest over dimmest in APC_0015; 150 pixels per cell with a spread of 0.2 to 0.7; about 10 px tall in APC_0014), which the rule does not guard against (see the limit stated in the erratum). The other frame sets read the same way (S1: K/W 0.179 and 0.087, F B 137.5%, T B not evaluable; S2: 0.168 and 0.094; S3: 0.085 and 0.086; T A 2.8% pass, T C 1.4% pass in S3; control 4 fails in all), in `controls_D_vigfix.json`.

Not all controls pass, so nothing further is reported. The registered outcome of set D, PRINT UNUSABLE (control failed; not a verdict), stands.
