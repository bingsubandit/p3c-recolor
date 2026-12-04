# Translucent black (TK) blind test: SUNLU Transparent Mist Black, slot 4

Date: 2026-12-03. Data: measurements ledger section 11 (`measurements/README.md`, `measurements.json`), test print "P3C translucent black test v2". No app code was changed, and no new measurement numbers were added to the ledger.

## Headline

Mixes are scored as wall ΔE00 against measured on 19 mixes the fit never saw: the K+W ramp (5), C+K (4), M+K (4), Y+K (4), Navy and Forest.

| Method                                                             | No black patch: median / p90 | Black patch on: median / p90 |
| ------------------------------------------------------------------ | ---------------------------- | ---------------------------- |
| **Blind fit (primary): TK fitted to the wedge and the two K nubs** | **5.0 / 10.3**               | 9.1 / 25.4                   |
| Blind fit, wedge only                                              | 5.2 / 11.3                   | 9.3 / 25.7                   |
| Blind fit, white-strip wedge cells only                            | 4.5 / 9.9                    | 7.6 / 25.7                   |
| Prior: TK from hex #000000 + TD 5 mm (C, M, Y, W calibrated)       | 18.7 / 27.0                  | 24.2 / 45.5                  |
| Prior: TK from hex #000000 + default TD 2.15 mm                    | 24.2 / 35.2                  | 31.5 / 51.7                  |
| Fully uncalibrated (all five from hex, TK TD 5)                    | 14.5 / 26.1                  | 24.5 / 45.8                  |
| Shipped optics, TK treated as the old opaque K                     | 37.2 / 47.1                  | 43.1 / 55.1                  |
| Bambu FilamentMixer, K = #000000 / #1A1A1A                         | 12.2 / 24.0 · 10.0 / 20.8    | (no patch)                   |
| Prusa ColorMix (published), K = #000000 / #1A1A1A                  | 16.1 / 38.0 · 14.4 / 30.2    | (no patch)                   |

- The black patch hurts every variant. It is not needed for TK; it should not be applied to a translucent black.
- Primary fit by family (no patch, median ΔE00): Y+K 3.2, Navy and Forest 4.0, M+K 5.0, K+W 6.8, C+K 9.9.
- Without C+K (see the normalisation note below), the median is 4.0 and the p90 8.8.

## Protocol as run

- **Free parameters:** only TK's per-channel extinction μt (in 1/mm) and albedo. C, M, Y, W, rback = 0.896, Ri = 0.6, layer 0.2 mm and depth 1.2 mm are the shipped values in `model_cone.json`. The scattering is isotropic, as in the app.
- **Wedge simulation:** no existing simulation covered this wedge. The joint-refit `joint/kern.py::top` handles the old K|W half-base wedge, so I wrote a variant, `topstrip`. Its geometry:
  - a TK slab of thickness t over a 1.2 mm base of four 4 mm strips, ordered Y, M, C, W;
  - photons leave through the wedge's sides;
  - paper below, with Rp = 0.9;
  - reciprocal cone estimator, with the same conventions as the wall kernel;
  - the sampling box is ±0.45 mm about each strip's centre.
- **Photometric gain:** one gain per channel, set so the bare (0 mm) W strip matches the model. The gains are 1.013, 0.977 and 0.964, so the paper ×0.9 scale is almost exactly model units. With that gain, the bare strips predicted by the shipped optics are within ΔE00 0.3 (W), 0.9 (C), 3.5 (M) and 3.7 (Y).
- **Wedge data:** the mean of IMG_2796 and IMG_2797, as in the ledger: 9 tiles × 4 strips × 3 channels.
- **Fitting:** the loss is the sum of squared log((pred + 0.005) / (meas + 0.005)). I ran Nelder–Mead per channel and checked it with a 12 × 10 grid over μt (0.1 to 30) and albedo. The grid found the same basin (μt about 0.28 to 0.47, albedo about 0.43 to 0.65), with a shallow ridge along μt and albedo.
- **K nubs (primary run):** the K solid and K 3-wall wall values are added with weight 2 against the 36 wedge cells. That is low weight, because of their gloss.
  - The solid nub is simulated as a 9 mm TK slab with no reflector.
  - The 3-wall nub uses the app geometry: 1.2 mm over rback 0.896.
- **Mix predictions:** these use the app's own `predict()` (model.ts and mc.ts) under tsx, at 90° with 32k photons, with the patch on and off.
  - The app default of 4k photons is too noisy here. White-rich mixes swing up to 5 in b* between seeds (for example K5+W).
- **Measured mix values:** the ledger's W-nub-normalised wall Lab, averaged over the side and 45° photos.

## Fitted TK optics

| Fit                          | μt R / G / B (1/mm)       | albedo R / G / B          | μa = μt(1−a) (1/mm) | Wedge ΔE00 median / p90 (36 tiles) |
| ---------------------------- | ------------------------- | ------------------------- | ------------------- | ---------------------------------- |
| **Primary (wedge + K nubs)** | **0.434 / 0.385 / 0.434** | **0.591 / 0.578 / 0.588** | 0.18 / 0.16 / 0.18  | 4.4 / 7.9                          |
| Wedge only                   | 0.390 / 0.251 / 0.369     | 0.526 / 0.405 / 0.493     | 0.18 / 0.15 / 0.19  | 5.6 / 9.5                          |
| W-strip cells only           | 0.223 / 0.277 / 0.202     | 0.228 / 0.368 / 0.253     | 0.17 / 0.17 / 0.15  | 4.7 / 10.5                         |
| Shipped opaque K (for scale) | 41 / 77 / 16              | 0.27 / 0.30 / 0.34        |                     |                                    |

- **What the optics say:** TK is about 100 times clearer than the old black.
  - Absorption is about 0.17/mm in every fit. That is the robust number.
  - Scattering is weak: μs is about 0.05 to 0.25/mm, and it is the part the data pin down poorly.
  - In app terms, μt of about 0.4 corresponds to a "TD" of about 35 mm (14/μt). The hex + TD prior has no way to express this.
- **Why the prior fails structurally:** the hex prior inverts albedo so that a 1.2 mm wall over rback 0.896 reads hex × 0.85, which is about 0.02. A filament this clear cannot reach that target, because the reflector alone returns more than 0.2. The inversion therefore forces TD down and albedo to about 0.28, which makes TK an opaque black.

## Wedge curve

Primary fit, ΔE00 predicted vs measured, per tile:

| Tile mm | Y   | M   | C   | W   | Pred / meas L (W strip) | Colour-vs-W contrast pred / meas (Y, M, C) |
| ------- | --- | --- | --- | --- | ----------------------- | ------------------------------------------ |
| 0.2     | 4.5 | 4.1 | 3.2 | 1.7 | 81.3 / 79.7             | 25/28, 43/36, 29/30                        |
| 0.4     | 3.4 | 3.5 | 2.4 | 2.7 | 74.1 / 74.9             | 23/26, 41/33, 27/25                        |
| 0.6     | 4.0 | 7.4 | 4.5 | 3.0 | 68.3 / 69.7             | 22/24, 39/27, 24/20                        |
| 0.8     | 2.9 | 2.9 | 3.9 | 4.3 | 63.1 / 65.1             | 20/25, 37/32, 23/19                        |
| 1.2     | 2.9 | 6.7 | 5.9 | 5.7 | 55.0 / 56.9             | 17/21, 31/23, 18/13                        |
| 1.6     | 6.8 | 8.2 | 6.8 | 6.0 | 49.0 / 52.3             | 14/16, 26/17, 14/9                         |
| 2.4     | 3.8 | 8.1 | 4.8 | 3.3 | 40.4 / 40.4             | 9/9, 16/9, 8/5                             |
| 3.2     | 2.0 | 7.7 | 6.0 | 4.5 | 35.3 / 30.9             | 5.5/6.7, 8.5/4.9, 4.7/3.1                  |
| 4.8     | 3.5 | 8.2 | 8.4 | 7.1 | 30.8 / 21.6             | 2.3/4.7, 3.9/0.9, 1.9/0.9                  |

Mean ΔE00 by thickness: 3.6 for thin tiles (0.2–0.8 mm), 5.8 for mid tiles (1.2–2.4 mm) and 5.9 for thick tiles (3.2–4.8 mm).

- **Against Maia's observation:** the primary fit agrees qualitatively. The backing is clear at 2.4 mm (contrast 8 to 16), faint at 3.2 mm (5 to 8.5) and nearly gone at 4.8 mm (2 to 4). It over-predicts magenta at 3.2 mm, 8.5 against 4.9 measured.
- **Thick tiles:** the model cannot be both dark enough and hide the backing well enough.
  - The primary fit hides the backing mostly by scattering. The scattering floor makes the 4.8 mm tile too light: L 30.8 against 21.6.
  - The fit to the W-strip cells only gets the W-strip decay right to the end (rms about 6 %, L 24.1 against 21.6 at 4.8 mm). But it then shows the backing far too strongly: colour-vs-W contrast at 3.2 mm is 16.5/13.6/10.1 against 6.7/4.9/3.1 measured, and at 4.8 mm it is 11.6/5.5/6.2 against 4.7/0.9/0.9. That contradicts "invisible at 4.8".
  - Measured, the W-strip decays almost exponentially all the way: about 0.56/mm in log terms between 1.6 and 4.8 mm. The modelled curve flattens towards a backscatter floor.
- **Dark channels:** the residuals concentrate where a strip is dark in one channel (Y strip in blue, M in green, C in red). There, the measured TK tiles add light: up to 10× the bare strip in blue on Y at 1.6 mm, 1.6× in green on M, and 2.9× in red on C. The model never exceeds 1.25×, and gives 0.7 to 0.9× on Y blue and M green. The colour strips wash out towards the neighbouring strips much faster than the model allows.

## K solid vs K 3-wall, and interior light

All values are linear RGB, W-nub normalised.

|                       | Model, primary fit       | Measured, mean of side and 45° photos         |
| --------------------- | ------------------------ | --------------------------------------------- |
| K solid (12 walls)    | 0.068 0.068 0.070 (L 31) | 0.129 0.138 0.180 (L 44; side 50.5, 45° 35.8) |
| K 3-wall, rback 0.896 | 0.293 0.312 0.290 (L 62) | 0.330 0.347 0.437 (L 66; side 72.1, 45° 58.2) |
| 3-wall minus solid    | 0.225 0.244 0.220        | 0.201 0.209 0.257                             |

- **The difference is predicted.** In linear terms, where an additive gloss term cancels, the model's 3-wall minus solid difference matches the measured one within about 15 %. The model under-predicts it only in blue.
- **Gloss level:** both measured nubs sit about 0.06 to 0.11 above the model in every channel. That is the mirror-like gloss reflecting the white paper and base, as noted in the ledger. It is consistent with the view swing of 12 to 14 ΔE.
- **Is rback 0.896 enough? Numerically yes for this nub, physically no.**
  - About 85 % of the 3-wall nub's signal is "interior": 0.04 with rback 0 against 0.29 with rback 0.896.
  - The prediction moves 10 ΔE00 between rback 0.6 and 0.896. So for a filament this clear, the single shared rback is the dominant parameter for a pure-TK part.
  - It happens to fit here. But the real interior (sparse TK infill, air, a white base floor, the far wall) is not a reflector at 1.2 mm. Any change of wall count, infill, part size or base colour would change the answer, and the model cannot see that.
- **Mixes are much less sensitive:** rback 0.6 against 0.896 moves K50+W, Y+K35 and C+K35 by about 3 ΔE00 each. W and the colour filaments scatter enough to hide most of the interior.

## Mix residuals (primary fit)

| Nub             | Measured wall Lab | Predicted Lab, no patch | ΔE00, no patch | ΔE00, patch | Prior TD5, no patch | Shipped opaque K, patch | Bambu #000000 |
| --------------- | ----------------- | ----------------------- | -------------- | ----------- | ------------------- | ----------------------- | ------------- |
| K5+W            | 90.8 1.1 -3.8     | 90.5 -0.0 0.1           | 4.0            | 4.0         | 9.7                 | 32.2                    | 9.6           |
| K10+W           | 91.2 0.8 -2.9     | 88.7 -0.4 -0.5          | 3.1            | 3.1         | 14.0                | 37.1                    | 8.6           |
| K20+W           | 87.5 1.3 -5.9     | 85.2 -1.5 0.3           | 6.8            | 6.8         | 18.7                | 39.9                    | 9.4           |
| K35+W           | 82.3 1.9 -8.4     | 78.9 -3.3 0.4           | 10.2           | 10.2        | 24.2                | 42.9                    | 14.7          |
| K50+W           | 78.7 1.9 -10.7    | 73.2 -2.5 -0.7          | 10.5           | 10.5        | 29.7                | 47.0                    | 23.3          |
| C+K5            | 69.0 1.7 -56.4    | 58.3 -1.9 -43.5         | 9.3            | 10.0        | 15.1                | 43.3                    | 17.3          |
| C+K10           | 69.2 1.7 -56.0    | 57.9 -3.6 -40.8         | 9.8            | 12.3        | 19.2                | 46.1                    | 20.7          |
| C+K20           | 68.9 -1.4 -50.2   | 57.5 -6.7 -36.0         | 10.1           | 16.2        | 25.4                | 49.6                    | 26.9          |
| C+K35           | 70.2 -5.5 -40.8   | 56.1 -10.2 -29.1        | 12.6           | 25.1        | 33.3                | 53.4                    | 38.4          |
| M+K5            | 52.8 59.7 -9.9    | 47.8 50.8 -8.1          | 5.6            | 6.5         | 12.1                | 32.2                    | 7.0           |
| M+K10           | 51.9 58.0 -10.3   | 47.4 50.1 -8.9          | 5.1            | 7.2         | 15.1                | 33.4                    | 8.5           |
| M+K20           | 51.2 53.0 -11.6   | 46.4 49.2 -9.3          | 5.0            | 9.1         | 18.7                | 35.8                    | 12.2          |
| M+K35           | 48.1 46.8 -11.6   | 44.7 46.8 -12.6         | 3.3            | 33.2        | 20.6                | 34.4                    | 15.4          |
| Y+K5            | 81.0 -5.4 77.1    | 81.0 -5.8 64.0          | 3.2            | 5.2         | 10.4                | 45.6                    | 11.6          |
| Y+K10           | 81.2 -6.3 77.7    | 79.9 -7.8 63.3          | 3.9            | 8.0         | 16.0                | 52.1                    | 11.5          |
| Y+K20           | 77.7 -8.4 71.4    | 76.2 -7.9 59.8          | 3.2            | 10.8        | 20.5                | 62.1                    | 12.6          |
| Y+K35           | 73.8 -9.8 64.9    | 72.5 -10.8 57.0         | 2.7            | 26.6        | 26.4                | 62.6                    | 18.1          |
| Navy C85M10K5   | 52.5 12.1 -51.5   | 48.7 11.1 -48.9         | 3.8            | 4.4         | 7.0                 | 23.8                    | 11.6          |
| Forest C55Y40K5 | 67.3 -41.0 40.8   | 62.4 -39.4 40.1         | 4.1            | 5.9         | 9.0                 | 43.1                    | 7.7           |

**Residual patterns:**

1. **K+W is too neutral and slightly too dark.** Measured, the grey ramp turns blue as TK increases (b* from -3 to -11), relative to the W nub. The base-normalised variant shows the same direction. The fitted TK is grey, so the model's ramp stays at b* about 0. Lightness is 3 to 5 L too low at K35 and K50. A "mist" black that backscatters blue (fine-particle, Rayleigh-like haze, so μs is higher in blue) is not identifiable from a top-down wedge, which mainly measures transmission. The K+W nubs carry that information, but the protocol keeps them out of the fit.
2. **C+K is 10 to 14 L too dark at every dose, including K5.**
   - Most of this is not TK. Measured C+K5 (L 69.0, b* -56) is lighter and more saturated than the shipped pure-C calibration (L 60.2, b* -45.6). Adding a darkener cannot do that.
   - The C+K nubs sit at the far end of row A from the W reference nub. In the side photo, the W-nub/base ratio drifts from 1.30 at the W nub to 1.64 at the C+K end, a lighting gradient of up to 26 %, or about +4 L.
   - The rest is a C baseline offset on this print.
   - The TK-specific part shows only in how the C+K ramp changes with dose: measured +1 L and +16 b* from K5 to K35, against -2 L and +14 b* predicted. The chroma loss is about right; the lightness is 3 L off.
3. **Y+K and M+K come out at 3 to 5.** The model's Y is about 13 b* less saturated than measured on every Y nub, which is a Y baseline issue. M is about 5 L dark.
4. **The black patch is the largest single error source.** At 35 % TK it boosts k_eff to 100 %: M+K35 goes from 3.3 to 33.2, Y+K35 from 2.7 to 26.6, C+K35 from 12.6 to 25.1. The patch exists to make the old opaque black stronger. TK is a weak darkener (L drops only 5 to 7 from K5 to K35), so the patch goes the wrong way.

## What the residuals point to (missing physics)

These are the most likely missing pieces, ranked. Diagnostic refits were TK-only, on the wedge, with numba Monte Carlo.

1. **Lateral and in-plane light transport in a clear slab, or photo veiling glare.** This is the main wedge misfit. Colour strips wash out and dark channels gain light under TK, far more than the model allows. Things that did _not_ fix it:

   - Forward scattering, HG g = 0.8: loss 8.24 against 8.15 isotropic.
   - Angle-dependent Fresnel with total internal reflection at the top in place of constant Ri = 0.6: 8.74. This one is weak evidence: the red channel barely moved from its starting point.
   - An additive surface-reflection offset: loss 7.26, but the fitted offset is not neutral (0.039, 0.025 and 0.004 in R, G, B), so it is not a clean gloss term.

   The 4 mm strips may simply be too narrow for a filament with a mean free path of millimetres. Lens flare between adjacent strips in dark tones is also possible. These data cannot separate the two. A wedge with ≥10 mm backing patches, or a K|W checker at two scales, would.

2. **Wavelength-dependent scattering ("mist"):** TK reads blue in walls and in K+W, but grey in transmission. This needs μs(λ) higher in blue, which a walls-plus-wedge joint fit could constrain. The protocol (wedge and K nubs only) cannot.
3. **Gloss and specular reflection** sets the level on the K nubs (+0.06 to 0.11 linear, view-dependent). It is irrelevant for the matte mixes. A gloss term matters for pure-TK parts, and for measuring them.
4. **Interior geometry** instead of a fixed rback. It is the dominant term for pure-TK parts and secondary (about 3 ΔE) for mixes. rback 0.896 happens to fit the 3-wall nub, but that is not a reason to trust it.

## Three most important findings

1. **Fitted from TK-only data, the model predicts unseen TK mixes at median 5.0 / p90 10.3 with the patch off.** That is about 4 times better than the hex + TD prior (18.7 / 27.0), better than Bambu (12.2 / 24.0) and Prusa (16.1 / 38.0), and it meets the median-5 target. Without the C+K nubs, which carry a C-baseline and lighting offset, it is 4.0 / 8.8.
2. **TK does not need the black patch; it harms it** (median 9.1, p90 25.4 with the patch). The patch should be keyed to opacity, or removed. It must not apply to every darkest filament. The robust optics are absorption of about 0.17/mm and weak scattering: about 100 times clearer than the shipped black.
3. **The plain slab model cannot match the thick end of the wedge:** it cannot be dark enough (4.8 mm tile L 31 against 22) while also hiding the backing. Neither forward scattering, Fresnel or TIR, nor a gloss offset fixes this. The likely culprits are lateral transport (or flare) across the narrow 4 mm strips, and blue-preferential scattering. For clear filaments, the fixed rback carries about 85 % of a pure-TK wall's signal, so interior geometry needs a real model before transparent parts can be trusted.

## Files

All scripts and outputs are in `/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/tkblind/`:

- **Simulation:** `tkk.py` (`topstrip` and `topstripF` kernels), `lib.py`.
- **Fits:** `tkfit.py` (fits), `grid.py` (grid check), `fitg.py` (g = 0.8), `fitF.py` (Fresnel), `fitS.py` (gloss offset).
- **Wedge and nub analysis:** `analyze.py`, with outputs in `an_*.json`.
- **Mix scoring:** `score.ts` (the app's `predict`) and `summ.py`, with outputs in `outH_*.json`.
- **Hex methods:** `hexm.py`, which uses `tools/bench/bmm.py` and `prusa.py`.
- **Fit results:** in `runs_*.json`.
