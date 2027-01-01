# Blender Cycles accuracy check: criteria

Written Dec 27, before the first Cycles render. Reference: Mitsuba 3.10 volpath without a depth limit (rr_depth so
high that no roulette runs). Blender 5.3.1 (`bpy`), unbiased volumes.

**Pass, for every quantity:** the 95 % interval of the relative difference Cycles / Mitsuba - 1 lies within +-0.3 %,
each renderer's standard error is at most 0.1 %, from at least 16 independent seeds.

| order | test                                                                                                                                                                                                                                                            | quantities                                                            |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| 1     | slabs, smooth surface: 6 mm white (its three channels) with the bounce cap at 256, 512, 1024 and 4000; then the six slabs of `check_slabs.py` at the cap that passes                                                                                            | radiance per slab                                                     |
| 2     | white and black touching in one block: A = one glass shell (1.459) without volume and one volume-only solid per filament inset 1 um (also 0.5 and 2 um); B = one mesh, coefficients a step on position; coincident faces as a negative control that should fail | white and black away from the seam, white and black within 1 mm of it |
| 3     | each filament, smooth and rough (alpha 0.2), under a small lamp and a window                                                                                                                                                                                    | radiance per case                                                     |
| 4     | the same crop on her PC: CPU against AMD GPU, hardware ray tracing on and off                                                                                                                                                                                   | radiance per region                                                   |
| 5     | settings frozen, then one scoring on a layout and lights not used before; time to 0.1 % against Mitsuba                                                                                                                                                         | per region                                                            |

Settings: unit 1 mm; "Volume Coefficients" node; clamps 0; filter glossy 0; light threshold 0; no adaptive sampling,
denoiser, guiding, fast GI, shadow caustics or light tree; 32-bit linear EXR; no subsurface node. Caps above 1024 by
raising the limit in our own copy of Blender's `properties.py`, checked by reading the value back and by the result
moving. Rough surfaces use the distribution the Mitsuba renderer uses (Beckmann, `render.py`), alpha = Blender
roughness squared.

Decision: 1 to 3 and 4 pass: her GPU. Only 4 fails: Cycles or Mitsuba on her processor, the faster one. 1 to 3 fail:
Mitsuba. Every Cycles result is reported, the bad ones too.

Changed after the first renders (the setup, not the criterion): the test slabs are 60 mm across, not 2 m. At 2 m
Mitsuba's white came out 0.5 to 1.0 % low (single precision; at 60 mm it agrees with `cardtrace.c` and Cycles). The
low-albedo slabs take more samples so that the standard error can reach 0.1 %.

## Results of tests 1 and 2 (Dec 27, Blender 5.3.1 on CPU, Mitsuba 3.10)

`cycles/check.py`, run by `.github/workflows/cardrender-cycles.yml`. All caps of Cycles are read back after setting;
4000 needs `max=1024` raised in Blender's `properties.py`. The first Mitsuba pair run was read mirrored (white and
black regions swapped); the code is fixed and its numbers relabelled. "Differs" is Cycles / Mitsuba - 1.

| test                                  | result                                                               |
| ------------------------------------- | -------------------------------------------------------------------- |
| white 6 mm, cap 256 / 512 / 1024      | fails: differs by -8.6 to -9.4 / -3.8 to -4.5 / -1.2 to -1.7 %       |
| white 6 mm, cap 4000                  | passes, 3 of 3 channels: -0.04 to -0.08 % (+-0.10)                   |
| six slabs, cap 4000                   | 4 of 6 pass. Black slabs: +0.16 +-0.17 and +0.24 +-0.20 %, fail      |
| the two black slabs again, more seeds | +0.31 +-0.06 and +0.26 +-0.13 %, fail                                |
| pair, white far from the seam         | passes (A at 0.5, 1, 2 um and B): -0.08 to -0.00 % (+-0.08)          |
| pair, white within 1 mm of the seam   | differs -0.24 to +0.16 % (+-0.19 to 0.29): most fail by the interval |
| pair, black side, far (more samples)  | passes: +0.06 to +0.08 % (+-0.19)                                    |
| pair, black side within 1 mm (same)   | differs -0.20 to -0.06 % (+-0.22): most fail by the interval         |
| coincident faces (negative control)   | fails as it must: white +4.7 %, black -63 %                          |

- The failing black slabs: `cardtrace.c` (32 M rays each) gives 0.093505 and 0.054123; Cycles 0.09350 and 0.05414,
  Mitsuba 0.09321 and 0.05400. Cycles agrees with our tracer, Mitsuba is 0.2 to 0.3 % low. This third referee was not
  part of the criterion.
- Geometry: the gap of A moves white at the seam by about 0.1 % per doubling (2 um the worst); B agrees with A at
  1 um. A at 1 um or less is fine.
- By the criterion as written, tests 1 and 2 are **not** all passed. No threshold was changed.

## Amendment, Dec 27 (lead), written after the results above were seen and before any new run

Why: the criterion compared Cycles with Mitsuba, so it cannot say which of the two is off. The rule means "right
within 0.3 %". Seen when this was written: everything in the results table, including that the black slabs differ
because Mitsuba is low against `cardtrace.c`. The limits stay: 95 % interval of the relative difference within
+-0.3 %, each standard error at most 0.1 %, at least 16 seeds. All tests are decided once, on new seeds (101 and up;
today's runs are not reused), with the sample counts fixed below. No seeds are added until something passes.

- **Test 1, exact reference.** The adding-doubling solution of the same slab (`cycles/exact.py`: same index, Fresnel
  surfaces, infinite slab over nothing that reflects). Its convergence error is below 3e-6 relative. The rendered
  slabs are 60 mm across, at least four depths from the measured centre on every side. Cycles and Mitsuba are each
  judged against it, on their own. `cardtrace.c` is only a cross-check. Cap 4000 only (the lower caps failed and are
  not a setting in use). 9 slabs, 64 seeds each; 256 samples a pixel on 16 x 16 pixels for albedo above 0.9, else
  4096.
- **Test 2, the seam.** There is no exact answer: Cycles against Mitsuba. Geometry A at 1 um (the setting that would
  be used). White columns (far and seam) at 1024 samples a pixel, 96 seeds; dark columns at 16384, 64 seeds. From
  today's spread these give the six seam comparisons together a 90 % chance to pass if the true difference is zero.
  Decided on all 12: white far, white seam, black seam, black far, three channels.
- **Test 3.** No exact answer for rough surfaces: Cycles against Mitsuba. Its sample counts come from a pilot run
  with its own seeds (1001 and up), which decides nothing, and are written here before the deciding run.
- **Beckmann in both** (alpha 0.2, Blender roughness = square root), not GGX: Mitsuba's GGX loses energy.

Decision: Cycles passes 1 to 3: Cycles, and test 4 (her AMD card) goes into the PC folder. Cycles fails: Mitsuba. If
Mitsuba also misses the exact reference of test 1: stop and report.

## Owner's decision, Dec 28

"No need to compare. If blender passes we just use it on gpu." No speed comparison. If Cycles passes tests 1 to 3 it
is the renderer, on her AMD card. Test 4 shrinks to a correctness check: the card gives the processor's known values
within the same limits (test scenes shipped with the expected values; hardware ray tracing on and off only if the first
try fails). The PC folder then does, in one start, this check and the first real scene, with progress and time left.
Card unusable or check failed: stop and report, no silent fallback.

## Deciding runs of tests 1 and 2 (Dec 28, new seeds, counts as in the amendment)

| test                                  | result                                                                    |
| ------------------------------------- | ------------------------------------------------------------------------- |
| 1, Cycles against the exact solution  | **9 of 9 pass**: -0.06 to +0.02 % (+-0.05)                                |
| 1, Mitsuba against the exact solution | **7 of 9**: black slabs -0.31 +-0.05 and -0.25 +-0.08 % fail              |
| 2, Cycles against Mitsuba, 12 values  | **11 of 12**: white seam, green, -0.196 +-0.108 % (limit passed by 0.004) |
| 2, the other white seams              | -0.14 +-0.13 and -0.14 +-0.09 %                                           |
| 2, black side and far white           | 0.00 to +0.15 % (+-0.13)                                                  |

By the letter Cycles does not pass test 2, so it does not pass 1 to 3; and Mitsuba misses the exact reference of test
1\. The amendment's rule for that: **stop and report**. Test 3 was not run; its counts are in
`cycles/rough_counts.json`.

Seen on the way, deciding nothing:

- Test 3's pilot (seeds 1001+, 4 seeds): rough surfaces mostly read higher in Cycles than in Mitsuba, up to +3.6 %.
- Rough surfaces lose energy in **both** engines (single-scattering microfacets): a 1.2 mm slab of albedo 1 in a
  white furnace gives 0.900 (Cycles) and 0.901 (Mitsuba), smooth 1.000 in both.

## Lead's decision, Dec 28: the renderer is Cycles

By the letter it missed one of 12 comparisons with Mitsuba (over the limit by 0.004 points). Against the exact solution
it passed 9 of 9, while Mitsuba, the other side of that comparison, missed the exact solution on black by 0.3 %. The
rule means "right within 0.3 %", and the owner wants Blender if it is right. The missed line stays in the table as
missed. Mitsuba stays a cross-check only.

## Rough surface (replaces test 3; limits written before the deciding runs)

One-reflection microfacet surfaces lose energy: a fault of the model. Candidate: Cycles' Multiscatter GGX glass
(`MULTI_GGX`), alpha = Blender roughness squared = 0.1, 0.2, 0.4. A screening run (4 seeds, `cycles/furnace.py`) had
been seen when this was written: multiscatter near 1.000, single scatter down to 0.43.

- **Energy.** White furnace with the surface on the scattering plastic (extinction 7.5 /mm, albedo 1, 1.2 mm), seen
  from outside and from inside, at 0, 45 and 70 degrees from the normal. Pass, every value: |radiance - 1| plus its
  95 % half-width within 0.3 %. 16 seeds from 201.
- **Directions.** Referee: the same block with real relief of smooth facets (flat triangles) with the slope statistics
  of GGX: Gaussian random fields (correlation 25 um) in patches of 0.25 mm whose Beckmann roughness is
  alpha / sqrt(E), E taking the quantiles of Exp(1), which gives GGX slopes exactly (`cycles/relief.py`). Lamp and
  window, white and black (green), views 20, 35 (near the lamp's mirror) and 55 degrees. Pass: the median of
  |flat / relief - 1| over the 36 cases at most 2 %, none above 5 % by more than twice its standard error; the relief
  itself passes the furnace within 0.5 %.
- Fail: real fine relief in the renders instead of a roughness number.

Stated before the referee's first run: its slopes, measured on the mesh, are within 3 % of GGX from the 25th to the
99th percentile (the 99.9th is 13 % low); each case is sampled until its standard error is 0.6 % (8 to 64 seeds).

The referee's first run (seen; alpha 0.1 to 0.4, up to 27 % apart) was faulty and decides nothing: its roughness
patches lay in random order, so the 1.5 mm the camera saw did not hold the steep patches in their share (under a window
far off the mirror it moved by 38 to 224 %), and its furnace had a black floor under the block (0.766; without it
1.000). Fixed before the second run: patches along a low-discrepancy sequence, 2 mm in view, no floor; limits
unchanged, new relief and render seeds. On a surface alone, three realisations then agree with each other within about
2 % and with single-scatter GGX within 3 to 10 %: the referee is no finer than that.

Her card and driver (checked 2026-12-28; the card is probably an RX 9070, not confirmed). Blender renders on RX 9000
cards since 4.4 and uses HIP RT by default on AMD since 5.1 (release notes); the manual asks for AMD driver 24.9.1 or
later. AMD's 26.5.1 broke Cycles in Blender 5.1 and older only (projects.blender.org issue 158350), which the folder's
5.3.1 is not; AMD's own release notes list Blender crashes under 26.5.2 to 26.6.4 (advising 26.3.1) and list them as
fixed in 26.7.1. So the folder asks for 26.7.1 or newer when it cannot use the card. It writes the card and driver
first, checks with hardware ray tracing on and off and renders only with a setting that passed. Host memory while
rendering the three scenes on the processor, Blender included, peaks at 1.9 GB, so they should fit 16 GB of card memory.

Second run (run 52350806680, limits as written): **failed**. 36 cases, median |flat/relief - 1| 3.82 % (limit 2 %), 15
above 5 % by more than 2 se (limit none). Furnace of the relief 1.00000 at every angle, so energy is settled on both
sides; the directions are not.

| alpha | white           | black           |
| ----- | --------------- | --------------- |
| 0.1   | -3.4 to +1.1 %  | -4.9 to +4.3 %  |
| 0.2   | -0.9 to +3.2 %  | -0.7 to +14.1 % |
| 0.4   | +7.1 to +17.9 % | +3.2 to +30.1 % |

What this does and does not show. The relief (correlation 25 um, up to 0.3 mm high at alpha 0.4) is not small against
the mean free path (0.05 to 0.13 mm): with extinction scaled down the white differences change sign, so part of the gap
is light moving sideways under the bumps, which a flat face cannot have, and part is the surface model (black stays 24 %
apart with a tenth of the extinction). By the rule written before the run the renders should use real fine relief instead
of a roughness number. Not done: it is a design question for the lead. A relief fine enough for these slopes (4 um steps)
over a whole card crop is some hundred million triangles, and the real print's roughness and its correlation length have
not been measured. The scenes still use MULTI_GGX at alpha 0.2.

**Lead's decision on the rough surface, Dec 28: keep MULTI_GGX; the direction limit stays recorded as failed,
unchanged.** The layer lines stay real geometry; only the finer roughness is a number. The print's fine roughness is
unmeasured, so relief of an assumed size would be no truer, and the referee mixes in transport. Conditions: roughness
is an input with the range GGX alpha 0.1 to 0.4 (`scene.ALPHA_RANGE`), each scene draws its value from it, and results
state how much a card reading moves across it; if that is more than the reading's own noise, stop and say what
measurement of the real surface would settle it. Never set it to make a render look right.

## Noise budget (step 3, lead: render noise up to the sensor's own)

Measured with `cycles/noise.py` (run 52396107770: 32 seeds of 64 samples, 80 x 80 sensor px): the render's noise is
Gaussian (excess kurtosis -0.15 to -0.17, a Gaussian read with 32 seeds gives -0.18) and uncorrelated between sensor
pixels (lag 1 under 0.004), with no specks beyond what its variance gives. Samples per render pixel (16 render pixels
to a sensor pixel) for the sensor's own variance, median and 99th percentile of pixels, per camera R G B: card wall at
ISO 80: 116 / 208, 588 / 1048, 487 / 858; T1 cap at ISO 320: 62 / 108, 60 / 106, 75 / 130. So **1024 samples for the
card at ISO 80, 128 for T1 at ISO 320** (share of pixels above the sensor's variance in the two renders: none).

The lens spread blurs the render's noise, so sensor noise cannot simply be reduced by its variance: the chain adds
noise with the sensor's white spectrum minus that of the blurred render noise (`camera/sensor.py`, `render_noise`).

Time on a free 4-core runner: the card crop (460 x 458 sensor px) at 1056 samples took 8.4 runner-hours (6 parts of 63
to 104 min), T1 at 128 samples 32 min. A whole card photo is about 9 times the crop, so about 75 runner-hours.

## Crops through the camera chain (step 4, run 52407793087)

Amplitude of the printed lines over the patch's mean (`render/ridges.py`), photo against render, with the green filter
on the signal / on noise only; glare changes it mostly through the mean (card: every limit; T1: off, 48 px, 1536 px, veil).

| patch (line period)          | photo  | glare off       | glare limits, both modes | render before the chain |
| ---------------------------- | ------ | --------------- | ------------------------ | ----------------------- |
| card, black strip (0.2 mm)   | 12.6 % | 2.2 / 3.0 %     | 1.1 to 2.6 %             | 39 %                    |
| card, colour cell (0.2 mm)   | 3.5 %  | 0.24 % (floor)  | 0.18 to 0.24 % (floor)   | 5.4 %                   |
| card, black base top         | 1.0 %  | under the floor | under the floor          | 15 %                    |
| T1, magenta cap top (0.38mm) | 4.2 %  | 8.6 %           | 7.1 to 8.3 %             | not measured            |

**The ridge judgement fails**: after the chain the card's 0.2 mm layer lines are 4 to 15 times weaker than in the photo,
and T1's lines twice as strong. A synthetic sine through the chain keeps 0.10 (green, 5.5 sensor px period; a Gaussian
of the spread's size would keep 0.24), so the spread and the green filter remove what the photo shows. The spread values
are upper limits fitted to print edges. Not changed here: it is the camera chain's, and nothing may be set by look.

Mean levels, glare off, render over photo: black strip 0.64, colour cell 1.01, black base top 1.82, T1 top 1.00.

## How much a reading moves with the roughness (stop condition met)

Linear render, 128 samples, alpha 0.1 / 0.2 / 0.4, patch means of the card crop (no black strip in it, so no black
point is taken off). Sensor noise of each patch mean: 0.04 to 0.4 %.

| patch          | level, range over alpha | over the black strip |
| -------------- | ----------------------- | -------------------- |
| black strip    | 10 to 17 %              | -                    |
| colour cell    | 9 to 12 %               | 21 to 28 %           |
| black base top | 51 to 71 %              | 42 to 55 %           |

The movement is 20 to 500 times the reading's noise, so work stops before the build scenes. What would settle it: the
surface's angular reflection, measured with one small lamp of known size and place. A flat printed black piece (black
keeps light from the inside out of it) with its top lines, on white paper, photographed in RAW at five or more angles
around the lamp's mirror direction; alpha is the value whose renders of that geometry give the same highlight width and
fall-off, fitted on some angles and checked on the others. The old photos cannot do it: their lights are themselves
fitted, from matt paper.

The patches of the two tables above were first named wrongly (the card's black end strip as a white wall and a white
strip); the names are corrected here, the numbers are unchanged. The crop of steps 3 and 4 holds no white strip.

## Roughness in a reading (lead; criterion written before the renders)

The card's end face with its own white strip, two colour cells and black strip is rendered at alpha 0.1 and 0.4
(`cycles/diag.py`, variant `face`). Each cell is read as the reader does: (cell - black) / (white - black) per linear
channel, put on the reader's base colours, then Lab. The change between the two alphas in dE00 is set against the
reader's photo-to-photo spread on the opened job 1 photos (same card, different light: median 1.40 dE00 over 188
leave-one-out comparisons). **If both cells change by less than 1.40, roughness is no longer an obstacle and stays a
stated range; otherwise it remains one.**

## Levels (diagnosis only)

One part switched at a time in the small card crop (`cycles/diag.py`): the black plastic's light from inside, all
surface reflection, white's albedo, the fitted lights' brightness pattern, the phone. Each patch is compared with the
photo, and with the paper of the same picture, which takes the exposure out. Nothing is adopted from it. T1: the top
lines' grooves as now (0.1 mm, half-round), as two overlapping half-round ends leave them (0.038 mm), and flat.

### Roughness in a reading, result: **remains an obstacle**

Run 52442942288, patch means of the linear render (64 samples), read as above:

| cell                 | change from alpha 0.1 to 0.4 | spread to beat | render against photo |
| -------------------- | ---------------------------- | -------------- | -------------------- |
| lower (u 106 to 116) | 2.53 dE00                    | 1.40           | 4.8 to 4.9 dE00      |
| upper                | 1.11 dE00                    | 1.40           | 7.5 to 8.3 dE00      |

One of the two cells is above the spread, so the criterion fails. The white strip, which the crops before did not
hold, renders at 1.30 (alpha 0.1) to 1.41 (0.4) of the photo, black strip 0.81 to 0.69, cells 1.04 to 1.23 (green).

### Levels, results

Patch over photo, green, divided by the same ratio of the paper (the paper itself renders at 0.96 to 1.05 of the
photo in every row but the equal lamps, so the exposure is right):

| switched                            | black strip | base top | colour cell |
| ----------------------------------- | ----------- | -------- | ----------- |
| nothing                             | 0.66        | 1.74     | 0.96        |
| black: nothing from inside          | 0.39        | 1.33     | 0.96        |
| no surface reflection or refraction | 0.61        | 1.21     | 1.38        |
| white's albedo x 0.9                | 0.66        | 1.74     | 0.96        |
| lamps equally bright                | 0.42        | 1.17     | 0.67        |
| no phone                            | 0.66        | 1.74     | 0.96        |

No single part explains either fault. The black base top is too bright by surface reflection, by the black plastic's
light from inside (its albedo 0.27) and by where the fitted lamps stand, each a quarter to a third; more glare only
adds. The black strip is too dark by an amount inside the glare's undetermined range (chain: 0.64 of the photo with glare
off, 1.30 at the 1536 px limit). White's optics and the phone play no part.

T1's top lines (chain as of camchain-spread, glare off; photo 4.2 %): grooves as now 11.5 %, as two overlapping
half-round ends leave them 8.6 %, flat 1.2 % (floor 1.3 %). The grooves are the cause: `geometry.py` cuts 0.1 mm
between top lines, but lines 0.377 mm apart and 0.42 mm wide overlap, and the flow model's equal volume fills the gap
altogether. The real tops lie between flat and 0.038 mm. Not changed (the depth is not measured).

## Ridge table again, with the corrected camera chain (camchain-spread f6bf1fe0; seen photos: a description, not a pass)

The first result stays recorded as failed. Same renders, same photos.

| patch                         | photo  | first chain, glare off | new chain, glare off | new chain, glare limits |
| ----------------------------- | ------ | ---------------------- | -------------------- | ----------------------- |
| card, black strip (0.2 mm)    | 12.6 % | 2.2 / 3.0 %            | 10.4 / 11.0 %        | 5.0 to 9.6 %            |
| card, colour cell (0.2 mm)    | 3.5 %  | 0.24 % (floor)         | 1.16 / 1.24 %        | 0.83 to 1.18 %          |
| card, black base top          | 1.0 %  | under the floor        | under the floor      | under the floor         |
| T1, magenta cap top (0.38 mm) | 4.2 %  | 8.6 %                  | 11.8 / 11.3 %        | 9.4 to 11.3 %           |

## Parked (lead, Dec 29)

T.1 was parked, then reopened the same day with another goal: [cycles/STEPS.md](cycles/STEPS.md),
[decisions](../../project/decisions.md).

## The PC folder for the raw detection scenes (plan's step P1, Dec 30)

Built and run by `.github/workflows/cardrender-pc.yml` (artifact `cardrender-gpu`), Blender 5.2.6 LTS. One start
(`run.bat`): check, timing of the `line` scene (5 minutes of sampling), then the scenes of `batch.json` as running sums
(`cycles/pc/sums.py`: one file holds sum and seeds and is replaced whole). `results/<scene>/` and `<count>/` hold
`groups.npz` and `facts.json` as `detect/views.py` writes them. Details: [cycles/STEPS.md](cycles/STEPS.md), "The PC
package: one start". Tested on a Windows runner's processor only, never on an AMD or NVIDIA card.
