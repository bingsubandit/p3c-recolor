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

| pilot result                                                                                                 | then                                                       |
| ------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| denoised and high-sample renders: same accept or refuse in at least 19 of 20, corners within 0.1 mm (median) | denoised renders for all of track 1                        |
| not the same                                                                                                 | more samples, no denoiser; if over 1.5 hours a scene: stop |
| cost up to 0.7 hours a scene / 0.7 to 1.5                                                                    | locked set 100 + 50 scenes / 60 + 30                       |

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
