# Calibration print for see-through filaments: design (Dec 28 2026)

Follow-up of 3C, not a release gate. It uses calculation only: no print, no photo and no render. The frozen see-through test ([registration](s3c-prereg-2026-12-24.md)) is unchanged; its result is an input here. Rerun: `bash transparent-calibration/run.sh`; numbers are in [results.txt](transparent-calibration/results.txt); those of sections 3a and 3b in [report.txt](transparent-calibration/card-walls/report.txt), from `card_walls.py` (GitHub runs, `walls.sh`). dE = colour difference dE00.

## Conclusion

1. **Recommended: a one-piece card** ([drawing](transparent-calibration/card.svg)), **printed face up with white walls between the cells**. It has four thicknesses of the filament, each over printed black and over printed white, all level at the top. One photo from above. It took 52 min and 22.7 g when sliced, with 50 filament changes, no supports, 77 x 29 mm. No loose parts, so nothing to slot in.
2. **No plate is assumed** (owner, Dec 28). The photographed side is the top, so a smooth or textured plate makes no difference. Ironing is not needed either (section 3a).
3. **White walls, not black** (owner's question, section 3b). With 12 mm cells and the plain endless model, white walls leave 1.0 dE, black walls 5.6. With the real cell in the model it is 1.1 against 1.2.
4. **Expected error of the shown colours: 1.1 dE median (90 % below 2.0).** These are random errors for an ideal plastic.
5. **The flat-layer model is the larger risk.** Light trapped in clear plastic travels about one scattering length sideways (7 mm at the app's assumed haze), whatever the thickness. White walls remove most of that error, modelling the cell removes the rest.
6. **Light from behind adds less than the rough calculation said**: about as much as taking the board photos twice. The face-up card has no open row, so it gives up this check.
7. **Print nothing until the frozen test is read.** If its fitted form passes, that form becomes the default and users need no measuring step.

## Already answered, not repeated

- Direct view through a print is 3 to 7 % because of ridges, against 50 to 90 % total light; standing mixtures show stripes ([note](transparent-filaments.md), assumed optics).
- Thickness, both boards and transmission separate the competing models; the mask, window factors and thickness ladder exist ([design](s3c-transparency-design-2026-12-17.md)).
- Clear neighbours leak light sideways, and no practical width removes it ([study](lateral-leakage.md)).
- The closed questions of the [evidence index](../evidence-index.md) are not touched.
- Literature: Iser et al. 2022 use a white backing, a black backing and a beam from behind, with two thicknesses. Elek et al. 2021 use one black-white edge under two thicknesses and find the board's reflectance the largest error source.

## 1. What must be known, and what it does to the colour

Change of the shown colour, 2 mm / 6 mm part:

| Property changed                 | Clear, app's haze, over white | over black | from behind | Tinted, over white | over black | from behind |
| -------------------------------- | ----------------------------- | ---------- | ----------- | ------------------ | ---------- | ----------- |
| Absorption x 1.5 (three numbers) | 1.3 / 3.4                     | 1.3 / 2.8  | 0.7 / 2.1   | 5.2 / 7.8          | 2.5 / 4.0  | 3.7 / 7.0   |
| Scattering x 1.5 (one number)    | 0.1 / 0.0                     | 5.3 / 5.8  | 0.4 / 1.6   | 2.1 / 0.6          | 3.6 / 4.3  | 1.8 / 5.4   |
| Index 1.459 to 1.57              | 0.8 / 1.5                     | 0.2 / 1.3  | 0.3 / 0.9   | 1.1 / 2.0          | 0.3 / 1.8  | 0.5 / 1.1   |

So absorption and scattering must be measured, and the index can stay at its table value. **Part size** matters as much: a 20 mm clear tile, 6 mm thick, over white differs from the endless slab by about 8 dE at the app's haze. The app's preview uses the endless slab. **Surface ridges and the haze of standing walls** cannot be computed with flat layers (phase B, and piece 11 of the frozen test).

## 2. Optimal design

Method: exact adding-doubling (`optics.py`; within 0.0001 of the renderer's reference solution and 0.005 of the app's own model) and Fisher information of the photo readings. Prior: 52 filaments, scattering 0.03 to 1.5 /mm, tint 0 to 2 /mm. Unknown in every photo: exposure, light gradient, veil, white, black and paper reflectance, room light, index, first-layer height and colour of the haze. Noise is 1.12 Lab units per reading, the frozen test's planning value. Inputs and sources are at the top of `design.py`; several are assumptions. Score: expected dE of parts 1.2 to 8 mm over white, over black and from behind, and of 25 % mixes with cyan and white.

| Readings (steps 0.8, 2, 4 mm; 12 mm cells) | Median | 90 % | Scattering known to |
| ------------------------------------------ | ------ | ---- | ------------------- |
| White backing only                         | 2.2    | 6.8  | 27 %                |
| Black backing only (air gap)               | 3.6    | 10.4 | 28 %                |
| From behind only                           | 3.8    | 10.5 | 47 %                |
| **White and black**                        | 1.3    | 2.7  | 8 %                 |
| Black and from behind                      | 1.4    | 3.2  | 8 %                 |
| White, black and from behind               | 1.0    | 2.1  | 7 %                 |

- **Backing:** black and white together are the core. Neither is enough alone, and neither is light from behind.
- **Steps:** one step gives 1.5, two 1.1, three 1.0, four 0.9 (black, paper and behind). The best sets hold one thin step and 6 to 8 mm; 8 mm is cut to 6 to save print time.
- **Dark room:** not needed. The white patch on the front measures the room light; dark or lit room gives the same error. Without that patch the median rises from 1.1 to 1.4.
- **Seen through its edge** (a 30 mm path): lowers the median from 1.1 to 0.7 if the long sides were perfect mirrors. Printed sides are not, so this goes to phase B.
- **Mixes as an extra cell:** not scored; better kept as a test. The pure filament predicts them to 0.9 dE (opaque colours taken as known).
- **Assumptions:** doubling the noise raises the one-photo error from 1.2 to 1.9. Doubling any other input gives at most 1.3.
- **Real fits** of synthetic photos (black walls) (12 filaments, 6 each) give 0.5 to 1.8 dE; the calculation said 0.6 to 2.1.

**The lead's estimate, checked** (same four pieces, exact model): with the screen the tint goes from 2.2-4.2 % to 1.8-2.9 % and the scattering from 4.2-11.8 % to 2.7-10.5 %. Boards photographed twice give 1.5-3.0 % and 3.0-8.6 %. The two-flux version made the boards look worse than they are. The screen's real value is as an independent check: predict photo 2 from photo 1 before using it.

**Error of the flat model** in a 12 mm cell with black sides (`leak.py`; other walls in section 3b):

| Filament           | Black, bonded | Black, gap | White, gap | White, bonded | From behind |
| ------------------ | ------------- | ---------- | ---------- | ------------- | ----------- |
| App's haze, 2 mm   | 1.3           | 7.3        | 5.3        | 9.2           | 2.5         |
| Cloudy (1.5), 4 mm | 1.7           | 2.2        | 4.0        | 4.0           | 9.5         |
| Tinted, hazy, 2 mm | 0.1           | 0.3        | 0.3        | 0.9           | 0.1         |

The cell is a plain box, so the error can be computed: `cell.py` traces it and returns the sensitivities a fit needs. The tables of sections 2 and 3 already use such cells.

## 3a. Which printed side faces the camera

Calculated with rough faces (`card_cell.py`, random-walk surface of Heitz et al. 2016; light in and out balance at every roughness used). Roughness here is the Beckmann slope. It comes from published Ra values taken as a regular wave, 7 x Ra / line spacing: vertical PLA walls 13 to 23 um at 0.15 to 0.25 mm layers ([Perez et al. 2018](https://pmc.ncbi.nlm.nih.gov/articles/PMC6120050)), tops about 3.5 um and ironed tops 0.5 to 2 um (search extracts only). The plate's texture is an assumption. No surface of this printer was measured.

| Photographed side            | Roughness          | Over black / white, change of a reading | From behind (rough front / both sides) | Colour error if read as smooth, median (worst) | Stands for                 | Time, changes                          |
| ---------------------------- | ------------------ | --------------------------------------- | -------------------------------------- | ---------------------------------------------- | -------------------------- | -------------------------------------- |
| **Up, top lines**            | 0.15 (0.05 to 0.2) | at most 0.3 / 0.1 dE                    | 0.6 / 0.8                              | 0.1 (0.5)                                      | flat tops                  | **52 min, 50**                         |
| Up, ironed                   | 0.08 (0.02 to 0.1) | 0.2 / 0.1                               | 0.2 / 0.3                              | 0.1 (0.5)                                      | ironed tops only           | 57 min, 50                             |
| Standing, one row of 8 cells | 0.5 (0.35 to 0.8)  | 1.1 / 0.3 (at 0.8: 2.1 / 0.6)           | 1.8 / 1.8 (at 0.8: 3.0 / 6.2)          | 0.6 (0.8)                                      | **walls, most of a model** | 70 min, 142; 130.0 mm long, no support |
| Standing, two rows           | the same           | the same                                | the same                               | the same                                       | the same                   | 92 min, 268; 77 mm                     |
| Down, unknown plate          | 0.25 (0.05 to 0.5) | 1.1 / 0.3                               | 1.8 / 1.8                              | 0.3 (0.6)                                      | undersides                 | 49 min, about 60                       |

Not knowing the roughness costs nothing measurable: the expected error stays at 1.0 dE.

- **Why so little:** the back of each cell is bonded to its floor, and the camera sees scattered light. A rough front only changes how much light is trapped.
- **Up without ironing wins** on time and changes. Down would also be accurate, but then the plate prints its pattern on the face, and glare differs from user to user.
- **Standing walls** measure the same plastic within 0.8 dE, for 18 min and 92 changes more. What this calculation cannot see is the reason to keep them open: ridges all run one way, and light may be lost at the joints between layers. Piece 11 of the frozen test measures exactly that. If it differs from piece 2 beyond noise, the standing card (one row) becomes the recommendation.
- **Through a wall, against the light,** the ridges matter for dark tints (up to 6 dE at the rough end). That belongs in the preview's wall model, not in the card.

## 3b. Walls between the cells

Owner's question: can black or white walls block the leak? Traced for five filaments, from clear to cloudy and one tint, all four steps, with rows of different floors side by side. Difference between a cell and an endless piece, dE, 12 mm cells, worst step, reading the central 4 mm:

| Walls                       | Sent back | Over black: clear / haze 0.14 / 0.5 / cloudy | Over white               | Open, from behind       | From the neighbour, worst |
| --------------------------- | --------- | -------------------------------------------- | ------------------------ | ----------------------- | ------------------------- |
| Black 1.2 mm                | 5 %       | 1.9 / 7.0 / 7.3 / 2.7                        | 14.4 / 19.7 / 14.0 / 4.2 | 1.7 / 7.7 / 17.7 / 17.0 | 0.1                       |
| **White 1.2 mm**            | 86-92 %   | 2.9 / 3.0 / 0.7 / 0.1                        | 1.1 / 1.6 / 1.3 / 0.5    | 0.2 / 0.6 / 2.4 / 3.2   | 2.0                       |
| White, black core (3 x 0.4) | 70-83 %   | 0.6 / 1.3 / 2.8 / 1.4                        | 6.5 / 8.6 / 6.9 / 2.5    | 0.7 / 3.6 / 8.4 / 9.7   | 0.1                       |
| None (one sheet)            | -         | 4.1 / 5.2 / 1.8 / 0.2                        | 7.2 / 6.3 / 3.1 / 0.7    | 0.9 / 3.9 / 6.6 / 5.1   | 7.3                       |

What is left in the shown colours after the fit, dE, median (90 %; for the endless model: worst of 12 filaments):

| Walls             | Cell  | Cell and walls modelled, wall colour uncertain | Uncertainty doubled | Endless model used |
| ----------------- | ----- | ---------------------------------------------- | ------------------- | ------------------ |
| Black             | 12 mm | 1.15 (2.43)                                    | 1.15 (2.44)         | 5.58 (10.60)       |
| **White**         | 12 mm | 1.06 (2.03)                                    | 1.13 (2.28)         | 0.95 (1.61)        |
| White, black core | 12 mm | 1.07 (2.07)                                    | 1.10 (2.20)         | 2.16 (5.48)        |
| None              | 12 mm | 1.02 (1.98)                                    | 1.02 (1.98)         | 2.48 (4.46)        |
| Black             | 24 mm | 1.04 (2.02)                                    | 1.04 (2.02)         | 2.00 (5.03)        |
| White             | 24 mm | 1.00 (1.90)                                    | 1.02 (1.93)         | 0.36 (0.80)        |

The first two columns are random error from photo noise, the last is the error of the model alone, without noise. Wall colour uncertainty: black 30 %, white 5 % (assumed).

- **Black walls stop crosstalk but swallow the sideways light.** Cells over white and against the light read far too dark.
- **White walls give most of it back.** They are worse than black in one place only: thick clear plastic over black, by 1 dE. They let 6 to 12 % through, up to 2 dE from the neighbour row, which the model includes.
- **Once the real cell is modelled, the wall colour hardly matters** (1.02 to 1.15). So the known geometry matters more than the colour. White is still the better choice, because it stays good if the model is wrong or missing.
- **Centre-only reading** helps black walls (5.6 against 7.0 when 10 of 12 mm are read, endless model) and hardly white ones (0.95 against 1.03). **Larger cells** help little once modelled: 12 to 24 mm gives 0.06 dE. 12 mm stays.

## 3c. The designs

Sliced with the command-line Studio 02.09.02.62; one see-through filament plus black and white; no supports in any of them.

| Design                                     | Isolates                                             | Time, grams                                    | Changes    | Photos       | Median (90 %) dE       |
| ------------------------------------------ | ---------------------------------------------------- | ---------------------------------------------- | ---------- | ------------ | ---------------------- |
| **1. One-piece card**, 77 x 29 mm, face up | absorption, scattering                               | 52 min, 22.7 g                                 | 50         | 1            | 1.1 (2.0)              |
| **2. Holder + step strip**, 70 x 43 mm     | the same with a defined air gap; block against walls | 17 min, 3.6 g once; 17 min, 5.0 g per filament | about 6; 0 | 1 (+1)       | 1.1 (2.7); 0.9 (2.1)   |
| 3. Standing card, one row, 130 x 16 mm     | the same, on walls as printed                        | 70 min, 22.7 g                                 | 142        | 1            | 1.1 (2.0)              |
| 4. Frozen test: loose tiles, boards, mask  | everything, plus mixtures                            | 96 min, 38 g (six filaments)                   | -          | 9, dark room | 0.7 (1.4) per filament |

**1. Card.** White walls of 1.2 mm separate the cells, a white rim of 2 mm surrounds them, and the back is 0.6 mm black. Three black and three white patches measure the light. All cells and patches are level at the top, so no step shades another. Failure modes:

- White and black purge left in the clear filament reads as haze.
- The white wall is the user's white. If its colour is off by 10 % instead of 5 %, the median rises from 1.06 to 1.13.
- Top lines can shine under a single lamp. Even daylight is assumed; the black patches have the same lines and show the sheen.

An open row for a second photo against the light does not fit this card: its thin cells would hang 5 mm above the plate.

**2. Holder and strip** ([drawing](transparent-calibration/holder.svg)). This is the owner's slot idea. The holder fills the corner the strip lacks, so turned or flipped strips do not go in. Two rails set a 0.4 mm air gap. The strip's own bridges are 1.6 mm. The holder lies on white paper. Failure modes: light passes between steps through the open slots, and paper differs. The fit uses 0.2 mm per side; a university guide for a Bambu H2D Pro gives 0.15 to 0.2 mm ([source](https://wiki.cci.arts.ac.uk/books/digital-fabrication-lab/page/design-the-clearance-and-tolerance), read as a search extract only). The P3C's value is unknown. Smallest way to get it: three notches of 0.1, 0.2 and 0.3 mm play in the holder's rim, tried with the strip's end.

**3. Standing card.** The same cells in one row, bonded to their floors, standing on the long edge. It replaces the earlier upright card with an air slot (97 min, 142 mm). It is 130.0 mm long, exactly at the limit. First choice if piece 11 shows that walls differ (section 3a).

Also rejected: a clear layer lying over a printed air gap (its underside would be a rough bridge); a thin white layer as built-in diffuser (its own light loss becomes one more unknown; not calculated).

## 4. Ranking, and what the frozen test would change

1 (card, face up), 3 (standing card), 2 (holder and strips), 4. Accuracy does not separate 1 and 2. The card wins on handling; the holder wins from about the third filament and for research.

| Result of the frozen test                             | Change                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Fitted form passes                                    | It becomes the default. The card is optional, for users who want more, or is dropped |
| Pure pieces fail                                      | Card, with the measured scattering and boards put into `design.py`                   |
| Little scattering (about 0.03 /mm)                    | 6 to 8 mm step matters more; finite-cell error is smaller                            |
| Cloudy (0.86 /mm or more)                             | Thin steps matter more; the open row needs larger windows                            |
| Piece 11 (standing) differs from piece 2 beyond noise | The standing card (design 3) in place of the face-up card                            |
| No-surface form wins                                  | Repeat this calculation with that form before any print                              |

**For the lead, about the frozen test.** Its model assumes endless tiles. I ran its registered fit on synthetic readings of 20 mm tiles with planted optics:

- **Over the boards** it holds: held-out error at most 2.3 dE. But the fit hides the light lost sideways in the absorption (0.010 planted, 0.016 to 0.024 /mm found), which is wrong for larger parts.
- **From behind** the registered model reads mostly too bright, because the 12 mm mask window cuts off light that spreads inside the tile. The median of the three held-out pieces is 0.8, 1.0, 1.9, 4.6 and 4.4 dE at scattering 0, 0.03, 0.14, 0.5 and 0.86 /mm. The limit is 5, before any noise.

So a hazy filament could fail the transmission limit because of the mask, not the plastic. A second analysis with the finite tile is now [registered](s3c-finite-tile-registration-2026-12-28.md) beside the frozen one. No file or limit of the test changes.

## 5. Phase B: what the renderer has to answer

Not started. It waits for the corrected rough surface. **Accuracy first**, with the limits already in `tools/cardrender/CYCLES.md` (95 % interval within 0.3 %, at least 16 seeds):

1. Smooth clear slabs (scattering 0.03, 0.14, 0.5; 1 and 6 mm): alone, over a board with an air gap, over bonded black, and lit from behind, against `optics.py`. So far only cloudier slabs over nothing were compared.
2. One 12 mm cell and one 20 mm tile, against `cell.py`.
3. Rough clear slab without absorption in a white furnace: must return 1.000 (now 0.900). Then rough against Mitsuba.

**Then the scenes**, each as a pair that differs in one thing, for a clear, a hazy and a tinted filament:

| Scene                                                                  | Question                                       | Decides                              |
| ---------------------------------------------------------------------- | ---------------------------------------------- | ------------------------------------ |
| A. Card under one lamp: smooth face, then top lines                    | Does the sheen of top lines move the readings? | Photo instructions; ironing or not   |
| B. 2 mm slab: flat, then with real 0.2 mm ridges as smooth geometry    | What do standing walls add?                    | Design 1 or 2; needs no rough shader |
| C. Whole card against single cells; dividers 1.2 and 2.4 mm            | Light between cells                            | Checks section 3b                    |
| D. Card 0, 3 and 7 mm from the screen, room light on                   | Gap behind thin steps, room light              | Only for design 2                    |
| E. Strip in the holder: gap 0.2, 0.4, 0.6 mm, tilt 0 and 1 degree      | Sensitivity to the fit                         | Needed tolerance                     |
| F. 30 mm strip seen through its end, ridged sides                      | Is the edge view worth it?                     | Add it or drop it                    |
| G. Card under a window and a lamp, through the camera chain and reader | Glare, mirror images, caustics                 | Photo instructions; end-to-end error |

Samples: standard error 0.3 % per reading, about 100,000 paths in even light (from the tracer). Small lamps through clear plastic converge far more slowly (caustics), so G comes last. **Time is unknown** until her graphics card has run a scene; time scene A at a tenth of the samples and scale. Pass for a design: its scene G photos, read and fitted blind, give the planted filament's colours within 2.4 dE for 90 % of readings.

## 6. Plan

1. Done: the second analysis of the frozen test is [registered](s3c-finite-tile-registration-2026-12-28.md).
2. Frozen test is printed, read and scored as registered.
3. Put the measured scattering, boards and noise into `design.py`, rerun, and apply the table of section 4. Stop here if the fitted form passes.
4. Phase B accuracy checks, then scenes A to D for the card. E and F only if design 2 is chosen.
5. Connect `card_cell.py` (white walls) to the fit as a table over absorption, scattering and thickness.
6. Owner approves the print. Predictions are registered first. The test data are thicknesses and parts that are **not** on the card (3 mm, a 20 mm block and one mixture).

## Not checked

Ridges as real shapes and joints between layers (section 3a uses an even, random roughness), glare of a lamp, forward scattering, printed dimensions, a real photo of clear plastic, PETG, how evenly the first layers print, several see-through filaments on one card, and the G-code beyond feature types, tool changes and `check_3mf.py`.

Sources: [Iser et al. 2022](https://cgg.mff.cuni.cz/wp-content/uploads/2022/09/Affordable_Spectral_Measurements_of_Translucent_Materials.pdf), [Elek et al. 2021](https://reality.tf.fau.de/projects/texture-repro/elek2021robust-lowres.pdf) (both read in extracts).
