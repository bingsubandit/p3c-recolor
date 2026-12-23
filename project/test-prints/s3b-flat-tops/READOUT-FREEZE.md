# Flat top print: photo readout freeze (2026-12-23)

The code section 7 of `PREREGISTRATION-2026-12-23.md` asks for, written before any photo or click file of this print existed in the project. None was opened, no sealed file was opened, and the Dec 13 card enters only through the frozen predictions.

## Open before scoring (lead decision needed; do not run the real scoring first)

**The registered orientation check does not catch a start at the opposite corner.** Section 5: "the three black cells must pass the black reference test". That test is a raw mean at most 0.1 (`MAX_NUB_BLACK`). With the print half turned the three cells land on the tiles r1c1, r1c2 and r1c3, which contain 15 to 35 % black and pass it too. In the rehearsal all 120 photos marked that way passed; the decisions then came out as if the print had failed (card arm F1 fail in 39 of 39 complete runs, median error 36.9). A quarter turn either way was refused in all 240 photos. Nothing was changed: the code runs the rule as registered. The second photo of section 4 is the half turn. A change of the rule needs a dated amendment here, with new hashes, before a click file is opened.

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
- An orientation cell is its tile window (3 mm from every edge, AMENDMENT1 inset); only the black reference test is applied. A photo that fails gives no window.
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

`?dev`, "Flat tops print": 4 corners in two rounds (the first round's marks are hidden in the second), the outlines, "Looks right", one `flat_<photo>.clicks.json`. A start a quarter turn off is refused there; a half turn is not (above), so the drawing has to be turned to match the photo before clicking.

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
