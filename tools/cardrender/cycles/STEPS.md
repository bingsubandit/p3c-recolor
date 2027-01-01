# Plan of the Dec 29 evaluation, steps 0 to 2: predictions first, results after

Scripts, scenes and options cited below that are no longer in the tree are at commit b94b61d1.

Plan and pass / stop lines: [evaluation](../../../project/research/rendered-photos-evaluation-2026-12-29.md), section 5.
Opened development photos only. Each block of predictions is committed before the run it speaks of.

## Step 0, predictions (written before `render/lamps.py` was run)

The bug, checked first (6 mm white slab under even light, green): exact smooth 0.875; Cycles MULTI_GGX 0.876 (alpha
0.1), 0.894 (0.4); Mitsuba Beckmann 0.2, which the lamp fit used, 0.717. Confirmed.

The renders are those of the evaluation (run 52589184382: whole card, one picture per lamp, alpha 0.1 and 0.4). No new
render: a change of lamps is arithmetic. The fit is `lightfit.fit` as it was (paper, strips weighted together as much
as the paper, smoothing chosen on left-out paper); only the strips' rows are now rendered responses.

How the lines are read (fixed now): each of the four white strips is left out in turn; its number is render / photo,
green, on the whole-card picture (the right strip also on the fine crop). A roughness passes if all four are within
0.95 to 1.05. The step passes if a roughness in the range passes; stop if at both roughnesses a left-out strip is above
1.15.

| #   | prediction                                                                                         |
| --- | -------------------------------------------------------------------------------------------------- |
| 0a  | control: the scene's own lamps on the part scene give 1.30, 0.81, 1.04, 1.05 within 0.02           |
| 0b  | alpha 0.1: left-out right strip 0.95 to 1.10, the others 0.85 to 1.15 (pass uncertain; no stop)    |
| 0c  | alpha 0.4: left-out right strip 0.85 to 1.10, the others 0.80 to 1.20                              |
| 0d  | the right end's readings against the photo stay 3 to 9 dE00 (the plastics' share does not go away) |

## Step 0, result: **not passed; stop line not reached**

`render/lamps.py`, green, render / photo on the strip left out of the fit:

| roughness | white 1   | white 2 | white 3   | white 4 (right) | all four in 0.95 to 1.05 |
| --------- | --------- | ------- | --------- | --------------- | ------------------------ |
| 0.1       | **0.877** | 1.084   | **0.907** | 1.031           | no                       |
| 0.4       | 1.047     | 0.988   | 1.029     | **0.896**       | no                       |

No left-out strip is above 1.15. The right strip alone (the one the evaluation quotes) is 1.03 at 0.1 and 0.90 at 0.4.
The misses are low, on outer or middle strips; nothing was changed after seeing them. Step 1 uses even light and step 2
drawn lamps, so neither rests on this fit; continued with that said.

- 0a holds: scene's own lamps, part scene: 1.302, 0.812, 1.042, 1.047.
- 0b, 0c, 0d hold. Readings of the right end's cells with the fitted lamps: 3.3 to 8.4 dE00 from the photo, 1.6 to 4.4
  from the rendered plastic's true value (1.6 to 2.7 at roughness 0.1).
- Fitted to all four strips, strips are 0.98 to 1.02, but the right black strip is 0.57 (0.1) / 0.51 (0.4) and the base
  top 2.7 / 1.6 of the photo: the black surfaces stay wrong.
- True value, stated: the exact radiance of an endless smooth 6 mm slab of the recipe under even light, first surface
  reflection included, put through the reader's formula with the white and black slabs (`render/truth.py`).

## Step 1, predictions (written before any reading of these renders was computed)

The common error: median over the 16 cells of dE00 between a cell's reading and its true value, the reading taken from
the mean of the evaluation's 200 drawn lightings (`render/reader.py`, the evaluation's formula; roughness 0.1 / 0.4).

The ladder, each rung the one above with one thing switched off:

| rung | scene                                                                                     | prediction (0.1 / 0.4)     |
| ---- | ----------------------------------------------------------------------------------------- | -------------------------- |
| a    | 200 drawn lightings (existing renders)                                                    | 2.4 / 4.4 again            |
| b    | the room's 48 lamps equal (existing renders)                                              | 1.5 to 3.5 / 2.5 to 5      |
| c    | uniform sky: no lamps, paper or phone (`even.py card`)                                    | 1.0 to 3.0 / 2.0 to 4.0    |
| d    | surface off: flat smooth faces, the interface the true value assumes stays                | 0.5 to 1.5                 |
| e    | coarse picture off: the same at twice the resolution                                      | within 0.3 of d            |
| f    | neighbours off: each plastic alone, endless slab, at the camera's angle (`even.py slabs`) | 0.1 to 0.8                 |
| g    | the same seen along the normal, as the true value is                                      | 0.3 or less (the E1 check) |

The evaluation's order is surface, neighbours, coarse picture; the coarse picture is switched off before the
neighbours here, because a lone slab has no picture detail to resolve. The angle of view is a cause of its own (rung
g). Pass: g within 0.3 dE00 (median and every cell reported), and a to g assigned. Stop: more than 1 dE00 left at g,
or a step of the ladder that no named switch explains.

## Step 1, result: **passed (E1: 0.06 dE00 with everything off, limit 0.3; nothing unexplained)**

Run 52608134800. Median dE00 to the true value over the 16 cells, roughness 0.1 / 0.4:

| rung | scene                        | error           | what the switch removed (dE00 between this rung's readings and the one above, median; worst cell) |
| ---- | ---------------------------- | --------------- | ------------------------------------------------------------------------------------------------- |
| a    | 200 drawn lightings          | 2.40 / 4.38     |                                                                                                   |
| b    | 48 lamps equal               | 2.61 / 4.16     | lamps' distribution: nothing to speak of                                                          |
| c    | uniform sky                  | 2.45 / 4.43     | paper, phone, room: nothing to speak of                                                           |
| d    | surface off                  | 0.73            | **rough ridged surface: 1.66; 2.2** (0.1) and **3.47; 4.4** (0.4)                                 |
| e    | twice the resolution         | 0.70            | coarse picture: 0.24; 0.5                                                                         |
| f    | neighbours off, camera angle | 0.20            | neighbours and edges: 0.68; 3.7 (the yellow cell)                                                 |
| g    | along the normal             | 0.06 (max 0.12) | angle of view: 0.16; 0.8                                                                          |

- The common error is mostly the surface: the true value is that of a flat smooth face, and the reader's ratio does not
  take out what a rough ridged face adds. It doubles from roughness 0.1 to 0.4, which is not measured.
- Next is light crossing between neighbours, almost all of it in one cell: solid yellow, beside a black strip, reads its
  red channel 0.67 where the plastic's true value is 0.76, with the surface off (alone on an endless slab: 0.76). The
  reader has no correction for this; the model says it happens, no photo was asked.
- The eight predictions of step 1 held. Medians do not add.

## Step 2, first run: **void, the small lamps were noise** (run 52619142552, 1.8 runner-hours)

It printed 6.0 / 5.5 / 5.6 with black and 5.9 / 6.6 / 6.3 without (roughness 0.1 / 0.2 / 0.4). The two small lamps gave
about 1/500 of a room lamp's share of samples: 79 and 98 % of the pixels of a white strip were zero in their pictures,
and scaled up to their drawn brightness that noise made the photos. Not evidence either way. Rerun: the same views,
lamps, ranges, seeds, lines and predictions; each small lamp is rendered as bright on the face as the room and divided
out again, 2 x 192 samples in place of 128, so the noise left can be stated.

## Step 2, predictions (written before the run)

`cycles/photos.py` holds every range and seed; drawn from them, before any picture:

| what          | stated range                                                                                                                                            | drawn                                                            |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| views         | the fitted pose, and 4: azimuth -35 to 35 deg, elevation 5 to 45 deg, card 60 to 85 % of the width                                                      | (-17, 17, 80 %), (-29, 29, 78 %), (-22, 7, 67 %), (11, 27, 64 %) |
| small lamps   | 2: square, side 5 to 30 cm, 0.5 to 2 m away, azimuth -70 to 70 deg, elevation 20 to 70 deg                                                              | 71 mm at 0.86 m (42, 49 deg); 74 mm at 1.15 m (-3, 28 deg)       |
| one photo     | a view; the room's 48 lamps; half the time a window (1 to 3 of them 5 to 40 times); each small lamp half the time, 0.3 to 10 times the room on the face |                                                                  |
| the statistic | dE00 of a photo against the mean of the other 4 of its set of 5 (as the real cards); median over photos and cells; 400 sets                             |                                                                  |

Renders: one picture per lamp (50), 5 views, roughness 0.1, 0.2, 0.4, 504 px wide, 128 samples. Lamps have one colour
(white). No sensor noise, detector or guards.

Real photos (job 1, 10 opened): with black 3.27, without 1.17. **Pass:** with black 2.2 to 4.9 and without 0.8 to 1.8 at
some roughness. **Stop:** with black under 1.6 at every roughness.

| #   | prediction                                                                                       |
| --- | ------------------------------------------------------------------------------------------------ |
| 2a  | without black: 0.8 to 2.0 at every roughness                                                     |
| 2b  | with black: 1.0 to 2.5; more than without black at roughness 0.1; under the pass line 2.2        |
| 2c  | so the step more likely than not fails to pass; a stop (under 1.6 at every roughness): even odds |

## Step 2, result: **undecided: pass line not met, stop line not reached, and the render's noise is too large to tell**

Run 52623093141 (4.8 runner-hours), dE00:

| roughness | with black | without black | all  | render noise left, with / without |
| --------- | ---------- | ------------- | ---- | --------------------------------- |
| 0.1       | 3.42       | 3.87          | 3.69 | 2.46 / 2.30                       |
| 0.2       | 3.90       | 4.01          | 3.97 | 2.07 / 2.09                       |
| 0.4       | 3.80       | 4.45          | 4.17 | 2.63 / 2.51                       |
| real      | 3.27       | 1.17          |      |                                   |

- By the letter: with black is inside 2.2 to 4.9, without black is above 1.8 at every roughness, so the step does not
  pass; with black is not under 1.6, so it does not stop.
- Neither reading can be trusted: the noise (half the difference of the two renders of one photo) is of the size of the
  lines. Noise only adds movement, so the figures are upper bounds, more or less; whether the noise-free spread with black
  is under 1.6 is not known. Nothing was done to the statistic after seeing it (no denoiser, no larger windows).
- Noise falls with the square root of the samples: 0.4 dE00 would need about 36 times as many, some 170 runner-hours on
  the free runners. Her graphics card was not tried.
- Predictions 2a and 2b did not hold (noise); 2c (fails to pass) held.
- Runner-hours, steps 0 to 2: 9.4 of 12 (step 1 2.8, step 2 void run 1.8, rerun 4.8).

## Step 2, where the noise comes from (lead, Dec 29: part A), and predictions for the test render

`cycles/noise_share.py` on run 52623093141 (old numbers, seen; used for sampling only, never for a line):

- **The two small lamps cause nearly all of it**: median 0.97 to 0.99 of a reading's noise variance in a lighting (mean
  0.69 to 0.71, as a quarter of the lightings have neither on). No room lamp holds more than 0.022.
- By surface: cells 0.56 to 0.61, white strips 0.15 to 0.22, black strips 0.19 to 0.27.
- A reading's noise is 10 to 15 % of its value (median), 39 to 92 % in the worst tenth.
- Sparse grain more than a heavy tail: in the small lamps' pictures 78 to 84 % of a cell's pixels are zero in both
  renders; the worst 1 % of pixels hold 20 to 29 % of a cell's noise (room lamps 9 to 12 %). No angle stands out: all
  views and roughness values look alike.
- **Cause found in the settings**: the engine checks run with Cycles' light tree off, and then a lamp is asked in
  proportion to its **area**. A small lamp is about 1/100 of a room lamp's area, so it was asked about 3 times in 10 000
  whatever its brightness. Brightening it (the first rerun) could not help.

Test render, predictions first (view 0, roughness 0.1, 2 x 24 samples; new run, no line read from it):

| #   | prediction                                                                                        |
| --- | ------------------------------------------------------------------------------------------------- |
| A1  | light tree on: the noise variance of a reading at equal samples falls by 5 times or more          |
| A2  | path guiding on top: by a further factor, but it costs time; per hour within 0.5 to 2 times of A1 |
| A3  | the two settings agree in the mean with the old one within the old one's noise (both unbiased)    |

**Noise-corrected spread** (`photos.moved_in_a_set`, tested in `cycles/test_spread.py` before any use): the squared
distance of a photo to the others is the inner product of that difference taken from two independent renders, in the
metric of dE00. On made-up photos of known spread it is 0.93 to 1.05 of the true figure when the noise is up to half the
spread, 0.87 to 1.06 up to equal noise, 0.83 to 1.13 at twice; the plain figure is above the true one in every case
(1.04 to 3.4 times). **A line is decided only if the corrected figure, over its band, falls on one side.** New seeds only.

## Part A, result of the sampling test (run 52640978405, 0.25 runner-hours), and the decision to run

Noise of a photo's reading at 2 x 24 samples (dE00, half the difference of the two renders; no spread was read):

| setting            | with black | without | 90 % of readings under | lamp pictures, zero pixels of a cell | seconds per render |
| ------------------ | ---------- | ------- | ---------------------- | ------------------------------------ | ------------------ |
| as before          | 4.19       | 4.26    | 17.2                   | 98 %                                 | 112                |
| light tree         | 2.91       | 3.42    | 8.2                    | 1 %                                  | 148                |
| light tree, guided | 2.58       | 2.97    | 9.5                    | 1 %                                  | 119                |

- A1 did **not** hold: the variance at equal samples fell by 1.3 times at the median, not 5. The paths now reach the
  small lamps (the cause was real), but what a path brings still depends on leaving the plastic towards a small patch
  of sky. A2 held only weakly. A3 held: the means agree with the old setting's (ratio 1.01, guided 1.02).
- Allocation: light tree and guiding, each small lamp rendered as bright on the face as the room, more samples for all;
  no lamp has its own render (the room's lamps hold under 0.15 of the noise). 0.4 dE00 per reading would take about
  100 runner-hours (from 2.3 at 4.8 hours, 1.5 times less at equal samples, noise as one over the root of the samples;
  an estimate that is likely low, the old settings converged slower than that). Her card: at the 10 to 40 times a CPU
  runner that was guessed, never measured, 2.5 to 10 hours, without guiding (CPU only), so 2 to 3 times more.
- **The corrected figure does not need 0.4**: it was tested with noise up to twice the spread. So step 2 is run once:
  the same views, lamps, ranges, statistic and lines, 2 x 512 samples, new seeds (11, 12), about 21 runner-hours.

Predictions, before the run: noise 0.6 to 1.3; corrected figure with black 1.5 to 3.5, without 1.5 to 3.5; the pass
line is not met (without black stays above 1.8); the stop line is not reached. A line is decided only if the corrected
figure, widened by the estimator's band for the measured noise over spread (up to 0.5: 7 %, up to 1: 15 %, up to 2:
17 %), falls on one side.

## Step 2, the run with the noise taken out: **undecided** (run 52642498347, 20.6 runner-hours, Dec 30)

15 of 15 jobs, 2 x 512 samples, seeds 11 and 12, dE00 as printed by `photos.py read`. The band is the one committed
before the run (noise over corrected spread up to 0.5: 7 %, up to 1: 15 %).

| roughness | noise, with / without | plain, with / without | noise taken out, with / without | with black, over its band | without, over its band |
| --------- | --------------------- | --------------------- | ------------------------------- | ------------------------- | ---------------------- |
| 0.1       | 0.98 / 1.00           | 2.07 / 2.53           | 1.40 / 1.84                     | 1.19 to 1.61              | 1.56 to 2.12           |
| 0.2       | 0.85 / 0.86           | 1.63 / 2.24           | 0.96 / 1.66                     | 0.82 to 1.10              | 1.41 to 1.91           |
| 0.4       | 0.65 / 0.74           | 1.23 / 2.39           | 0.69 / 1.78                     | 0.59 to 0.79              | 1.66 to 1.90           |

Real photos: with black 3.27, without 1.17.

- **Pass line (with black 2.2 to 4.9 and without 0.8 to 1.8 at some roughness): not met.** With black tops out at 1.61.
- **Stop line (with black under 1.6 at every roughness): not reached.** At roughness 0.1 the band's upper end is 1.61,
  0.01 over. The rule is left as written, so the step is undecided.
- What limits it: at roughness 0.1 the render's noise is 0.7 of the spread, which puts the band at 15 %. A band of 7 %
  (noise up to half the spread) would need about twice the samples, some 42 runner-hours. **No further run.**
- Against the predictions: noise 0.6 to 1.3 held (0.65 to 1.00); with black 1.5 to 3.5 did not (0.69 to 1.40); without
  1.5 to 3.5 held, though "stays above 1.8" did not at 0.2 and 0.4; pass not met and stop not reached both held.

## Detection pilot (lead, Dec 30): are photos good enough for card DETECTION affordable?

Development data throughout: no line is passed or stopped on it, no finder is tuned on it. Denoised pictures are for
detection only, never for a colour reading (file names end `.detect-only`). Code: `../detect/`.

**Ranges, written before any rendered photo.** From 23 opened real photos of cards (Dec 13: 4; job 1: 19;
`detect/metrics.py`, decoded pixels and linear decoder units; the kept-closed photos were not read):

| measured                           | min, median, max         | drawn                                                                                           |
| ---------------------------------- | ------------------------ | ----------------------------------------------------------------------------------------------- |
| camera azimuth, elevation (deg)    | -39, -2, 19 ; 4, 24, 40  | 3 views: (0, 20), (-35, 38, roll 8), (10, 22)                                                   |
| camera distance (mm)               | 99, 125, 202             | 125, 140, and 240 ("small in the frame", beyond the real range)                                 |
| card width, share of the picture   | 0.48, 0.78, 0.93         | follows from the distance                                                                       |
| white strips' level                | 0.05, 0.35, 1.1          | exposure: white strips at 0.08 to 0.6, uniform in the logarithm                                 |
| brightest over darkest white strip | 1.05, 1.25, 3.3          | room lamps in 8 groups, each 0.3 to 3 times (uniform in logarithm)                              |
| window; small lamps                |                          | window half the time, 5 to 40 times; each lamp half the time, 0.3                               |
|                                    |                          | to 10 times the room on the card                                                                |
| white strips' R/G ; B/G            | 0.79 to 1.12 ; 0.84 to   | white balance: both drawn uniform over these; each group of lamps                               |
|                                    | 1.34                     | also tinted by a normal 5 % in R and B                                                          |
| ISO, exposure time, colour tags    | 40 to 640, 1/117 to 1/30 | the whole tag set of one of the photos at ISO 64 to 640 (the measured range)                    |
| edge width, 10 to 90 % (px)        | 3.0, 4.6, 9.1            | hand movement half the time, straight, 0.5 to 2.3 sensor px (the chain's measured limit); glare |
|                                    |                          | off, or one of the chain's settings 96, 384, veil                                               |
| noise in a white strip (linear)    | 0.002, 0.004, 0.005      | from the sensor model at the drawn ISO (not fitted to these)                                    |

### Pilot, result (run 52683009396, 4.9 runner-hours; 30 photos, 10 per view)

One picture per light group at 4032 x 3024 and 24 samples, each denoised: 0.79 runner-hours (small), 1.84 (tilted),
about 2.0 (front, without its 0.29 h reference). Lines: [plan](../../../project/research/rendered-photos-plan-2026-12-30.md), Track 1.

| finder  | front    | tilted  | small    | all      | worst corner, mm: median, max | real job 1 photos |
| ------- | -------- | ------- | -------- | -------- | ----------------------------- | ----------------- |
| present | 1 of 10  | 0 of 10 | 4 of 10  | 5 of 30  | 0.26, 0.27                    | 12 of 25          |
| next    | 10 of 10 | 8 of 10 | 10 of 10 | 28 of 30 | 0.24, 0.44                    | 18 of 25          |

- Refusals. Present: 15 "the strips change along their length (the card ends are not where the fit put them)", 10 "only
  35 to 67 % of the strip edges were found". Next: 2 "the pattern fits in more than one place". The guards refused none
  of the photos that were found. No outline was off by more than 0.9 mm.
- The accept rates are not the real photos' (the photos differ: job 1 has hand, stool and low light; nothing was tuned).
- **Line "denoised against high-sample renders, 19 of 20 and corners within 0.1 mm": not decided.** The front job's
  reference is a crop of 384 x 192 px for the error measurement, too small to find a card in; the pairs need a render
  of the whole card. On that crop (8 lightings, 192 samples against 24) the median error is 25 % of the level without
  denoising, 16 % denoised per light group and 17 % denoised after summing: per group is as sound as after the sum.
- **Cost line:** as run, two of three views are above 1.5 runner-hours; the stop applies only without a denoiser.

Against the opened real photos (10 %, median, 90 %; `detect/metrics.py`, the same code on both):

| measure                      | real                   | made                   |
| ---------------------------- | ---------------------- | ---------------------- |
| white strips' level          | 0.08, 0.35, 0.62       | 0.10, 0.31, 0.52       |
| black strips' level          | 0.005, 0.015, 0.055    | 0.006, 0.017, 0.034    |
| noise, white strip           | 0.0025, 0.0039, 0.0048 | 0.0020, 0.0039, 0.0057 |
| noise, black strip           | 0.0009, 0.0012, 0.0022 | 0.0006, 0.0010, 0.0016 |
| edge width 10 to 90 %, px    | 3.3, 4.6, 6.3          | 2.5, 3.2, 5.1          |
| brightest over darkest strip | 1.08, 1.25, 2.7        | 1.07, 1.14, 2.9        |
| surround over white          | 0.47, 0.68, 1.8        | 0.54, 0.89, 1.2        |

`stats.py` against `real_stats.json` (the four Dec 13 photos): edge width and the fall of light near edges agree; the
layer lines are far weaker (cells 0.2 to 0.6 against 2.2 to 3.7, black strips 0.9 to 4.2 against 4.6 to 8.5), the edges
lie far closer to the plan (rms 0.09 against 0.27 to 0.29), and the light's slope along the card reaches 100 (real: at
most 43): the range of the room's lamp groups is too wide at its top. It was left as written.

Unlike a photo, by eye: flat matt boxes behind, clean uncreased paper, no hand or shadow of a phone, perfectly straight
edges, a too even print surface, and coloured mottling on white strips in dim views (denoiser).

**Size.** The app's finder works on a picture at most 1600 px on its longer side (`cardDetect.ts`, the same in the next
one), and it reads the 2016 x 1512 decode. The same 30 photos made from the renders averaged to half their width and
height (`photos.py --shrink 2`, what a 2016 x 1512 render holds, with four times the samples per pixel): the same accept
or refuse in 29 of 30 (next finder; 28 of 30 present), corners moved by 0.03 mm (median; 90 %: 0.06).

Averaged to a quarter (1008 x 756, below the finder's 1600) the finder's result still holds: 30 of 30 (28 present),
0.03 mm. It is not recommended: the edges D1 compares would be interpolated, and such an average carries 16 times the
samples per pixel, so it says even less about the noise.

**For D1:** render at 2016 x 1512, 24 samples, denoised: a quarter of the pixels, so about 0.2 to 0.5 runner-hours a
scene (scaled, not timed), 0.4 on average, 16 for 40 scenes. Not tested: the denoiser on a render that small (the noise
of 24 samples at that size is in none of the pictures above), so D0 should time one scene and check it.

## Detection scenes (D0, Dec 30; written before any render of them)

One scene is one draw of `detect/draw.py` from its seed: a render (2016 x 1512, one picture per light group, denoised),
then `detect/snap.py` draws lighting weights and camera and writes the DNG. All made files say `source: rendered`
(`tools/tests/test_rendered_firewall.py`). "Real" below: the 22 opened photos (APC_0056 to 0098; comparison photos and
set N stay closed). They are development data: the ranges were chosen on them, so agreement with them is no test.

**Strata, reported apart.** Ordinary: what the app asks for. Hard: what it must survive or refuse.

**Seeds.** Every draw follows from SHA-256 of `salt/stratum/index` (draw, render and camera seeds with it). Development
salt: `d1-dev`; the D0 line scene: `d0-line`. Locked set: the salt is the hash of the commit that freezes generator and
finder, and nothing of it is rendered before. Splits are by whole scene.

**Changed Dec 31** (lines of real layers; the D0 figures below were rendered before this). A mixed cell is its real
sub-layers, one plastic each (height share x 0.2 mm, higher slot on top), with mesh rows at their boundaries and
mid-beads; the plastics are drawn one per filament slot, not one per cell; the fine roughness is drawn per scene from
0.1 to 0.4 (was 0.2); a render is raw at the sensor's size with 6 samples (`views.py`; was denoised, half size, 24).

| range                       | ordinary                                                 | hard        | real photos, or the source of the figure                                                                                   |
| --------------------------- | -------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------- |
| azimuth, degrees            | -40 to 40                                                | -55 to 55   | -39 to 19                                                                                                                  |
| elevation, degrees          | 4 to 45                                                  | 2 to 55     | 4 to 40, median 24                                                                                                         |
| card share of picture width | 0.5 to 0.93                                              | 0.3 to 0.95 | 0.48 to 0.93 (distance follows: 99 to 202 mm real)                                                                         |
| roll, degrees               | -10 to 10                                                | -20 to 20   | -9 to 9                                                                                                                    |
| focus distance error        | 2 %                                                      | 8 %         | assumption; the lens's blur follows from it                                                                                |
| near lamp distance, mm      | 120 to 1200                                              | 60 to 200   | chosen for the light slope, below                                                                                          |
| lamp weight over the room   | 0.5 to 30                                                | 5 to 100    | each lamp on with 0.8 / 1; the other small lamp of a hard scene 500 to 2000 mm                                             |
| window-sized lamp           | 0.5 to 1.2 m, 0.8 to 2 m away, on half the time          |             | assumption                                                                                                                 |
| hand or phone before a lamp | none                                                     | 7 of 10     | no measured share; 40 to 150 mm above the card, its shadow only                                                            |
| white paper under the card  | always                                                   | 7 of 10     | the app asks for it; creases: 0 to 4 folds of 1 to 6 degrees (assumption)                                                  |
| white level of the card     | 0.04 to 1.2                                              | same        | 0.05 to 1.1                                                                                                                |
| ISO and white balance       | tags of real photos, ISO 64 to 640; R and B as the pilot |             | 40 to 640 (below 64 there is no noise measurement)                                                                         |
| hand movement, sensor px    | 0.3 to 1.5                                               | 0.5 to 4    | half the time; assumption                                                                                                  |
| spread of the lens          | 0.2 px to the upper limit, log-uniform                   | same        | `camera/params.py`: the limit is fitted to print edges, anything down to 0.2 px is allowed                                 |
| strip edge off the plan, mm | rms 0.25 per edge, 0.07 more per row                     | same        | measured on the 3 opened cards: the same in every photo of a card (0.22 to 0.28 mm), top and bottom row 0.07 to 0.10 apart |

**Light slope along the card** (`stats.profile`, % per 100 mm on the white strips). Real 22: 2.7 to 140, median 26 (the
4 photos of `real_stats.json`, 13 to 43, were the narrow end). Predicted from the lamps alone (no shadows), 300 scenes
of 10 lightings each, 2.5 / 50 / 97.5 % / max: ordinary 0.2 / 17 / 98 / 215, hard 1.3 / 26 / 137 / 285. So the central
95 % of the hard draws reaches the steepest real photo's level and the largest draw goes twice beyond it; beyond,
because 22 photos put their own maximum only near the 96th percentile of what users will send.

**Looks.** Room: 20 indoor environment pictures; table: 8 wood and 8 fabric textures (all Poly Haven, CC0, fetched by
the job, nothing committed); 0 to 15 boxes behind, plain or textured. Cell plastics at random, not our filaments:
extinction log-uniform from half to twice our filaments' range, albedo 0.05 to 0.98. Card design: today's only.
Layer lines: geometry unchanged (the beads' round ends, 0.1 mm grooves, is the deepest a 0.2 mm layer gives); the
pilot's weak lines came from the spread held at its upper limit, so the spread is drawn.

**The D0 runs** (`cardrender-cycles.yml`, about 5 runner-hours): the line scene (straight on, easy) at 24 samples
denoised and three times at 64 samples raw (their mean is the 192-sample reference), and one hard scene at 24 samples,
both timed. Lines as in the plan: with 20 draws of lighting and camera, the same on both renders, the same accept or
refuse in 19 of 20 and corners within 0.1 mm median, per finder; corners within 0.1 mm on the easy scene
(`detect/corners.py`, no finder; the finders' errors are reported beside it).

### D0, result (run 52722597765, about 3 runner-hours)

Line scene, 20 draws of lighting and camera on both renders. Render time on a free runner: line scene 884 s at 24
samples (0.25 h), hard-006 488 s (0.14 h); 64 samples raw 2733 to 3077 s; denoising 8 s.

- **Corners, easy scene: pass.** `detect/corners.py` (no finder), worst corner of each of the 20 draws: median
  0.085 mm, 17 of 20 within 0.1 mm, largest 0.117. The finders' own corner error there: median 0.13 mm.
- **Denoising line: fail, both finders**, and the reference was unfit: 192 samples raw holds more noise than 24
  denoised, so this did not test what was meant. Present: same outcome 17 of 20 (1 found/found, 16 refused/refused, 3
  mixed). Next: 9 of 20 (7 found/found, 2 refused/refused, 11 mixed). Accepted, 24 against reference: present 3 and 2,
  next 18 and 7. Corners moved where both accept: median 0.055 and 0.058 mm (inside 0.1).

**Blotches on the white strips** (`detect/bands.py`, the present finder's evenness check at the true corners;
acceptance set before the numbers: median band residual at most 0.3 grey levels, median chi-square at most 4).

| pictures                                 | residual top / bottom, grey levels    | chi-square     |
| ---------------------------------------- | ------------------------------------- | -------------- |
| 18 opened job 1 photos                   | 0.22 / 0.24                           | 1.6            |
| 24 samples denoised (20 draws)           | 0.44 / 0.38                           | 9.5            |
| 192 samples raw (20 draws)               | 0.71 / 0.66                           | 8.5            |
| no sensor noise: 24 denoised (10)        | 0.39 / 0.39                           | 9.5            |
| no sensor noise: raw 64 / 128 / 192 (10) | 1.14 / 1.00, 0.95 / 0.80, 0.79 / 0.64 | 10.8, 8.1, 8.3 |

**Cause: the render's own noise, not the scene and not the sensor.** The three independent 64-sample renders (no sensor
noise) share nothing of their misfit: on white ends each holds 1.8 grey levels rms, their cross products 0.0; black
ends 0.95 and 0.13. So the scene's own part is at most 0.13 grey levels. At 24 samples denoised, what is left is the
denoiser's smoothed render noise. Raw samples cannot reach 0.3 at any affordable count (0.79 at 192, falling as about
N^-0.4). Fails at 24 samples; the samples needed with the denoiser follow from the 48 and 96 sample renders
(`cardrender-cycles.yml`, about 1.5 runner-hours), measured, not extrapolated.

Other figures against the real photos (one scene, so only what does not depend on the view): strip edge place rms
0.25 mm (real 0.27 to 0.29), edge width 0.45 mm (0.56 to 0.61), layer lines still weak (cells 0.6 against 2.2 to 3.7,
black strips 2.1 against 4.6 to 8.5).

Not built: D1's 10 scenes without a readable card.

### D0, the new denoising line (written Dec 30, before any number of the 48 and 96 sample renders)

**Reference: the line scene at 96 samples, denoised.** Same limits: the same accept or refuse in at least 19 of 20
draws, per finder, and corners within 0.1 mm median where both accept. It replaces the raw 192-sample reference
**after that result was seen**, because that reference was noisier than the pictures it was to judge (192 raw samples
misfit 0.79 grey levels on the white ends, 24 denoised 0.44). The first line stays recorded as **failed** (present
17 of 20, next 9 of 20). Weakness of the new line: both sides are denoised, so a fault the denoiser makes in both, a
bias at an edge or a smoothed-away texture, cannot show in it.

The blotch limits are unchanged: median band residual at most 0.3 grey levels, median chi-square at most 4, judged per
sample count (24, 48, 96); the count taken is the lowest that passes.

### D0, result against the new line (run 52743907201; 20 draws at 24 and 96 samples, the first 10 of them at 48)

| samples, denoised | render, line scene | residual top / bottom | chi-square | blotch limits |
| ----------------- | ------------------ | --------------------- | ---------- | ------------- |
| 24                | 884 s, 0.25 h      | 0.44 / 0.38           | 9.5        | fail          |
| 48 (10 draws)     | 2819 s, 0.78 h     | 0.31 / 0.44           | 7.8        | fail          |
| 96                | 5580 s, 1.55 h     | 0.28 / 0.36           | 5.9        | fail          |

**No sample count passes, so D0 stops here**: layer lines and edge width were not corrected and the 10 scenes without a
readable card not built. The limits are unchanged.

- **New denoising line, 24 against 96.** Next finder: **pass**, same outcome 19 of 20 (18 found/found, 1
  refused/refused, 1 mixed), corners moved 0.036 mm median. Present finder: **fail**, 14 of 20 (2 found/found, 12
  refused/refused, 6 mixed), corners 0.042 mm. At 96 samples the present finder still refuses 13 of 20, 9 of them for
  "the strips change along their length". (48 against 96, 10 draws: present 8 of 10, next 10 of 10.)
- **Corners without a finder**, worst per draw: median 0.086 mm, 17 of 20 within 0.1 at 24 samples; 0.083 mm, 20 of 20
  at 96.
- **What remains.** Only the white ends misfit more than the real photos'. The top ones are random and fall with
  samples (0.58, 0.41, 0.34 grey levels median). The bottom ones hold one fixed shape in every draw and at every count:
  the band nearest the foot reads 1 grey level dark and the next two 0.5 bright (-0.94, -1.00, -1.01 at 24, 48, 96).
  The renders without the denoiser do not show it (raw 64 to 192: no common shape). So it is the denoiser's bias at the
  foot junction, likely because the guides of a glass shell over a scattering volume carry no edge there (not tested).
  The new line cannot see it, as written: both sides have it.

Options, for the lead: (1) give the denoiser noise-free guides that hold the card's colours and edges (a second,
opaque pass), tested with one 24-sample render that keeps the raw pictures, about 0.3 runner-hours; (2) more samples on
the card's pixels only (adaptive sampling or a card crop), which treats the random part, not the bias; (3) judge only
the next finder on renders, which passes the denoising line at 24 samples; a scope decision, and the blotch limits
still fail.

### D0, the denoiser's guides: the cause tested before the fix (dev box, no runner-hours)

A crop of the line scene at 16 samples, with the render's own guides and those of a second pass with the card's blocks
opaque and matt (`views.py`, `opaque_shell`: cell colour as two-stream diffuse reflectance; 32 samples).

- **Albedo guide of the light's render: 1.000 over the whole card and foot.** No edge at the foot junction, at a strip
  edge or at a cell edge. The opaque pass has all of them.
- **Normal guide of the light's render: it does hold the foot junction** (the foot's top turns away from the face) and
  a line at each strip edge, and nothing where one cell's colour ends and the next begins. The opaque pass's normals are
  the same. So the explanation "the guides carry no edge through the shell" is **wrong as written for the foot junction**:
  only the albedo edge is missing there.
- A rough look at what the albedo guide alone changes (the same 16-sample crop, both guide sets, 4 white strips, no
  camera chain): the band by the foot goes from -3.0 to -2.5 grey levels. Too noisy to judge on, and not a sign that the
  albedo edge is the whole cause.

Stopped here, as the rule was: no 24-sample render with kept guides was made (`views.py --keep` is ready for it).

### D0, denoiser variants (written before the kept render and before any number from it)

One render of the line scene at 24 samples, kept raw with its own guides and the opaque pass's (`views.py --keep`).
Offline on that one render (`snap.py --denoise`), 20 draws each, the same draws for all:

1. `old`: the render's own guides, each light group denoised (what D0 did);
2. `old-sum`: the same guides, the lit sum of the groups denoised (shows summing alone);
3. `new`: the opaque pass's albedo and normals (the same geometry; only the albedo is new), each group;
4. `new-clean`: as 3, OIDN told the guides are noise-free (cleanAux);
5. `new-clean-sum`: as 4, the lit sum denoised;

beside `raw`, not denoised, for the band shape. **Limits unchanged**: median band residual at most 0.3 grey levels and
median chi-square at most 4, **top and bottom each**. **Choice:** the first in the order 1 to 5 that passes all four
figures. No variant is added after the numbers are seen; if none passes, this was the last denoiser attempt.
**cleanAux** is used only if the guides hold no noise: two opaque passes with other seeds must differ on the card by at
most 0.01 rms in albedo and in normals; otherwise 4 and 5 are reported as not valid.

**Confirmation** (only if a variant passes, once, at that variant and 24 samples): scene `confirm`, straight on as the
line scene (azimuth 0, elevation 15, share 0.75, no near lamp, nothing casting a shadow), with its own draw of room,
lamps, cell colours and print edges (salt `d0-confirm`). It must pass the same four figures with 20 draws, and the
denoising line is judged again on it for both finders against its 96-sample render denoised the same way. Only then
does the setting count. All of this, the first render included, within 2 runner-hours.

### D0, denoiser variants: result (run 52771486525; render 929 s, both opaque guide passes 389 s)

**No variant passes. This was the last denoiser attempt.** The confirmation scene was not rendered.

Guide noise between two opaque passes, on the card: albedo 0.0027 rms, normals 0.034 rms (limit 0.01). So cleanAux is
not valid for these guides and variants 4 and 5 could not have been chosen; they fail besides.

| variant (24 samples, 20 draws) | residual top / bottom | chi-square top / bottom |
| ------------------------------ | --------------------- | ----------------------- |
| limit                          | 0.3                   | 4                       |
| 18 real photos                 | 0.22 / 0.24           | 1.25 / 1.70             |
| raw                            | 1.62 / 1.55           | 11.0 / 13.6             |
| 1 `old`                        | 0.41 / 0.40           | 9.2 / 10.2              |
| 2 `old-sum`                    | 0.39 / 0.39           | 8.3 / 9.5               |
| 3 `new`                        | 0.36 / 0.38           | 7.5 / 9.2               |
| 4 `new-clean` (not valid)      | 0.35 / 0.33           | 6.2 / 6.9               |
| 5 `new-clean-sum` (not valid)  | 0.47 / 0.38           | 9.6 / 7.7               |

Mean shape of the white ends' misfit, grey levels, band 1 nearest the end; standard error over the 4 white strips (the
20 draws share one render, so they are not independent):

| bottom ends   | 1     | 2     | 3    | 4    | 5     | 6     | 7     | 8    | standard errors |
| ------------- | ----- | ----- | ---- | ---- | ----- | ----- | ----- | ---- | --------------- |
| raw           | -0.10 | -1.48 | 1.47 | 1.96 | -0.84 | -1.65 | -0.55 | 1.42 | 0.4 to 1.4      |
| old           | -0.95 | 0.20  | 0.72 | 0.59 | -0.41 | -0.75 | -0.22 | 0.58 | 0.02 to 0.25    |
| old-sum       | -1.06 | 0.25  | 0.59 | 0.44 | -0.40 | -0.66 | -0.29 | 0.53 | 0.07 to 0.44    |
| new           | -1.01 | 0.28  | 0.86 | 0.62 | -0.48 | -0.73 | -0.21 | 0.58 | 0.08 to 0.34    |
| new-clean     | -0.55 | 0.09  | 0.60 | 0.73 | -0.80 | -0.74 | -0.09 | 0.74 | 0.13 to 0.38    |
| new-clean-sum | -0.47 | -0.10 | 0.63 | 0.86 | -0.71 | -0.80 | -0.07 | 0.79 | 0.07 to 0.46    |

Top ends: raw 0.90, -0.81, -0.17, -1.41, 0.04, 1.50, 0.71, -1.03 (standard errors 0.4 to 1.4); every denoised variant
within 0.65 of zero.

**24 raw samples cannot show a 1 grey level bias**: its standard error per band is about 1. Denoised minus raw has the
same error, so this render neither confirms nor refutes the bias at the foot; the case for it remains the shape repeating
across 24, 48 and 96 denoised and its absence in the pooled raw renders of D0.

**Summing before denoising** does not break relighting from one render: the raw light groups are kept, weighted, then
denoised. It costs one denoise per lighting (4.6 s at 2016 x 1512 on the dev box) instead of four once per render, and
the raw groups and guides must be kept (79 MB per scene). It did not help here.

**Costed, not built** (runner-hours per scene; 39 s per sample for the whole frame, this render). Raw noise on the white
ends falls no faster than 1/sqrt(samples), so reaching 0.3 from 1.6 needs at least 700 samples (1100 to 3000 at the rates
measured up to 192), and chi-square (8 to 10 for raw at 64 to 192) may still fail.

| option                                                      | per scene            | 40 scenes   |
| ----------------------------------------------------------- | -------------------- | ----------- |
| card pixels alone at 700 samples, not denoised, rest as now | 1.3 to 7.6 h or more | 50 to 300 h |
| whole frame at 700 samples, denoise all but the card        | 7.6 h                | 300 h       |

The lower figure assumes a card pixel costs what an average pixel does (the card is about 14 % of the frame); paths in
the plastic make it dearer, and the one crop timed on the dev box suggests the card is most of the cost. Not measured on a
runner. Untested and outside what was asked: the noise is from light scattering inside the plastic, so a card drawn as an
opaque surface (as the guide pass is, about 200 s for 64 samples) would not have it; that changes the scene model and is
the lead's to decide.

## The PC folder against the present Linux code (plan's step P1, Dec 30)

**First line, failed, kept on record** (run 52805963952): the line scene through the package on Windows against the D0
code on Linux (a807b536), 2 seeds a side, 128 samples, quarter size, `cycles/pc/parity.py`.

| light group | ratio (0.75 to 1.33) | level (Linux over package) |            |
| ----------- | -------------------- | -------------------------- | ---------- |
| world       | 0.909                | +0.09 % (se 0.02)          | ok         |
| window      | 0.939                | +0.52 % (0.14)             | ok         |
| lamp0       | **1.392**            | +0.23 % (0.03)             | **not ok** |
| lamp1       | 1.085                | +0.21 % (0.14)             | ok         |

**Cause: path guiding**, on in the D0 code (`views.py`) and off in the package (Cycles guides on the processor only, so
the graphics card renders without it either way). Diagnosis, after those numbers, run 52810640177:

- The difference is on the card: guided brighter there by 4.1 / 2.2 / 3.3 / 1.8 % (world, window, lamp0, lamp1), at most
  0.11 % elsewhere. The card crop alone, 6 guided and unguided seeds of 64 samples: +2.7 / 3.7 / 3.4 / 3.3 % (se 0.3 to
  0.7).
- Not the platform: the package's batch path on Linux against Windows with the same seeds, levels within 0.05 % on the
  card. Not the code: the package against the D0 code with guiding off, card -0.2 to -0.4 % (lamp1 -1.6 %, inside its
  seeds' 2 %).
- The check's card patch rendered guided: **+2.40 +- 0.10 %** against its expected value (unguided, 16 x 4096 samples).
  The two slabs under a uniform sky, guided, agree with their exact values (-0.03 +- 0.05, 0.00 +- 0.03 %).
- **Guided is taken to be the biased side on the card.** There is no exact value for the card's shape, so this is a
  judgement: the unguided render has clamping, glossy blur and light threshold off, each contribution is bounded by the
  lamp it came from (so rare paths cannot hide 2 % at these counts), and unguided Cycles met the exact slabs and Mitsuba
  on the seams.

**Recorded results rendered with guiding on, which could change** (none rerun):

- Step 2 with the noise taken out (run 52642498347): its readings are of guided renders. A common factor cancels in a
  reading, an uneven one (dark parts are raised most) does not; by how much was not measured. "Undecided" rested on 1.61
  against a stop line of 1.6. Part A's "means agree" (guided 1.02) was too noisy to see a few per cent; its noise
  ranking stands.
- D0: the raw-render blotch figures (192 samples, 0.79 grey levels) and the sample counts the plan derived from them
  (1700 to 4200) came from guided renders, which here were noisier from seed to seed (squared differences 1.2 to 1.6
  times). The unguided counts may differ. Its corners (geometry) and its 24 against 96 line (guided both sides) stand as
  comparisons; card levels in those pictures are high by a few per cent.
- Detection pilot: card levels high by the same amount, small against its drawn lighting ranges; finder counts unlikely
  to change.
- Not affected (guiding off): the engine checks, the card check's expected values, `diag.py`'s roughness, level and ridge
  tables.

**New line, like with like, written before its numbers:** the D0 code with path guiding off (seeds 2 and 3) against the
package on Windows (seed offsets 3000 and 4000), same scene, size, samples, statistic and limits as the first line, once.
If it fails: stop and report. Seen before writing it: levels of the other seeds, unguided, within 0.15 % over the whole
picture.

**New line, result: passed** (run 52813602350; the package is artifact 18259771025, unchanged).

| light group | ratio (0.75 to 1.33) | level             |     |
| ----------- | -------------------- | ----------------- | --- |
| world       | 0.851                | +0.01 % (se 0.02) | ok  |
| window      | 0.952                | +0.06 % (0.12)    | ok  |
| lamp0       | 1.121                | -0.01 % (0.02)    | ok  |
| lamp1       | 0.884                | +0.01 % (0.16)    | ok  |

## The card patch's reference, measured anew (Dec 31)

The Windows folder job failed its own check (run 52879630607): card patch 0.1336884, +0.485 % (+-0.065) from the stored
0.1330436; the other seven rows passed. The stored value was measured before mixed cells got the mesh rows of their
sub-layers (6fb364d2; the patch's plastics are still the blends of the scene file, its mesh changed).

Criterion, written before the runs: that is the cause if Linux's processor gives the stored value with the code before
6fb364d2 and the Windows value with the present code, each within the two runs' combined error as `run.py` computes it.
Run 52885989613, 16 seeds of 4096 samples, seeds 501 on:

| code                       | value     | against           | difference (+-)  |
| -------------------------- | --------- | ----------------- | ---------------- |
| before 6fb364d2 (81021b91) | 0.1329917 | stored, 0.1330436 | -0.039 % (0.094) |
| present (45d8261c)         | 0.1336472 | Windows 0.1336884 | -0.031 % (0.094) |

Both agree. `pc/expected.json` now holds the present Linux value and its error (never the Windows one, which the check
tests), with a hash of what it was measured on (scene file, built meshes, shader and settings functions); a fast test
(`pc/test_same_scene.py`) fails when that no longer matches. The check's limits are unchanged.

## Layer lines: the proof test (Dec 31)

Registered before its renders: [plan](../../../project/research/rendered-photos-plan-2026-12-30.md), part C (rule,
result, decision). `layers.py`, run 52869755263, commit f465e906, spread 0.575:

| roughness | median misfit, layered | within 2 | mixes, layered / blended | C100  | M100 | Y100  |
| --------- | ---------------------- | -------- | ------------------------ | ----- | ---- | ----- |
| 0.1       | 1.81                   | 6 of 10  | 1.49 / 3.27              | 8.78  | 3.02 | 13.58 |
| 0.4       | 1.99                   | 5 of 10  | 1.50 / 3.59              | 12.57 | 4.24 | 12.08 |

**STOP** (C100 above 2 at both roughnesses); the same at spread 0.15 and 1. The limits were not changed.

## The PC package: one start (Jan 1)

Blender 5.3.1, zip checked against blender.org's SHA-256.

**The fault.** 5.3 holds a path's survival chance in roulette as a 16-bit float on graphics cards (`state_template.h`,
`FloatCompressedOnGPU`; the processor holds a float). Long paths lose light through the rounding: her RX 9070 gave the
white slab -0.41 % and the white seam -0.44 % (limit 0.3 %), black and the card patch right. `pc/roulette.py`
simulates it (per cent too dark at Blender's own roulette, 600 000 paths):

| channel | white slab | white at a seam | beside the seam |
| ------- | ---------- | --------------- | --------------- |
| 0       | 0.06       | 0.07            | 0.04            |
| 1       | **0.39**   | 0.40            | 0.17            |
| 2       | 0.40       | 0.43            | 0.22            |

Blender 5.2.6 holds a float, but its rough glass loses 1.08 % (white furnace, alpha 0.2; 5.3 has finer energy tables),
on every device. Roulette off everywhere, or only after K bounces, costs the card patch 3 times the time to the same
noise (bias under 0.1 % needs K about 600, which is as good as off).

**So the two questions are apart:**

- **Does this card compute right?** The check renders with roulette off (`min_light_bounces` and
  `min_transparent_bounces` at the cap: the survival chance is exactly 1, which 16 bits hold). Limit 0.3 % and the
  expected values unchanged: roulette does not change the true value. A bounce cap of 4000 loses nothing measurable
  (white 6 mm: +0.016 % with a cap of 16000).
- **Is the fault the one we understand?** One scene, `slab-white-roulette`, renders the white slab with roulette and
  must be 0.39 % too dark on a graphics card, and exact on the processor.
- **The batch renders with roulette**: white up to 0.43 % too dark on graphics cards; for detection only, not for
  colour. Every `facts.json` says so. A later colour use must render with roulette off.

**Why 0.43 % does not matter to detection.** The camera chain sets each picture's exposure on its own white strips
(`detect/snap.py`), which removes the common part; at most 0.26 % is left between long and short paths (table). The
finder judges an edge against the photo's own noise (gate 3 sigma), and one sensor pixel's photon noise is at least
1.4 % (0.71 codes^2 per code at ISO 125, at most 3567 codes): such a change moves an edge's strength by under 0.5 % of
itself and its place by thousandths of a pixel, against a tolerance of 0.9 mm.

**The package:**

- `run.bat` once: check, timing, batch.
- Devices in order: AMD card (hardware ray tracing on, then off), NVIDIA (OptiX, CUDA), processor. A device's check
  ends at its first scene that fails; the white slab is first. Timing runs in any case.
- The check takes longer without roulette, nearly all of it the card patch. Estimated from the processor's costs and
  her card's last run: one to two hours on the card. Not measured on a graphics card.
- `batch.json` keeps its form (`scenes`: `scene`, `samples`, optional `batch`, `scale`, `folder`, `seed_offset`;
  `keep`). A scene that fails does not end the others; `run.bat` starts again up to 10 times.
- Stop: Ctrl+C ends after the render in hand and stores the sum. A closed window loses at most a minute (the sum is
  written every 60 s). A finished scene's sum is deleted.
- Results: `results.zip` (texts, small) and per finished scene `results-<scene>-partKofN.zip` of at most 29 MB, the
  full `groups.npz` cut into pieces (`pack.py FOLDER OUT` joins them). The lower sample counts and the timing's
  pictures stay in `results/` and are not packed.
- `expected.json`'s measured values are made by `pc/expected.py` (workflow "Card render detection scene", task
  `expected`).

None of this has run on a graphics card: her run is the test.
