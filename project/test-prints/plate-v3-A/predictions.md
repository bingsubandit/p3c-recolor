# Plate v3, geometry A': pre-registered predictions and scoring rule

- **Written:** 2026-12-05, **before any photo of this print exists** (no photo of it is in the repo; checked with `git log`). **Fresh test set: nothing in this file may be edited, and no threshold or fit setting may be changed, after the first photo is seen.** A later correction goes in a dated erratum at the end that changes no number written here.
- **Print:** `print/P3C calibration plate v3 A' (app export).3mf` (geometry A': 16 recipes in two 8-unit pieces of 127.2 mm, W pins 6 mm, K pins 3 mm, plus the wedge piece), instructions `print/PRINT-INSTRUCTIONS.md`, legend `legend.md`. Slot 4 = Overture OPAQUE black.
- **Model predicted with (the SHIPPED model, uncalibrated for this print):** `app/src/assets/model_cone.json` (sha256 `758ae24a42f12545caff49830ef4e60c23deb99a73b04d057ed1bb1c8c0a808b`) as v2 (`v1ToV2(modelFromJson(...))`, cavity interior, black model `patch` = the app's `DEFAULT_BLACK_MODEL`), the observation builder `buildObservationsV3` of the app, and the v2 kernel `predictObs`. This is what the app predicts before any calibration photo of this plate. The black patch is a known band-aid: it only touches recipes that mix K with a non-white partner (C95K5, M80K20, Y80K20, C40K10W50); no with/without comparison is made here.
- **Code and run:** kernel runs at app commit `3148bfb7a1d0e66ea860108dffd2f7060349252d` (`app/sims/plate_a_predict.sim.ts`, `app/sims/plateALib.ts`), GitHub Actions run `47457573693` (12 jobs: nominal camera and the alternative camera, 6 shards each, `sim.yml` on `main`). 138 unique (recipe, geometry) predictions per camera, **200000 photons per channel, two independent seeds (7 and 13), the value is the mean of the two**. Raw lines of the run: `predictions-raw/pred-lines.txt` (276 lines; `PMODE=merge` rebuilds `predictions.json` from them). The scorer is `app/sims/plate_a_score.sim.ts` (same model, seeds and photons; the constants in it are the thresholds below).
- **Camera used for the prediction:** nominal, as the print instructions ask: F camera level at wall height (elevation 0, `psiF = 0`), T camera straight down (`psiT = 0`). The score of the real photos uses the psi of the fitted camera, as the app does (measuring the geometry is not tuning); the predictions are then recomputed with the same code, seeds and photons. An alternative camera (F 10 degrees above the wall, T tilted 5 degrees) was also predicted: the shift is in the tables ("psi-alt"), median 0.03-0.46 dE00 per class, at most 1.71 (a roof), so the camera error is small next to the thresholds, except for roofs seen from the front.

## What is predicted (counts)

| Class                                                                               | Observations                                          | Ids                                                    |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------ |
| wall (3-wall face, F)                                                               | 16                                                    | `F:wall:i`                                             |
| roof (45 degree, F and T)                                                           | 32                                                    | `F:roofF:i`, `T:roofT:i`                               |
| top (flat, T)                                                                       | 16                                                    | `T:top:i`                                              |
| skin over K (F)                                                                     | 16                                                    | `F:skinK:i`                                            |
| skin over W (F)                                                                     | 16                                                    | `F:skinW:i`                                            |
| wedge (T, tiles 0.2, 0.4, 0.8, 1.6 mm over the K and W halves, 4 groups C, M, Y, W) | 32                                                    | `T:wedgeK:g:t`, `T:wedgeW:g:t`                         |
| pins (reference pins, 18 pins x 5 faces)                                            | 90 readings, 50 scored (interior pins, leave-one-out) | `F:pinLow\|pinMid\|pinRoofF:k`, `T:pinTop\|pinRoofT:k` |
| **Scored observations**                                                             | **128 + 50 pin checks**                               |                                                        |

Unit index i = 0..15 (A: 0-7, B: 8-15); recipes in `legend.md`. The bare wedge tiles (4 groups x 2 halves) are references, not scored. Values: `predictions.json` (per observation: sample, K and W reference predictions with their kernel sd, predicted q, noise floor, seed spread, alternative-camera shift) and the tables at the end of this file.

## Normalisation (exactly)

**Primary: the pin pair, as the app does it** (`buildObservationsV3`, `pinReference`, `obsResidual`, gamma = 1, sheen = 0, no fitted nuisance). For a unit patch of a height and orientation (wall -> `pinMid`, skins -> `pinLow`, roofF -> `pinRoofF`, top -> `pinTop`, roofT -> `pinRoofT`): the reference reading of each colour is the reading of the pins of that colour on the same piece, linearly interpolated in x to the middle of the unit between the nearest pins on either side (extrapolated from the two nearest on one side at a piece end, flagged). With the raw readings `x` (patch), `K`, `W` (references), per channel `q = (x - K) / (W - K)`, and the measured value on the model's footing is `v = RK + q (RW - RK)`, where `RK`, `RW` are the model's predictions of the K and W references of the same geometry. Predicted value: `Rx`, the model's prediction of the patch. **Score = dE00(Lab(Rx), Lab(v))**, Lab D65 from linear sRGB as `app/src/lib/color.ts` (channels floored at 1e-4 as the app does). Wedge tiles: references are the bare tiles of the same group (K half and W half, `T:wedgeK|wedgeW:g:0`).

**Secondary: the paper strip** (`app/src/lib/calibration/v3/paper.ts`, `paperNormalise`): every reading is divided by the paper reading at the same x along the piece (linear interpolation between the cells of the strip, 8 cells), then scaled per channel so the anchor reads its predicted value; anchor = the mean of the W pin readings of the photo's feature (`F:pinMid` for F, `T:pinTop` for T), predicted = the model's W reference value of that geometry. The score is then dE00(Lab(Rx), Lab(reading)) with no K/W pair. **Both are reported; the primary is the pin pair, the verdicts use the primary only.** The paper path is the fallback for sets without a usable black and white and a check on lighting; it cannot see anything the pins can not, except the smoothness of the light.

## Readout windows

As the app's `layout.ts`, `measure.ts` and `wedge.ts` define them (boxes in mm on the piece, projected through the camera fitted from the six clicks; the full list in `windows.json`). **The app has no pixel inset: its windows are mm boxes, so the "2 px from the edges" is applied here as an additional readability gate** (the rule of the bleed coupon analysis): an observation is _readable_ if its window has at least 30 pixels and every pixel centre lies at least 2 px inside its own part; unreadable ones are listed and left out of the statistics (never silently).

| Face                            | Box (mm)                                                                                                  | Statistic                                                  |
| ------------------------------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------- |
| wall                            | x 2 to 8.5 from the unit's left edge (6.5 wide), z 6 to 8                                                 | median                                                     |
| skin over K / over W            | the K (W) half of the unit minus 0.5 mm at the outer edge and 1 mm at the K\|W seam (3.75 wide), z 2 to 4 | median                                                     |
| roof F, roof T                  | x 2 to 8.5, the middle 40% of the 4 mm 45 degree slope                                                    | p30 (mean of the 10th to 50th luminance percentile pixels) |
| top                             | x 2 to 8.5, y 4.8 to 7.2 from the unit front                                                              | p30                                                        |
| pin low / mid (F)               | pin width minus 0.5 mm each side (W pin 5 mm, K pin 2 mm), z 2 to 4 / 6 to 8                              | median                                                     |
| pin roof F, pin roof T, pin top | same x range, as the unit's roof and top                                                                  | p30                                                        |
| wedge tile                      | the middle third of the 6 mm tile in x (2 mm), 1.7 to 4.0 mm from the K\|W edge on each half              | p30                                                        |

## Score and statistics to report

Per observation: dE00 as above. Summary statistics (median, p90 by linear interpolation of the sorted values, mean, n): overall; per class (wall, roof, top, skin over K, skin over W, wedge) and the pins separately (W pins and K pins, leave-one-out check below); per recipe (the 6 observations of a unit: wall, skin K, skin W, roof F, top, roof T; 16 recipes) and per wedge group. Every observation value is also listed. The pin check: for an interior pin (a same-colour and an opposite-colour pin on both sides) the reading of the pin is normalised with the pins of the same feature, same-colour pins on either side (not itself) interpolated in x and the opposite colour interpolated at its x, and compared with the model's reference of that pin (q = 1 for W, 0 for K): 30 W and 20 K checks.

## Expectations and thresholds (derived before any photo; **proposed by the implementing agent, for review by the lead before the print**)

**Noise floor.** Kernel noise of the prediction pipeline (from the kernel variance outputs, 400 noise draws per observation, reference noise included; 200000 photons, two seeds): median 0.06-0.12 dE00 per class (wall 0.08, roof 0.08, top 0.08, skin over K 0.12, skin over W 0.06, wedge 0.07), at most 0.21; seed-to-seed spread (one seed against the other) median 0.10-0.25, at most 0.70. This is negligible. The photo noise floor is **1.0 dE00** (assumed after pin normalisation, the value of the bleed coupon; the controls below guard it). Floor per observation = sqrt(1.0^2 + kernel^2), about 1.0.

**1D bias of the plate observations** (3D box simulation against the 1D kernel; `project/research/lateral-leakage.md`, normal set, with 3 to 5 mm pins): wall 0.5-1.7, skin over K <= 0.5, **skin over W 2.5-3.5** (red -16% for M and Y; about half from the K base 1 mm below the skin), top 0.2-0.9 (the topGeom defect is only fixed in part: allow 2.0), wedge <= 1 for 0.2-0.8 mm and 1.3-1.8 for 1.6 mm, W pins 6 mm 3.1 beside pure C (3D prediction of the bleed coupon A; the 6 mm pin is the A' width), K pins <= floor. No bias estimate exists for roofs (the 45 degree staircase): treated as the wall, and flagged as the weakest prediction.

**Explained band E_c** = sqrt(1.0^2 + upper bias^2): median dE00 per class that the photo floor and the known 1D bias explain with no error in the model itself: wall 2.0, roof 2.0, top 2.2, skin over K 1.2, **skin over W 3.6** (the stated tolerance for the known skin-over-W bias; range 2.7 to 3.6), wedge 2.1, W pin check 3.3, K pin check 1.5. The model error of the shipped model on a new print is not predictable from principles (earlier real-print numbers range from 3.3 to 11.0 depending on the normalisation), so the verdict below measures it against these bands.

**Controls (must hold, else the print is UNUSABLE: not a verdict):**

1. **K pins dark and clean:** mean linear reading of the K pins over the mean of the W pins of the same photo (pinMid in F, pinTop in T) <= 0.08. Predicted 0.027 (the model's K over W reference); the K pin of the bleed coupon read 0.036 raw, so 0.08 is 2x that.
2. **No clipping or crushing of the references:** at least 3 usable W pins and 3 usable K pins per piece and photo by the app's own filters (`refProblem`: not clipped above 5%, K not above 0.1 linear, W not crushed).
3. **Lighting evenness, paper strip:** after a straight line in x, the paper cells of every strip lie within 3% of the line (maximum). 3% in linear luminance is 1.1 dE00 at the white (L* 94), the photo floor; the interpolation of the references in x assumes a straight line, a falloff of 1.8x along the piece is fine if it is a line.
4. **White pin against its neighbours (W unit control):** A' has no bare W unit, so the white pins themselves stand in: for the interior W pins, |luminance of the pin / luminance of its two W neighbours interpolated - 1|, median <= 3% and maximum <= 7% over pinMid and pinTop. 7% = 3% lighting plus 4.3% (the mean luminance loss of a 6 mm W pin beside pure C, ratio 0.912 0.957 1.001 in the 3D prediction of the coupon). Failure of this one is **INCONCLUSIVE**, not UNUSABLE (dark neighbours may bleed more than that case).

**INCONCLUSIVE** (report the table as measured; do not tune): control 4 fails, or fewer than 100 of the 128 observations are readable, or one photo is missing.

**Verdict words** (primary normalisation, all readable observations, shipped-model predictions with the measured psi):

- **PRINT UNUSABLE:** control 1, 2 or 3 fails.
- **SHIPPED MODEL CONSISTENT WITH THE PLATE:** overall median <= 2.5 and every class median <= its E_c (no model error detectable above the geometry and photo floor).
- **SHIPPED MODEL MISFIT (classes):** overall median > 4.0, or any class median > 1.5 x E_c; the classes are named.
- **SHIPPED MODEL PARTLY OFF:** anything else (the classes above their band are named).

Reported, no threshold: p90 and mean, per-recipe medians, the pin checks (W pin median above 3.3 or K pin above 1.5 is reported as a bleed or lighting finding), the paper-strip scores, the readability list.

## The decision these inform

1. Whether the shipped model, with no fit to this print, predicts a fresh print within the geometry and photo floor (verdict words above), class by class. This is the baseline for the fit.
2. **Does the fit of the new photos reproduce held-out recipes?** No recipe is held out of the print by design (the plate is a fitting print), so the test is **leave-one-recipe-out inside the print**: 16 folds, each fit leaves out all six observations of one unit recipe (wall, skin K, skin W, roof F, top, roof T) and scores them with the fitted model; the wedge observations (solo C, M, Y, W) stay in every fold. Pre-registered pass ("FIT REPRODUCES HELD-OUT RECIPES"): the median over the 16 x 6 held-out observations <= 4.0 dE00 **and** p90 <= 8.0 **and** the median lower than the shipped-model prediction of the same observations (the fit must beat the shipped model). 4.0 = sqrt(3.3^2 + 1.0^2 + 1.7^2) with 3.3 the worst per-truth median of design f16 in the confirmatory re-score (`project/research/plate-v3-unit-design.md`, "Re-score result (Dec 5)"), 1.0 the photo floor, 1.7 the upper wall bias; 8.0 from the re-score's f16 p90 (mean 4.9, worst 9.7) with the photo floor. A fold that does not converge counts as a failure; three or more failed folds, or control failures, give INCONCLUSIVE. The leave-one-out folds share the print, the photos and the lighting, so they cannot see photo-session systematics: that is stated with the result.
3. **Locked sets used and their status.** This print is a fresh test set for the shipped-model prediction (1) and is fit data in (2); nothing else is fitted to it before (1) is scored. After the fit, the Prusa holdout may be scored **once**, as transfer to other filaments; that set is **not clean** for the muPrior rule (it influenced it: `docs/standing-rules.md`, evaluation protocol), and the calibration check print and the model test print are not clean either, so no clean external set exists: any such score is reported with that note. New prints are fresh sets only if their predictions are registered before their photos.

## Fit settings fixed in advance (do not tune after the photos)

App `fitv2` defaults at the commit of this file: 4000 estimator photons per prediction, at most 12 iterations, the final re-score at 3x the photons with independent seeds, default priors and nuisance parameters (gamma, sheen, gain, offset per photo), the observation set of the plate (128 observations, pin pairs as references). Black model: **`patch` (the app default) is the primary fit; the `physical` model is fitted as well and reported next to it** (no band-aid is silently chosen). Observation sigma (Lab units): the app's, wall and skins 1.2, roof 1.5, top and wedge 1.5, **except skin over W: sigma = 3.2 = sqrt(1.2^2 + 3.0^2)**, the 1.2 plus the middle (3.0) of the known 1D bias 2.5-3.5, decided here from the 3D simulation and applied in the scoring script by overriding `sigma` of the `skinW` observations (the app's builder is not changed by this registration). Photon count, seeds and iteration limit are those of the sims (`app/sims/plate_design_accept.mjs` family); no other setting is changed after the photos.

## Predictions

The numbers below are in `predictions.json` too (sha256 of the files in the commit message).

## Predicted value of every observation (shipped model, nominal camera)

Value = the sample on the model's footing (what the measured value is compared with after pair normalisation). Lab D65, hex; q = (sample - K ref) / (W ref - K ref), r g b. Floor = median kernel-noise dE00 of the prediction pipeline; spread = dE00 between the two seeds; psi-alt = dE00 shift when the camera is 10 deg above (F) / 5 deg tilted (T) instead of level.

### wall (16)

| Id        | Recipe    | psi | Lab, hex                   | q r g b              | floor | spread | psi-alt |
| --------- | --------- | --- | -------------------------- | -------------------- | ----- | ------ | ------- |
| F:wall:0  | C         | 0   | 55.79 -2.25 -40.61 #3E8ACC | 0.0325 0.28 0.6937   | 0.043 | 0.08   | 0.011   |
| F:wall:1  | C95K5     | 0   | 25.54 -0.55 -13.95 #2E3E51 | 0.0065 0.0309 0.0702 | 0.148 | 0.467  | 0.298   |
| F:wall:2  | M         | 0   | 45.72 48.6 -8.98 #B0467D   | 0.4953 0.0475 0.2145 | 0.048 | 0.07   | 0.098   |
| F:wall:3  | M80K20    | 0   | 18.12 2.41 -4.32 #2D2B32   | 0.0054 0.0031 0.0094 | 0.183 | 0.115  | 0.182   |
| F:wall:4  | Y         | 0   | 76.72 -8.44 60.32 #CFBF47  | 0.7268 0.5982 0.0461 | 0.044 | 0.213  | 0.049   |
| F:wall:5  | Y80K20    | 0   | 20.3 0.7 -4.49 #2F3137     | 0.0078 0.0103 0.017  | 0.206 | 0.229  | 0.293   |
| F:wall:6  | K10W90    | 0   | 54.17 2.9 -13.59 #7A8199   | 0.2106 0.2358 0.3513 | 0.128 | 0.421  | 0.036   |
| F:wall:7  | K40W60    | 0   | 37.39 1.96 -10.51 #525869  | 0.0765 0.0896 0.1391 | 0.147 | 0.521  | 0.142   |
| F:wall:8  | C40K10W50 | 0   | 33.83 1.2 -10.58 #485060   | 0.053 0.0688 0.1112  | 0.155 | 0.254  | 0.364   |
| F:wall:9  | M40Y10W50 | 0   | 63.65 29.04 12.43 #D28685  | 0.7498 0.2581 0.2537 | 0.067 | 0.292  | 0.765   |
| F:wall:10 | C25Y25W50 | 0   | 74.96 -29.97 34.1 #96C678  | 0.3402 0.6491 0.1955 | 0.045 | 0.151  | 0.424   |
| F:wall:11 | Y30W70    | 0   | 87.74 -11.82 46.91 #E4E081 | 0.913 0.8663 0.2337  | 0.038 | 0.107  | 0.049   |
| F:wall:12 | M5W95     | 0   | 85.24 12.77 -8.51 #E6CEE5  | 0.9335 0.7079 0.9126 | 0.051 | 0.08   | 0.04    |
| F:wall:13 | C25M25Y50 | 0   | 47.99 -3.43 23.8 #7A7249   | 0.2105 0.1765 0.0514 | 0.099 | 0.164  | 0.064   |
| F:wall:14 | C20M60Y20 | 0   | 40.77 16.43 8.29 #7E5653   | 0.2273 0.0847 0.0749 | 0.102 | 0.289  | 0.047   |
| F:wall:15 | C25M75    | 0   | 39.13 28.12 -26.32 #744C87 | 0.1866 0.0612 0.2622 | 0.063 | 0.128  | 0.104   |

### roof (32)

| Id         | Recipe    | psi | Lab, hex                   | q r g b              | floor | spread | psi-alt |
| ---------- | --------- | --- | -------------------------- | -------------------- | ----- | ------ | ------- |
| F:roofF:0  | C         | 45  | 55.21 -7.66 -31.49 #438BBA | 0.0419 0.28 0.555    | 0.058 | 0.086  | 0.877   |
| F:roofF:1  | C95K5     | 45  | 24.38 0.21 -13.22 #2E3B4E  | 0.0074 0.0268 0.06   | 0.162 | 0.446  | 0.45    |
| F:roofF:2  | M         | 45  | 44.91 42.75 -13.74 #A34C82 | 0.4122 0.06 0.2358   | 0.056 | 0.084  | 0.763   |
| F:roofF:3  | M80K20    | 45  | 16.63 2.23 -4.16 #2A282F   | 0.0022 0.001 0.0042  | 0.182 | 0.557  | 0.212   |
| F:roofF:4  | Y         | 45  | 71.71 -13.35 54.3 #B6B447  | 0.5369 0.5184 0.0457 | 0.05  | 0.167  | 0.587   |
| F:roofF:5  | Y80K20    | 45  | 17.85 1.37 -4.61 #2A2B32   | 0.0033 0.0045 0.0087 | 0.191 | 0.701  | 0.396   |
| F:roofF:6  | K10W90    | 45  | 63.86 1.69 -12.2 #939BB0   | 0.3222 0.3616 0.4874 | 0.12  | 0.417  | 1.306   |
| F:roofF:7  | K40W60    | 45  | 50.02 0.8 -10.33 #6F7788   | 0.1659 0.195 0.2643  | 0.14  | 0.439  | 1.71    |
| F:roofF:8  | C40K10W50 | 45  | 42.6 0.92 -9.95 #5D6575    | 0.1074 0.1288 0.1808 | 0.145 | 0.202  | 0.571   |
| F:roofF:9  | M40Y10W50 | 45  | 66.81 19.26 7.15 #C99696   | 0.6737 0.3356 0.3351 | 0.078 | 0.073  | 0.97    |
| F:roofF:10 | C25Y25W50 | 45  | 76.46 -23.27 25.67 #A2C78C | 0.4079 0.6551 0.283  | 0.05  | 0.083  | 0.408   |
| F:roofF:11 | Y30W70    | 45  | 85.47 -10.75 30.37 #D7DA9C | 0.7887 0.8047 0.3635 | 0.05  | 0.144  | 0.693   |
| F:roofF:12 | M5W95     | 45  | 85.98 6.75 -7.83 #DDD3E6   | 0.8444 0.7503 0.9086 | 0.069 | 0.13   | 0.403   |
| F:roofF:13 | C25M25Y50 | 45  | 51.29 -5.53 29.13 #827C48  | 0.2421 0.2125 0.0468 | 0.087 | 0.136  | 1.04    |
| F:roofF:14 | C20M60Y20 | 45  | 43.43 14.24 12.64 #845D52  | 0.252 0.1065 0.0716  | 0.1   | 0.16   | 0.991   |
| F:roofF:15 | C25M75    | 45  | 40.97 28.88 -25.26 #7B508A | 0.2139 0.0709 0.2738 | 0.059 | 0.086  | 0.736   |
| T:roofT:0  | C         | -45 | 53.51 -5.69 -32.98 #4186B8 | 0.0384 0.2555 0.5405 | 0.052 | 0.055  | 0.419   |
| T:roofT:1  | C95K5     | -45 | 22.57 1.65 -11.73 #2E3647  | 0.0083 0.0188 0.0457 | 0.14  | 0.453  | 0.158   |
| T:roofT:2  | M         | -45 | 43.76 40.45 -14.66 #9C4B81 | 0.3721 0.0589 0.229  | 0.055 | 0.068  | 0.352   |
| T:roofT:3  | M80K20    | -45 | 16.27 1.32 -3.37 #28282D   | 0.0006 0.0003 0.0018 | 0.172 | 0.574  | 0.024   |
| T:roofT:4  | Y         | -45 | 70.79 -14.44 53.19 #B1B247 | 0.504 0.5055 0.0456  | 0.051 | 0.157  | 0.251   |
| T:roofT:5  | Y80K20    | -45 | 16.48 1.29 -3.6 #28282E    | 0.0009 0.0009 0.0028 | 0.179 | 0.41   | 0.131   |
| T:roofT:6  | K10W90    | -45 | 64.47 1.59 -13.24 #939CB4  | 0.3237 0.371 0.5102  | 0.109 | 0.297  | 0.557   |
| T:roofT:7  | K40W60    | -45 | 52.59 1.02 -13.59 #737E95  | 0.1789 0.222 0.3248  | 0.128 | 0.37   | 0.805   |
| T:roofT:8  | C40K10W50 | -45 | 46.25 1.38 -13.65 #636E84  | 0.1258 0.1592 0.2453 | 0.153 | 0.339  | 0.752   |
| T:roofT:9  | M40Y10W50 | -45 | 69.44 17.71 4.07 #CC9EA3   | 0.6977 0.3806 0.4042 | 0.073 | 0.345  | 0.434   |
| T:roofT:10 | C25Y25W50 | -45 | 78.21 -21.48 21.98 #A8CC98 | 0.4427 0.6872 0.3424 | 0.055 | 0.191  | 0.428   |
| T:roofT:11 | Y30W70    | -45 | 86.21 -10.18 27.61 #D8DCA3 | 0.8015 0.8208 0.4052 | 0.053 | 0.246  | 0.416   |
| T:roofT:12 | M5W95     | -45 | 86.14 6.59 -7.86 #DDD4E6   | 0.8453 0.7544 0.9127 | 0.063 | 0.081  | 0.094   |
| T:roofT:13 | C25M25Y50 | -45 | 50.54 -6.44 27.49 #7E7A49  | 0.2241 0.2066 0.0492 | 0.08  | 0.342  | 0.466   |
| T:roofT:14 | C20M60Y20 | -45 | 42.6 12.62 11.25 #7F5D53   | 0.2295 0.1037 0.0722 | 0.108 | 0.316  | 0.5     |
| T:roofT:15 | C25M75    | -45 | 40.11 27.18 -25.65 #765089 | 0.1925 0.0691 0.2659 | 0.063 | 0.097  | 0.362   |

### top (16)

| Id       | Recipe    | psi | Lab, hex                   | q r g b              | floor | spread | psi-alt |
| -------- | --------- | --- | -------------------------- | -------------------- | ----- | ------ | ------- |
| T:top:0  | C         | 0   | 56.95 -5.1 -37.13 #428FC9  | 0.0387 0.3001 0.671  | 0.047 | 0.188  | 0.024   |
| T:top:1  | C95K5     | 0   | 19.81 2.09 -9.83 #2B303E   | 0.0032 0.0086 0.0284 | 0.149 | 0.6    | 0.056   |
| T:top:2  | M         | 0   | 45.96 48.82 -9.99 #B0477F  | 0.4981 0.0487 0.2244 | 0.045 | 0.122  | 0.016   |
| T:top:3  | M80K20    | 0   | 16.54 0.66 -2.06 #28292C   | 0.0001 0 0.0003      | 0.172 | 0.311  | 0.009   |
| T:top:4  | Y         | 0   | 76.15 -10.1 59.54 #CABF47  | 0.6885 0.5938 0.0463 | 0.047 | 0.052  | 0.02    |
| T:top:5  | Y80K20    | 0   | 16.55 0.68 -2.12 #28292C   | 0.0001 0.0001 0.0004 | 0.18  | 0.374  | 0.02    |
| T:top:6  | K10W90    | 0   | 65.61 1.21 -13.57 #95A0B7  | 0.3351 0.3923 0.5416 | 0.112 | 0.069  | 0.054   |
| T:top:7  | K40W60    | 0   | 55.67 0.75 -13.89 #7A869D  | 0.2068 0.2587 0.3762 | 0.128 | 0.287  | 0.03    |
| T:top:8  | C40K10W50 | 0   | 48.46 1.13 -13.73 #68738A  | 0.1418 0.1806 0.2756 | 0.137 | 0.192  | 0.061   |
| T:top:9  | M40Y10W50 | 0   | 69.99 22.12 4.21 #D59CA4   | 0.7754 0.374 0.4176  | 0.068 | 0.157  | 0.035   |
| T:top:10 | C25Y25W50 | 0   | 78.83 -22.93 20.62 #A5CE9C | 0.4296 0.7131 0.3695 | 0.051 | 0.078  | 0.025   |
| T:top:11 | Y30W70    | 0   | 88.54 -8.35 27.85 #E3E1A9  | 0.8986 0.8774 0.4462 | 0.049 | 0.077  | 0.029   |
| T:top:12 | M5W95     | 0   | 86.33 9.76 -7.61 #E5D2E7   | 0.915 0.7485 0.9254  | 0.059 | 0.029  | 0.033   |
| T:top:13 | C25M25Y50 | 0   | 50.51 -3.39 28.19 #837948  | 0.2473 0.2007 0.0474 | 0.087 | 0.104  | 0.009   |
| T:top:14 | C20M60Y20 | 0   | 42.42 17.16 14.31 #86594D  | 0.2628 0.0933 0.0604 | 0.094 | 0.11   | 0.067   |
| T:top:15 | C25M75    | 0   | 39.85 31.75 -25.65 #7D4B88 | 0.22 0.0582 0.2664   | 0.058 | 0.125  | 0.033   |

### skin over K (16)

| Id         | Recipe    | psi | Lab, hex                   | q r g b              | floor | spread | psi-alt |
| ---------- | --------- | --- | -------------------------- | -------------------- | ----- | ------ | ------- |
| F:skinK:0  | C         | 0   | 38.18 -4.87 -19.43 #395E79 | 0.0228 0.1067 0.1996 | 0.109 | 0.051  | 0.111   |
| F:skinK:1  | C95K5     | 0   | 24.82 -0.3 -13.47 #2D3C4F  | 0.006 0.0277 0.0643  | 0.158 | 0.143  | 0.178   |
| F:skinK:2  | M         | 0   | 33.42 19.42 -14.26 #634465 | 0.1234 0.0432 0.1277 | 0.083 | 0.088  | 0.101   |
| F:skinK:3  | M80K20    | 0   | 18.09 2.26 -4.36 #2D2B32   | 0.005 0.0031 0.0093  | 0.183 | 0.128  | 0.166   |
| F:skinK:4  | Y         | 0   | 48.56 -12.63 25.69 #6D7847 | 0.1603 0.1995 0.0461 | 0.088 | 0.247  | 0.189   |
| F:skinK:5  | Y80K20    | 0   | 20.25 0.67 -4.57 #2E3137   | 0.0075 0.0102 0.017  | 0.195 | 0.243  | 0.291   |
| F:skinK:6  | K10W90    | 0   | 53.98 2.74 -13.68 #798198  | 0.2068 0.234 0.3493  | 0.121 | 0.42   | 0.049   |
| F:skinK:7  | K40W60    | 0   | 37.39 1.95 -10.51 #525869  | 0.0764 0.0896 0.1391 | 0.161 | 0.519  | 0.141   |
| F:skinK:8  | C40K10W50 | 0   | 33.77 1.23 -10.6 #485060   | 0.0527 0.0685 0.1108 | 0.157 | 0.27   | 0.344   |
| F:skinK:9  | M40Y10W50 | 0   | 55.27 7 0.43 #918084       | 0.3159 0.233 0.2462  | 0.124 | 0.284  | 0.946   |
| F:skinK:10 | C25Y25W50 | 0   | 61.1 -15.19 15.44 #829A78  | 0.245 0.3621 0.1946  | 0.088 | 0.212  | 0.745   |
| F:skinK:11 | Y30W70    | 0   | 69.07 -11.8 21.68 #A2AE81  | 0.4117 0.4777 0.2336 | 0.077 | 0.27   | 0.372   |
| F:skinK:12 | M5W95     | 0   | 74.43 2.31 -11.79 #B1B7CD  | 0.5017 0.5369 0.6989 | 0.097 | 0.371  | 0.125   |
| F:skinK:13 | C25M25Y50 | 0   | 39.69 -6.79 12.34 #5A6049  | 0.0982 0.1141 0.0509 | 0.123 | 0.102  | 0.196   |
| F:skinK:14 | C20M60Y20 | 0   | 34.89 4.5 0.45 #5A5051     | 0.0964 0.0688 0.0702 | 0.149 | 0.473  | 0.216   |
| F:skinK:15 | C25M75    | 0   | 33.27 12.92 -17.38 #55486A | 0.0841 0.0521 0.1423 | 0.093 | 0.122  | 0.123   |

### skin over W (16)

| Id         | Recipe    | psi | Lab, hex                    | q r g b              | floor | spread | psi-alt |
| ---------- | --------- | --- | --------------------------- | -------------------- | ----- | ------ | ------- |
| F:skinW:0  | C         | 0   | 73.75 -14.74 -29.17 #67C0EA | 0.1376 0.6005 0.9568 | 0.036 | 0.017  | 0.016   |
| F:skinW:1  | C95K5     | 0   | 32.3 -1.87 -13.4 #3B4E61    | 0.0272 0.0644 0.1131 | 0.142 | 0.109  | 0.838   |
| F:skinW:2  | M         | 0   | 57.42 59.86 -15.54 #DE59A6  | 0.854 0.0922 0.4308  | 0.032 | 0.031  | 0.025   |
| F:skinW:3  | M80K20    | 0   | 18.39 2.95 -4.6 #2E2C33     | 0.007 0.0035 0.0108  | 0.163 | 0.154  | 0.323   |
| F:skinW:4  | Y         | 0   | 88.42 -13.02 72.98 #EEE247  | 1.004 0.8823 0.0461  | 0.026 | 0.034  | 0.016   |
| F:skinW:5  | Y80K20    | 0   | 20.62 0.68 -4.01 #303237    | 0.0092 0.0113 0.017  | 0.198 | 0.341  | 0.338   |
| F:skinW:6  | K10W90    | 0   | 54.62 3.29 -13.2 #7D8299    | 0.2205 0.2398 0.3542 | 0.123 | 0.434  | 0.056   |
| F:skinW:7  | K40W60    | 0   | 37.41 1.99 -10.48 #525869   | 0.0768 0.0897 0.1391 | 0.157 | 0.521  | 0.14    |
| F:skinW:8  | C40K10W50 | 0   | 34.27 1.2 -10.39 #4A5161    | 0.0557 0.0713 0.1136 | 0.158 | 0.356  | 0.422   |
| F:skinW:9  | M40Y10W50 | 0   | 68.89 30.9 17.58 #E6928A    | 0.9306 0.3166 0.2748 | 0.057 | 0.284  | 0.703   |
| F:skinW:10 | C25Y25W50 | 0   | 82.92 -30.82 44.13 #B0DC79  | 0.4989 0.8329 0.1988 | 0.035 | 0.108  | 0.255   |
| F:skinW:11 | Y30W70    | 0   | 90.98 -13.24 51.01 #EDEA81  | 0.9967 0.9573 0.2341 | 0.032 | 0.083  | 0.049   |
| F:skinW:12 | M5W95     | 0   | 88.77 9.25 -5.47 #ECD9E9    | 0.9905 0.8073 0.9521 | 0.047 | 0.014  | 0.069   |
| F:skinW:13 | C25M25Y50 | 0   | 63.97 -3.05 43.4 #AE9B4C    | 0.4832 0.3629 0.056  | 0.054 | 0.059  | 0.085   |
| F:skinW:14 | C20M60Y20 | 0   | 54.67 23.36 21.69 #B3735F   | 0.5217 0.1769 0.1064 | 0.072 | 0.112  | 0.23    |
| F:skinW:15 | C25M75    | 0   | 53.28 39.67 -29.44 #AA66B2  | 0.4601 0.1327 0.5075 | 0.044 | 0.013  | 0.08    |

### wedge (32)

| Id           | Recipe | psi | Lab, hex                    | q r g b              | floor | spread | psi-alt |
| ------------ | ------ | --- | --------------------------- | -------------------- | ----- | ------ | ------- |
| T:wedgeK:0:1 | C      | 0   | 30.64 -3.32 -13.42 #344B5D  | 0.0164 0.0596 0.103  | 0.141 | 0.64   | 0.09    |
| T:wedgeW:0:1 | C      | 0   | 80.54 -14.85 -18.63 #8FD1EA | 0.3238 0.7722 0.9761 | 0.041 | 0.059  | 0.005   |
| T:wedgeK:0:2 | C      | 0   | 37.65 -4.9 -18.84 #385C77   | 0.0235 0.1073 0.1942 | 0.106 | 0.184  | 0.007   |
| T:wedgeW:0:2 | C      | 0   | 73.26 -14.37 -28.34 #69BEE7 | 0.1519 0.6144 0.9485 | 0.04  | 0.058  | 0.017   |
| T:wedgeK:0:3 | C      | 0   | 45.05 -5.49 -26.01 #3B6F96  | 0.0284 0.1725 0.3406 | 0.073 | 0.339  | 0.018   |
| T:wedgeW:0:3 | C      | 0   | 64.35 -7.69 -39.28 #48A4E2  | 0.0548 0.433 0.8974  | 0.038 | 0.079  | 0.035   |
| T:wedgeK:0:4 | C      | 0   | 50.63 -3.28 -34.83 #3C7DB4  | 0.0298 0.2294 0.5254 | 0.052 | 0.211  | 0.029   |
| T:wedgeW:0:4 | C      | 0   | 56.78 1.88 -47.09 #3D8CDA   | 0.0312 0.2979 0.8298 | 0.037 | 0.13   | 0.017   |
| T:wedgeK:1:1 | M      | 0   | 28.65 10.16 -9.85 #4C3F53   | 0.0653 0.0343 0.0751 | 0.119 | 0.377  | 0.038   |
| T:wedgeW:1:1 | M      | 0   | 65.47 46.96 -19.24 #E07EC2  | 0.9225 0.232 0.6337  | 0.036 | 0.089  | 0.016   |
| T:wedgeK:1:2 | M      | 0   | 33.09 18.57 -13.77 #614464  | 0.1244 0.0447 0.125  | 0.082 | 0.228  | 0.044   |
| T:wedgeW:1:2 | M      | 0   | 56.9 57.64 -16.92 #D85AA7   | 0.8495 0.1012 0.4453 | 0.037 | 0.086  | 0.006   |
| T:wedgeK:1:3 | M      | 0   | 37.41 29.51 -15.96 #7A4672  | 0.2222 0.049 0.1767  | 0.068 | 0.202  | 0.04    |
| T:wedgeW:1:3 | M      | 0   | 50.96 57.8 -9.18 #CB488B    | 0.7333 0.0543 0.2843 | 0.041 | 0.182  | 0.027   |
| T:wedgeK:1:4 | M      | 0   | 41.33 39.2 -13.59 #944679   | 0.3498 0.0495 0.2022 | 0.056 | 0.18   | 0.04    |
| T:wedgeW:1:4 | M      | 0   | 47.35 51.76 -5.74 #BA467C   | 0.5977 0.0495 0.2144 | 0.045 | 0.167  | 0.025   |
| T:wedgeK:2:1 | Y      | 0   | 37.99 -8.03 11.19 #535D47   | 0.0837 0.1083 0.0472 | 0.126 | 0.174  | 0.038   |
| T:wedgeW:2:1 | Y      | 0   | 88.43 -16.55 72.68 #E7E447  | 0.9949 0.9395 0.0477 | 0.027 | 0.07   | 0.007   |
| T:wedgeK:2:2 | Y      | 0   | 47.85 -12.54 24.67 #6B7647  | 0.1609 0.2007 0.0472 | 0.087 | 0.156  | 0.071   |
| T:wedgeW:2:2 | Y      | 0   | 86.78 -14.05 71.12 #E6DE47  | 0.9847 0.8832 0.0472 | 0.031 | 0.049  | 0.022   |
| T:wedgeK:2:3 | Y      | 0   | 58.83 -14.98 38.78 #8A9347  | 0.2965 0.3386 0.0472 | 0.067 | 0.106  | 0.082   |
| T:wedgeW:2:3 | Y      | 0   | 83.95 -9.64 68.25 #E5D447   | 0.9672 0.7905 0.0472 | 0.034 | 0.064  | 0.039   |
| T:wedgeK:2:4 | Y      | 0   | 68.82 -13.65 50.92 #ACAD47  | 0.5003 0.4928 0.0472 | 0.059 | 0.024  | 0.059   |
| T:wedgeW:2:4 | Y      | 0   | 80.58 -4.08 64.8 #E3C747    | 0.9496 0.6867 0.0472 | 0.037 | 0.027  | 0.085   |
| T:wedgeK:3:1 | W      | 0   | 64.69 0.03 -13.1 #909EB4    | 0.3293 0.3983 0.5289 | 0.115 | 0.148  | 0.064   |
| T:wedgeW:3:1 | W      | 0   | 92.79 -0.39 -1.29 #E8EBED   | 1.0032 1.0048 1.0038 | 0.064 | 0.056  | 0.023   |
| T:wedgeK:3:2 | W      | 0   | 76.29 -0.7 -10.37 #B1BDCF   | 0.5308 0.6098 0.7343 | 0.102 | 0.076  | 0.021   |
| T:wedgeW:3:2 | W      | 0   | 92.93 -0.4 -1.24 #E9EBED    | 1.0072 1.0087 1.0067 | 0.072 | 0.06   | 0.015   |
| T:wedgeK:3:3 | W      | 0   | 85.25 -0.96 -6.67 #CDD6E1   | 0.7474 0.8116 0.8953 | 0.084 | 0.138  | 0.015   |
| T:wedgeW:3:3 | W      | 0   | 93.17 -0.46 -1.1 #E9ECED    | 1.0143 1.0161 1.0111 | 0.072 | 0.047  | 0.028   |
| T:wedgeK:3:4 | W      | 0   | 90.82 -0.8 -3.34 #E0E5EB    | 0.9211 0.9537 0.9866 | 0.078 | 0.081  | 0.004   |
| T:wedgeW:3:4 | W      | 0   | 93.54 -0.49 -0.81 #EBEDEE   | 1.0272 1.0267 1.0161 | 0.071 | 0.037  | 0.01    |

### pins (90 readings; leave-one-out scored where marked)

| Id            | Colour | Feature  | x (mm) | Predicted q | hex     | LOO scored |
| ------------- | ------ | -------- | ------ | ----------- | ------- | ---------- |
| F:pinLow:0    | W      | pinLow   | 68     | 1           | #EDEEEE | no         |
| F:pinMid:0    | W      | pinMid   | 68     | 1           | #EDEEEE | no         |
| F:pinRoofF:0  | W      | pinRoofF | 68     | 1           | #EEEFF0 | no         |
| T:pinTop:0    | W      | pinTop   | 68     | 1           | #EDEEEE | no         |
| T:pinRoofT:0  | W      | pinRoofT | 68     | 1           | #EEEFF0 | no         |
| F:pinLow:1    | K      | pinLow   | 83     | 0           | #28292B | no         |
| F:pinMid:1    | K      | pinMid   | 83     | 0           | #28292B | no         |
| F:pinRoofF:1  | K      | pinRoofF | 83     | 0           | #28272C | no         |
| T:pinTop:1    | K      | pinTop   | 83     | 0           | #28292C | no         |
| T:pinRoofT:1  | K      | pinRoofT | 83     | 0           | #27282C | no         |
| F:pinLow:2    | W      | pinLow   | 98     | 1           | #EDEEEE | yes        |
| F:pinMid:2    | W      | pinMid   | 98     | 1           | #EDEEEE | yes        |
| F:pinRoofF:2  | W      | pinRoofF | 98     | 1           | #EEEFF0 | yes        |
| T:pinTop:2    | W      | pinTop   | 98     | 1           | #EDEEEE | yes        |
| T:pinRoofT:2  | W      | pinRoofT | 98     | 1           | #EEEFF0 | yes        |
| F:pinLow:3    | K      | pinLow   | 113    | 0           | #28292B | yes        |
| F:pinMid:3    | K      | pinMid   | 113    | 0           | #28292B | yes        |
| F:pinRoofF:3  | K      | pinRoofF | 113    | 0           | #28272C | yes        |
| T:pinTop:3    | K      | pinTop   | 113    | 0           | #28292C | yes        |
| T:pinRoofT:3  | K      | pinRoofT | 113    | 0           | #27282C | yes        |
| F:pinLow:4    | W      | pinLow   | 128    | 1           | #EDEEEE | yes        |
| F:pinMid:4    | W      | pinMid   | 128    | 1           | #EDEEEE | yes        |
| F:pinRoofF:4  | W      | pinRoofF | 128    | 1           | #EEEFF0 | yes        |
| T:pinTop:4    | W      | pinTop   | 128    | 1           | #EDEEEE | yes        |
| T:pinRoofT:4  | W      | pinRoofT | 128    | 1           | #EEEFF0 | yes        |
| F:pinLow:5    | K      | pinLow   | 143    | 0           | #28292B | yes        |
| F:pinMid:5    | K      | pinMid   | 143    | 0           | #28292B | yes        |
| F:pinRoofF:5  | K      | pinRoofF | 143    | 0           | #28272C | yes        |
| T:pinTop:5    | K      | pinTop   | 143    | 0           | #28292C | yes        |
| T:pinRoofT:5  | K      | pinRoofT | 143    | 0           | #27282C | yes        |
| F:pinLow:6    | W      | pinLow   | 158    | 1           | #EDEEEE | yes        |
| F:pinMid:6    | W      | pinMid   | 158    | 1           | #EDEEEE | yes        |
| F:pinRoofF:6  | W      | pinRoofF | 158    | 1           | #EEEFF0 | yes        |
| T:pinTop:6    | W      | pinTop   | 158    | 1           | #EDEEEE | yes        |
| T:pinRoofT:6  | W      | pinRoofT | 158    | 1           | #EEEFF0 | yes        |
| F:pinLow:7    | K      | pinLow   | 173    | 0           | #28292B | no         |
| F:pinMid:7    | K      | pinMid   | 173    | 0           | #28292B | no         |
| F:pinRoofF:7  | K      | pinRoofF | 173    | 0           | #28272C | no         |
| T:pinTop:7    | K      | pinTop   | 173    | 0           | #28292C | no         |
| T:pinRoofT:7  | K      | pinRoofT | 173    | 0           | #27282C | no         |
| F:pinLow:8    | W      | pinLow   | 188    | 1           | #EDEEEE | no         |
| F:pinMid:8    | W      | pinMid   | 188    | 1           | #EDEEEE | no         |
| F:pinRoofF:8  | W      | pinRoofF | 188    | 1           | #EEEFF0 | no         |
| T:pinTop:8    | W      | pinTop   | 188    | 1           | #EDEEEE | no         |
| T:pinRoofT:8  | W      | pinRoofT | 188    | 1           | #EEEFF0 | no         |
| F:pinLow:9    | W      | pinLow   | 68     | 1           | #EDEEEE | no         |
| F:pinMid:9    | W      | pinMid   | 68     | 1           | #EDEEEE | no         |
| F:pinRoofF:9  | W      | pinRoofF | 68     | 1           | #EEEFF0 | no         |
| T:pinTop:9    | W      | pinTop   | 68     | 1           | #EDEEEE | no         |
| T:pinRoofT:9  | W      | pinRoofT | 68     | 1           | #EEEFF0 | no         |
| F:pinLow:10   | K      | pinLow   | 83     | 0           | #28292B | no         |
| F:pinMid:10   | K      | pinMid   | 83     | 0           | #28292B | no         |
| F:pinRoofF:10 | K      | pinRoofF | 83     | 0           | #28272C | no         |
| T:pinTop:10   | K      | pinTop   | 83     | 0           | #28292C | no         |
| T:pinRoofT:10 | K      | pinRoofT | 83     | 0           | #27282C | no         |
| F:pinLow:11   | W      | pinLow   | 98     | 1           | #EDEEEE | yes        |
| F:pinMid:11   | W      | pinMid   | 98     | 1           | #EDEEEE | yes        |
| F:pinRoofF:11 | W      | pinRoofF | 98     | 1           | #EEEFF0 | yes        |
| T:pinTop:11   | W      | pinTop   | 98     | 1           | #EDEEEE | yes        |
| T:pinRoofT:11 | W      | pinRoofT | 98     | 1           | #EEEFF0 | yes        |
| F:pinLow:12   | K      | pinLow   | 113    | 0           | #28292B | yes        |
| F:pinMid:12   | K      | pinMid   | 113    | 0           | #28292B | yes        |
| F:pinRoofF:12 | K      | pinRoofF | 113    | 0           | #28272C | yes        |
| T:pinTop:12   | K      | pinTop   | 113    | 0           | #28292C | yes        |
| T:pinRoofT:12 | K      | pinRoofT | 113    | 0           | #27282C | yes        |
| F:pinLow:13   | W      | pinLow   | 128    | 1           | #EDEEEE | yes        |
| F:pinMid:13   | W      | pinMid   | 128    | 1           | #EDEEEE | yes        |
| F:pinRoofF:13 | W      | pinRoofF | 128    | 1           | #EEEFF0 | yes        |
| T:pinTop:13   | W      | pinTop   | 128    | 1           | #EDEEEE | yes        |
| T:pinRoofT:13 | W      | pinRoofT | 128    | 1           | #EEEFF0 | yes        |
| F:pinLow:14   | K      | pinLow   | 143    | 0           | #28292B | yes        |
| F:pinMid:14   | K      | pinMid   | 143    | 0           | #28292B | yes        |
| F:pinRoofF:14 | K      | pinRoofF | 143    | 0           | #28272C | yes        |
| T:pinTop:14   | K      | pinTop   | 143    | 0           | #28292C | yes        |
| T:pinRoofT:14 | K      | pinRoofT | 143    | 0           | #27282C | yes        |
| F:pinLow:15   | W      | pinLow   | 158    | 1           | #EDEEEE | yes        |
| F:pinMid:15   | W      | pinMid   | 158    | 1           | #EDEEEE | yes        |
| F:pinRoofF:15 | W      | pinRoofF | 158    | 1           | #EEEFF0 | yes        |
| T:pinTop:15   | W      | pinTop   | 158    | 1           | #EDEEEE | yes        |
| T:pinRoofT:15 | W      | pinRoofT | 158    | 1           | #EEEFF0 | yes        |
| F:pinLow:16   | K      | pinLow   | 173    | 0           | #28292B | no         |
| F:pinMid:16   | K      | pinMid   | 173    | 0           | #28292B | no         |
| F:pinRoofF:16 | K      | pinRoofF | 173    | 0           | #28272C | no         |
| T:pinTop:16   | K      | pinTop   | 173    | 0           | #28292C | no         |
| T:pinRoofT:16 | K      | pinRoofT | 173    | 0           | #27282C | no         |
| F:pinLow:17   | W      | pinLow   | 188    | 1           | #EDEEEE | no         |
| F:pinMid:17   | W      | pinMid   | 188    | 1           | #EDEEEE | no         |
| F:pinRoofF:17 | W      | pinRoofF | 188    | 1           | #EEEFF0 | no         |
| T:pinTop:17   | W      | pinTop   | 188    | 1           | #EDEEEE | no         |
| T:pinRoofT:17 | W      | pinRoofT | 188    | 1           | #EEEFF0 | no         |

## Erratum of 2026-12-06: where the paper strip of control 3 lies (added after set D was scored)

No number, window, threshold or verdict word above is changed. The registration of control 3 did not say where the 8-cell paper strip lies (RESULTS.md, deviation 4: the strips for set D were placed by hand beside each piece). This erratum fixes the definition for every later reading of this print and for the print V scoring documents; the set D numbers already reported stand as reported, and the re-processing of set D under this rule is a separate, labelled addendum in RESULTS.md.

**Paper-strip rule.**

- The strip is defined in plate millimetres at z = 0. It runs in x from the centre of the first pin to the centre of the last pin of the piece (A and B: x = 68 to 188 mm), and in y from 8 to 14 mm in front of the base front edge (the camera side; piece base front edge y0, so y0 - 14 to y0 - 8), in both F and T. The wedge piece C has no pins: it uses the x range of its base (68 to 188 mm, the same as A and B).
- It is cut into 8 cells of equal length in x and projected with the camera fitted from the clicks of that piece and photo. It is never placed by hand.
- A cell is dropped when its projected quad comes within 2 mm of the projected base outline of any piece in the same photo (each piece projected with its own fitted camera; the outline is the base footprint at z = 0; the distance is measured in the z = 0 plane of the strip's piece). A cell that is clipped (more than 5% of its pixels) or has no pixels is dropped as well, as `readPaperStrip` does.
- Control 3 (3% of a straight line in x, unchanged) is evaluable for a strip only with at least 6 of its 8 cells. With fewer the strip is "not evaluable, retake", never a pass.

Known limit of the rule, stated here and not fixed: at a grazing camera elevation (the F photos, camera only slightly above wall height) a 6 mm deep strip on the bed projects to a few pixels (about 1 px tall in APC_0017), so the F strips carry few and unreliable pixels; the rule counts cells, not pixels. Whether to add a minimum pixel count or a deeper strip is a decision for the lead, not made here.
