# See-through test: registration of a second analysis with tiles of real size

**Status: REGISTERED 2026-12-28, before any photo or print result of 3C.2 exists.** It stands beside the frozen registration ([s3c-prereg-2026-12-24.md](s3c-prereg-2026-12-24.md)), which is unchanged. The frozen analysis stays the registered result. It is run, committed and reported first, whatever it says.

**Why.** The frozen model treats every tile as endless. The tiles are 20 mm wide and lie on 12 mm holes, so light leaves through their sides and beside the holes. In calculations the frozen model then reads too bright from behind, up to 7 dE for clear-3 (section "Checks"). That error comes from the geometry, not from the plastic.

## What is the same

The print, the nine photos, the marking and orientation checks, the readout, the noise floor, the retake rules, the fit pieces (1, 3, 4, 6), the held-out pieces (2, 5, 7; mixtures 8, 9, 10), the three fitted strengths, the loss (mean dE00 of 12 readings), the search (Nelder-Mead, two starts, same tolerance), the limits and the verdict function (`judge`). Cyan and white come from the same estimate and the same calibration as in H3.

## What changes: the model

Backward Monte Carlo of one tile (`app/src/lib/benchmark/s3cFinite.ts`).

| Input                        | Value                                            | Status                            |
| ---------------------------- | ------------------------------------------------ | --------------------------------- |
| Tile                         | 20 x 20 mm, thickness as designed (11: 22 x 20)  | design; printed size not measured |
| Mask                         | square window 12 mm, 0.8 mm deep                 | design                            |
| Reading                      | central 8 x 8 mm                                 | frozen readout                    |
| Diffuser reflectance r_d     | from photo 9                                     | measured                          |
| Boards                       | white 0.85, black 0.022, Lambert, endless        | assumed, as frozen                |
| Refractive index             | 1.459                                            | assumed, as frozen                |
| Scattering                   | isotropic, no colour; Blue and Orange as Clear   | assumed, as frozen                |
| Faces and sides              | smooth; light may leave and enter by the sides   | assumed                           |
| Air gap under the tile       | 0.05 mm                                          | assumed                           |
| Front light                  | even from the whole upper half space             | assumed, as frozen                |
| Mask, and the room behind it | black, no light back                             | assumed                           |
| Mixtures                     | sub-layers as sliced (colour below, Clear above) | as frozen                         |

There is one form only: smooth faces and an air gap (the frozen S1). The frozen analysis also tries S0. If it chooses S0, the two results differ in form as well as in size, and the report says so and shows the frozen S1 fit loss beside it.

**Fitted:** absorption and scattering of Clear, and one tint strength. Nothing else.

**Numbers, fixed now.** Pure pieces are read from `s3c-finite-tile/table.json`: 24 absorptions (0 to 4 /mm), 15 scatterings (0.004 to 5 /mm), 2,000,000 paths per scattering, seeds 1000 x (size number) + 100 x (background) + (scattering number); spline between them. Mixtures are traced directly with 1,000,000 paths, first seed 70,000. A fit that ends outside the table makes no prediction and counts as fail. File hashes: `s3c-finite-tile/SHA256SUMS`.

## Order

1. Frozen `STEP=h2` writes H2. Then `STEP=f2` of `app/sims/s3c_finite_run.sim.ts` fits the same readings and writes F2. **Both are committed together, before any held-out piece is read.**
2. Frozen H3, then `STEP=f3`; both committed together.
3. Frozen `STEP=score`. Then `STEP=score` of the finite run, which needs the frozen score file and the commits that hold the predictions, and refuses to run otherwise.
4. The report gives the frozen verdicts first, then the finite ones, then the row of the table below. Nothing is refitted and no assumption above is changed after a held-out reading is seen. If the frozen score waits for stage 2 (mixtures), so does this one.

## What follows

Per family (pure; mixtures). Limits as frozen: colour median 5 and p90 8, transmission median 5, contrast median 5.

| Frozen | Finite | Reading                                                                                  | The app then uses                                                                                                                                                                                                                                           |
| ------ | ------ | ---------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| pass   | pass   | Both models describe these tiles. Which is closer is reported, not decided               | The registered form and strengths, as the frozen rule says                                                                                                                                                                                                  |
| pass   | fail   | An assumption of the finite model is wrong (sides, gap, light)                           | The registered form and strengths. The finite model is not used, also not for the calibration card, until explained                                                                                                                                         |
| fail   | pass   | The failure is explained by the tile's size. It is **not** a pass of the registered test | The gate stays open. The finite strengths, with smooth faces, are the "one bounded fix" of the frozen retry rule: the app may use them, labelled unverified, and the reprint of that family (new thicknesses or doses) tests them. No second fix after that |
| fail   | fail   | Size does not explain it; the material model or the readings are wrong                   | The gate stays open. The app keeps its present estimate, labelled unverified. The finite model is not the fix; another one is chosen, then the reprint                                                                                                      |

The strengths come from the pure pieces, so the pure row decides which strengths the app uses. The mixture row decides only what is said about mixtures. "Cannot be verified" and "incomplete" depend on the readings alone and so hold for both analyses: no row applies, and the frozen retake rules do.

Two analyses give two chances to pass. That is why the finite one can never close the gate on this print.

## Checks made before registering

All synthetic. Scripts and outputs: `s3c-finite-tile/` (`wide_check.py`, `cycles_check.py`, `summary.py`), `app/sims/s3c_finite_*.sim.ts`.

1. **Wide limit.** 15 values of an endless tile against the exact slab solution (`transparent-calibration/optics.py`): largest difference 1.8 standard errors, 0.0005 in value. The app's own slab solver, which the frozen analysis uses, lies up to 0.003 below the exact value from behind; that is small against the limits.
2. **Independent calculation.** Two tiles of 20 mm (3 mm thick with scattering 0.14, 6 mm with 0.5) over white, over black and from behind, rendered with Blender Cycles: six values, all within 0.0003 and 1.2 standard errors.
3. **Recovery.** Planted tiles, traced with other seeds, were photographed synthetically, read by the frozen readout and fitted. The criterion was written into the script before the first run: every family passes and no held-out pure value is more than 2.8 dE00 off. **Met**, in all 15 sessions.

Worst error of a held-out value against the planted truth, dE00 (three sessions each; absorption 0.02 /mm, tint 1.3):

| Planted scattering, /mm | Finite, pure | Finite, mixtures | Frozen, pure | Frozen, mixtures | Frozen verdicts (pure, mixtures) |
| ----------------------- | ------------ | ---------------- | ------------ | ---------------- | -------------------------------- |
| 0.03                    | 0.07         | 0.29             | 1.8          | 8.3              | pass, **fail**                   |
| 0.14                    | 0.18         | 0.37             | 4.2          | 7.7              | pass, **fail**                   |
| 0.45                    | 0.43         | 0.43             | 7.1          | 6.6              | pass, pass                       |
| 0.86                    | 0.42         | 0.35             | 4.5          | 2.9              | pass, pass                       |
| 1.5                     | 0.32         | 0.93             | 3.3          | 2.9              | pass, pass                       |

The finite fit returns the scattering within 1 %. **Expect this:** with a clear or slightly hazy Clear, the frozen mixtures fail from behind (median 5.4 to 5.6, limit 5) even if the plastic behaves exactly as modelled.

4. **Broken assumptions** (scattering 0.14 and 0.86; they decide nothing). Ridged sides, a rough underside, and a gap of 0.01 or 0.2 mm (gaps at 0.14 only) change the worst pure error to at most 0.6 and all families still pass. The one that matters is light at the sides. If black neighbours touched the tiles, the worst pure error would be 3.6 and the worst mixture 6.4 at 0.14 (frozen: 2.6 and 3.6), still passing.

## Photos

No change, and no optional extra. With the board photos taken twice as often, the errors in the table above change by at most 0.04 dE. The photo noise is not the limit here.

## Not checked

Real photos. Printed size, gap, side ridges and evenness of the light on the real pieces. The edge of the board and neighbouring tiles (only the extreme "black neighbours" was calculated). Forward scattering. The grey-card sensitivity of the frozen score is not repeated for this analysis.

The finite runner was never run on a real DNG photo; the rehearsal uses synthetic images and calls the same steps directly. (Dec 29: it has run to the end on synthetic DNG files, see Amendment 2 below.)

**Found in the frozen runner, not changed here.** `app/sims/s3c_plate_run.sim.ts` (lines 71, 85, 147) uses the result of `decodeDngPhoto` as the image, but that function returns `{ image, warnings }`. On real photos `preview`, `overlay`, `read`, `h2` and `score` therefore stop with an error; checked with a stub, no photo. No wrong number can come out, but the frozen file needs a one-word fix (`.image`) by its own amendment before the photos are read. No rule, reading or prediction depends on it.

**Fixed on Dec 29, before any photo,** by [Amendment 2](s3c-prereg-2026-12-24.md) of the frozen registration. Nothing in this registration or its hashed files changed.

## Amendment, 2026-12-30 (before any print or photo): two hashed files, the grey card's reference

**Why.** [Amendment 3](s3c-prereg-2026-12-24.md) of the frozen registration replaces the assumed 18 % of the grey card by the maker's patch 1E and adds a surface-gloss term to the uncertainty of the white board.

**What changed.** Two files listed in `s3c-finite-tile/SHA256SUMS`, which now holds the new values. In `s3cPlateReadout.ts`: the grey reference (`R_GREY`) and the comment on what the grey corners mark. In `s3cScore.ts`: the uncertainty of the white board and its comment.

| File                                             | sha256 before                                                      | sha256 after                                                       |
| ------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------ |
| `app/src/lib/calibration/s3c/s3cPlateReadout.ts` | `1f23a8c8301a9ebe0d92c98acca6f3560055b2a7f42534ba4b4231411400ea41` | `9f3005854f75ad05a11860022acde7a7c2a4c53afafedd6e704829a732d5b0db` |
| `app/src/lib/benchmark/s3cScore.ts`              | `daec0cc4809b173dc6a14e7413cc552b4952359b47d131f70c565598efd7b4a0` | `b8ccbcf998843e3778c7d57f81882b3d8bccf4f6bd556c8a188636f325e9343d` |

Not in that list: the frozen runner `app/sims/s3c_plate_run.sim.ts` now prints "grey card not read" when the score has no white-board sensitivity (before: `ef248c971e0ad2ff44f231734245e46a52b674a9161fe2a334536c2bf5c936f2`, after: `1251f3de7239ecc4d5c60c6e5e95fa04fa15d45ce23c49fb7e7a270a5532d22e`). The synthetic photos (`s3cPlateSynth.ts`) now draw the card as patch 1E.

**What did not change.** The finite-tile analysis: its model, table, fit, predictions, verdicts and outcome. On the same synthetic session, before and after, the readings of the pieces, F2, F3, the finite score, H1, H2 and the registered score without the white-board sensitivity are byte-identical, and so is the output of the finite-tile rehearsal. `predictions-H1.json` is byte-identical.
