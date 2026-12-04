# Transparent part model (first version, UNCALIBRATED, UNVALIDATED)

Code: `app/src/lib/lightmodel/v2/transparent.ts`, tests in `transparent.test.ts` (sanity checks only, not validation against prints). Scope: a transparent closed-mesh PART (per-group `Transparency` of `palette.ts`), not surface alpha. Nothing in the optimiser, preview or export calls it yet, and no existing prediction or fit (`model_cone.json`) changed.

## Optics prior (`transparentOptics`)

Input: kind `clear | tinted`, `tintHex`, `attenuationMm` L (as `Transparency` and `SetFilament.transparency`).

- Definition: the tint colour is the white-normalised linear-light transmittance T_c of a slab one attenuation length L thick (a convention, so the user's two numbers fix the transmitted colour at any thickness t: T_c(t) = T_c^(t/L), Beer-Lambert in linear light).
- Absorption: mu_a,c = -ln(T_c) / L, with T_c floored at 0.01 (a channel that is exactly 0 would be infinite). Clear: T_c = 1, no absorption.
- Scattering floor: mu_s = 0.14 /mm in every channel, for clear and tinted alike. mut_c = mu_a,c + mu_s, alb_c = mu_s / mut_c, g = 0.
- Why 0.14: the shipped fits (`model_cone.json`) have scattering mu_s = mut x albedo of about 0.9 to 1.6 /mm in the non-absorbed channels of the most translucent filaments (C red 0.86, M red 1.30, Y red 1.62, C green 1.34; hex-and-TD prior `muPrior`), and 7.5 to 16 for white. A clear filament (PETG TD 50 to 100) must lie an order of magnitude below them. The existing guard in `muPrior` (`min(mu, 14/TD)`, `filaments.ts`) already gives 14/100 = 0.14 /mm for TD 100 (Prusament and Overture clear). The value is a prior, not a fit: no clear filament is in any fitting data (max TD 7.6).
- `attenuationMm` default 5 mm when absent (a guess). A tinted part without `tintHex` uses the filament hex when the caller passes it (`fallbackHex`), else clear.

## Prediction (`predictPart(model, transparency, opts)`)

A flat slab seen along its thickness: v2 kernel, mode `top`, one material, depth = thickness, the model's `ri`. Backgrounds:

- `white`: Lambert backing r = 0.85, `black`: r = 0.022 (the measured plate bases of `opacity.ts`);
- `scene`: Lambert at `sceneReflectance`, default 0.18 (assumption);
- `backlit`: kernel `transmit` mode with an escaping back: the fraction of a diffuse backlight that leaves the far face (1 = no loss).
  Returns `Prediction` (linear RGB `value`, Monte Carlo `variance`, `steps`); no gradients. Calibrated optics can be passed (`opts.optics`) and replace the prior.

Thickness: a number, or `'auto'`. No mesh local-thickness helper exists, so `'auto'` needs `opts.autoThicknessMm`; without it `resolvePartThickness` returns `{ ok: false, reason: 'auto-not-implemented' }` and `predictPart` throws.

## Assumptions and known limits

- 1D laterally infinite slab: no lateral leakage (see `project/research/lateral-leakage.md`, clear sets are the worst case, 4 to 24 dE00 for clear black near neighbours), no image transmission (a clear part blurs whatever is behind it; real prints transmit 3 to 7 % direct light as printed, `project/research/transparent-filaments.md`).
- The kernel has no specular surface reflection. The interior reflection `ri` = 0.6 traps light: a clear 2 mm part over white gives 0.69 (not 0.85), over black 0.07 to 0.10 (not 0.022). These come from the existing fit's `ri`, not from a transparent-specific fit.
- Print structure (walls, infill, layer lines, voids) is not modelled; the part is assumed printed solid (per-part 100 % infill, as the standing rules require).
- Prior for scattering is one constant; real clear filaments differ (haze, moisture, flow).

## Sanity numbers (4000 photons, red tint #d02020, L = 3 mm; not validation)

Clear 2 mm: over white 0.69, over black 0.07, 3 mm backlit 0.91. Red over white, 0.2 / 1 / 6 mm: L* 59 / 34 / 14, chroma 32 / 57 / 27 (chroma peaks then falls as the part blackens). Red backlit, red channel at 0.5 / 1 / 2 / 4 / 8 mm: 0.90 / 0.80 / 0.63 / 0.38 / 0.13.

## What a validation print must measure

1. Clear part, 1 to 8 mm wedge, over white paper, over black, and backlit (transmitted fraction): gives mu_s, `ri` and the surface haze of clear printing.
2. Tinted parts at 3 or more thicknesses over white and over black, plus a backlit step wedge: checks the Beer-Lambert tint convention and the attenuation length (compare the fitted L with the declared one).
3. The same wedge with the print settings of real use (solid vs 15 % infill vs walls only), to see the cost of voids and layer lines.
4. Lateral: a part next to a different colour (edge, 1 to 10 mm), to decide whether the 1D kernel is enough.
5. White and black references in the same photo (calibration photo protocol). Predictions must be registered before the photo (honest evaluation: new print, fresh test set).
