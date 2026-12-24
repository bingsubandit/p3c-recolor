# Colouring flat and near-horizontal surfaces in multi-filament FDM colour mixing

*P3C Recolor research note, 2026-12-02. Simulations use the fitted optics in `app/src/assets/model_cone.json` (C, M, Y, K, W). Figures and scripts are in `flat-surfaces/` next to this file.*

---

## 1. Summary

### Direct answers

| Question                                                                  | Short answer                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Does "colour by stacking layers" really break on tops?                    | **Partly.** If a flat top is printed with the wall recipe as it is today (Bambu mixed-colour sublayers, 0.2 mm layers), the top differs from the wall colour by a median of **ΔE 9** (90th percentile ΔE 20). Only **21 %** of recipes land within ΔE 5. Errors are worst when black or white is in the recipe and is the top sublayer.                                                                                                                                                                                                                                                                                                                                                            |
| Side-by-side lines of different filaments (line halftone, Kuipers-style)? | **Works physically, but you see it as texture at normal distances, and it brings no gain in gamut.** With 0.42 mm lines the period is 0.84 mm, about 6 cycles/degree at 30 cm. That is near the peak of human contrast sensitivity, so the stripes are visible at 30 cm under every vision model I tried. Sideways light diffusion inside the translucent filaments shrinks the stripe contrast to 22–67 % of the solid-to-solid contrast and pulls the average colour 9–47 ΔE away from the simple area average (a very large optical dot gain). The mixed colour ends up close to what wall interleaving gives anyway.                                                                           |
| XY "pixel" dithering (2×2 to 4×4 cells)?                                  | **Not worth it with a 0.4 mm nozzle.** Cells the slicer can print are at least about 0.8–1 mm, because painted regions narrower than about one line are merged away. At that size the pattern is plainly visible (model: up to 1–3 m away). Cells of 0.42 mm would blend at 60 cm but cannot be printed reliably through 3MF painting.                                                                                                                                                                                                                                                                                                                                                             |
| HueForge-style stacking of translucent layers over a white base?          | **Yes. This is the strongest option.** The fitted C, M, Y and W filaments are very translucent: 1 mm of C, M, Y or W still shows the colour underneath (ΔE 9–22 over black vs over white). Only K hides, at about 0.15 mm. Stacks of up to 3 single-filament sublayers (≤1 mm in total) over white reach **95 % of the wall gamut within ΔE 5** (median ΔE 1.7). The hull volume is slightly _larger_ than the wall gamut: subtractive stacking gives saturated secondaries.                                                                                                                                                                                                                       |
| Hybrid (interleaved layers below, a different thin top)?                  | **Recommended, and almost free to implement.** The cheapest version needs no new printing technique. For flat faces, **pick a different recipe from the existing 1905-recipe palette** whose _top-down_ appearance matches the wall colour, and paint the top faces with it. Model result: **93 % of wall colours within ΔE 5** (median ΔE 1.9), against 21 % today. With 0.08 mm top layers this rises to 96 %.                                                                                                                                                                                                                                                                                   |
| Has anyone solved it?                                                     | **No one has a production solution for opaque CMYKW sets.** Prusa lists "top layer mixing" as unsolved and gets around it with _semi-translucent_ ColorMix filaments ("the translucency solves the problem of the horizontal surfaces pretty well"). FullSpectrum (Orca fork) tried "same-layer pointillisme" and the author calls it "likely a dead end". Bambu's own guide says tops show stripes and advises assigning a plain filament to tops. Research results that do work (Kuipers 2018 hatching, Song 2019, Babaei 2017 contoning, Shi 2018) point the same way: mix _in depth_ with translucent material over a white base, and treat lateral halftoning as a fine-tuning layer at best. |
| What do other fields teach?                                               | Print science: lateral light scattering in the substrate (the Yule–Nielsen effect, optical dot gain) dominates when dots are smaller than the light-diffusion length. Our white has a diffusion length of about 2 mm, so 0.4–1.7 mm patterns are deep in that regime. 3D-printing colour research (Brunton 2015, Sumin 2019): fine surface halftones blur and darken in translucent material, and you fix it by placing material in depth and compensating. Contoning (Babaei 2017) avoids halftone texture entirely.                                                                                                                                                                              |

### Recommendation

1. **Do now (no new hardware technique):** add a true flat-top (0°) prediction to the light model, then implement a **"top recipe swap"**. Top-facing triangles are painted with the palette recipe whose top-down prediction matches the target. The slicer already pushes painted top colour down `top_color_penetration_layers` (5 layers = 1 mm in our P3C project), which is about the optical depth that matters.
2. **Validate first with three cheap prints** (Section 6: hiding wedge, top-swap swatches, 2-layer stack chart). Every top-down prediction leans on the fitted translucency, and that translucency was only ever fitted to _wall_ photos.
3. **Option:** thinner layers (0.08 mm, variable layer height) in the last ~1 mm under flat tops. That means about 2.4× as many layers (and tool changes) in the top 1 mm, for a further gain (93 → 96 % within ΔE 5, and less dependence on recipe swapping).
4. **Park** XY dithering and line hatching. Revisit only for (a) smooth gradients on large flat faces, using low-contrast halftones _between two neighbouring top recipes_ (Shi-2018-style), or (b) if we ever generate G-code directly.

Confidence: the _ranking_ of the strategies is fairly robust. The exact percentages are model numbers with roughly ±3 ΔE noise (Monte Carlo noise plus the surrogate model) and an unvalidated translucency, so they could be off by more than that until the hiding-wedge print is measured.

---

## 2. Background and prior work

### 2.1 Layer-interleaved mixing and its flat-surface problem

- **Prusa ColorMix** mixes by alternating layers, modelled on the Yule–Nielsen halftone equation plus empirical corrections. It only claims side views ("HueForge looks at flat prints from above"). The future-work list names "efficient gradients and **top layer mixing**" as open problems. [Prusa blog: ColorMix model](https://blog.prusa3d.com/our-new-open-source-colormix-model-in-prusaslicer-and-easyprint_136079/)
- **Prusament PLA ColorMix filaments** are deliberately _semi-translucent_: "the translucency solves the problem of the horizontal surfaces pretty well … even the flat top and bottom layers look like the mixed color". With opaque CMYK-style sets they "see a strong stripy pattern" on non-vertical surfaces. They recommend ≤0.15 mm layers and warn that infill shows through. [Prusa blog: 45 shades](https://blog.prusa3d.com/prusament-pla-colormix-print-45-color-shades-using-just-five-filament-spools-and-more_137835/)
- **Bambu Studio Colour Mixing** works at layer level, optionally with _mixed-colour sublayers_ (each layer split into thinner sublayers in proportion to the mix). "On a shallow slope or a top surface each layer shows as a wide step, so you see stripes instead of a blended colour." Bambu advises models with mostly vertical walls. [3DBite guide](https://3dbite.com/bambu-studio-colour-mixing-theory-and-guide/). Tinker Atlas reports the suggested workaround of assigning a plain filament to tops, and Bambu's PLA Palette CMYKW design: C, M, Y and W under 1 % transmission at 2 mm, with a deliberately _translucent_ black ("ink wash"). [Tinker Atlas](https://tinkeratlas.com/site-posts/3d-printing-color-mixing-filament)
- **OrcaSlicer-FullSpectrum** (Snapmaker U1 fork): layer cadence, bias (recessing one filament), and experimental "Local-Z dithering". v0.7 added "Same-layer Pointillisme … a same-layer color interleaving mode", which the author calls "extremely experimental … likely a dead end for production use on current hardware". Later releases retired the "pointillisme-facing controls". [README](https://github.com/ratdoux/OrcaSlicer-FullSpectrum), [releases](https://github.com/ratdoux/OrcaSlicer-FullSpectrum/releases), [0.7-alpha notes](https://newreleases.io/project/github/ratdoux/OrcaSlicer-FullSpectrum/release/0.7-alpha). Hackaday: semi-translucent filament and 0.08–0.12 mm layers recommended. [Hackaday](https://hackaday.com/2026/03/17/fullspectrum-is-like-hueforge-for-3d-models-but-bring-your-toolchanger). All3DP: "the effect is only possible through the Z-axis". [All3DP](https://all3dp.com/4/new-orca-slicer-fork-unlocks-virtual-color-printing-for-any-3d-printer/)
- **HueForge** stacks filaments seen from above and predicts the blend from each filament's _Transmission Distance_ (TD: "the thickness (in millimeters) at which light can penetrate a filament"), measured with a seashell print or a TD1 meter. [Polymaker wiki](https://wiki.polymaker.com/the-basics/applications/hueforge-painting), [HueForge FAQ](https://shop.thehueforge.com/pages/hueforge-faq-1). Typical TDs: Prusament PLA white 5.1, black 0.3, yellow 7.6. [Prusa TD table](https://help.prusa3d.com/article/hueforge-filament-transparency-values-and-hexcodes_762314). HueForge's blend model is empirical and proprietary, not documented physics.
- I could **not find** public material on "spoolmix" or "PeggyPalette" (searched; no relevant hits). MakerWorld's "CMYKW Color Palette for H3C/P3C (59 colours)" exists but its page would not load. [MakerWorld](https://makerworld.com/en/models/3684725-cmykw-color-palette-for-h3c-p3c-5spools-59colors)

### 2.2 Academic work

- **Kuipers et al. 2018, "Hatching for 3D prints"** (dual-extrusion FDM, CuraEngine). Walls and slopes: outline offsets of alternating black and white layers. _Horizontal_ surfaces: the width of the top-skin lines is varied (w = L·d) so the white layer below shows between black lines, with speed varied to keep flow constant. Their own verdict on horizontal hatching: "relatively low resolution", tone shifts dark at low viewing angles, artifacts from thin lines. Overall print time up to +15–20 %. [arXiv 1805.01375](https://www.arxiv.org/abs/1805.01375), [ar5iv](https://ar5iv.labs.arxiv.org/html/1805.01375)
- **Reiner et al. 2014, "Dual-color mixing for FDM printers"** (Eurographics). Offset-based; per Kuipers it "cannot make textures on horizontal surfaces" and degrades towards horizontal. [EG diglib](https://diglib.eg.org/handle/10.1111/v33i2pp479-486)
- **Song et al. 2019, "Colored Fused Filament Fabrication"** (mixing nozzle; layers split into constant-colour strata of varying thickness). On near-flat surfaces "the last printed stratum might hide those below"; their fix is **slightly translucent filaments**, after which a near-flat fish showed no perceptible difference from vertical surfaces. Finest stripe about 0.6 mm with a 0.4 mm nozzle. [arXiv 1709.09689](https://ar5iv.labs.arxiv.org/html/1709.09689)
- **Brunton, Arikan, Urban 2015, "Pushing the limits of 3D color printing: error diffusion with translucent materials"**. Material arrangement "up to a few millimeters" below the surface changes perceived colour. Translucency blurs fine texture. Dots are darkened and enlarged (optical dot gain), worse when coloured voxels are stacked along the normal. Halftoning each depth layer independently reduces dot-gain artifacts. [arXiv 1506.02400](https://arxiv.org/abs/1506.02400)
- **Babaei et al. 2017, "Color contoning for 3D printing"**. Mix colour _inside the volume_ with stacked layers of coloured ink over a white base instead of surface halftoning. This avoids halftone artifacts and works "at very low resolutions", at the cost of more layers and dot gain. [PDF](https://cdfg.mit.edu/pdf/conference/2017-babaei-3d-color-contoning.pdf)
- **Shi et al. 2018, "Deep multispectral painting reproduction via multi-layer, custom-ink printing"**. Contone stacks of up to 30 thin layers (≤5 inks) over 20 white layers, _then_ lateral error diffusion that treats each stack as a halftone primary ("horizontally modulating" the "vertical" stacks). Prediction ΔE00 about 2.5. [PDF](https://people.csail.mit.edu/liangs/papers/ToG18.pdf)
- **Sumin et al. 2019, "Geometry-aware scattering compensation for 3D printing"**. Subsurface scattering causes "volumetric cross-talk at the print surface". They compensate by optimisation, and confirm the heuristic of placing absorbing material near the surface. [Project page](https://www.pdf.inf.usi.ch/projects/GeometryAwareColorPrinting/index.html)
- Industrial voxel printers do halftoning at 300–600 DPI (Stratasys J750 600×300 DPI, 14–27 µm layers), about 10× finer than FDM lines. [Stratasys voxel guide](https://support.stratasys.com/en/Software/GrabCAD-Print/Tips-Guides-and-FAQs/Guide-to-Voxel-Printing). HP MJF modulates opacity at voxel level with agents. [UT Austin paper](https://utw10945.utweb.utexas.edu/sites/default/files/2022/Opacity%20Modulation%20in%20Additive%20Manufacturing.pdf)

### 2.3 Print-industry lessons

- **Murray–Davies**: reflectance = area-weighted average of ink and paper. **Yule–Nielsen**: R^(1/n) is averaged instead, with n about 1.7 for paper ("in absence of more specific information"). The extra darkening comes from light that enters bare paper and leaves through ink (or the reverse), because of lateral scattering in the substrate: **optical dot gain**. [Wikipedia: Dot gain](https://en.wikipedia.org/wiki/Dot_gain); point-spread-function models: [Arney et al., JIST](https://library.imaging.org/jist/articles/41/6/art00015)
- **AM vs FM screening**: FM (stochastic) dots hide texture better but suffer more dot gain. Both assume dots much smaller than the eye can resolve (about 20–60 µm). FDM "dots" are 400+ µm, about 10× coarser, so the eye resolves them. This is the core problem with XY halftoning in FDM.
- **What carries over:** our white filament has a scattering mean free path of about 0.1 mm but almost no absorption, giving a diffusion length of √(D/μa) ≈ 2 mm. That is _larger than the line width_. So we are in the extreme Yule–Nielsen regime: fitted n is above 8 in nearly all stripe cases (versus 1.7 for paper). Halftone tones come out much darker and more "subtractive" than the area fractions suggest.

### 2.4 Hardware: Bambu P3C

- The P3C is a **tool changer**: 7 tool slots, 5 PrintTools included (0.4 mm), "a material change takes six seconds"; AMS 3P passive feeders. [3D Printing Industry](https://3dprintingindustry.com/news/bambu-lab-p3c-technical-specifications-and-pricing-257229/), [Tom's Hardware review](https://www.tomshardware.com/3d-printing/bambu-lab-p3c-review) ("idle tools are preheated, allowing for extremely fast tool swaps").
- Our project settings agree: `extruder_nozzle_count 5` (max 7), `filament_prime_volume` 30–45 mm³ per change (toolchanger mode "Saving"), `top_shell_layers 5`, `top_color_penetration_layers 5`, `min_layer_height 0.08`, `enable_mixed_color_sublayer 1`, 24 mixed-filament slots.

---

## 3. Simulation method

- **New top-down Monte Carlo** (`scripts/mctop.py`, numba). Full 3D isotropic random walk. Layers are horizontal slabs from the top down, each with a periodic XY pattern (stripes or checkers). Diffuse illumination, constant internal reflection Ri = 0.6 at the top, a mirror with Rback = 0.896 at 1.2 mm depth, and cone detection. Everything uses the same conventions and normalisation as the wall model `mc3c.py`.
  - Check: pure-filament slabs match the app's 90° wall predictions to within MC noise (W 0.841/0.821/0.805 vs 0.837/0.805/0.845, and so on). Noise floor is about ΔE 2–3 at the photon counts used.
- **Kubelka–Munk surrogate** (`km.py`) for enumerating thousands of stacks. Fitted to 172 MC stacks: K = 1.80·μa, S = 0.57·μs. Agreement with MC is median ΔE 2.8 (p90 5.5); on E1 tops, median ΔE 2.1.
- **Wall reference** = the app's `recipes.json` 90° predictions (1905 recipes), which include the black patch. For E1, I also used `mc3c` at 90° without the patch, so geometry is the only difference.
- **Visibility.** Two models, which disagree (see the caveat in 4.4):
  - S-CIELAB (Zhang & Wandell spatial filters)
  - a luminance CSF (Mannos–Sakrison, peak sensitivity 200) plus a crude chromatic low-pass CSF (Mullen-like, cutoff about 11 cpd)
- **Not modelled:** line-to-line interfaces and voids (they probably _reduce_ lateral transport in real prints), top-surface ridges and gloss, real sparse infill (replaced by the mirror), and ironing.

---

## 4. Results

### 4.1 E1: what a flat top looks like when printed with the wall recipe

140 recipes (all singles, every second two-component recipe, 40 random three-component ones). Mixed-colour sublayers within each layer, highest slot on top (the app's assumed order), repeated down to 1.2 mm.

| Variant                                      | median ΔE (top vs wall) | p90  | within ΔE 3 | within ΔE 5 |
| -------------------------------------------- | ----------------------- | ---- | ----------- | ----------- |
| 0.2 mm layers, default order (≈ today)       | 9.0                     | 20.2 | 10 %        | 21 %        |
| 0.2 mm, best sublayer order per recipe       | 5.7                     | 12.9 | 20 %        | 36 %        |
| 0.08 mm layers (same ratios)                 | 5.3                     | 11.8 | 20 %        | 46 %        |
| 0.04 mm (theoretical, unprintable sublayers) | 4.0                     | 10.7 | 34 %        | 64 %        |

- By recipe size: two-component recipes have median ΔE 7.9, three-component 12.9.
- Worst cases: K on top (Y+K 90/10: wall L40 olive, top L21), and W/K mixes (top 20+ L* too light). One 0.02 mm sublayer of K or W on top dominates.
- **App side-finding:** the app's current 10° "top" prediction differs from the physical flat-top prediction by a median **ΔE 9.0**. For example, pure white is 0.64/0.76/0.73 at 10° vs 0.84/0.82/0.80 flat; the staircase geometry darkens it. So the 10° staircase is a poor stand-in for a real flat top, and the app should get a dedicated 0° prediction.

![fig1](flat-surfaces/fig1_top_vs_wall.png)

### 4.2 E4: translucency and hiding power (TD-like)

ΔE between a slab over black and the same slab over white:

| thickness (mm) | 0.08 | 0.2 | 0.4 | 0.6 | 1.0 |
| -------------- | ---- | --- | --- | --- | --- |
| Cyan           | 55   | 40  | 25  | 16  | 12  |
| Magenta        | 72   | 62  | 46  | 35  | 22  |
| Yellow         | 80   | 54  | 34  | 25  | 13  |
| Black          | 16   | 0.4 | –   | –   | –   |
| White          | 46   | 31  | 20  | 15  | 9   |

- With the fitted optics, every filament except black is far from opaque at 1 mm. That has two consequences:
  - stacking is very effective;
  - whatever lies 1–2 mm below a flat top (sparse infill, air) shows through, as Prusa also warns.
- These numbers sit oddly next to Bambu's "<1 % transmission at 2 mm" for its own Palette CMYW. Our filaments are different brands, and the fit was never constrained by a top-down or backlit measurement. **This is the biggest uncertainty in the report.** Hence test print T1.

![fig2](flat-surfaces/fig2_hiding.png)

### 4.3 E2 and E5: stacking (HueForge-like) and recipe swap

| Top strategy (white base, ≤1 mm)                                  | Lab hull volume | wall colours within ΔE 3 | within ΔE 5 | within ΔE 10 | median ΔE |
| ----------------------------------------------------------------- | --------------- | ------------------------ | ----------- | ------------ | --------- |
| Wall gamut (reference, 90°)                                       | 231 700         | –                        | –           | –            | –         |
| App 10° predictions (for comparison)                              | 148 900         | –                        | –           | –            | –         |
| 1 sublayer over white                                             | 145 400         | 34 %                     | 39 %        | 48 %         | 11.9      |
| ≤2 sublayers                                                      | 259 600         | 48 %                     | 69 %        | 89 %         | 3.2       |
| ≤3 sublayers, ≤1 mm                                               | 266 200         | 74 %                     | 95 %        | 100 %        | 1.7       |
| ≤3 sublayers, ≤0.4 mm total                                       | 258 600         | 59 %                     | 81 %        | 99 %         | 2.3       |
| **Swap: best existing palette recipe seen from the top (0.2 mm)** | –               | **73 %**                 | **93 %**    | 100 %        | **1.9**   |
| Swap, 0.08 mm top layers                                          | –               | 85 %                     | 96 %        | 100 %        | 1.5       |

- Sublayer thicknesses used in the stacks: 0.04–0.4 mm.
- Hardest colours: dark cyan-greens (C-dominant with a little K) and deep reds (M+K), at ΔE 7–9.
- The stack L* range (18–93) and maximum chroma (74) match or exceed the wall (17–92, 69). Seen from the top, subtractive stacking gives _more_ saturated secondaries than side-by-side interleaving.
- Example swaps (wall recipe → top recipe, ΔE top vs wall):

  | wall recipe | ΔE today | top recipe | ΔE after swap |
  | ----------- | -------- | ---------- | ------------- |
  | C10+K20+W70 | 29       | C65+K30+W5 | 2.8           |
  | M15+K55+W30 | 26       | C35+M5+K60 | 1.5           |
  | C80+M5+Y15  | 8        | C90+M5+Y5  | 2.5           |

- Some swaps exploit odd effects (C35+M60+Y5 → Y90+K5+W5, ΔE 6.6), which are fragile to model error. A production version should restrict swaps to recipes sharing components or nearby in ratio, or penalise thin K/W top sublayers.
- 555 distinct top recipes would be needed to cover _all_ 1905 wall recipes. A single print uses at most the 24 mixed slots, so the swap set must be planned together with the wall palette.

### 4.4 E3: side-by-side lines and XY dither (3D MC, white base below the pattern)

50/50 stripes, line width w, pattern depth Np layers of 0.2 mm (selected; full table in `scripts/e3rows.json`):

| pair | w (mm) | Np  | ΔE(mean vs area average) | line-centre contrast ÷ solid contrast | ΔE mean vs wall 50:50 recipe |
| ---- | ------ | --- | ------------------------ | ------------------------------------- | ---------------------------- |
| C/Y  | 0.42   | 2   | 42                       | 0.31                                  | 9.9                          |
| C/Y  | 0.84   | 2   | 33                       | 0.63                                  | –                            |
| C/Y  | 1.68   | 2   | 21                       | 0.83                                  | –                            |
| C/M  | 0.42   | 5   | 16                       | 0.54                                  | 7.3                          |
| M/Y  | 0.42   | 2   | 30                       | 0.35                                  | 6.4                          |
| C/W  | 0.42   | 5   | 17                       | 0.28                                  | 1.5                          |
| K/W  | 0.42   | 2   | 29                       | 0.52                                  | 16.8*                        |
| K/W  | 1.68   | 2   | 13                       | 0.92                                  | –                            |
| Y/W  | 0.42   | 2   | 27                       | 0.48                                  | 12.2                         |

\* The wall K mixes include the empirical ×3 black patch, so K comparisons are not like-for-like.

- **Optical dot gain is huge.** At 0.42 mm the average colour is 9–47 ΔE away from Murray–Davies, and the Yule–Nielsen n is above 8. Lines are visibly "pre-blended": cyan lines next to yellow turn green-ish (b* rises from about −15 to +25–35), and white lines next to black drop from L 92 (solid white) to about L 57 (Fig. 3).
- **The colour you get is about what wall interleaving gives** (ΔE 1.5–13 vs the 50:50 wall recipe for chromatic pairs). Physically it is the same mechanism at 4× coarser pitch, so there is **no gamut gain** over vertical mixing or top stacking.
- **Visibility of the stripes** (0.42 mm lines = 0.84 mm period):

  |               | at 30 cm          | stripes fade beyond   |
  | ------------- | ----------------- | --------------------- |
  | S-CIELAB      | visible (ΔE 4–20) | 0.3–0.6 m             |
  | Luminance CSF | visible           | 1–3 m (Y/W ≈ 1–1.6 m) |

  S-CIELAB's Gaussian filters are known to be too low-pass for high-contrast gratings. Real 20/20 vision resolves 12 cpd (0.84 mm at 60 cm) easily at high contrast. **My best estimate:** at 30–60 cm, 0.42 mm colour lines read as fine pinstripes laid over the usual top-line texture, unless the two colours are close in lightness and hue.

- **Checkerboards:**
  - 0.42 mm cells: S-CIELAB mean ΔE 1.3–4 at 30 cm and about 0.1 at 60 cm, so they blend better because the frequency is higher. But they are not printable through region painting.
  - 0.84 mm cells: ΔE 4–20 at 30 cm.

![fig3](flat-surfaces/fig3_stripes.png)

### 4.5 Cost: tool changes and time on the P3C

- **Per tool change:** about 6 s swap (Bambu) plus prime 30–45 mm³ (project setting). That is about 8–9 s and 0.04–0.06 g PLA.
- **Today's wall sublayer mixing** already costs k changes per layer (k = number of components) wherever mixed regions exist. **The recipe swap adds nothing structural**: the top region is just another mixed region in the top 5 layers, possibly using 1–2 more tools at those heights.
  - Example: a 50 × 50 mm flat top at 150 mm/s needs about 40 s per layer. A 3-component top recipe over 5 layers is about 15 changes, so +2 min and about 0.8 g of prime per distinct top Z level. Shared by every object at that Z.
- **Line or XY halftone in the top N layers:** ≤5 changes per layer (each tool visits once per layer), so N = 2 costs ≤10 changes, ≈1.5 min. Cheap on the P3C.
  - On single-nozzle AMS printers, flush volumes are 140–420 mm³ per change (`flush_volumes_matrix`) plus about 1 minute or more of swapping, so each top layer would cost several minutes and grams of waste. Still bounded, because it only applies to the top layers.
  - The real cost of halftoning is **not** time. It is visible texture, small-island print quality (stringing and blobs when one tool prints many sub-millimetre islands), and slicer region merging.
- **0.08 mm top layers** (variable layer height, last 1 mm): 12 layers instead of 5. Each layer carries the same tool changes, so the changes and prime for that band go up about 2.4×.

---

## 5. Practical: what the slicers support and what we would generate

- **Painting top faces works today.** Bambu, Orca and Prusa extend painted _top_ regions downward through the top shell (Prusa: "extended by the number of top_solid_layers"; Bambu: `top_color_penetration_layers`, 5 in our template). Side paint goes inward up to `mmu_segmented_region_max_width`. [Prusa MMU painting](https://help.prusa3d.com/en/article/multi-material-painting_262620), [forum on the 6-layer bleed](https://forum.prusa3d.com/forum/original-prusa-i3-mmu3-how-do-i-print-this-printing-help/mmu3-prusa-slicer-how-to-prevent-layer-bleed-into-lower-layers-single-blue-layer-is-going-six-layers-deep-when-slicing). Our exporter already writes TriangleSelector `paint_color` trees, so a top swap is "paint top-facing triangles with mixed slot j".
- **Encoding a dither pattern in paint data** is technically possible: our encoder supports arbitrary split depth, and a 50 × 50 mm face at about 0.5 mm leaves is about 20 k leaf triangles, a few hundred kB. Practical limits:
  - The slicer turns painted areas into per-layer regions. "Thin features are not printable … merged into neighbouring regions", so cells narrower than about 1–2 line widths vanish or become single thin walls. Each region also gets its own perimeters (`wall_loops 3`), which distorts small cells.
  - The pattern is extruded through all 5 penetration layers (set 1–2 to limit it).
  - Big paint trees slow slicing.
  - Practical minimum cell: about 0.8–1 mm, which Section 4.4 shows is visible.
- **Line-exact hatching** (choosing a filament per top-skin line, as Kuipers did) needs G-code-level control: a post-processing script or a slicer fork. It cannot be expressed in 3MF paint. Not recommended now.
- **Other knobs:**
  - Variable layer height (thin top region) is available in Bambu Studio, but Bambu warns against combining it with mixed sublayers. Needs a test.
  - Ironing only smooths the surface; the `ironing_type` setting does not change colour.
  - `top_shell_layers` / top shell thickness: make it ≥1.2 mm so infill show-through is controlled.
  - Interior colour (white infill under tops) raises lightness.
  - The sublayer _order_ within a layer is not exposed as a setting as far as I could find (open question).

---

## 6. Proposed test prints

| #   | Print                       | Geometry                                                                                                                                                                                                                                      | Purpose                                                                                                                                                           |
| --- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | **Hiding wedge (TD chart)** | Per filament, a 10 mm wide staircase of 0.08 / 0.16 / 0.24 / 0.4 / 0.6 / 0.8 / 1.2 mm steps printed over a base that is half black (K) and half white (W). 5 strips on one 60 × 80 mm plate.                                                  | Measures true translucency top-down. Refit μt and albedo with top-down data (also check against a backlit reading). Everything in Sections 4.2–4.3 depends on it. |
| T2  | **Top-swap swatches**       | 12 blocks of 15 × 15 × 12 mm with walls in a wall recipe. Each block's top face is split in 3 strips: (a) same recipe (today), (b) model-chosen swap recipe, (c) best-order variant. Include the hard cases (K/W mixes, C-greens, deep reds). | Directly validates the recommended feature. Photograph side and top under the same diffuse light, compute ΔE.                                                     |
| T3  | **2-layer stack chart**     | 40 patches of 10 × 10 mm: every ordered pair of C/M/Y/K/W × top thickness 0.08 or 0.2, over 1 mm white.                                                                                                                                       | Validates the stacking model and the KM surrogate. Also gives a "HueForge TD" calibration for our filaments.                                                      |
| T4  | **Line-halftone plate**     | Top-face stripes (painted) of C/Y, K/W, M/Y, C/M at 0.42 / 0.84 / 1.68 mm (where printable), pattern depth 1, 2 and 5 layers. Next to them, solid refs and the 50:50 wall recipe.                                                             | Measures optical dot gain and visibility at 30 / 60 / 100 cm. Tests how 3MF paint resolves to regions.                                                            |
| T5  | **Top layer-height ramp**   | The same 6 recipes topped with 0.2 / 0.12 / 0.08 mm top layers (variable layer height over the last 1.2 mm).                                                                                                                                  | Measures how much thinner layers help, and whether the sublayer + VLH combination prints cleanly.                                                                 |
| T6  | **Slope fan**               | Ramps at 0 / 5 / 10 / 15 / 20 / 30 / 45° in 4 recipes.                                                                                                                                                                                        | Calibrates where the app should switch from wall → staircase → flat-top prediction. Today it blends from 30° toward 10°.                                          |

Measurement: phone or camera under diffuse light with a grey card, white-balanced, compared in linear RGB against the existing calibration-strip pipeline.

---

## 7. Implementation plan (staged)

1. **Stage 0, measure (1–2 days of printing):** T1 + T3. Refit optics with combined wall and top data. Go/no-go criterion: the top-down model reproduces T3 within about ΔE 5.
2. **Stage 1, model:** add an angle-0 (flat) prediction to `lightmodel`. Port `mctop` (1D layered case) to TS, or bake a flat-top column into `recipes.json`. Replace the 10° proxy for faces below about 10–15°. Keep the staircase model for 15–30° and recalibrate the blend with T6.
3. **Stage 2, top recipe swap:**
   - For faces with normal z-component above cos(10–15°), choose the top recipe that minimises ΔE(top prediction, target).
   - Constrain the choice: shared components where possible, penalise thin K/W top sublayers, and fit within the mixed-slot budget by clustering top targets jointly with wall targets.
   - Export: paint the top triangles with the swap slot. Keep `top_color_penetration_layers` = 5 (≈1 mm) to match the model.
   - Validate with T2.
4. **Stage 3, refinements:** an optional "fine top" mode with 0.08 mm layers in the last 1 mm (T5). Make sure top shells are ≥1.2 mm and the interior under tops is white, to remove infill show-through. Gentle slopes may need per-step paint bands.
5. **Stage 4, research only:** low-contrast XY halftoning _between two neighbouring top recipes_ (cells ≥1 mm, blue-noise or ordered) for gradients on big flat faces. Optionally G-code-level skin-line hatching. Only if T4 shows acceptable texture.

---

## 8. Open questions and uncertainties

1. **Real translucency of our filaments.** The fit came from wall photos only; top-down hiding power is unvalidated (T1). If the filaments are much more opaque than the fit, stacking and swaps lose power: the top would be dominated by the top 0.2–0.4 mm, and swap coverage would drop.
2. **Which sublayer prints last (on top) within a Bambu mixed-colour layer**, and does Bambu apply sublayers to the top-surface layers at all, or print the top skin as one filament? Check G-code.
3. **Lateral transport across extruded-line boundaries** (voids and interfaces). The model treats material as continuous, so the stripe dot gain is probably overstated. T4 will tell.
4. **Top-surface specular gloss and ridge texture** are not modelled. They affect perceived saturation, especially in photos.
5. **Infill show-through** under translucent tops: the 1.2 mm mirror approximation may be optimistic.
6. **Visibility models disagree** by about 4× in threshold distance for line patterns; T4 is the arbiter.
7. **Slot budget:** how many mixed slots a P3C project can hold, and whether a top-swap recipe needs its own slot (yes, as far as I can tell).

---

## 9. Files

- `flat-surfaces/fig1_top_vs_wall.png`, `fig2_hiding.png`, `fig3_stripes.png`
- `flat-surfaces/scripts/`:
  - `mctop.py`: 3D top-down MC
  - `km.py`, `kmfit.py`: KM surrogate
  - `e1.py`: wall recipe on tops
  - `e2.py`, `gam.py`: stack gamut
  - `e3.py`, `e3an.py`, `scielab.py`: stripes, dither, visibility
  - `e4.py`: hiding
  - `e5.py`: recipe swap
  - `plots.py`
  - Data: `e1.json`, `e3.json`, `e3rows.json`, `e4.json`, `e2mc.json` (copied alongside)

## 10. Sources

- Prusa: [ColorMix model blog](https://blog.prusa3d.com/our-new-open-source-colormix-model-in-prusaslicer-and-easyprint_136079/) · [ColorMix 45 shades](https://blog.prusa3d.com/prusament-pla-colormix-print-45-color-shades-using-just-five-filament-spools-and-more_137835/) · [ColorMix help](https://help.prusa3d.com/article/colormix_1210432?product=prusaslicer) · [HueForge TD table](https://help.prusa3d.com/article/hueforge-filament-transparency-values-and-hexcodes_762314) · [MMU painting](https://help.prusa3d.com/en/article/multi-material-painting_262620) · [forum: top paint depth](https://forum.prusa3d.com/forum/original-prusa-i3-mmu3-how-do-i-print-this-printing-help/mmu3-prusa-slicer-how-to-prevent-layer-bleed-into-lower-layers-single-blue-layer-is-going-six-layers-deep-when-slicing)
- Bambu and P3C: [3D Printing Industry P3C specs](https://3dprintingindustry.com/news/bambu-lab-p3c-technical-specifications-and-pricing-257229/) · [Tom's Hardware P3C review](https://www.tomshardware.com/3d-printing/bambu-lab-p3c-review) · [3DBite colour mixing guide](https://3dbite.com/bambu-studio-colour-mixing-theory-and-guide/) · [Tinker Atlas colour mixing](https://tinkeratlas.com/site-posts/3d-printing-color-mixing-filament) · [MakerWorld CMYKW palette](https://makerworld.com/en/models/3684725-cmykw-color-palette-for-h3c-p3c-5spools-59colors) · [Bambu wiki colour mixing](https://wiki.bambulab.com/en/bambu-studio/color-mixing) (could not fetch)
- FullSpectrum: [GitHub](https://github.com/ratdoux/OrcaSlicer-FullSpectrum) · [releases](https://github.com/ratdoux/OrcaSlicer-FullSpectrum/releases) · [0.7-alpha notes](https://newreleases.io/project/github/ratdoux/OrcaSlicer-FullSpectrum/release/0.7-alpha) · [Hackaday](https://hackaday.com/2026/03/17/fullspectrum-is-like-hueforge-for-3d-models-but-bring-your-toolchanger) · [All3DP](https://all3dp.com/4/new-orca-slicer-fork-unlocks-virtual-color-printing-for-any-3d-printer/)
- HueForge: [Polymaker wiki](https://wiki.polymaker.com/the-basics/applications/hueforge-painting) · [HueForge FAQ](https://shop.thehueforge.com/pages/hueforge-faq-1)
- Papers:
  - [Kuipers et al. 2018](https://www.arxiv.org/abs/1805.01375)
  - [Reiner et al. 2014](https://diglib.eg.org/handle/10.1111/v33i2pp479-486)
  - [Song et al. 2019](https://ar5iv.labs.arxiv.org/html/1709.09689)
  - [Brunton et al. 2015](https://arxiv.org/abs/1506.02400)
  - [Babaei et al. 2017](https://cdfg.mit.edu/pdf/conference/2017-babaei-3d-color-contoning.pdf)
  - [Shi et al. 2018](https://people.csail.mit.edu/liangs/papers/ToG18.pdf)
  - [Sumin et al. 2019](https://www.pdf.inf.usi.ch/projects/GeometryAwareColorPrinting/index.html)
  - [HP MJF opacity modulation](https://utw10945.utweb.utexas.edu/sites/default/files/2022/Opacity%20Modulation%20in%20Additive%20Manufacturing.pdf)
  - [Stratasys voxel printing](https://support.stratasys.com/en/Software/GrabCAD-Print/Tips-Guides-and-FAQs/Guide-to-Voxel-Printing)
- Print and vision science: [Dot gain / Yule–Nielsen](https://en.wikipedia.org/wiki/Dot_gain) · [Arney et al., JIST optical dot gain](https://library.imaging.org/jist/articles/41/6/art00015) · [Kim et al. 2013, chromatic CSF (cites Mullen 1985)](https://www.cl.cam.ac.uk/~rkm38/pdfs/kim13mcsf.pdf). S-CIELAB parameters follow Zhang & Wandell (1996), implemented from memory: treat them as approximate.
