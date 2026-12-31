# Flat top print: photo readout freeze (2026-12-23)

The code section 7 of `PREREGISTRATION-2026-12-23.md` asks for, written before any photo or click file of this print existed in the project. None was opened, no sealed file was opened, and the Dec 13 card enters only through the frozen predictions.

_2026-12-31: code removed from main Dec 31; run it from commit 6855e68f._

## Open before scoring: resolved (2026-12-24, AMENDMENT1 below)

The orientation check registered in section 5 did not catch a start at the opposite corner: its test is a raw mean at most 0.1 (`MAX_NUB_BLACK`), and with the print half turned the three free cells land on tiles with 15 to 35 % black, which pass it too. In the rehearsal of 2026-12-23 all 120 photos marked that way passed, and the card arm then came out as F1 fail in 39 of 39 complete runs (median error 36.9). The lead decided AMENDMENT1 before any photo or click file of this print existed.

## Frozen files (also in `SHA256SUMS`)

| File                                           | sha256                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `predictions.json`                             | `621c538438fdff102776040246c230813b2542f2b40a5e4d6544feea979f066e` |
| `app/src/lib/calibration/tops/flatReadout.ts`  | `e235302bffd40d814cd135c42d81f76650259d1ffd486aa673e1ad8a90bfe2ae` |
| `app/src/lib/calibration/tops/flatOptics.ts`   | `64ad44ce322c82a2e19c7246f34c6bdab8209344f4b98676c5fcdcdca1c160be` |
| `app/src/lib/calibration/tops/flatLayout.json` | `dbb750135fe736525a6521c642e15cc0ca8a3a83ab2a0ade876bf502f13e96aa` |
| `app/src/lib/calibration/tops/topsReadout.ts`  | `2aa9579c62d96b10a2bb99ac964e4349e4c6ff989f82a61937e317c78a2e4088` |

The runner (`app/src/lib/calibration/tops/flatScore.ts`, `topsScore.ts`, `app/sims/s3b_flat_tops_score.sim.ts`) and these notes must be committed and unmodified in a real run. The called code (`guards.ts`, `measure.ts`, `cardMeasure.ts`, `v3/windowGuards.ts`, `v3/sample.ts`, `color.ts`, the DNG decoder, the light model used by the albedo solve) is as committed with this file.

## Readings of the registered text where it is silent

- A window's face, for G3 and the AMENDMENT1 inset, is its own patch: the tile, the white strip, the black line. Its corners are projections of the plate fit, and `u` is `windowCornerU` of that fit.
- The two tiles beside one white strip in one row share that strip's window: 21 tile, 21 black and 16 white windows, 58 per photo. 58 is the window count of the multiple-test limits.
- An orientation window is a tile window (3 mm from every edge, AMENDMENT1 inset); only its mean is read, no guard. A photo that fails the orientation check gives no window.

The lead confirmed these readings on 2026-12-24.

- F3 needs the single-filament tiles only when the median error is above the gate. After the reshoots are stopped, a missing single filament therefore leaves "no top print" decidable and nothing else.

## Not built

Two items of "Reported, no decision" (they enter no decision):

- The measured wall of C35M35Y30 from the Dec 13 card. It needs the card's readings, which this work did not open.
- F2 with every colour relative to that method's own white. The frozen predictions hold the adding-doubling white, not the 10 degree entry's white of either arm.

## Running it

1. `git lfs pull --include="project/test-prints/s3b-flat-tops"` (the 3MF is in `SHA256SUMS`).
2. Manifest beside the DNGs and click files, one entry per photo, reshoots simply as further entries: `{"schema":"s3b-flat-tops-manifest-v1","captures":[{"photo":"a.dng","clicks":"flat_a.clicks.json"}]}`
3. From `app/`: `MANIFEST=... npx vitest run -c sims/vitest.sims.config.ts sims/s3b_flat_tops_score.sim.ts`. An incomplete run is handled as in AMENDMENT2 of the ramp print; `STOP_RESHOOTS=1` only after the lead has stopped the reshoots.

On a real photo G4 is slow (its cost grows with the square of the pixel count): expect several minutes per photo (**estimate**).

## Marking

`?dev`, "Flat tops print": 4 corners in two rounds (the first round's marks are hidden in the second), the outlines, "Looks right", one `flat_<photo>.clicks.json`. See AMENDMENT1 for the start corner and the geometry guard.

## Rehearsal (synthetic renders)

`app/sims/s3b_flat_tops_rehearsal.sim.ts`, Actions run 51453423177, 40 repeats of three photos per world (as drawn, half turned, quarter turned), 900 px photos (about 8 px/mm), 1 px click noise unless said.

| World                                                   | Complete | Outcome among the complete runs                  |
| ------------------------------------------------------- | -------- | ------------------------------------------------ |
| card: adding-doubling true                              | 32 of 40 | card F1 pass, F2 AD, F3 no top print             |
| card: 10 degree entry true                              | 37       | card F2 10 degree; F3 "C, M, Y tiles" 37         |
| estimate: adding-doubling true                          | 36       | estimate F1 pass, F2 AD                          |
| estimate: 10 degree entry true                          | 40       | estimate F2 10 degree                            |
| card: halfway between the previews                      | 39       | F2 10 degree                                     |
| F3, tiles cure (CMY albedo x 0.85)                      | 40       | F3 "C, M, Y tiles", median error 7.23, then 0.00 |
| F3, not cured (mixes x 0.6)                             | 39       | F3 not cured, median error 9.04, then 9.04       |
| sheen, photo 2 uniformly +0.03                          | 34       | as planted                                       |
| sheen, soft spot on photo 2                             | 38       | as planted                                       |
| light falling 26 % across the photo, with the half turn | 38       | as planted                                       |
| adding-doubling true, 3 px click noise                  | 2        | most runs: black lines narrow (reshoot)          |

Incomplete runs at 1 px are nearly all a black line that misses G3 by the conversion of the inset to mm (the shortfall AMENDMENT4 describes; repeated clicks keep AMENDMENT1 as frozen): a reshoot. Plan for more than three photos.

The orientation outcomes of the 2026-12-23 rehearsal are those of the old rule; see AMENDMENT1.

# AMENDMENT1 (2026-12-24, decided by the lead before any photo or click file of this print existed)

## Changes

1. **Orientation check.** A photo passes when (a) the corners run clockwise in the photo, (b) each of the three free cells passes the registered black reference test, and (c) the raw mean linear light (mean of the three channels, in the window) summed over the three free cells is lower than the sum over the three places they would take under a half turn about the plate centre (tiles r1c3, r1c2, r1c1). (c) has no threshold. Reason: the free cells are black filament alone, the opposite tiles are the same black diluted with 65 to 85 % of lighter filaments, so with the print the right way round the free cells are the darker group; a start at the opposite corner swaps the groups. (a) was added by the implementer: a top view cannot be mirrored, and corners clicked the other way round mirror the plate, which (b) and (c) can miss.
2. **Start corner.** After the first four clicks the marking page tests the four cyclic numberings with this check. If exactly one passes, it renumbers the clicks and turns the drawing, so any corner may be the start, going clockwise. Otherwise the drawing is turned by hand and the refusal stays. The click file records the final numbering (its points) and `renumbered`, the number of corners the clicks were moved on. The runner applies the check itself and ignores `renumbered`.
3. **Geometry guard on the page.** After the eighth click the page computes from the clicks alone (no pixel) whether every window keeps area under the AMENDMENT1 inset and meets G3, with the code the runner uses, and says "Good" or "Mark this photo again". The repeated marking replaces the earlier click file of that photo; the choice depends on geometry alone, no colour and no prediction.
4. **Runner.** A real run also requires every frozen file's verified hash to be named in this amendment.

## Frozen files

| File                                           | sha256                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------ |
| `predictions.json`                             | `621c538438fdff102776040246c230813b2542f2b40a5e4d6544feea979f066e` |
| `app/src/lib/calibration/tops/flatReadout.ts`  | `a0f7cb1c4d4b74af9ce6e383a71fa527b0591ca7cc70b99c85f3d37c1944674f` |
| `app/src/lib/calibration/tops/flatOptics.ts`   | `64ad44ce322c82a2e19c7246f34c6bdab8209344f4b98676c5fcdcdca1c160be` |
| `app/src/lib/calibration/tops/flatLayout.json` | `dbb750135fe736525a6521c642e15cc0ca8a3a83ab2a0ade876bf502f13e96aa` |
| `app/src/lib/calibration/tops/topsReadout.ts`  | `2aa9579c62d96b10a2bb99ac964e4349e4c6ff989f82a61937e317c78a2e4088` |
| `project/research/s3b-flat-tops/layout.json`   | `dbb750135fe736525a6521c642e15cc0ca8a3a83ab2a0ade876bf502f13e96aa` |

## Rehearsal of the orientation check

`app/sims/s3b_flat_tops_orientation.sim.ts`, `REPEATS=60`, 900 px renders, planted colours of both previews of both arms, print as drawn, half turned and quarter turned. Each cell: right markings refused (of 60) / wrong markings passed (of 420: the three other clockwise starts and four anticlockwise ones). The same at 1 and at 3 px click noise.

| Light                                            | Right refused | Wrong passed         |
| ------------------------------------------------ | ------------- | -------------------- |
| even                                             | 0             | 0                    |
| uniform sheen +0.03                              | 0             | 0                    |
| uniform sheen +0.1                               | 60            | 0                    |
| soft spot on the free cells, +0.01               | 0             | 0                    |
| soft spot on the free cells, +0.03               | 60            | 60 (all half turned) |
| soft spot on the free cells, +0.08               | 60            | 60 (all half turned) |
| 26 % gradient along the plate, either direction  | 0             | 0                    |
| 26 % gradient across the plate, either direction | 0             | 0                    |

**What the check does not cover.** A sheen is in raw linear light (white strips about 0.7). Under a local sheen on the free cells of +0.03 or more, the group at the opposite places is the darker one: a right marking is refused and a half-turned one passes, and the page's renumbering after four clicks would then pick the half turn. The runner applies the same rule and does not see it either. What does show it is the page's confirmation step: the crosses of the free cells then lie on coloured tiles. Such a marking is to be rejected and the photo retaken.

Geometry guard at the 2400 px both the page and the runner decode to, 200 markings each: asked to mark again 3 at 1 px click noise, 1 at 3 px, 93 at 6 px, 189 at 10 px. A window shrunk to exactly the needed margin can fail G3 by rounding in a perfectly head-on, square picture (seen with identical synthetic rounds); the frozen code is unchanged.

## Procedure note (2026-12-24, lead, before any photo or click file)

The added rule that the corners run clockwise in the photo is confirmed.

Known limit of AMENDMENT1: a shine that covers only the three free cells can make the right orientation fail and the half turn pass. Before the scoring run, someone who has not seen any reading looks at each photo with its outlines and checks one thing: the three crosses lie on the three black cells. A photo that fails is marked again or left out before scoring. The result is written per photo in the manifest's folder. No colour is read in this step, and no frozen file changes.

# AMENDMENT2 (2026-12-24): the corners are marked from the photo, and all nine photos enter

**Known when this was written.** Nine photos (APC_0066 to APC_0074, iPhone 16, daylight, white paper, the print turned between the shots) have reached the project. The lead has seen them as pictures, knows that the print matches the layout and that the tiles with black look dark. No colour was measured and no prediction compared. The implementer has not looked at them: from the DNGs only the metadata (size, orientation, opcode names) was read, and the pixels were decoded once to check that the copies below equal the originals. No click file exists, no `scores.json`. The marking code had run on synthetic renders only. No frozen file, threshold, window, guard, criterion or prediction changes.

## 1. All nine photos

All nine go into the manifest, in capture order; none is chosen or left out by hand. This is the registered rule (AMENDMENT2 of the ramp print: a window's value is the mean of all its captures that pass, at least 3). The detectable differences stay those of k = 3.

## 2. Marking from the photo

The owner asked (Dec 24) that the alignment is done here, not on the marking page. `flatAutoMark.ts` replaces the two rounds of clicks by two estimates of each outer strip corner from the image (its header states the method and where each number comes from):

- the outer edges of the two outer white strips (long side of each; the two short sides of both strips pooled per end of the plate, collinear in the design) as sub-pixel edge points (peak of a derivative of Gaussian, sigma 1 px, parabola), orthogonal regression with Tukey weights, in lens-corrected coordinates; corners are the intersections, in the photo's raw pixels;
- **two rounds:** every edge segment is split into its two contiguous halves (neighbouring edge points are correlated, so interleaved halves would understate the error). Round 1 is the fit of all points plus half the difference of the two half fits, round 2 minus half. Their difference is the difference of two disjoint halves, which `clickSigma` reads as before; their mean is the fit of all points, which is closer to the truth than the mean of two half fits (each of those extrapolates);
- corners clockwise in the photo; the start corner by AMENDMENT1's check, unchanged.

The click file has the page's format plus `method`. The copies are stripped of GPS and personal metadata; their decoded pixels and lens data equal the originals' (checked), and the click files name the copies' hashes. These DNGs carry no lens warp (only vignetting), so there is none to correct in the line fit.

**Guards and confirmation.** The orientation check and the geometry guard are run as registered. No photo is marked again or corrected by hand: the marking is deterministic. A photo that fails is reported, keeps its click file and stays in the manifest; the frozen G3 drops its narrow windows. `overlayConfirmed` is false until the lead has looked at the overlays (procedure note above: the crosses on the three black cells, the outlines on the edges); it is then set by running the same code again with `CONFIRMED=1`.

## 3. Validation on synthetic photos

`app/sims/s3b_flat_tops_automark.sim.ts`, `REPEATS=240 SEED=20000` (seeds not used while choosing the split): 2016 x 1512 px, any turn, camera shift, plate 55 to 68 % of the short side, blur 0.5 to 2.5 px, 26 % light gradient in two of three, strip edges wandering 0.02 to 0.1 mm (standard deviation) over 0.4 to 3 mm in three of four, lens distortion in every other one. 240 of 240 marked. "Made" is the rms error per coordinate of the mean of the rounds, "reported" the rms `sigmaMean`, both px.

| Set                  | Photos | Made  | Reported | Made / reported |
| -------------------- | ------ | ----- | -------- | --------------- |
| all                  | 240    | 0.250 | 0.323    | 0.78            |
| smooth edges         | 60     | 0.008 | 0.010    | 0.76            |
| rough edges          | 180    | 0.289 | 0.373    | 0.78            |
| wander under 1 mm    | 36     | 0.173 | 0.242    | 0.71            |
| wander 1 to 2 mm     | 83     | 0.284 | 0.381    | 0.74            |
| wander 2 to 3 mm     | 61     | 0.345 | 0.421    | 0.82            |
| with lens distortion | 120    | 0.303 | 0.381    | 0.79            |
| blur over 1.5 px     | 126    | 0.253 | 0.344    | 0.74            |

Worst corner of a photo: median 0.33 px, 95th percentile 1.11, largest 1.94. In 11 of 240 photos one corner is off by more than z x `sigmaMean` (z 3.52), which per photo rests on 8 coordinate differences, as with clicks. An error that shifts a whole printed edge (strip printed wider than drawn) is in neither number, as with clicks.

**Geometry guard.** 96 of the 240 synthetic photos have at least one window short of G3: a black line, by the conversion of the inset to mm (the shortfall the rehearsal section describes; here often under 0.001 px). The frozen rule is unchanged, so such a window is lost in that photo. A tile needs 3 passing captures of nine.

# AMENDMENT3 (2026-12-24): a new orientation check, before the photos are marked again

## Known when this was written

The nine photos had been marked once under AMENDMENT2 (commit 188ef2a1). The lead looked at all nine overlays and the implementer at the same pictures: the outlines sit on the edges everywhere, but **the numbering of APC_0066 to APC_0070 is turned by half a turn**; 0071 to 0074 are right. This shows without any reading: the three free cells share their row with Y100 (r6c1), and in the five turned photos the crosses lie in the opposite row. All nine had passed the orientation check of AMENDMENT1 (and its one-numbering test). So which five are turned was known when the rule below was written. The tiles have been seen by eye in the pictures. No tile was measured, no prediction was compared, the scorer has not run on a real photo, and `overlayConfirmed` was never set.

**Cause.** The old check compares the free cells with the places they swap with under a half turn, r1c1 to r1c3. These are mixes with black, in the print nearly as dark as black, so a little sheen decides the comparison. The 2026-12-23 and -24 rehearsals painted those tiles from the previews and did not show it. **The procedure note above ("the three crosses lie on the three black cells") cannot see a half turn either**, because both ends look black. It is replaced by: the overlay writes a "Y" in the cell the marking takes for Y100, and that must be the yellow tile.

## The rule (`flatOrientation.ts`)

From the layout alone; no predicted value, no measured value of this print, no tuned threshold; the same for both arms. A start passes when all hold:

1. the corners run clockwise in the photo;
2. the sides 1 to 2 and 3 to 4 are together longer than the other two (82 mm against 70 mm): a quarter turn is excluded by geometry, short of a camera tilt of 31 degrees;
3. each pure filament tile is lighter than the tile it swaps places with under a half turn, in one channel, by more than 1.645 standard errors of the difference of the two window means (the one-sided 5 % level; all three must hold, an intersection-union test, so each at the full level):

| Pure tile | Opposite place | Channel | Why the design orders them                    |
| --------- | -------------- | ------- | --------------------------------------------- |
| Y100 r6c1 | r1c4 (M85 K15) | green   | magenta absorbs green, yellow lets it through |
| C100 r5c3 | r2c2 (Y85 K15) | blue    | yellow absorbs blue, cyan lets it through     |
| M100 r5c4 | r2c1 (Y65 ...) | blue    | yellow absorbs blue, magenta lets it through  |

One channel per pair and not both that the pure filament passes: in the other one the opposite tile's main filament lets light through as well, and the design promises no order. Exactly one clockwise start must pass, otherwise the photo fails. A half turn swaps the two windows of every pair, so two opposite starts cannot both pass.

## Rehearsal on synthetic renders

`app/sims/s3b_flat_tops_orientation3.sim.ts`, `REPEATS=12`, 900 px, any turn, 1 px click noise. Every tile with black at black level; the other tiles from the filaments' published colours at 1, 0.5 and 0.25 of their height above black; sheen of +0.01, +0.02, +0.04, +0.08 on the free cells, on row 1, on the pure tiles and on the opposite places; 26 % gradients in four directions. Each render marked from the four corners clockwise (one right) and anticlockwise (mirrored). Totals over 63 conditions:

| Check           | Right refused | Wrong passed |
| --------------- | ------------- | ------------ |
| old, AMENDMENT1 | 354 of 756    | 354 of 5292  |
| new             | 36 of 756     | 0 of 5292    |

The new rule refuses the right start only where sheen on the opposite places is larger than the contrast of the pair: all 12 repeats at +0.04 and +0.08 with tiles at 0.25, and at +0.08 with tiles at 0.5. A refusal is visible; a wrong pass was not.

## What changes, and what does not

- `flatScore.ts` (runner) puts the new check's result in place of the old one before the frozen `normaliseFlat`, and lists `flatOrientation.ts` among the frozen files. `flatReadout.ts` is not changed: the old check still runs inside `readFlatWindows` and its result is discarded. For a photo that fails, the reason text in `scores.json` is the old sentence.
- The marking code (`flatAutoRun.ts`) numbers the corners by the new rule. The `?dev` marking page still has the old rule and is not to be used for this print.
- Windows, guards, bases, criteria and predictions are unchanged. All nine photos stay in.
- **Unchanged otherwise, checked:** the runner before and after this amendment on the same ten synthetic sets of three photos (both arms' previews, all passing both checks) wrote identical `scores.json` files apart from the orientation record. `flatOrientation.test.ts` holds the same for window readings and scores.

## Frozen files

All hashes of AMENDMENT1 stand. One file is added, here and in `SHA256SUMS`:

| File                                              | sha256                                                             |
| ------------------------------------------------- | ------------------------------------------------------------------ |
| `app/src/lib/calibration/tops/flatOrientation.ts` | `48674e652d734b7f82c686c1144e34ffa08ef41858f3915ec32e9e46eeeddee3` |

## Confirmation of the outlines (2026-12-24, before scoring)

The lead checked all nine overlays of the marking under AMENDMENT3 (run from 93430c72): outlines on the edges, the "Y" on the yellow tile, the crosses in its row, in every photo. No reading was seen. The lead accepted the rule's one channel per pair. The click files are now written again by the same code with `CONFIRMED=1`, and the scorer runs once on the nine photos.
