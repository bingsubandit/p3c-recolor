# Prior art, December 2026: OrcaSlicer-ImageMap, PaintPort, CMYKForge

Three researcher reports, recorded so they are not lost. Numbers are as the reports gave them. "Not verified" marks what nobody checked. Licence rule: take ideas and equations only, never code (AGPL and GPL code; the calibration tool has no licence at all). Our repo has no LICENSE file; that is a decision for Maia.

## 1. OrcaSlicer-ImageMap

- Source: github.com/sentientstardust-dev/OrcaSlicer-ImageMap, AGPL-3.0, an Orca fork that writes G-code. Last release v1.0.44, Aug 1 2026.
- Side walls: one filament per layer, with overhang modulation (Kuipers 2018). Tops: contoning stacks (Babaei 2017), work in progress.
- Photo calibration lives in a separate Electron tool: gitlab.com/sentient_stardust/imagemap-calibration-tool. It has no LICENSE file (so all rights reserved), ships minified bundles, last commit Jul 24 2026.

### Calibration sheets

- Sheets of 252 to 1008 top patches, 18-layer stacks.
- Families: controls, pure ramps, depth impulses (one layer at depth 0..17), ordered pairs, CMY neutrals. About 10% of patches are flagged as validation.
- Photo input: PNG, JPEG or WebP. Registration marks plus a homography; saturated-pixel rejection; 12% trimmed mean per patch.
- No white or black reference, no white balance, no lighting correction. Corner backing controls are printed but unused.

### Fits

- Five linear least-squares models in linear RGB, MSE, no regularisation: linear affine 4x3; TD alpha-effective with an exponent grid; free alpha by coordinate descent; depth kernel exp(-z/tau); nearest measured sample.
- Top-surface fits include their own validation patches, so the reported MSE is in-sample.
- Side-surface p-exponent is validated on held-out swatches, but the slicer does not use it. The slicer uses the nearest swatch via an Oklab kd-tree.

### Model

- Per-layer opacity a = 1 - 0.05^(2h/TD). Front-to-back over-compositing in RGB, each layer emitting its hex colour, fixed backing = equal mix of all filaments.
- Default "Adaptive Spectral" mode uses hand-set constants (T^1.8, a top-layer boost, a 16% pull to a neutral).
- Side walls are predicted by a pigment-like mix of the hex colours (Pigment Painter LUT, GPL-3.0, or the Prusa FDM mixer).
- Recipe search is nearest neighbour in a hand-weighted Oklab.
- No dE2000, no cross-validation, no colour-accuracy tests, no published benchmarks.

### Effects compared with ours

| Effect          | ImageMap                     | Ours                           |
| --------------- | ---------------------------- | ------------------------------ |
| Scattering      | none (over-compositing only) | Monte Carlo light model        |
| Fresnel         | none                         | modelled                       |
| Backing         | fixed equal mix              | modelled (black/white backing) |
| Lateral leakage | none                         | modelled in the wall slice     |
| Viewing angle   | none                         | not in the top model           |
| Sub-layer order | layer order only             | Bambu sub-layer mechanics      |

(The right-hand column is our own summary and was not re-checked against the code for this note.)

Not checked: gradients.garden (DNS fails in this environment), the calibration tool's GitHub releases.

## 2. PaintPort

- Source: github.com/perspektive3D/paintport, AGPL-3.0, v0.8.4 Sep 23 2026, one maintainer.
- Converts painted 3MF between Prusa (Core One INDX), Bambu Studio 2.7+ and Snapmaker Orca. Optional fixed blends 1:1, 1:3, 3:1, 1:1:1.
- Prediction: Yule-Nielsen n=2 from hex in linear sRGB, scored with dE76, called a "rough preview". No calibration, no benchmarks.
- Clean-room score on the Prusa FITTING set (not the holdout), CIEDE2000 median / p90 / mean: n=2 9.51 / 17.64 / 10.56; n=1 median 14.72; n=3 median 8.76. Do NOT pick n from this and then report it on locked sets.
- Same set for context: ours uncalibrated 5.94, calibrated 5.40, Bambu 9.96, Prusa published 6.75 (in-sample for Prusa).
- Useful: docs/FORMAT.md. Prusa `slic3rpe:mmu_segmentation` states above 16 need an escape. Bambu export quirks claimed for 2.7.1: 4-decimal ratios summing to 1 with the remainder on the last; MmPaintingVersion > 0 breaks import; negative and modifier parts as components; a cap of 16 slots plus blends. All unverified for Bambu Studio 2.9.2.

## 3. CMYKForge

- Source: cmykforge.org, closed source, paid ($35 / $70 / $150), no trial, Terms ban reverse engineering. One developer; 0.6.6.1 on Nov 30 2026.
- Photo to a flat layered CMYK(W) print viewed from the bed side, 0.08 mm layers, discrete per-cell stacks (inferred, no sub-layer mixing).
- Per filament: hex plus TD. Photo-calibrated profiles since 0.6; the model family is undisclosed; swatch export was removed in 0.6.5.1.
- The developer reports average error 11.94 -> 2.75 dE00 with leave-one-tile-out on one 4-tile strip. This is not a fresh print and is not comparable to our numbers.
- The P3C is not in its presets.
- Not reachable: the Kickstarter page (403), reddit.

## Combined ranked ideas

Honest test means how to try the idea without scoring on data that shaped it (see the evaluation protocol in docs/standing-rules.md).

| #   | Idea                                                                                            | Source                                                                       | Honest test                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 1   | Held-out patches in the calibration print; show the held-out error and a typical error per tier | ImageMap (flagged validation, but in-sample), CMYKForge (leave-one-tile-out) | Fit without the held-out patches; report their error on a fresh print                                            |
| 2   | Synthetic-photo test suite for the measuring code                                               | ImageMap (registration, homography)                                          | Render known patches with noise, shading and saturation; check recovered values                                  |
| 3   | Saturated-pixel rejection and a trimmed mean; check our sampler                                 | ImageMap                                                                     | Compare sampler output with and without on existing photos in the ledger                                         |
| 4   | Naive hex and TD-stacking baselines in tools/bench.py, clean-room, constants unchanged          | ImageMap, PaintPort                                                          | Score once on the Prusa holdout                                                                                  |
| 5   | Read Prusa-painted 3MF; verify the Bambu quirks on 2.9.2                                        | PaintPort FORMAT.md                                                          | Round-trip files; run tools/check_3mf.py and a slice                                                             |
| 6   | Depth-impulse and ramp patterns                                                                 | ImageMap                                                                     | Simulate first to see if they identify parameters better than our banded plate                                   |
| 7   | Low-parameter linear correction on top of the physics                                           | ImageMap (affine 4x3)                                                        | CV inside the Prusa fitting set (row-disjoint folds, not by filament, corrected Dec 16); locked sets scored once |
| 8   | Benchmark fingerprints in CI                                                                    | all three (none publish benchmarks)                                          | Hash of inputs and scores so a silent change shows up                                                            |
| 9   | Bench patch extraction must not share code with the app                                         | ImageMap (in-sample validation)                                              | Separate implementation; compare on the same photos                                                              |
| 10  | TD-from-lightness prior and a measured-swatch fallback                                          | ImageMap (nearest sample), CMYKForge                                         | Fit on the fitting set only                                                                                      |
