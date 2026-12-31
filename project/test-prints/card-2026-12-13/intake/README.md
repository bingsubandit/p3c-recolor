# Card photo intake, Dec 15 2026

Maia sent five RAW photos of the printed card: APC_0056 to APC_0060 (iPhone 16, DNG).

The files here were made with the card finder of that time. `app/sims/card_intake.sim.ts` reads with the app dialog's finder since Dec 31: rerun these results at commit 68a8b26e.

- **Stored:** in `data/photos/` (LFS), with GPS, ImageUniqueID, MakerNotes and the photoshop XMP removed.
- **Hashes of the originals as received** (sha256):
  - APC_0056 `ce889f26…0954`
  - APC_0057 `3bbcc8bf…5962`
  - APC_0058 `892abf5a…2e5c`
  - APC_0059 `647f96c1…ed53`
  - APC_0060 `62baf17f…c038`
- **Slot mapping**, confirmed by Maia on Dec 15:
  - default set;
  - slot 4 is Overture opaque black.
- **Layout check**, by eye on the photos' embedded previews: the cell order and the K/W strip pattern match `../layout.json`. Maia confirmed on Dec 15 that this is the file she printed.

## First run (Dec 15, main f495c04): no photo is readable

Script: `app/sims/card_intake.sim.ts`. It uses the app's decoder, the detection job, and `measureCard` with the detector's covariance. Output: `intake.json`.

- The detector refuses all five photos with "the strips change along their length". APC_0058 also has only 81 % of its strip edges found: it is oblique and soft.
- **The refusal is a false alarm.** In APC_0056, every white strip reads 9-12 % darker at one end than at its middle, and every black strip 3 % darker.
  - The pattern is consistent across all eight strips, which is smooth illumination shading, not a misplaced card end.
  - The check (`cardDetect.ts` `stripsUniform`) allows a drift of 0.26 x 20/130, about 4 % of white. That figure was the horizontal lighting gradient measured along a long row; it is not a bound on vertical shading.

## Diagnostic only, not an acceptance run

`diagnostic-uniform-check-bypassed.json` was produced with that one check switched off locally (not committed).

- **Detection:** APC_0056, 0057, 0059 and 0060 register with confidence 0.61-0.69. G3 passes everywhere (largest corner sd 1.1-1.3 px against windows of about 38 px). APC_0058 is still refused.
- **Readable cells:** most cells are still refused, by "white band is unevenly lit (5-8 % top vs bottom): shadow edge?". The same vertical gradient again trips a fixed 5 % test.
  - APC_0056: 8 of 16 readable.
  - APC_0059: 6.
  - APC_0060: 10.
- **APC_0057** reports method `black` with no strip windows. This is unexplained and must be understood before that photo is used.
- **Sealed:** no colour reading has been opened. The colours from the bypassed run were not kept; the colours of an accepted run stay sealed until the clean estimate arm is saved (`../predictions/README.md`).

## The fix (Dec 15)

Both fixed-percentage lighting tests were replaced.

- **Detector** (`cardDetect.ts` `stripsUniform`): eight bands of 0.6 mm are read inward from each strip end, and a weighted quadratic in the distance from the end is fitted through them.
  - Smooth shading, of any strength, is a quadratic over 4.8 mm and leaves no misfit. A step inside the bands (the true end, or a shadow edge) does.
  - The misfit is a chi-square with 5 degrees of freedom. Its limit is at 5 % over the 2 N ends (Bonferroni).
  - Band standard errors count area / PIX_CORR independent pixels, plus the 8-bit step.
  - The rule "refuse when two strips change" is kept.
- **Card measurement** (`cardMeasure.ts`): the banded plate's 4 % top-vs-bottom test of the white strip is no longer applied to the card. The strip window has already passed G4, whose ring-core and step tests refuse shadow edges and steps.
  - The banded plate keeps its test unchanged.
- **Tests** (`cardDetect.test.ts`):
  - a step between any two bands is refused;
  - 20 % smooth shading along the strips is detected within 1 px with no white strip refused, and the old code refused that scene;
  - a shadow edge across every strip near an end is refused.

## Second run, after the fix: two photos readable

Same script and photos, unchanged. Output: `intake-after-fix.json`. Colours are still sealed.

| Photo    | Result                                                             | Readable cells                                                                                                    |
| -------- | ------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| APC_0056 | accepted, confidence 0.61, G3 all pass (largest corner sd 1.25 px) | 14 of 16 (layout cells 6 and 7, `measureCard` indices 5 and 6: G4 found a step in their own black or white strip) |
| APC_0057 | refused: the strips change near an end                             | -                                                                                                                 |
| APC_0058 | refused: only 81 % of strip edges found                            | -                                                                                                                 |
| APC_0059 | refused: the strips change near an end                             | -                                                                                                                 |
| APC_0060 | accepted, confidence 0.64, G3 all pass (largest corner sd 1.08 px) | 16 of 16                                                                                                          |

The two refusals by the new test were checked by eye against the fitted outline. They are detector failures, not bad photos (Maia, Dec 15: these are good photos, with light from behind, and calibration must handle them):

- In APC_0057 the bottom edge of the fit lies about 1.5 mm into the foot. The bands nearest the fitted bottom read 2x brighter on black and 25 % brighter on white than the strip.
- In APC_0059 the photo is taken from slightly above. The fit takes in the bright top faces of the strips as the card's top edge and runs off the foot at the bottom.
- APC_0058 is oblique and slightly soft, and only 81 % of its strip edges are found.

The new test only keeps these wrong outlines from producing wrong colours. This is also why APC_0057 showed method `black` with no strip windows when the old check was bypassed.

## Next

1. Make the detector fit APC_0057 and 0059 (and say why APC_0058, at about 60 degrees, is not a calibration photo). Diagnosis and an unfinished fix: `project/research/card-detector-ends-2026-12-15/`.
2. Save the clean estimate arm (stage 0B fix B) in `../predictions/`, before any colour is opened.
3. Then open the sealed colours and score them by the pre-registered rule.

## Back-lit detector (DLL), Dec 15

The detector was redesigned for photos taken from slightly above with the lamp behind the card (design: `project/research/card-detector-ends-2026-12-15/` and the researcher's prototype). Same script (`app/sims/card_intake.sim.ts`), same photos (`data/photos/`, identical output to the originals), nothing else changed. Output: `intake-dll.json` (geometry and guards), `measured-dll.json` (the colour readings of the four accepted photos; `measured.json`, the earlier scored set, is kept unchanged).

What changed (`cardDetect.ts`): at the finest level the card's height comes only from its own face (the row boundaries and the foot's white-strip edge); the far end is no longer fitted there (only `stripsUniform` checks it); the robust scale is per probe group and about zero; the end whose band is darker is taken as the foot before the share of edges found counts; edges are localised in linear light. 1-row cards keep the far-end probes at every stage.

| Photo    | Result                                                                   | Readable cells                                                                                 |
| -------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------- |
| APC_0056 | accepted, confidence 0.59, G3 all pass (largest corner sd 2.04 px)       | 14 of 16 (layout cells 6 and 7, indices 5 and 6, unreadable by G4, as in the first scored set) |
| APC_0057 | accepted, confidence 0.69, G3 all pass (largest corner sd 1.61 px)       | 16 of 16                                                                                       |
| APC_0058 | refused: only 80 % of the strip edges were found (oblique, about 60 deg) | -                                                                                              |
| APC_0059 | accepted, confidence 0.67, G3 all pass (largest corner sd 1.68 px)       | 16 of 16                                                                                       |
| APC_0060 | accepted, confidence 0.65, G3 all pass (largest corner sd 1.65 px)       | 16 of 16                                                                                       |

Check of the fit against the real edges: the black and white strip profiles along the fitted card (colour planes and luma, from 8 mm above to 28 mm below the top edge, `detector-research/prof.py`) show the foot edge of every white strip at v = 20.0 to 20.1 mm (a step from 125-175 to 40 levels), the row boundaries at 9.85 to 10.15 mm of 10, and the black strips' step at the top edge at v = 0 (the lit top faces beyond it, from v = -2 mm up). The fitted outline sits on the face's own edges in all four accepted photos.

Detector tests: 91 in the slow suite (`cardDetect.slow.test.ts`, 58 before; the 33 new are 16 back-lit scenes twice, accuracy and G3, plus a 3-row back-lit swatch card), all within 1 px (1.5, 2 px where the front-lit cases allow it); the fast tier is unchanged except that the worker-protocol test expects the new `rows` key of the layout.

Open: a 1-row back-lit swatch card is still refused (no row boundary to give the height; it keeps the far-end probes, which the back-lit light misleads). The row boundaries need a colour change in at least half of the columns. Phone JPEG tone curves are not exactly sRGB, so the linear-light step is exact for the DNGs only.
