# Rendered card photos (T.1): why black varies too little, and the plan by purpose (Dec 30 2026)

Owner, Dec 30: go on; the renderer is for photo **detection** and for improving the photo **reader** on many more
photos than she can take. It need not be exact for colour. Step 2's result ([STEPS](../../tools/cardrender/cycles/STEPS.md))
stays **undecided**; nothing below changes its lines. All data here is opened, so part A is diagnosis, not a test.

## A. Why rendered black varied less than real black

**The two numbers were not the same quantity.** The formula is the same (one photo against the mean of the others,
median dE00), but 3.27 comes from job 1's cards and the renders show the Dec 13 card. Real photos, recomputed here:

| real photos, reader card-rel-v3   | photos | with black                    | without black           |
| --------------------------------- | ------ | ----------------------------- | ----------------------- |
| job 1 cards A and B               | 10     | 3.16                          | 1.31                    |
| **Dec 13 card, the one rendered** | 4      | **1.29** (90 %: 0.97 to 2.23) | **0.89** (0.69 to 1.32) |
| renders, all lightings (STEPS)    |        | 1.40 / 0.96 / 0.69            | 1.84 / 1.66 / 1.78      |

The published 3.27 / 1.17 came out as 3.16 / 1.31 here; the small difference was not traced. Renders: roughness 0.1 / 0.2 / 0.4.

**Causes, ranked** (M measured, I inferred):

1. **Other recipes (M), about half of the gap between the two real sets.** 25 of the 35 job 1 readings with black are of
   cells under 2 % of white, where a small error is a large dE00 (median 4.23); the Dec 13 card has none that dark. The
   same real movements put on the other card's cells: Dec 13's go from 1.33 to 2.16, job 1's from 3.20 to 2.12. The
   other half is that job 1's photos moved more.
2. **Strip and cell do not shine alike (M that they part, I why).** The Dec 13 cell beside the right end strip (45 % black)
   moves 3.30 between real photos and 0.5 to 0.7 in renders. The renders give every plastic one roughness. Taking the
   strips from one roughness and the cells from the other (0.1 and 0.4, arithmetic on the stored renders) raises
   "with black", inside the real light range, from 0.70 and 0.28 to **1.28 and 1.47**, the real card's size. So a
   difference in finish is enough; that it is the cause is not shown. Job 1's strips and cells move together better
   (slope 0.99 against 0.55), so it is not one fixed difference.
3. **The drawn lamps hid this (M).** About 30 % of the drawn lightings are harsher than any of the 10 real photos (light
   along the card, unevenness, black strip level), and no guard refused them. Without them the renders give 0.74 with and
   1.02 without black at roughness 0.1. "Without" then fits the real card; "with" is too low by 1.7 times. At 0.2 and
   0.4 what is left with black (about 0.3) is below the render noise (0.6 to 0.7).

| ruled out or small                   | evidence                                                                                                                                                                        |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| glare in the lens (not in step 2)    | M: each of the six upper limits of the camera model laid over the renders: 1.45 becomes 1.45 to 1.64; in range 0.70 becomes 0.73 to 0.89. Lamps outside the picture not covered |
| the reader's black subtraction       | M: own strip or interpolated: 1.39 / 1.40 in renders, 1.20 / 1.29 in photos                                                                                                     |
| sensor noise near black              | I: about 0.4 % of white per pixel, 0.02 % over a patch; the cells move by 1.6 % (job 1, rms)                                                                                    |
| exposure                             | I: cancels in the ratio                                                                                                                                                         |
| too little light on the black strips | M: they vary by 2.1 % of white at 0.1, as in photos (1.6 and 2.1 %); at 0.4 only 0.9 %                                                                                          |
| views                                | not separated                                                                                                                                                                   |

**Not explained:** put on job 1's cells, the renders inside the real light range give about 0.9 with one roughness and 1.7
with two; the photos give 3.16. So these causes do not account for all of job 1's movement.

**Cheapest test that separates 1 from 2:** step R1 below, which renders job 1's own cards (27 runner-hours, so not run
here): 0.9 says recipes alone, 1.7 says finish as well. Figures in range vary by about 0.05 with the lightings drawn.

## B. Plan

Common rules: real photos are the final judge. Lines below are fixed now. A locked set is **not rendered** until the
candidate is frozen (commit); its seeds come from that commit's hash; it is scored once, then becomes development.
Split by whole scene (room, lamps, view, card design), never by picture: lightings of one render are not independent.

Costs: 0.007 runner-hours per megapixel and sample (from step 2: 20.6 hours), so about 0.7 per scene at 2016 x 1512 and
32 samples. The pilot replaces this figure.

### Track 1: detection

| must be right                                                           | need not be                      |
| ----------------------------------------------------------------------- | -------------------------------- |
| card geometry, perspective, cut edges, the back face                    | the plastics' colours            |
| strip contrast, light falling off, shadow and sheen edges, clipping     | which finish causes a sheen      |
| blur, noise, colour filter, decoding: our camera chain, the app's path  | noise-free pixels, sub-1 % light |
| what else has straight edges: paper, table, other prints, a second card | the room's exact look            |

**Vary** (structured domain randomisation: ranges from the task, not uniform chaos [1]; random lights mattered most in [2],
AP 73.7 against 67.6 with fixed light): view, distance, turn; lamps, windows, shadow of hand or phone; exposure,
focus, movement; background and clutter; card design; **cell colours drawn at random**, not from our filaments. Sensor
effects are varied too, which helped detection on real photos [3]. Ranges cover the opened real photos and go beyond.
Two strata, reported apart: ordinary and hard.

**What the pilot (other agent) decides:**

| pilot result                                                                                                 | then                                                 |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------- |
| denoised and high-sample renders: same accept or refuse in at least 19 of 20, corners within 0.1 mm (median) | denoised renders for all of track 1                  |
| not the same                                                                                                 | more samples, no denoiser; on her PC (section below) |
| cost up to 0.7 hours a scene / 0.7 to 1.5                                                                    | locked set 100 + 50 scenes / 60 + 30                 |

No study of denoised renders for detection was found, so this check is needed. Denoised pictures are never used in track 2.

| step | what                                                                                                                             | pass / stop                                                                                                                                                                                                                                                                                                                                                                 | runner-hours |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| D0   | Write ranges, strata, seeds rule and a runner that puts renders through the app's own decode, finder, guards                     | known corners read back within 0.1 mm on an easy scene                                                                                                                                                                                                                                                                                                                      | under 2      |
| D1   | 40 development scenes (30 with a card, 10 without a readable one). Compare with the opened real photos (Dec 13: 4; job 1: 19)    | **Pass:** each statistic (strip levels, light along the card, edge width, noise, size) of at least 21 of 23 real photos inside the renders' central 95 %; accept rate of both finders on the ordinary stratum inside the real photos' exact 95 % interval. **Stop:** still failing after one correction of the ranges: renders then only illustrate single faults, no rates | 28           |
| D2   | Improve finder, outline, guards on these 40 and the existing scenes; list failures by condition, one condition removed at a time | no loss on the 23 real photos or the existing refusal sets (no card, cut off, wrong layout, two cards)                                                                                                                                                                                                                                                                      | 0            |
| D3   | Freeze, then the locked set, once: present finder, next finder (`CARD_FINDER_V2`), candidate                                     | **Pass:** more cards read, exact McNemar p < 0.05; no accepted outline off by more than 0.9 mm (`DETECT_TOLERANCE_MM`); no false accept. **Stop:** any wrong outline or false accept: back to D2, new locked set                                                                                                                                                            | at most 105  |
| D4   | Real judge: her next planned print's photos, once, as [U.20](../tracker.md) already says                                         | U.20's rule: reads at least as many, no wrong outline, same readings. Otherwise it stays off, whatever D3 said                                                                                                                                                                                                                                                              | 0            |

Set size: 100 scenes give a rate to within 10 points; 0 false accepts in 50 mean at most 6 %, so renders alone cannot
show a rare false accept.

### Revised Dec 30: how D0's pictures are rendered

D0 failed its blotch limits (0.3 grey levels, chi-square 4) at 24 to 96 denoised samples
([STEPS](../../tools/cardrender/cycles/STEPS.md)). **The full model stays, not denoised, on her PC's graphics card.** She asked
that time be judged with that card. No limit changes. The runner-hours in the tables of track 1 no longer hold.

**Test** (dev box, 3 threads; crop of the line scene, one white strip, its edges, foot; rules written first; two seeds each):

| method                                        | time | noise of a 0.6 mm band, white / black, grey levels | white to neighbour, 10 to 90 % |
| --------------------------------------------- | ---- | -------------------------------------------------- | ------------------------------ |
| full model as now, 13 samples                 | 79 s | 6.8 / 3.1                                          | too noisy                      |
| the same without path guiding                 | 54 s | 3.3 / 2.9                                          | too noisy                      |
| the same, indirect light clamped at 3         | 71 s | 2.0 / 2.7, white 35 % too dark: ruled out          |                                |
| random-walk subsurface, 460                   | 73 s | 0.16 / 0.11                                        | 0.2 to 0.3 mm                  |
| opaque, flat colour, 840                      | 67 s | 0.08 / 0.06                                        | 0.1 to 0.2 mm                  |
| opaque, colour map baked from the full volume | 67 s | 0.10 / 0.03, plus the map's own noise, 0.6 / 1.0   | 0.7 to 0.8 mm                  |
| full volume, smooth face, even light (bake)   |      |                                                    | 1.0 to 1.2 mm                  |

- White beside another plastic darkens over 1 to 2 mm in the full model. Random walk and flat colour do not have this, by
  far more than the 0.1 mm allowed, so both are **not equal** and out. Cause for random walk, from Blender's source: the
  colour at the entry point is used for the whole path, and only one object is searched.
- The baked map keeps most of it, but its light does not follow the lamps, and its noise prints a fixed pattern. Fallback only.
- The long full-model reference was not rendered (disk limit), so the brightness along the strip is undecided for
  random walk and baked map (within the full model's error of about 2 grey levels); flat colour is up to 5 off at the foot, not significant.

**Samples needed, not measured:** 192 raw samples misfit 0.79 grey levels. Chi-square 4 needs about 0.27, so 1700
samples if noise falls as 1/sqrt(N), 4200 at the measured N^-0.4 with the scene's own 0.13 taken off. With the denoiser no
count is shown to pass: the band by the foot stays 1 grey level dark at 24, 48 and 96.

**Time.** Runner: 27 s a sample (39 measured, 0.69 of it without guiding, from the crop). PC: Blender Open Data gives the
RX 9070 a median of 2690 to 3090 and a whole 64-core EPYC 7763 about 1180 to 1360, so about 40 for a runner's 4 threads: 75
times. Low figure 15 times, a judgement, not a source: long random paths in glass-covered volume suit a card worse than those scenes.

| raw full model, 1700 to 4200 samples | a scene         | 40 scenes                  | 150 scenes                   |
| ------------------------------------ | --------------- | -------------------------- | ---------------------------- |
| runners, work (elapsed, 20 at once)  | 13 to 32 h      | 510 to 1260 h (25 to 63 h) | 1900 to 4700 h (96 to 236 h) |
| her PC                               | 10 min to 2.1 h | 7 to 84 h                  | 26 to 315 h                  |

| step | what                                                                                                                                                                                                                                                                                                                                                                                                            | pass / stop                                                                                                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| P1   | PC folder: add `detect/` and its room and texture files; read EXR without the OpenEXR package if Blender's Python lacks it; pass the device on, guiding off; batches with own seeds, running sum on disk, sums kept at 512, 1024, 2048, 4096; a list of scenes; `--time` (check, then batches of the line scene until 10 min after the start, prints seconds a sample) and `--batch` (goes on where it stopped) | on a Windows runner's processor: killed and restarted gives the same sum as unbroken; line scene without guiding within its noise of the D0 raw pictures                                         |
| P2   | She runs `--time`, about 15 min at the PC                                                                                                                                                                                                                                                                                                                                                                       | the check of the card against the processor passes, else stop. Over 1.8 s a sample: report before any batch                                                                                      |
| P3   | One night: `line` and `confirm`, 4096 samples each                                                                                                                                                                                                                                                                                                                                                              | 20 draws, raw: top and bottom each at most 0.3 grey levels and chi-square 4, on `line`; the lowest kept count that passes is taken and must pass on `confirm`. None passes at 4096: stop, report |
| P4   | D1's 40 scenes, then D3's locked ones after the freeze                                                                                                                                                                                                                                                                                                                                                          | as in track 1; D3's size follows the measured time                                                                                                                                               |

### Track 2: the reader

| part of the reader                                                             | tune on renders?                                                      |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| window place, size, margin against outline error; averaging, outlier rejection | yes, judged on cells **without** black                                |
| the white line along the card; stated error of cells without black             | yes, inside the real light range (1.02 against 0.89 at roughness 0.1) |
| black subtraction, limits for bright black strips, stated error of dark cells  | **no, until R1 passes**                                               |
| the common error (1.7 to 3.5 dE00 from the surface, STEPS step 1)              | no: it depends on a roughness nobody measured                         |
| `W_BLEED`, light from neighbours                                               | no: it depends on our assumed plastics                                |
| colour model, optics, calibration method, recipes                              | **never**                                                             |

**Keeping renders out of the colour model:** (1) cell optics are drawn at random per scene, so there is nothing about our
filaments to learn; (2) only "reading minus the rendered plastic's true value" is stored, under `tools/cardrender`, never in
`data/measurements` or `data/benchmark`; (3) every rendered file carries `source: rendered`, and a unit test fails if the
ledger, targets or any fit input holds one; (4) after a reader change, calibrations are judged on real photos only.

| step | what                                                                                                                                              | pass / stop                                                                                                                                                                                                                                         | runner-hours |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| R0   | The firewall and its test; the app's own reader and guards on renders; lightings the guards refuse are left out, as in real sets                  | test fails on a planted rendered row                                                                                                                                                                                                                | 0            |
| R1   | Black gap: job 1's cards A and B, 5 new views, new lamps, roughness 0.1 and 0.4, also strips and cells of different roughness. After track 1's D1 | **Pass** at one setting: with black 2.1 to 4.7 and without 0.87 to 1.97 (3.16 and 1.31, 1.5 times either way), over the noise band. **Stop:** with black under 1.6 everywhere. In between counts as a stop: dark cells stay out for good, no rerun  | 27           |
| R2   | Tune the "yes" rows on the stored step 2 renders with new lightings; freeze; then 10 locked scenes                                                | **Pass:** movement between photos of cells without black at least 10 % lower, 95 % interval over scenes clear of zero, cells with black not worse; opened real photos not worse by more than 0.1. **Stop:** better in renders, worse in real photos | 14           |
| R3   | Real judge: repeat photos of the next planned print, predictions written first                                                                    | right direction                                                                                                                                                                                                                                     | 0            |

**By the arithmetic of part A, R1 would not pass** (0.9 to 1.7 against 2.1), so it is not recommended now. It uses real
figures already seen, so a pass would allow development on dark cells and prove nothing. After D4 and R3, note for
each compared version its rendered and real result: whether renders rank versions as reality does is what counts (sim-to-real
correlation [4]: one simulator went from 0.18 to 0.84 after its settings were changed).

**Order:** pilot result, D0 with R0, D1, D2, D3; R2 beside D2; R1 only if the dark cells are wanted. At most about
175 runner-hours, free on GitHub. **From the owner: nothing now**; photos of a print she makes anyway at D4 and R3.

**Lead, Dec 30:** adopted. R1 is skipped, so dark cells and black subtraction are not tuned on renders. D3's size follows
the pilot's cost per scene, as in the table above.

### Result (Dec 31, run 52869755263, commit f465e906): **STOP**

The result stands and is not relabelled. C100's misfit is 8.8 at roughness 0.1 and 12.6 at 0.4 (limit 2). Beside it:
median misfit of the ten layered 1.81 / 1.99 (limit 1.5), within 2: 6 / 5 of 10 (needed 8); mixes layered 1.49 / 1.50
against blended 3.27 / 3.59 ([figures](../../tools/cardrender/cycles/STEPS.md), "Layer lines: the proof test").

What the rule asked next (shine and lamps, not grooves) was looked at, on the same opened photos:

- Most of the misfit is the measure: the sRGB conversion clips out-of-gamut colours (Y100's blue, much of C100's red),
  and every cell was divided by one end strip, about 110 mm from C100 and M100 and in other light.
- Lamps too large and diffuse to give shine its direction: inferred, not tested.
- The pure plastics' optics are not shown to be wrong, and nothing was changed.

**Decision (lead, Dec 31): it does not matter for T.1's use** (finding the card, never colour). Lines added to the three
pure cells moved the corners by at most 0.12 px at 3 % and changed no finder outcome beyond noise. The PC package goes
on: raw, full size, real sub-layers, drawn roughness, no line factor. The further test proposed on photo 0057 is not
run: it settles no decision. D1's statistics gain the black strips' line contrast in camera channels, compared without
a pass limit.

Renders remain unfit for any use of colour, and for judging layer-line contrast.

Cost of the sub-layers, 2 samples on a processor: 521 to 525 s against 405 to 408 s blended, peak memory 10.8 GB.

### The list of scenes (Jan 1 2027): random walk for detection, rendered on GitHub

Decided by the lead. It replaces the drawn D1 scenes and the run on the owner's PC for the finder's test.

- **Random walk: yes, for DETECTION only.** It is Cycles' own simulation of light inside a material, with no denoiser
  and nothing painted on. Why: the full volume needs about 19,000 samples a pixel on the card to keep its noise under
  the real cells' (median lighting, one scene's crop), the random walk about 690. "Not equal, out" above **stays** for
  colour and line contrast: it misses part of the darkening at strip edges and at the foot. Base colours come from the
  exact slab solution (`detect/surface.py`).
- **Rendered on GitHub's runners**, one scene a job, at most 10 at once (`.github/workflows/cardrender-cycles.yml`), not
  on the owner's PC: no fault of its graphics card, nothing to upload. The PC folder pauses; it is needed only if exact
  colour renders are wanted. Blender 5.3.1 on the processor.
- **List** (`detect/scene_list.py`): development, 68 scenes (6 known-fault ones first, then hard ones and ones without a
  readable card, two to one, then 12 ordinary ones drawn like the locked ordinary ones); locked, 96 scenes, salted with the finder's freeze commit, which it refuses to do without.
  Levels are a risk-weighted covering array of strength 2, numbers inside a level a scrambled Sobol sequence.
- **Photos:** 16 per scene. A photo whose render noise on the card's cells is over 0.6 grey levels is left out and
  counted. The card's region gets samples until at least 8 of the 16 pass: noise falls as 1 / sqrt(samples), so after N
  samples with the 8th least noisy photo at level m it needs N (m / 0.6)^2, added with seeds of their own, measured and
  added again, as far as 320 min of rendering allow (`detect/shots.py`, `detect/render.py`). A scene that ends with
  fewer than 8 is not judged: neither found nor missed, counted by itself (a wrong acceptance still counts).
- **Built:** back face, card off centre, focal length, grounds, textured paper and cloth (relief in the mesh), the
  T-shirt mound with its gap, every card width the app lays out (`detect/cards.json`, read with its own layout), a lamp
  where the card's face or top face mirrors it into the camera, something held over an end or the middle, the twelve
  kinds of scenes without a readable card (`detect/nocard.py`), the extra cases
  (other layouts, wrong orientation, digital zoom).
- **Exposure** (`detect/snap.py`): as a phone meters the whole picture. Its log-average luminance is brought to a key
  (Reinhard et al. 2002) of 0.115 to 0.181, unless the 99th percentile of the brightest channel of the scene's things
  then passes 0.60 to 0.72 (both ranges measured on the ten photos; the room seen behind may clip). The white strips the
  camera sees set the cast; their level must land in 0.35 to 0.75, else the light is drawn again (at most 40 times, then
  the nearest; both counted). A scene where fewer than three quarters of the photos get there (asked of a small render)
  is drawn again, at most 5 times.
- **Scene check before any render** (`detect/check.py`, geometry only): a readable card is wholly in the picture and at
  least 0.15 of its width (the finder's search floor, `cardDetectV2.ts`); a cover hides what its level says and nothing
  else; no lamp stands between camera and card. A draw that fails is drawn again (card's place, lamps, cover; counted).
  A scene without a readable card says why in its truth. In "two cards", a reading of either the right way up is not
  wrong.
- **Lamps** of a listed scene are as bright as the room on a surface turned to them; on the card's face, as before, a
  lamp behind it would be endlessly bright (it stored infinite light).
- **Known simplifications**, left as they are (they get no rate): some scenes are dim; fingers are smooth rods without
  joints; covers are flat slabs or plain cloth; a lying card is hardly recognisable.
- **Look before rendering** (workflow mode `preview`): every development scene small, on one sheet per kind.
- **Ranges of the photos and the scene** (from the ten development photos: 0110 to 0114, 0121 to 0125, unless
  marked): card's white 0.35 to 0.75 of full level, its cast r/g 0.92 to 1.03 and b/g 0.85 to 0.97, ISO 100 to 200, camera
  white balance one of the photos' tags (`detect/snap.py`). Camera height: two scenes in three at 20 to 35 degrees (the
  photos' fitted poses: 22 to 35), one at 8 to 12 (**assumption**: a low camera must be in the set). Gap: 1 to 2 times
  (card height + 1.5 mm) / tan(camera height), so that the camera sees it (the upper factor is an **assumption**). Cloth:
  the mound of the twins, its height 25 to 120 mm (**assumption**). Colours: the printed cards' (our filaments' fitted optics; brown and skin by their hex with assumed extinction). Mixed cells: one blended plastic.
- **Order:** development first; the locked list only after the finder's freeze commit, scored once.
- **Limits, to be registered before the locked run:** no wrong outline or reading in all 96 scenes; at least 44 of the 48
  ordinary scenes found; new against old finder, exact McNemar p < 0.05; hard scenes reported per factor, no limit. The
  80 % behind "44 of 48" and the shares of ordinary photos (`ORDINARY`) are **judgement**, not derived. The last word
  stays with real photos.
- **Upside down** is told by the outline, not by the corners' order (the finder puts them back into picture order): its
  top edge has moved more than half the way from the face's top edge to the far edge of the top face
  (`detect/summary.py`). The first stop rule counted reversed corners and could not fire.
- **Regression check** (`detect/twin.py`, workflow mode `twins`): the twins of 0110, 0112, 0121, 0124 and 0125, whose
  photos today's finder reads upside down, and of 0113, 0123 and 0124 with the cloth 70 mm back, 12 tries each (3 noise
  draws x 4 frames). At least three of the first five must show the fault, the gap twin none. **It is a regression
  check, not proof**: the rule was chosen after seeing such a run. The test of the scenes is twins of the next new
  photos.

## Open: the blotch limits of D0 and P3 (Dec 31)

D0's limits (median band residual at most 0.3 grey levels, median chi-square at most 4) were measured with `bands.py`,
a copy of the evenness check of the finder of that day (`cardDetect.ts`, `stripsUniform`), and P3's sample counts (up to
4096 at half size, the same paths as 1024 at the sensor's size) come from them. The app's finder judges the strips' ends
differently (nearest reference level, not pixel noise), and `bands.py` is deleted with the other old routes (commit
b94b61d1). So P3 has no measure to pass at present. No new limit is set here. To decide before P3: what measure of
noise a detection render must meet with the present finder, and so how many samples it needs.

## Rejected

- More samples for step 2: the comparison was between different cards; less noise does not mend that.
- Choosing roughness or lamps so that renders give 3.27: fits the tool to its own check.
- One set for both tracks: detection needs many scenes at photo noise, reading few scenes with little noise.
- Training a neural finder: the present one is geometric and works in the browser; renders are for finding its faults.

## Not checked

- Dec 13 figures rest on 4 photos and 22 readings with black. Photos taken together share their light.
- Mixed roughness was put together from separate renders: light passing between strip and cell is not consistent there.
- The app's finder and guards were not run on a render; the pilot's results were not available. Costs are scaled, not timed.
- APC_0080 and 0086 were left out of every figure. No photo was opened; saved readings of opened photos were used.
- [1] and [3]: abstracts only. [2] and [4]: the passages quoted.
- Scripts and window values (from private readings, so not in the repository): `/home/user/p3c-keep/renderplan-diag/`.

## Sources

1. Prakash et al. 2019, structured domain randomization, https://arxiv.org/abs/1810.10093
2. Tremblay et al. 2018, domain randomization for detection, section 4.2, https://arxiv.org/abs/1804.06516
3. Carlson et al. 2018, modelling camera effects, https://arxiv.org/abs/1803.07721
4. Kadian et al. 2020, sim-to-real correlation, https://arxiv.org/abs/1912.06321

## C. Layer lines: findings and the proof test (Dec 31 2026; registered before any render of it)

**Findings of the research** (opened photos, development data; scripts outside the repository):

- The lines in the photos are real layer lines, about 5 per mm.
- The denoiser erases them (about 35-fold on black). Detection renders therefore stay raw.
- Rendering at half the sensor's size and interpolating costs another factor of about 2.2: render at `--scale 2`
  with a quarter of the samples.
- A mixed cell rendered as one blended plastic is wrong for some mixes: with the real sub-layers one of the two tried
  gains the photo's contrast, the other hardly changes. Pure cyan in red is not explained.
- No grooves deeper than the geometry gives, no added sharpening or noise, no contrast factor.

**Proof test.** Does a render with real sub-layers match the line contrast of photo APC_0056? Ten cells: K15W85,
Y85K15, M85K15, C85K15, C25M35W40, M15Y15W70, C35M35Y30 (mixes), C100, M100, Y100 (pure).

- Renders: Blender Cycles, raw, scale 6, 64 samples, roughness 0.1 and 0.4; pose and lamps of
  `render/scenes/card_0056_full.json`; the plastics of `model_cone.json`; the mesh as the detection scenes get it (0.04 mm
  step plus rows at sub-layer boundaries and mid-beads). Each mix **layered** (one plastic per sub-layer) and **blended**
  (one averaged plastic), same mesh. Then the camera step without noise, lens spread at the middle of its range (0.575 of
  the upper limit).
- Measure, the same code for photo and render, both placed by the scene file's camera: on a 2.1 mm square at the cell's
  middle, the amplitude of the lines at 4.7 to 5.3 per mm over the mean, after removing a smooth surface. Divided by the
  same figure of the right black end strip (u 116 to 119 mm) at the same row. Green; red for C100, blue for Y100.
- Misfit of a cell: the larger of render / photo and photo / render, of these ratios.
- **PASS:** at one roughness, all of: median misfit of the ten at most 1.5; at least 8 of 10 at most 2; median misfit
  of the seven mixes smaller layered than blended; C100 at most 2.
- **STOP:** C100 above 2 at both roughnesses (then look at shine and lamps, not grooves). Anything else: **FAIL**.
- Choosing the better of the two roughnesses is part of the rule. Spread 0.15 and 1 and the photo's off-band floor are
  reported beside the result and do not change it.
- This is **development data**: the photo's figures were seen before the limits were written, so a pass is no held-out
  result. The limits do not change after a render.
