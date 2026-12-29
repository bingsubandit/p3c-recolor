# Transparent part model (first version, UNCALIBRATED, UNVALIDATED)

Code: `app/src/lib/lightmodel/v2/transparent.ts`, tests in `transparent.test.ts` (sanity checks only, not validation against prints). Scope: a transparent closed-mesh PART (per-group `Transparency` of `palette.ts`), not surface alpha. The preview, the optimiser and the export now use it for see-through solid parts (section "Wiring" below); no existing prediction or fit (`model_cone.json`) changed, and with no see-through setting every output is byte-identical.

## The app's prior (`spoolOptics`, Dec 29)

`lightmodel/v2/spoolTint.ts`, used by the estimates, the preview and the swatch; no clear / tinted switch, UNCALIBRATED. The catalogue colour is read against a blank (the database's colour of colourless clear plastic, `#e4e7e5`): T_c = lin_c / blank_c, at most 1, over the attenuation length. A published TD gives the extinction 14/TD (luminance-weighted): the colour says the absorption, the rest is scattering (at least 0.14 /mm). Where absorption and floor already exceed it, the grey part of the colour (the picture's level) gives way and the hue stays; a saturated colour can exceed the TD by its hue alone, mostly at "TD at least 100", which leaves no room beside the floor. A stated attenuation length is used as it is, without TD. The section below is the start of the registered see-through test (3C.2), which keeps it.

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

Thickness: a number, or `'auto'`. `'auto'` needs `opts.autoThicknessMm`; without it `resolvePartThickness` returns `{ ok: false, reason: 'auto-not-implemented' }` and `predictPart` throws. The app supplies it from `lib/partThickness.ts` (below).

## Opt-in refracting surface and diffuser (stage 3C G3 and G7, Dec 18 2026)

`PartOptions.surface = {n}` (kernel `KernelInput.surface`) replaces the constant interior reflection `ri` of a flat part by Snell refraction and the angle-resolved unpolarised Fresnel R(θ, n) (total internal reflection included) at the top face and the back face; a white, black or scene background then lies under a planar air gap (`{kind:'air'}`). `PartOptions.diffuser = {r, specular}` puts a reflecting diffuser behind a `backlit` part, T(r) = T_s / (1 − r R_s), the pair in `Prediction.diffuser`. Without them every prediction is unchanged bit for bit. The index per material is not yet a table: PLA's derived value is `PLA_INDEX`; no citable PETG index has been found (`project/decisions.md`). Details: `app/src/lib/lightmodel/v2/surface.test.ts`, `viewFactor.ts`.

## Assumptions and known limits

- 1D laterally infinite slab: no lateral leakage (see `project/research/lateral-leakage.md`, clear sets are the worst case, 4 to 24 dE00 for clear black near neighbours), no image transmission (a clear part blurs whatever is behind it; real prints transmit 3 to 7 % direct light as printed, `project/research/transparent-filaments.md`).
- The kernel has no specular surface reflection. The interior reflection `ri` (the derived generic ratio of PLA, `genericShared().ri`, 0.571; it was 0.6 before stage 3C G1) traps light: a clear 2 mm part over white gives 0.71 (not 0.85), over black 0.07 (not 0.022). These come from the existing fit's `ri`, not from a transparent-specific fit.
- Print structure (walls, infill, layer lines, voids) is not modelled; the part is assumed printed solid (per-part 100 % infill, as the standing rules require).
- Prior for scattering is one constant; real clear filaments differ (haze, moisture, flow).

## Sanity numbers (20000 photons, seed 7, no model, `ri` 0.571; red tint #d02020, L = 3 mm; not validation)

Clear 2 mm: over white 0.71, over black 0.07, 3 mm backlit 0.91. Red over white, 0.2 / 1 / 6 mm: L* 61 / 34 / 15, chroma 32 / 58 / 28 (chroma peaks then falls as the part blackens). Red backlit, red channel at 0.5 / 1 / 2 / 4 / 8 mm: 0.90 / 0.81 / 0.63 / 0.38 / 0.13.
Computed by `predictPart({ ri }, ...)` with the tint prior (`transparentOptics`) and `genericShared().ri`, channel values clamped to [0, 1] for L* and chroma. The earlier figures (4000 photons, `ri` 0.6) were within 0.02 of these for the clear and backlit values and within 2 L* units for the red part.

1. Clear part, 1 to 8 mm wedge, over white paper, over black, and backlit (transmitted fraction): gives mu_s, `ri` and the surface haze of clear printing.
2. Tinted parts at 3 or more thicknesses over white and over black, plus a backlit step wedge: checks the Beer-Lambert tint convention and the attenuation length (compare the fitted L with the declared one).
3. The same wedge with the print settings of real use (solid vs 15 % infill vs walls only), to see the cost of voids and layer lines.
4. Lateral: a part next to a different colour (edge, 1 to 10 mm), to decide whether the 1D kernel is enough.
5. White and black references in the same photo (calibration photo protocol). Predictions must be registered before the photo (honest evaluation: new print, fresh test set).

## Wiring (preview, optimiser, export; still uncalibrated)

Scope (Maia's decision): closed-mesh solid parts only, through their volume; no surface alpha or texture transparency.

- **Control** (`components/Transparency.tsx`, only for `kind: 'part'` groups): one percentage, slider and field, beside the colour (`project/research/transparency-control-2026-12.md`). The percentage is 100 (1 - Y over black / Y over white): 0 opaque. A mark on the slider shows what the print reaches. Stored as `PaletteState.transparency[extruder].percent`; 0 removes the entry. A setting saved before the percentage keeps its old fields until the user changes the part (`kind`, `tintHex`, `attenuationMm`, `slot`, `mix`, `background` are read, not written).
- **Settings without a percentage**: slot (`lib/seeThrough.ts`, `resolveSeeThroughSlot`): the user's pick if it is still a see-through filament of the set, else the see-through filament closest in colour (dE00) to the part's. No transparent filament in the set: the part says it prints opaque, is optimised and exported as an ordinary colour, and the export checklist warns.
- **Preview colour**: `seeThroughColor` = `predictPart` over the chosen background (default white), with a model the slot filament's optics and `model.ri` (stage 3C G1; without a model the group tint prior and the generic derived ratio, no longer 0.6), fixed seed, cached per (optics, thickness, background), computed one colour at a time after the paint (row says "Calculating the estimate…"). Photons: 500, or 250 above 8 mm. Measured on the 4-core box: clear 20 mm over white 4.0 s at 3000 photons, 0.70 s at 500, about 0.35 s at 250 (a thick clear part traps light, so cost grows with thickness); thin parts 10 to 120 ms at 500; standard error 0.01 to 0.02 in linear light (1 to 2 L*). In headless Chromium each colour update shows 2 to 3 long tasks of about 350 ms, the same as hiding a layer (software WebGL render), so the compute itself is a fraction of that. The viewer shows it flat on that part in predicted mode (not the recipe's wall colour, not the transmissive material). Every such colour is labelled "estimate, not calibrated" (row badge, control note, checklist). The row shows no match badge (the part is not matched to its painted colour).
- **Thickness**: the control's number, else `autoThickness` (`lib/partThickness.ts`). APPROXIMATION: from up to 200 surface samples of the group, a ray goes into the part along the inward normal and the distance to the first surface of the same part is taken; the result is the area-weighted median. It is the typical wall-to-wall distance, not the light path of the view direction, and one number per group. Without any hit (open mesh) the smallest side of the bounding box is used (`method: 'bbox'`).
- **Match** (`lib/onestep/seeMatch.ts`): a transparent part is one more client of the one-step solve. Each mix, colourless clear included, is scored by the distance of its colour over white to the wanted one and of the two percentages over black, the wish first limited to what the set reaches at this thickness. Colourless clear stays barred in opaque colours unless the set has nothing else to mix.
- **Numbers**: slider, swatch and match read one source, `lib/sheetOf.ts`: the mix as a uniform sheet of its volume-weighted optics (`recipeSlabOptics`), R and T from `lightmodel/v2/sheetTable.ts`, seen as the peeled view draws a solid part (`lib/seeThroughSolid.ts`), over white and over black. A uniform sheet is an approximation of 0.2 mm layers: for a standing mix the percentage comes out too low (design section 3).
- **Export**, solid: a part with a percentage above 0 whose mix holds a transparent filament (`printsSolid`). A setting saved before the percentage: its see-through filament, as before.
- **Export**: `ExportContext.seeThroughExtruders` (source extruders of groups with a slot). `markSeeThroughParts` writes on every part of those extruders, in `Metadata/model_settings.config` (before the extruder remap): `sparse_infill_density` 100%, `sparse_infill_pattern` zig-zag, `top_shell_layers` and `bottom_shell_layers` 999. The part's filament is the clear or tinted slot (single-slot recipe, never a mixed slot). An object without parts gets the keys on the object. The checklist says "N% infill and solid shells, check it in Studio" and adds a Studio step.
- **Why 999 shell layers**: slicing two touching cubes (clear 20 mm cube next to black) in Bambu Studio 2.9.2 headless: with only 100% infill on the clear part, both parts' infill was printed at 100% and alternated between the two filaments layer by layer (black inside the clear part). With the shells at 999 the clear part's interior is all "Internal solid infill" in its own tool (2499 mm of filament versus 127 mm by default) and the black part keeps its walls and solid layers unchanged. Known limit: the neighbour's own sparse infill (5% gyroid) is still merged with the clear part's region and half of it is printed in the clear filament on alternate layers (86 mm of 173 mm in the test); it is inside the neighbour. Check the layer preview in Studio.
- Also fixed on the way: `exportP3C` edited the loaded model's zip through `JSZip.clone()` (which shares the file table), so a second export of the same loaded model started from the first export's files. It now copies the files. Part contents of the golden export are unchanged.
