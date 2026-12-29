# Camera model for rendered photos (T.1), plan of Dec 28

Purpose: test photo **reading** only. Rule: every effect has a cause, a place in the chain, a published model and a measured parameter, or it is given as a range or left out. Nothing is set by eye.

Data: 0001, 0002, 0004 to 0006, 0035 to 0037, 0039, 0043 to 0060, 0075, 0088, 0090, 0092, 0095, 0098 (33 photos). Edge fits used 1060 edges; 313 from 30 photos passed the quality limits. R = distance from the picture centre / 2520 px.

## Decision (lead, Dec 28) and registration

- Glare is carried as a **range**: off, and one run at each scale's upper limit. No result may name a glare value until a light-trap photo exists.
- The acceptance test below (A0 to A6) was registered here on Dec 28, before the chain existed and before any comparison. APC_0080, 0086, 0089, 0094, 0097 and 0099 are unopened by this work and are compared once, on the lead's word.

## Decisions after the build (lead, Dec 28, before any comparison)

1. **Distortion: none for now**, stated in each truth file. It moves edges by 1 to 5 px over the frame and does not change patch readings; the detector gets it as a separate later test. No joint fit with print warp now.
2. **Noise at ISO 250 and 320** does not use the constants refitted on development photos there (raised by texture): 320 takes the dark-area read noise of noise.json (inside 3.1 to 4.3 codes), 250 the variance in electrons interpolated between ISO 200 and 320. Both are less certain. The refitted constants of the other ISOs and the slopes stay.
3. **The other choices of the build are accepted**, on one condition: the green filter was measured on flat areas, so a switch is kept and A4 is reported later twice, with the filter acting on the signal and on noise only. **A0 closure is the figure without effect 8** (0.0023 % of white), since no decoder can undo that shading.
4. **A3 on development photos is in sample** (the same edges as the fit). The figures to quote are the held-out-by-photo ones: blue 0.334 to 0.159 px, red 0.115 to 0.078 px.

## Spread restated (Dec 29, approved by the lead, before any comparison)

**Reason:** the edge-fit widths are replaced by a bound from the edges' MTF, since an edge cannot be sharper than the camera. The zoned values made more blur than real edges show: at R > 0.5, 57 % of 69 good green edges were sharper than the model's sigma of 1.78 px (red 38 %, blue 17 %). The judgement rests on edges alone; no ridge amplitude was used to choose the value.

**Old record** (row 3 of the table below, and what was built from it): edge-fit sigma R G B 1.20 1.39 1.09 at R < 0.28 and 1.61 1.71 1.33 at R > 0.5; as the chain's Gaussian after pixel box and green filter 1.165 1.458 1.051 and 1.584 1.780 1.299, linear between.

**New:** one Gaussian for all radii, sigma **R 1.15, G 1.30, B 1.05 px**. These are **upper limits, not measured values**; anything down to near diffraction (0.2 px) is allowed.

**Rule** (`tools/cardrender/camera/mtf.py`, edges in `edges_mtf.json`): slanted-edge MTF per colour, no assumed blur shape, 276 good edges of 1295 in development photos. Each edge's MTF at 1/5.5 cycles per px becomes the sigma that, with pixel box (green: and green filter), passes as much; take the third smallest inside R 0.5 and outside, and their mean to 0.05 px. The rule was written down after the values had been read off the same figures. At 0.1 cycles per px the sharpest edges give a larger sigma (about 0.3 to 0.5 px), so the true blur is probably not Gaussian. No knife edge of known sharpness exists in the photos, so no lower limit comes from them. With the green filter on noise only, green's limit is 1.23 px (the filter's gain taken out).

**Run again with it:** A0 closure 0.0023 % of white (unchanged). A3 (in sample) 0.148 blue and 0.076 red px (unchanged: it uses edge places, not widths); a fringe through the chain at R 0.5 reads 0.71 and -0.08 px. A1 96.8 % of 595 bins (unchanged: flat blocks). Render noise: the budget (render variance per pixel at most the sensor's, before the spread) and its sample counts do not change; 5.7, 4.5 and 6.7 % (R G B) of the render's noise variance now survives spread and pixel box (inner zone before: 5.5, 3.6, 6.7 %; outer: 3.1, 2.5, 4.5 %), and the chain adds correspondingly less, with the total still the sensor's (test).

## File facts

- 4224 x 3024, of which 4032 x 3024 is active; the padding is zero. CFA is BGGR. Lossless JPEG (SOF3, 14 bit). Codes are 12 bit with no systematic gaps. Black is not clipped (minimum codes 494 to 524).
- FixVignetteRadial is the only opcode; there is no WarpRectilinear. FocusDistanceRange in the maker notes is implausible (up to 2.8 m for a card at 12 cm): do not use it.
- 4032 px at 26 mm equivalent fits 2 µm output pixels (four 1 µm pixels binned). The file does not prove it.
- ISO of the photos used: 64 to 640. Raw gain (green, electrons per code, before the green filter is allowed for): 2.1 at ISO 64, 1.5 at 100, about 1.1 at 125, 0.6 at 250, 0.55 to 0.59 at 320 to 640. BaselineExposure rises 0.4 to 1.3 EV instead.

## Chain and effects

| #   | effect                                                                                                     | size here                                                                                                                      | model                                                                                     | parameter from                                                             | where                                                    |
| --- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------- |
| 1   | defocus, round aperture                                                                                    | disc 0.83 px per mm depth at 119 mm; disc sigma = diameter / 4                                                                 | thin lens, radius 1.86 mm                                                                 | f, f-number, camera fit of 0056                                            | renderer                                                 |
| 2   | diffraction                                                                                                | first dark ring 0.54 px at f/1.6                                                                                               | Airy                                                                                      | f-number                                                                   | inside 3, not added again                                |
| 3   | remaining spread (spherical, coma, astigmatism, field curvature, axial colour); **restated Dec 29, above** | sharpest tenth, horizontal edges, R < 0.28: G 1.39, R 1.20, B 1.09; R > 0.5: G 1.71, R 1.61, B 1.33                            | spread per channel and place (Kee; Shih; Lens Blur Fields)                                | sharpest edges of 0035, 0044, 0048, 0050, 0051, 0057, 0059                 | after render, linear                                     |
| 4   | lateral colour                                                                                             | B +0.14 / +0.71 / +0.95 px at R 0.3 / 0.5 / 0.7; R +0.04 / -0.08 / -0.25                                                       | odd polynomial in R, valid to R 0.8                                                       | 137 edges, cross-validated by photo                                        | after render                                             |
| 5   | distortion                                                                                                 | barrel, roughly 0.5 to 3 % at the corner; bow 1 to 5 px                                                                        | Brown radial                                                                              | straight print edges, mixed with warp                                      | after render                                             |
| 6   | veiling glare                                                                                              | upper limits by sigma 48 / 96 / 192 / 384 / 768 / 1536 px: 7.0 / 4.0 / 2.5 / 2.4 / 2.3 / 2.8 %; even veil 0.67 % of frame mean | glare spread function (Talvala 2007; ISO 18844)                                           | darkest place of every photo; each limit assumes the other scales are zero | after render, whole frame                                |
| 7   | falloff                                                                                                    | tag gain 3.98 at the corner; cos^4 explains 2.9, lens edge and pixel the other 1.35                                            | inverse of the opcode                                                                     | tag                                                                        | after glare                                              |
| 8   | falloff left after the opcode                                                                              | R/G +2.3 ±0.4 %, B/G +1.8 ±0.6 % centre to corner (about 1 % at the card's ends); brightness +12 ±5 %, mixed with room light   | radial                                                                                    | 27 paper photos                                                            | colour part in, brightness part out                      |
| 9   | movement                                                                                                   | at most about 1.1 px sigma in 0095 (1/33 s) and 2.3 in 0092 (1/30 s), not separable from focus                                 | path integral over the exposure                                                           | range only                                                                 | renderer or path kernel                                  |
| 10  | pixel area                                                                                                 | 1 px box                                                                                                                       | box filter                                                                                | geometry                                                                   | after render                                             |
| 11  | photon noise                                                                                               | see noise model                                                                                                                | Poisson                                                                                   | paper areas                                                                | sensor                                                   |
| 12  | pixel gain differences                                                                                     | 0.46 to 0.51 %                                                                                                                 | fixed multiplicative map                                                                  | same pixel in up to 188 photo pairs; shifted control at most 0.07 %        | sensor                                                   |
| 13  | read noise                                                                                                 | 1.9 to 2.9 codes at ISO 64 to 160, 3.1 to 4.3 at 320 to 640                                                                    | Gaussian; slightly heavy tails at ISO 640 (kurtosis 3.1 to 3.2)                           | same                                                                       | sensor                                                   |
| 14  | fixed offsets                                                                                              | 0.82 to 0.87 code; shifted control at most 0.17                                                                                | fixed additive map                                                                        | dark areas, up to 85 pairs                                                 | sensor                                                   |
| 15  | green filter                                                                                               | correlation between diagonal greens 0.20 to 0.28 (one dark case 0.34)                                                          | kernel: centre 0.869, 4 diagonals 0.127, 4 at distance 2 -0.064, 4 at (2,2) -0.034, sum 1 | 0005, 0053, 0056, 0092; seen in the others checked                         | after noise. Fits flat areas; behaviour at edges unknown |
| 16  | black level error                                                                                          | at most 0.09 code at ISO 640, 0.9 at 125                                                                                       | none                                                                                      | darkest areas                                                              | out                                                      |
| 17  | clipping                                                                                                   | 0.03 % of pixels in 0090, else almost none                                                                                     | min at 4095 per channel                                                                   | codes                                                                      | in                                                       |

**Noise model at ISO 125** (codes, m = level above 528). R 8.0 + 0.93 m; G 7.9 + 0.71 m (after the green filter); B 7.5 + 0.88 m. The fit's small m² term is mostly paper texture; use the pixel map instead. NoiseProfile at that gain gives 14.7 + 0.86 m. Scale the slope by the gain table; take the constant per ISO.

## Effect on the card reader

Flat toy card at 25.6 px/mm with the reader's windows (patch 3 mm, black 1.2 mm, white 2 mm), patch at 3 % of white, white paper around it:

- Spread of sigma up to 6 px: no change. 10 px: 0.06 L*.
- Glare at its limits, largest patch error: sigma 48 px 12 L*, 96 px 6.4, 192 px 1.7, 384 px 1.0, 768 px 0.3. Even veil: 0.
- At a tenth of the 192 px limit: 0.16 L*.

Even and very wide glare still lifts the black strips, which can trigger the reader's black limits. Spread, defocus and fringe act on the detector. Noise averages out over a patch (thousands of pixels).

## Left out, and why

- Lamp metamerism: three channels cannot carry it, and there are no spectra of our filaments or of this camera. A pass says nothing about errors from different lamps.
- Ghosts and streaks: need the lens design or a lamp-in-frame test.
- Rolling shutter and lamp flicker: readout time unknown; the scene is still.
- Row and column noise: at most 0.3 code against 4 to 7 per pixel.
- Crosstalk: red-blue noise correlation at most 0.04; its colour effect is already inside ColorMatrix.
- Focus breathing: use each photo's fitted focal length.
- Phone processing (merging, denoising, sharpening, local tone, gain map, HEIC): HDR+ (Hasinoff 2016) describes Google's, not Apple's. Only white balance, matrix, P3 or sRGB and JPEG are known steps. Phone photos stay unvalidated until real pairs exist.

## Interface for the renderer (cardrender)

1. Linear, unclipped 32-bit float; one image per light where possible (light adds exactly).
2. Card region at 3 or more samples per sensor px each way, plus a margin of at least 64 px.
3. The **whole frame**, coarse (about 504 x 378), from the same scene, with lamps at their true brightness and a border outside the frame. Glare needs it; a crop alone cannot give it.
4. Thin lens with aperture radius 1.86 mm and the fitted focus **inside** the render. Pinhole plus a depth map is not accepted: blur at hidden edges would be wrong.
5. Pinhole geometry; no distortion, falloff or glare.
6. Colours: linear sRGB goes to camera RGB through the inverse of the photo's own matrix and AsShotNeutral.
7. Render variance at most a tenth of the sensor's, per sensor px: about 1 % at white (1000 codes), 9 % at black (14 codes). No denoiser.

A lens traced ray by ray would merge 1 to 5. Rejected for now: we have no prescription, and the Blender lens add-ons found rely on OSL, which one of them limits to the processor or NVIDIA cards; her card is AMD.

## Build order

1. Interface and closure test: known flat colours through the chain with noise and glare off, read by `dng.ts`.
2. Sensor (11 to 15, 17).
3. Defocus in the renderer; check on edges at known depths.
4. Spread and lateral colour (3, 4).
5. Glare as a range: off, and one run at each scale's limit. Report results as a range.
6. Distortion and falloff (5, 7, 8). Fit distortion jointly with print warp first.
7. Movement as a range.

## Acceptance test (register before any comparison)

Build on the development photos above. Compare **once** with 0080, 0086, 0089, 0094, 0097, 0099. Report every line; no limit changes afterwards.

| #   | quantity                                                          | pass                                                                                                  |
| --- | ----------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| A0  | closure: known colours read back, noise and glare off             | within 0.1 % of white                                                                                 |
| A1  | noise sigma real / model, per channel and level bin               | 0.9 to 1.1 in at least 90 % of bins                                                                   |
| A2  | diagonal green correlation; red-blue correlation                  | 0.17 to 0.28; at most 0.05                                                                            |
| A3  | fringe left after the model, edges with R times cos(angle) > 0.15 | median at most 0.20 px blue, 0.12 red, and smaller than without the model                             |
| A4  | 10 to 90 % edge width, rendered against real, per channel         | median difference at most 0.3 px (C3 in CHECK.md)                                                     |
| A5  | darkest areas                                                     | render with glare never brighter than the photo beyond noise; otherwise that glare setting is refuted |
| A6  | strips: black over white, and change along the card               | reported for the glare range; pass if the real value lies inside it                                   |

A1 to A3 need no render. The limits of A1 to A3 were chosen after seeing development results, so only the six comparison photos test them. A4 to A6 also test scene and light, so a failure there does not single out the camera. Six photos of one phone: a pass covers this phone and these settings only. "No signal" if a photo has fewer than 5 usable edges.

## Limits

- Printed and paper edges are not perfectly sharp, so the spread values are upper limits. A round Gaussian was fitted; the true shape, coma and astigmatism were not resolved.
- Glare: limits, not values. Lamps outside the frame are not covered. Glare is not the same everywhere in a real lens (Talvala).
- 0092 and 0098 gave almost no usable edges.
- The toy card has no ridges, sheen or light spread inside the plastic.

## Earlier project work built on

- `per-nub-references.md`: its glare values were stated as plausible, not measured; these limits replace them.
- `v2-fair-test/stage0/README.md`: implied flare 0.03 to 0.9 % on RAW, mixed with surface shine.
- `s3c-transparency-design-2026-12-17.md`: additive glare model after ISO 18844.
- `lateral-leakage.md`: light spread inside the plastic belongs to the renderer, not the camera.

## Sources

- Talvala et al. 2007, https://graphics.stanford.edu/papers/glare_removal/ (with half the field bright, 7 stops on a compact camera and 9 on an SLR)
- ISO 18844, https://imatest.com/imaging/iso-18844 (no phone figure found)
- Lens Blur Fields, https://arxiv.org/abs/2310.11535 (iPhone blur varies with focus and between devices)
- Kee et al. and Shih et al. (found by search, not read in full), https://www.microsoft.com/en-us/research/wp-content/uploads/2012/04/lensFittingTechReport.pdf and https://people.csail.mit.edu/yichangshih/lensEnhancement/lensEccv.pdf
- Wei et al. 2020, https://arxiv.org/abs/2003.12751
- NoiseProfile, https://awaresystems.be/imaging/tiff/tifftags/noiseprofile.html
- Hasinoff et al. 2016, https://research.google/pubs/pub45586/
- Phone spectral sensitivities, https://www.mdpi.com/1424-8220/21/15/4985 (up to iPhone 12 Pro Max, not 16)
- Apple specifications, https://www.apple.com/za/iphone-16/specs/
- ISO 12233 (edge method), EMVA 1288 (sensor noise) and Brown's distortion model: from general knowledge, not opened.
