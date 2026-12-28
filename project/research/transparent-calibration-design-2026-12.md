# Calibration print for see-through filaments: design (Dec 28 2026)

Follow-up of 3C, not a release gate. It uses calculation only: no print, no photo and no render. The frozen see-through test ([registration](s3c-prereg-2026-12-24.md)) is unchanged; its result is an input here. Rerun: `bash transparent-calibration/run.sh`; every number is in [results.txt](transparent-calibration/results.txt). dE = colour difference dE00.

## Conclusion

1. **Recommended: a one-piece card** ([drawing](transparent-calibration/card.svg)), printed face down. It has four thicknesses of the filament, each over printed black, over printed white, and open behind. One photo from the front is enough; a second one against a screen or window is optional and serves as a check. It took 49 min and 14.9 g when sliced. No loose parts, so nothing to slot in.
2. **Expected error of the shown colours: 1.2 dE median (90 % below 2.4) from one photo**, 0.9 (1.9) with the second. These are random errors for an ideal, smooth plastic.
3. **The flat-layer model is the larger risk.** Light trapped in clear plastic travels about one scattering length sideways (7 mm at the app's assumed haze), whatever the thickness. Reading 12 mm cells with the endless-slab model costs 2 to 11 dE. Any design needs a model of the finite cell.
4. **Light from behind adds less than the rough calculation said**: about as much as taking the board photos twice.
5. **Print nothing until the frozen test is read.** If its fitted form passes, that form becomes the default and users need no measuring step.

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
- **Real fits** of synthetic photos (12 filaments, 6 each) give 0.5 to 1.8 dE; the calculation said 0.6 to 2.1.

**The lead's estimate, checked** (same four pieces, exact model): with the screen the tint goes from 2.2-4.2 % to 1.8-2.9 % and the scattering from 4.2-11.8 % to 2.7-10.5 %. Boards photographed twice give 1.5-3.0 % and 3.0-8.6 %. The two-flux version made the boards look worse than they are. The screen's real value is as an independent check: predict photo 2 from photo 1 before using it.

**Error of the flat model** in a 12 mm cell with black sides (`leak.py`):

| Filament           | Black, bonded | Black, gap | White, gap | White, bonded | From behind |
| ------------------ | ------------- | ---------- | ---------- | ------------- | ----------- |
| App's haze, 2 mm   | 1.3           | 7.3        | 5.3        | 9.2           | 2.5         |
| Cloudy (1.5), 4 mm | 1.7           | 2.2        | 4.0        | 4.0           | 9.5         |
| Tinted, hazy, 2 mm | 0.1           | 0.3        | 0.3        | 0.9           | 0.1         |

The cell is a plain box, so the error can be computed: `cell.py` traces it and returns the sensitivities a fit needs. The tables of sections 2 and 3 already use such cells.

## 3. The designs

Sliced with the command-line Studio 02.09.02.62; one see-through filament plus black and white; no supports in any of them.

| Design                                    | Isolates                                             | Time, grams                                    | Changes    | Photos       | Median (90 %) dE       |
| ----------------------------------------- | ---------------------------------------------------- | ---------------------------------------------- | ---------- | ------------ | ---------------------- |
| **1. One-piece card**, 76 x 41 mm         | absorption, scattering; transmission as a check      | 49 min, 14.9 g                                 | about 60   | 1 (+1)       | 1.2 (2.4); 0.9 (1.9)   |
| **2. Holder + step strip**, 70 x 43 mm    | the same with a defined air gap; block against walls | 17 min, 3.6 g once; 17 min, 5.0 g per filament | about 6; 0 | 1 (+1)       | 1.1 (2.7); 0.9 (2.1)   |
| 3. Upright card with air slot             | standing walls as printed                            | 97 min, 25.4 g                                 | about 200  | 1 (+1)       | 1.2 (2.7), if smooth   |
| 4. Frozen test: loose tiles, boards, mask | everything, plus mixtures                            | 96 min, 38 g (six filaments)                   | -          | 9, dark room | 0.7 (1.4) per filament |

**1. Card.** Black walls separate the cells; three black, three white and three open patches measure the light. All references and cells share one flat face, so no step shades another. Failure modes:

- Studio's preset is the textured plate, and the face takes its texture. A smooth plate avoids that.
- White and black purge left in the clear filament reads as haze.
- The open cells of the thin steps sit up to 7 mm in front of the screen. That gap is not in the numbers above.
- Bonded white has the largest finite-cell error.

**2. Holder and strip** ([drawing](transparent-calibration/holder.svg)). This is the owner's slot idea. The holder fills the corner the strip lacks, so turned or flipped strips do not go in. Two rails set a 0.4 mm air gap. The strip's own bridges are 1.6 mm. The holder lies on white paper. Failure modes: light passes between steps through the open slots, and paper differs. The fit uses 0.2 mm per side; a university guide for a Bambu H2D Pro gives 0.15 to 0.2 mm ([source](https://wiki.cci.arts.ac.uk/books/digital-fabrication-lab/page/design-the-clearance-and-tolerance), read as a search extract only). The P3C's value is unknown. Smallest way to get it: three notches of 0.1, 0.2 and 0.3 mm play in the holder's rim, tried with the strip's end.

**3. Upright card.** It has the surface of real walls but costs twice the time and is 142 mm long, above the 130 mm limit, so it would need two pieces. Rejected unless piece 11 shows that standing walls differ.

Also rejected: a clear layer lying over a printed air gap (its underside would be a rough bridge); a thin white layer as built-in diffuser (its own light loss becomes one more unknown; not calculated).

## 4. Ranking, and what the frozen test would change

1 (card), 2 (holder and strips), 4, 3. Accuracy does not separate 1 and 2. The card wins on handling; the holder wins from about the third filament and for research.

| Result of the frozen test                             | Change                                                                               |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Fitted form passes                                    | It becomes the default. The card is optional, for users who want more, or is dropped |
| Pure pieces fail                                      | Card, with the measured scattering and boards put into `design.py`                   |
| Little scattering (about 0.03 /mm)                    | 6 to 8 mm step matters more; finite-cell error is smaller                            |
| Cloudy (0.86 /mm or more)                             | Thin steps matter more; the open row needs larger windows                            |
| Piece 11 (standing) differs from piece 2 beyond noise | Design 2 with a second strip printed standing (28 min, 4.8 g)                        |
| No-surface form wins                                  | Repeat this calculation with that form before any print                              |

**For the lead, about the frozen test.** Its model assumes endless tiles. I ran its registered fit on synthetic readings of 20 mm tiles with planted optics:

- **Over the boards** it holds: held-out error at most 2.3 dE. But the fit hides the light lost sideways in the absorption (0.010 planted, 0.016 to 0.024 /mm found), which is wrong for larger parts.
- **From behind** the registered model reads mostly too bright, because the 12 mm mask window cuts off light that spreads inside the tile. The median of the three held-out pieces is 0.8, 1.0, 1.9, 4.6 and 4.4 dE at scattering 0, 0.03, 0.14, 0.5 and 0.86 /mm. The limit is 5, before any noise.

So a hazy filament could fail the transmission limit because of the mask, not the plastic. Suggestion: before the photos, register a second analysis with the finite tile beside the frozen one. No file or limit of the test changes.

## 5. Phase B: what the renderer has to answer

Not started. It waits for the corrected rough surface. **Accuracy first**, with the limits already in `tools/cardrender/CYCLES.md` (95 % interval within 0.3 %, at least 16 seeds):

1. Smooth clear slabs (scattering 0.03, 0.14, 0.5; 1 and 6 mm): alone, over a board with an air gap, over bonded black, and lit from behind, against `optics.py`. So far only cloudier slabs over nothing were compared.
2. One 12 mm cell and one 20 mm tile, against `cell.py`.
3. Rough clear slab without absorption in a white furnace: must return 1.000 (now 0.900). Then rough against Mitsuba.

**Then the scenes**, each as a pair that differs in one thing, for a clear, a hazy and a tinted filament:

| Scene                                                                  | Question                                  | Decides                              |
| ---------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------ |
| A. Card, even light: smooth face, then plate texture                   | Does the plate texture move the readings? | Smooth plate required or not         |
| B. 2 mm slab: flat, then with real 0.2 mm ridges as smooth geometry    | What do standing walls add?               | Design 1 or 2; needs no rough shader |
| C. Whole card against single cells; dividers 1.2 and 2.4 mm            | Light between cells                       | Divider width                        |
| D. Card 0, 3 and 7 mm from the screen, room light on                   | Gap behind thin steps, room light         | Whether photo 2 is usable            |
| E. Strip in the holder: gap 0.2, 0.4, 0.6 mm, tilt 0 and 1 degree      | Sensitivity to the fit                    | Needed tolerance                     |
| F. 30 mm strip seen through its end, ridged sides                      | Is the edge view worth it?                | Add it or drop it                    |
| G. Card under a window and a lamp, through the camera chain and reader | Glare, mirror images, caustics            | Photo instructions; end-to-end error |

Samples: standard error 0.3 % per reading, about 100,000 paths in even light (from the tracer). Small lamps through clear plastic converge far more slowly (caustics), so G comes last. **Time is unknown** until her graphics card has run a scene; time scene A at a tenth of the samples and scale. Pass for a design: its scene G photos, read and fitted blind, give the planted filament's colours within 2.4 dE for 90 % of readings.

## 6. Plan

1. Lead: decide on the second analysis of the frozen test, before its photos.
2. Frozen test is printed, read and scored as registered.
3. Put the measured scattering, boards and noise into `design.py`, rerun, and apply the table of section 4. Stop here if the fitted form passes.
4. Phase B accuracy checks, then scenes A to D for the card. E and F only if design 2 is chosen.
5. Connect `cell.py` to the fit as a table over absorption, scattering and thickness.
6. Owner approves the print. Predictions are registered first. The test data are thicknesses and parts that are **not** on the card (3 mm, a 20 mm block and one mixture); photo 2 is predicted from photo 1 before it is used.

## Not checked

Ridges and rough surfaces (all numbers assume smooth faces), forward scattering, printed dimensions, a real photo of clear plastic, PETG, how evenly the first layers print, several see-through filaments on one card, and the G-code beyond feature types, tool changes and `check_3mf.py`.

Sources: [Iser et al. 2022](https://cgg.mff.cuni.cz/wp-content/uploads/2022/09/Affordable_Spectral_Measurements_of_Translucent_Materials.pdf), [Elek et al. 2021](https://reality.tf.fau.de/projects/texture-repro/elek2021robust-lowres.pdf) (both read in extracts).
