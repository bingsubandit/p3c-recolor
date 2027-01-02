# cardrender: made-up photos of the calibration card with known colours

**Rule (Maia, Dec 27, binding): "We do not apply fake effects we render them properly."** The picture that reaches the
sensor comes from one rendered scene: real geometry (layer ridges, top lines, seams, foot, table, cloth), the plastics'
measured optics, surface roughness, real lights with position, size, shape and colour, and a camera with a real lens.
No fixed direction bins standing in for lights, no painted glare, sheen, shadow or gradient, no texture statistics laid
over the picture, no hand weights: glare, shadow and uneven light come from a lamp, window, hand or phone in the scene,
and irregular printing is changed geometry. After the lens only what a camera does: photon and read noise from the
sensor's profile, Bayer sampling, tone curve and JPEG. Reuse only where exact (light adds up).

Purpose: test **photo reading** (detector, guards, card measurement) on photos whose true colours are known. It uses the
app's own optics, so it can never support the light model or the choice of a calibration method, and passing here never
replaces real photos.

One route: Blender Cycles, the full volume of the plastic with its real sub-layers, raw (no denoiser), path guiding off,
at the sensor's size. Deleted scripts (the first generator, the Mitsuba cross-check, the denoiser study, the finished
step scripts) are at commit b94b61d1.

## `detect/`: made-up photos for card DETECTION

Never for colour. A scene is drawn (`draw.py`, `stage.py`; the card is `card.json`, other widths `cards.json`),
rendered per light group, relit and put through the camera chain (`snap.py`) and read by the app's decoder and card
finder (`app/sims/render_pilot.sim.ts`). `views.py` builds and shoots a scene; its drawn scenes (`STRATUM:INDEX`) are
what the PC folder renders. The hand-run route of one drawn scene and its statistics (`report.py`, `metrics.py`,
`card_stats.py`, `corners.py`, `real_stats.json`) are deleted: commit 5cf339c3 has them and reproduces the figures in
[cycles/STEPS.md](cycles/STEPS.md), "Detection scenes".

### The finder's rendered test set

One list of scenes ([plan](../../project/research/rendered-photos-plan-2026-12-30.md), "The list of scenes"). Each scene
is rendered once with the plastic as Cycles' random-walk subsurface (`surface.py`, detection only), made into 16 photos
and read by the app's finder. It runs on GitHub, one scene per job: `.github/workflows/cardrender-cycles.yml`.

| file            | what                                                                                    |
| --------------- | --------------------------------------------------------------------------------------- |
| `scene_list.py` | the development and locked lists; the locked one needs the finder's freeze commit       |
| `draw.listed`   | a list item as a draw `stage.spec` takes                                                |
| `check.py`      | the geometry check of a listed scene before any render                                  |
| `preview.py`    | every development scene small, one contact sheet per kind                               |
| `setting.py`    | paper or ground, T-shirt mound and background, textured by relief                       |
| `nocard.py`     | what is held over the card, and the scenes without a readable card                      |
| `twin.py`       | twins of seven real photos (`twins.json`), the generator's regression check             |
| `render.py`     | the picture and, at more samples, the card's region in two halves                       |
| `shots.py`      | 16 photos; those with too much render noise are left out and counted                    |
| `noise.py`      | the finder's noise and plainness of a photo, beside the real development photos' ranges |
| `summary.py`    | the table of the scenes; of the twins, the regression check                             |
| `saved.py`      | the saved scenes of earlier runs, to read them (another finder) or add samples to them  |
| `compare.py`    | random walk beside the full volume on one card region                                   |

## `cycles/`: the renderer (why: [CYCLES.md](CYCLES.md))

| file                                         | what                                                                             |
| -------------------------------------------- | -------------------------------------------------------------------------------- |
| `scene.py`                                   | a scene file of `render/scenes` in Cycles: linear float region and coarse frame  |
| `layers.py`                                  | the layer-line proof test: sub-layered cells against one photo                   |
| `photos.py`, `basis.py`                      | one picture per lamp; step 2 of the Dec 29 evaluation, for reader tuning         |
| `check_scenes.py`, `exact.py`                | test scenes of known value, and the exact slab solution                          |
| `furnace.py`, `relief.py`                    | the rough surface: energy, and directions against real relief                    |
| `pc/`, `.github/workflows/cardrender-pc.yml` | the folder for the owner's Windows PC: portable Blender, AMD card (HIP), checked |

Before Cycles was adopted (Dec 27), it was compared with Mitsuba 3 on slabs and white/black seams (`cycles/check.py`,
`render/render.py`, commit b94b61d1; results in [CYCLES.md](CYCLES.md)).

## `render/`: what both use

| file                       | what                                                                                                                   |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `blocks.py`, `geometry.py` | a scene file's blocks: material grid; layer grooves, seams, rounded corners and top lines from the slicer's flow model |
| `lightfit.py`              | the light of one photo from its bare paper (and the card's white strips)                                               |
| `make_scene.py`, `scenes/` | scene files of the proof crops: camera pose from marked points, lights, geometry; numbers only                         |
| `truth.py`, `reader.py`    | the true value of the rendered plastic (exact flat slab); the reader's formula on fixed windows of a render            |
| `to_chain.py`              | a render of `scene.py` as the camera chain's input                                                                     |

Also: `camera/` (the camera chain), `card.py` and `colorimetry.py`. Check and print split: [CHECK.md](CHECK.md).

Assumed, not yet measured: fine roughness (an input, GGX alpha 0.1 to 0.4, drawn per scene), line cross-section,
printing irregularities, lens blur beyond the thin lens, the room's size (3 x 3 x 1.5 m), paper albedo 0.8, aperture
1.86 mm. Paper shading says little about lights low behind the camera.
