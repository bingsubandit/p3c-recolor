# cardrender: made-up photos of the calibration card with known colours

**Rule (Maia, Dec 27, binding): "We do not apply fake effects we render them properly."** The picture that reaches the
sensor comes from one rendered scene: real geometry (layer ridges, top lines, seams, foot, table, cloth), the plastics'
measured optics, surface roughness, real lights with position, size, shape and colour, and a camera with a real lens.
No fixed direction bins standing in for lights, no painted glare, sheen, shadow or gradient, no texture statistics laid
over the picture, no hand weights: glare, shadow and uneven light come from a lamp, window, hand or phone in the scene,
and irregular printing is changed geometry. After the lens only what a camera does: photon and read noise from the
sensor's profile, Bayer sampling, tone curve and JPEG. Reuse only where exact (light adds up).

**The generator below breaks this rule and is superseded**: kept until the rendered one replaces it; make no photos or
claims with it.

Purpose: test **photo reading** (detector, guards, card measurement) on photos whose true colours are known. It uses the
app's own optics, so it can never support the light model or the choice of a calibration method, and passing here never
replaces real photos.

## The rendered generator (`render/`)

| file                       | what                                                                                                                       |
| -------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| `geometry.py`              | layer grooves, seams, rounded corners and top lines from the slicer's flow model and G-code, as meshes                     |
| `render.py`                | Mitsuba 3 path tracer: rough dielectric (Beckmann), the plastics' optics as a medium, area lights, thin lens; resumable    |
| `lightfit.py`              | the light of one photo from its bare paper (and the card's white strips): non-negative least squares over a room of lights |
| `make_scene.py`, `scenes/` | scene files of the proof crops: camera pose from marked points, lights, geometry; numbers only                             |
| `lamps.py`                 | the lamps of a photo fitted to its paper and to rendered white strips, each strip predicted when left out                  |
| `truth.py`, `reader.py`    | the true value of the rendered plastic (exact flat slab); the reader's formula on fixed windows of a rendered card         |
| `compare.py`               | real crop beside render, local only                                                                                        |
| `to_chain.py`, `ridges.py` | a render as the camera chain's input; line contrast, rendered against real                                                 |

The renderer is Blender Cycles (`cycles/`, why: [CYCLES.md](CYCLES.md)); `render.py` is the Mitsuba cross-check.

| file in `cycles/`                                   | what                                                                             |
| --------------------------------------------------- | -------------------------------------------------------------------------------- |
| `scene.py`                                          | a scene file of `render/scenes` in Cycles: linear float region and coarse frame  |
| `basis.py`                                          | one picture per lamp: any lamp brightness afterwards, by arithmetic              |
| `even.py`, `photos.py`, [STEPS.md](cycles/STEPS.md) | steps 1 and 2 of the Dec 29 evaluation: renders, lines, predictions, results     |
| `check.py`, `exact.py`                              | engine accuracy checks against the exact slab solution and Mitsuba               |
| `furnace.py`, `relief.py`                           | the rough surface: energy, and directions against real relief                    |
| `pc/`, `.github/workflows/cardrender-pc.yml`        | the folder for the owner's Windows PC: portable Blender, AMD card (HIP), checked |

`detect/`: made-up photos for card DETECTION only (never colour), [STEPS.md](cycles/STEPS.md), "Detection scenes": a
scene drawn from its seed (`draw.py`, `stage.py`), rendered per light group (`views.py`), relit and put through the
camera chain (`snap.py`), read by both finders (`app/sims/render_pilot.sim.ts`, `report.py`); `bands.py` redoes the present finder's evenness check; `corners.py` checks the
truth without a finder.

Layer lines: `cycles/layers.py`, the proof test of sub-layered cells against one photo and the timing of them.

Check and print split: [CHECK.md](CHECK.md). Assumed, not yet measured: fine roughness (an input, GGX alpha 0.1 to 0.4, drawn per scene),
line cross-section, printing irregularities, lens blur beyond the thin lens, the room's size (3 x 3 x 1.5 m), paper
albedo 0.8, aperture 1.86 mm. Paper shading says little about lights low behind the camera. GGX is not used: in Mitsuba
it loses energy at every hit, which light inside white plastic pays many times over (`render.py`, `surface`).

## The old generator (superseded)

| file                                      | what                                                                                   |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| `cardtrace.c`, `card.py`, `layout.json`   | Monte Carlo transport of the whole card, traced from the camera into 60 sky directions |
| `transport.py`                            | the one-time run: face, top faces, one wide patch per material                         |
| `compose.py`, `texture.py`, `camera.py`   | light, printed surface, pinhole camera, noise, Bayer DNG                               |
| `scenes.py`, `run.py`                     | settings of a photo from a seed; DNG plus truth JSON                                   |
| `pilot.py`, `stats.py`, `compare.py`      | draws, the app's reading of them, the criterion                                        |
| `fit.py`, `real_stats.py`, `texture.json` | what is taken from real photos: statistics only                                        |
| `check_slabs.py`, `check_card.py`         | the tracer against Mitsuba 3                                                           |

## Use

```
python3 transport.py t0.npz --seed 0            # on GitHub (sim.yml): about an hour per block at 3000 paths
python3 run.py t0.npz,t1.npz OUT 1 2:glare 3:coloured 4:series-blur-7
python3 pilot.py t0.npz,t1.npz draws.json 1 200
python3 compare.py real_stats.json 0057,0059 draws.json
```

`run.py` writes `NAME.dng` (RAW form, read by the app like a real photo) and `NAME.truth.json` (every setting, the true
linear colour of each cell, black and white in the light at its place, and the card's corners). The camera-app form
(`pilot.py --jpeg`) is **unvalidated**: there is no real JPEG of the card to compare it with.

Families: normal, coloured (a strong coloured light changing along the card), mixed (warm from one end, cool from the
other), glare, sheen (one section of one black strip brightened, from 2 to 40 % of white), shadow (hard or soft phone shadow), overexposed, blurred (focus or motion), cut (card past the frame),
back (the card's back face, the mirrored layout), and series in which one factor gets worse step by step (sheen, blur, glare,
shadow, level, noise, gradient), and noisefree (no sensor noise, no print texture).

## True value

A patch's true value is the light leaving an infinitely wide patch of its material in the light at its place, with the
first reflection, relative to black and white the same way. Light from neighbours is an error of the reading.

## Where the numbers come from

- Optics: `app/tests/fixtures/historical/model_cone.json`, index 1.459. Foot, paper sheet: fixed in `cardtrace.c`.
- From APC_0056 and APC_0060 (build photos) only: the surface texture's spectrum and value distribution per patch kind,
  the strength of the 0.2 mm layer lines (a height profile that tilts the surface: tilt 10 degrees and the `shade` weights), the mirrored share at a seam (0.7, from the
  white level beside an edge), the edge offsets (0.27 mm rms), background colours.
- Camera: DNG tags and noise profile of an owner photo (calibration numbers, no picture content); focal length, blur and
  colour fringe are assumptions.
- Ranges of light, pose, level: assumptions from the app's photo instructions and the build photos, in `scenes.py`. The
  design table that guided them also shows the two kept-back photos' statistics, so APC_0057 and APC_0059 are **not
  clean** held-out photos. APC_0061-0065 are unopened and kept for a check of the frozen generator.
- One card, one phone, four photos. Wear, other phones, HEIC: no data.

## Criteria (written before the measurements)

- Tracer, six slabs: every |z| <= 3 and the sum of z^2 below the 1 % chi-square limit.
- Tracer, whole card: in `check_card.py`. GitHub run: `sim.yml` with `--frames` variants and a `--merge` job. Seams
  (partial mirroring between materials) are switched off there: that part is not checked against Mitsuba.
- Generator (pilot): 200 draws of the normal family; a kept-back photo's statistic passes when it lies in the central
  95 % of the draws; the number outside at most the 95 % binomial limit at 5 %; the refusal rates' exact 95 % intervals
  overlap. Also to appear: (a) a change of the reading at 6 px/mm, (b) white strips refused, (c) a noise-free scene.

## Results (Dec 27)

- Six slabs: PASS (max |z| 1.06, sum z^2 2.1).
- Whole card, **FAIL** by its criterion (78 seeds): the mean differs by at most 0.26 % per channel and the standard
  errors are small enough (0.38 and 0.47 %), but max |z| is 4.55 (limit 4.15) and the sum of z^2 428 (limit 360). The
  largest differences are dark regions near the foot (up to 4 % on a black region the app does not read), where the two
  scenes also differ (the Mitsuba card reaches 0.5 mm under the foot's top). The first run found two real tracer faults
  (an endless paper sheet, a see-through foot), both fixed. Not checked: seams.
- Pilot, 200 draws against APC_0057 and 0059, **FAIL**. Round 1: 6 of 30 statistics outside (limit 4). Round 2, after
  one correction (layer lines from a tilted surface, as designed): 4 of 30 outside, refusal intervals overlap, but the
  generator fails the two reader behaviours it was made for: the change at 6 px/mm is 0.07 of the photo variance (real
  2.4, which comes from one photo in four losing its black reference; a draw does so in 2 of 103), and white strips are
  not refused. Draws are refused far more often than real photos (53 % against 0 of 4), mostly by the check that strips
  are even near their ends. So: no locked set was made, no reader limit was derived or changed. Stopped here.
- What the generator can still be used for: pictures with known colours and one chosen fault, to show how the reader
  takes it. A refusal rate or an error size from it says nothing about real photos.
