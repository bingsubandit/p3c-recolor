# Rendered card photos (T.1): diagnosis and plan, Dec 29 2026

Question (owner): "Take a step back and evaluate the issue and how to resolve it." Notes only; no renderer code changed.
Everything here is opened development data. **Measured** = read from files, photos or renders; _inferred_ is marked.

## Answer

1. **The failing number asked the wrong question.** The render was compared with the photo's colours (4.8 to 8.3 dE00).
   That contains the difference between the modelled plastics and the real print, which this tool may not judge. The
   true value of the _rendered_ plastic is itself 5.5 and 6.5 dE00 from the photo's reading. Against its own true
   value the same render reads 1.3 and 1.9 dE00 off (roughness 0.1), 3.9 and 3.0 (roughness 0.4).
2. **The white strip's fault is mostly a plain bug in the lamp fit**, not lamps, surface or plastics. The fit assumed
   that white returns 0.718 of the light; the renderer's white returns 0.875. The fitted lamps are too strong by that
   factor on upright faces. With the right number the strip falls from 1.30 to 1.08 of the photo (roughness 0.1) and
   from 1.37 to 1.13 (0.4). It does not improve the 4.8 to 8.3, because cells and white fall together.
3. **Not shown yet: that rendered photos make the reader fail the way real ones do.** Real readings with black differ
   between photos by 3.27 dE00 against 1.17 without; the relit renders give 0.97 against 1.37. That is the thing to
   settle, cheaply, before anything else.
4. **Worth continuing in a reduced form** (one render per view, lamps applied afterwards), with a stop at the first
   step. About 10 runner-hours decide it. The full-noise photo set waits until then.

## 1. Purpose against pass rule

"Reproduce one photo patch by patch" is the wrong requirement for finding where the reader fails, and also the wrong yardstick:

- It tests the light model, by construction (above).
- 1.40 is the median over all patches. The two patches compared are the worst placed on the card, next to the right end
  strip, which carries sheen: one real photo of this card differs from the mean of the others by 3.8 to 6.1 (cell 8)
  and 1.2 to 5.0 (cell 16), against a median of 0.98 for the other cells (ledger 3e, four photos).

What must hold for a conclusion about the reader to carry over to real photos:

| #   | requirement                                         | check                                                                                                                                                                                |
| --- | --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| E1  | the true value is known for the scene as rendered   | under even light, no surface reflection, no neighbours: reader within 0.3 dE00 of the exact value, every cell                                                                        |
| E2  | the renders contain the conditions the reader meets | black strips in % of white (per strip), change along a strip, white across the card: every real photo's values inside the central 95 % of the rendered set                           |
| E3  | readings move between photos as real ones do        | same statistic on both sides (one photo against the mean of the others, same card): rendered median within a factor 1.5 of the real one, for cells with and without black separately |
| E4  | a failure found in renders happens in reality       | pairs of real photos, one factor changed, direction and size written down first: right direction in all, size within a factor 2 in most                                              |

E4 is the one that counts, and needs no true colours. E1 to E3 only decide whether it is worth asking for. Lamps and
roughness are drawn from ranges stated beforehand, never fitted to pass E3.

**Seen data that shaped this:** all numbers in this note, including the 1.40, the 3.27 / 1.17 and the relit renders.
So E2 and E3 on the opened photos are development, not tests. The present renders fail E3 (below), so the rule was not
chosen because they pass. **Fresh checks left:** APC_0080, 0086, 0089, 0094, 0097, 0099 for E2 (weak: the reader's results
on them are in the published totals, and the present reader accepts only 0080 and 0086), and the new photo pairs of E4.

**What stays untestable:** the true error on any real photo; an error common to all photos of a card, unless the
surface is measured; lamps with other spectra (three channels only); how _often_ real users' photos fail; printing
defects; phone processing (HEIC); and anything about the light model.

## 2. Where the mismatch comes from

**Arithmetic on the stored renders** (run 52442942288). dE00 against the photo when only the named parts come from the render:

| cell (roughness)    | cell only | black strip only | white strip only | all three |
| ------------------- | --------- | ---------------- | ---------------- | --------- |
| 16, low (0.1 / 0.4) | 1.8 / 5.3 | 4.2 / 5.3        | 4.4 / 5.5        | 4.8 / 4.9 |
| 8, high (0.1 / 0.4) | 5.5 / 8.2 | 6.5 / 7.5        | 1.8 / 2.2        | 7.4 / 8.2 |

The parts partly cancel, so correcting one alone can make the total worse (white alone in cell 8: 7.4 becomes 8.8).

**Did anything test the white strip?** No. The "Levels" runs used the crop without it (`cycles/diag.py`, `PATCHES`).
"White's optics play no part" (CYCLES.md) holds for that crop only.

**The bug.** `render/make_scene.py` `white_reflectance()` gets white's reflectance from Mitsuba with a rough surface
that loses energy at every internal hit; the renders use a surface that does not. Mitsuba gives 0.718, the exact
solution (`cycles/exact.py`) 0.866 / 0.875 / 0.876. The energy loss was known (CYCLES.md); its use in the lamp fit was
not noticed. The fit itself agrees with the photo's strips within 3 %, so it hid the fault.

**Diagnosis renders** (run 52589184382, branch `rendereval-diag`, 1.85 runner-hours, predictions committed before the
run in `cycles/BASIS-PREDICTION.md`): one picture per lamp of the fitted room, lamps applied by arithmetic.

| prediction                                                   | result                                                                                 |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| 1 control gives the stored levels again                      | yes: 1.30, 0.81, 1.04, 1.05                                                            |
| 2 whole card in the scene: white 0 to 8 % lower              | yes: 2 to 3 %                                                                          |
| 3 right reflectance: white 1.00 to 1.12 / 1.08 to 1.20       | yes: 1.08 / 1.13 (whole card 1.04 / 1.13); readings against the photo unchanged        |
| 4 reading within 3 dE00 of the rendered plastic's true value | yes at 0.1 (1.3, 1.9); **no** for cell 16 at 0.4 (3.9)                                 |
| 5 free lamps cannot bring the base top along                 | **not decided**: the paper patch lay partly outside the crop, so those rows are unused |

**Lamps and surface, whole card** (coarse picture, green, over the photo). Free lamps = non-negative, fitted to paper
and to all white and black strips of this photo:

| lamps, roughness        | white strips | black strips 1 to 4 | right black strip  | base top |
| ----------------------- | ------------ | ------------------- | ------------------ | -------- |
| as fitted, 0.1          | 0.78 to 1.30 | 0.72 to 1.78        | 0.85 to 0.89       | 2.69     |
| free, 0.1               | 0.95 to 1.04 | 0.96 to 1.08        | 0.85 to 0.93       | 1.94     |
| free, 0.4               | 0.85 to 0.98 | 1.00 to 1.20        | 0.56 to 0.68       | 0.98     |
| each black strip unseen | -            | 0.93 to 1.32 (0.1)  | 0.67 to 0.72 (0.1) | -        |

- The card's front face can be matched with some lamps at roughness 0.1; at 0.4 the right strip's sheen cannot. The
  lamps are flexible (48 of them), so this shows it is possible, not that it is right.
- Matt paper says almost nothing about light on an upright face: fitted from paper alone, the lamps give the white
  strips 0.2 to 0.5 of their level. In the photos, white strip over paper runs from **0.60 to 2.28** (14 opened
  photos), so no fixed assumption can replace measuring it.

| cause                             | verdict                                                                                                                                                |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| plain bug                         | **found**: reflectance in the lamp fit, a factor 1.21 of the 1.30                                                                                      |
| lamp fit from matt paper          | real: the light on the card is set by the strips alone; the right strip's sheen is missed                                                              |
| end face against front face       | not the cause: the patch is on the front face; the missing rest of the card is 2 to 3 %                                                                |
| exposure, clipping                | ruled out for this photo: white is far below clipping, paper is at 0.96                                                                                |
| paper's reflectance (0.8 assumed) | open, _small_: lamps scale with it; it shifts light between paper and card                                                                             |
| surface                           | open: 0.4 looks too rough on the front face; the base top fails at 0.1 (1.94) and fits at 0.4 (0.98), so one number may not do for walls and top faces |
| top-line grooves                  | known, unchanged                                                                                                                                       |
| plastics                          | the largest share of the 4.8 to 8.3; not this tool's question. The interior, black and white optics questions stay closed                              |

**The reader on relit renders** (200 made-up lightings, one window of 1 to 3 lamps 5 to 40 times the room, one view,
coarse picture; the measurement formula in Python, not the app's detector or guards):

| dE00, median                         | roughness 0.1 | roughness 0.4 | real photos (job 1, 10 opened) |
| ------------------------------------ | ------------- | ------------- | ------------------------------ |
| one photo against others, all cells  | 1.21          | 1.18          | 1.41 (90 %: 1.23 to 1.67)      |
| the same, cells with black / without | 0.97 / 1.37   | 0.92 / 1.39   | **3.27 / 1.17**                |
| error common to all lightings        | 2.4           | 4.4           | cannot be seen                 |

- The total is right, the pattern is wrong: E3 fails for cells with black. _Likely_ because the view never changed and
  the lamps are 0.75 m wide; not tested.
- The common error is the most interesting output and not yet trustworthy: it mixes the reader's own bias, neighbours'
  light, the surface, the coarse picture and the definition of "true value" (an endless smooth slab). E1 separates them.
- In the real photos one black and one white correction per photo removes none of the differences (median 1.38 before,
  1.42 after). The error is local, patch against strip, which is what sheen would do. _Inferred._

## 3. What the existing photos give

| wanted                   | from opened photos                                                                                                                         | enough?                                                                        |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| surface sheen, walls     | black strips in one photo differ up to sixfold (3 to 21 % of white) with the angle across the card; 0056, 0075 to 0079, 0081 to 0085, 0087 | probably bounds the roughness, tied to the lamps                               |
| surface sheen, top faces | APC_0066 to 0074: the same black line changes 2.8-fold (median, up to 4.1) as the print turns in one light (`flat_tops/windows.json`)      | yes for a bound; window values only, the RAW files are not on this machine     |
| lamp size and place      | direction roughly, from paper, strips and shadows together; size only together with roughness                                              | no: a small lamp on a rough surface looks like a large one on a smooth surface |
| noise below ISO 64       | 0082 to 0085 (ISO 50) and 0087 (ISO 40), all opened                                                                                        | yes                                                                            |
| depth of top lines       | lies between flat and 0.038 mm (CYCLES.md)                                                                                                 | yes, as a range                                                                |

**Only if step 2 below cannot bound the roughness**, ask the owner for 10 RAW photos, about 20 minutes: a job 1 card on
white paper, dark room, one bare lamp at a measured distance, phone held in one place; 8 with the card turned a little
each time, 1 with the lamp off, 1 with the grey card in the card's place. No new print.

## 4. Cost

- **Light groups work.** 48 lamps in one render; their sum equals the whole picture (measured, 1.0000). Lamp
  brightness, colour and which lamps are on, exposure, white balance, glare, blur and noise all come afterwards.
- **Rendered again:** a new view, roughness, card or recipe, and anything that blocks light (hand, phone moved). Lamps
  smaller than the grid must be added before the render, and are noisier.
- **Two different products.** 75 runner-hours per card photo is for noise as low as the sensor's in every pixel; only the
  detector and the guards need that. A reading averages thousands of pixels:

| product                                                  | cost                                             | basis                                                                            |
| -------------------------------------------------------- | ------------------------------------------------ | -------------------------------------------------------------------------------- |
| whole card, 504 px wide, all 48 lamps                    | 0.03 to 0.16 runner-hours                        | measured                                                                         |
| the same good enough for readings (1008 px, 256 samples) | about 0.5 per view, card and roughness           | scaled from the row above                                                        |
| **100 photos for readings** (20 renders, any lighting)   | **about 10 runner-hours in all**, 0.1 per photo  | scaled                                                                           |
| one card photo at sensor noise                           | 75 runner-hours; _2 to 8 hours on her card_      | scaled from a crop; the card's speed is a guess (10 to 40 times), never measured |
| 100 such photos with the same 20 renders                 | 1500 runner-hours; _40 to 150 hours on her card_ | as above                                                                         |

- Pixels of a reading-grade render are noisier than a photo's, and the app takes medians, which are biased on such noise:
  average first, or use patch means. It cannot test the detector.
- Repeating the card's geometry saves memory, not time: the time goes into light inside white plastic.

## 5. Verdict and plan

**Worth finishing as a relightable reading test, not as copies of photos.** Real photos cannot show an error common to
all photos, or separate causes; renders can. Real photos can show everything else, with no model to doubt: if step 1 or
2 fails, take photo pairs instead (same card, one thing changed) and keep the existing synthetic reader tests.

| step | what                                                                                                                                                                                         | pass / stop                                                                                                                                          | cost                                |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- |
| 0    | Fix the lamp fit: white's reflectance from `exact.py`; the whole card in the scene; strips' response from the renders, not a matt wall. State the true value for the rendered plastic only   | control levels reproduced; white 1.0 +-0.05 on a strip left out of the fit. Stop: above 1.15                                                         | code, 1 runner-hour                 |
| 1    | E1: even light; switch off surface, then neighbours, then coarse picture, one at a time                                                                                                      | reader within 0.3 dE00 with all off; the common error 2.4 / 4.4 assigned to named causes. Stop: more than 1 dE00 unexplained                         | 3 runner-hours                      |
| 2    | **The step that can show it is not worth it.** E3 with 4 more views and two small lamps, roughness 0.1, 0.2, 0.4, lightings drawn from ranges written down first                             | cells with black move 2.2 to 4.9 dE00 and cells without 0.8 to 1.8 at some roughness in the range. **Stop: with-black under 1.6 at every roughness** | 6 to 8 runner-hours                 |
| 3    | Bound the roughness from the opened photos (strips of the card, windows of the flat tops), walls and top faces apart; owner's 10 photos only if this fails                                   | conclusions of step 4 the same at both ends of the bound; otherwise ask                                                                              | arithmetic, 2 runner-hours          |
| 4    | The set: 20 renders, about 100 photos for readings, limits frozen, then E2 once on the six kept photos. Output: a ranked list of conditions in which the reader is wrong and does not say so | at least one failure of more than 2 dE00 that the reader's stated error misses. Stop: none                                                           | 10 runner-hours                     |
| 5    | E4: 6 to 8 real photo pairs of the top failures, predictions written first                                                                                                                   | all directions right, sizes mostly within a factor 2. Stop: otherwise; the tool is then not evidence                                                 | owner, about 20 minutes             |
| 6    | Only after 5, and only for the detector and guards: photos at sensor noise on her card, after its correctness check; time one crop first                                                     | the A0 to A6 list of the camera model for the camera chain. Stop: over 8 hours per photo                                                             | her card, one evening for the first |

The limits of step 2 are the real medians 3.27 and 1.17 times or divided by 1.5. 1.6 is half the real value.

## Rejected

- **Going on matching one photo**: tests the plastics, and its lamps are not known.
- **Fitting lamps freely until a photo matches**: works on the front face with 48 free lamps, so it proves nothing.
- **Asking for lamp and surface photos now**: steps 0 to 2 can fail without them.
- **Rendering 100 photos at sensor noise first**: 1500 runner-hours before knowing whether errors carry over.
- **Real photos only**: possible, and the fallback; blind to errors common to all photos.

## Not checked

- One photo's scene (0056), one view, one Dec 13 card, two roughness values; the job 1 cards were not rendered.
- The app's own reader was not run on a render; detector, guards and refusals not at all.
- Roughness and lamps were not separated. Render noise of the coarse picture was not measured on its own.
- Her card's speed and model. APC_0061 to 0065, 0018 to 0034, sealed files and the six kept photos were not opened.
- Card angle and distance in the 14 photos come from a fitted pose (error up to 6.7 px in 0076), so single values there are rough.
- Scripts: branch `rendereval-diag`, `tools/cardrender/cycles/basis.py` and `eval-2026-12-29/`.
