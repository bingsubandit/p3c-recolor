# camera: from a linear render to a RAW file the app reads

The chain of [camera-model](../../../project/research/camera-model-2026-12.md). Every number is in `params.py` with its
source; tags come from the photo (`tags.py`). Defocus belongs to the renderer. The output goes through the app's own
decoder and card reader like any photo (`app/sims/card_intake.sim.ts`).

```
python3 tags.py PHOTO.dng tags.json                      # needs exiftool
python3 chain.py SCENE tags.json out.dng [--glare 48|96|192|384|768|1536|veil] [--movement SIGMA_PX ANGLE_DEG] [--green-filter signal|noise]
python3 test_camera.py                                   # known answers per effect (numpy, scipy)
python3 closure.py OUT                                   # line A0, then app/sims/camera_closure.sim.ts
python3 mtf.py bound                                     # params.SPREAD_SIGMA from edges_mtf.json
python3 mtf.py measure edges.json PHOTO.dng ...          # development photos only (needs rawpy, opencv)
python3 checks.py constants|a1|a2 PHOTO.dng ...          # development photos only (needs rawpy)
python3 checks.py a3 edges.json
```

## Interface for the renderer

`SCENE/` holds `scene.json` and `.npy` arrays, float32, **linear sRGB in the decoder's units** (1 is what the app reads
as 1 from the RAW file of this photo), unclipped, without noise or denoising.

```json
{
  "width": 4032,
  "height": 3024,
  "samples_per_px": 3,
  "region": { "x0": 400, "y0": 1100, "w": 3200, "h": 700 },
  "border": 8,
  "lights": [
    { "region": "lamp.npy", "frame": "lamp_frame.npy", "scale": [1, 1, 1] }
  ]
}
```

- `region`: the card, in sensor px, with at least 64 px of margin; array `(h * s, w * s, 3)`, samples at
  `x0 + (j + 0.5) / s`, `y0 + (i + 0.5) / s`.
- `frame`: the whole picture at 8 sensor px per px, with `border` such px outside it on every side; array
  `(378 + 2 border, 504 + 2 border, 3)`, lamps at their true brightness. Outside the border the edge value is used.
- Coordinates: the **pinhole** picture, sensor orientation (unrotated), thin lens (aperture radius 1.86 mm, the fitted
  focus) inside the render. No distortion, falloff, glare or colour conversion.
- `lights` are summed after their `scale`.
- `detection_only` (optional, true): one sample per px is allowed (`../detect`); the picture is never read for colour.
- `render_noise` (optional): an `.npy` over the region in sensor px, `(h, w, 3)`: the render's variance per pixel over
  the sensor's photon and read variance, at most 1 (`../render/to_chain.py` measures it from half the samples). The
  chain then adds only the rest: Gaussian noise with the sensor's white spectrum minus the render's noise as the lens
  spread leaves it, so that both together are white with the sensor's variance. The render's noise must be white between
  samples and close to Gaussian (measured by `../cycles/noise.py`, at commit b94b61d1). Without the key the sensor's whole noise is added, and the
  render's variance should then be at most a tenth of it. With `--green-filter noise` the render's own green noise
  stays unfiltered.

## What the chain does, in order

| #            | effect         | note                                                                                       |
| ------------ | -------------- | ------------------------------------------------------------------------------------------ |
| 3            | spread         | one Gaussian per camera channel at all radii: an upper limit, not a measured value         |
| 4            | lateral colour | blue and red against green, held constant beyond R 0.8                                     |
| 5            | distortion     | `--distortion K1`; **no measured value yet**, so it is left out and the truth file says so |
| 6            | veiling glare  | a range: off and each limit                                                                |
| 7, 8         | falloff        | the tag's gain inverted, then the leftover colour shading                                  |
| 9            | movement       | off, or a straight path of the given sigma and direction                                   |
| 10           | pixel area     | mean of the samples of each sensor pixel                                                   |
| 11 to 15, 17 | sensor         | Poisson, fixed gain map, read noise, fixed offsets, green filter, rounding and clipping    |

## Limits

- The green filter is a fixed linear kernel measured on flat areas; what the phone does at edges is unknown, so
  `--green-filter noise` keeps it off the signal (green's limit is then derived without its gain). A4 is reported both ways.
- The spread (R 1.15, G 1.30, B 1.05 px) is an upper limit from the sharpest real edges (`mtf.py`); anything down to
  near diffraction (0.2 px) is allowed.
- ISO 250 and 320 noise constants are less certain (dark-area read noise and an interpolation, `params.py`). ISO
  outside 64 to 640 is refused.
- A0 closure is the figure without the colour shading left after the tag (effect 8), which no decoder can undo.
