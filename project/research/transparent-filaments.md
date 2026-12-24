# Highly transparent filaments in full-color FDM mixing

_Research note for P3C Recolor, 2026-12-02. The physics comes from a new Monte Carlo transport engine whose optical inputs for transparent filaments are assumed, not measured. Treat the numbers as guides to design decisions, not as predictions to calibrate against. Scripts are in `scratchpad/research/transparent/` (paths below). Figures are in `transparent-filaments-figs/`._

---

## 1. Summary: direct answers

**Can a print include a truly see-through tinted region?** Yes, but only with conditions that differ from everything else the app does today:

1. **Geometry must be a thin sheet with nothing behind it.** The region is a panel or wall about 0.4–2.4 mm thick, printed solid, with no infill, no back wall and no top/bottom shells behind it. A see-through patch on a closed solid object would only show the infill inside.
2. **Surface finish controls clarity more than anything else.** With as-printed layer-line ridges on both faces, the model gives only **about 3–7 % direct ("image") transmittance**, while **50–90 % total transmittance** survives as diffuse glow. The result looks frosted or like reeded glass. Polishing or a clear coat on both faces raises direct transmittance to **about 0.85 for a 1.2 mm wall**, if the extrusion interfaces are good. Interface defects (voids, weld lines) come second. They hurt flat panels, where light crosses every layer boundary, much more than vertical walls, where light crosses only the 2–4 wall-loop seams. See Fig. 2.
3. **Material:** use PETG or PCTG (HueForge TD 50–100 for clear grades), not "clear" PLA (TD about 4–21). Bambu's mixed-filament feature only mixes filaments of the same type, so the whole palette must be PETG.

**Does that work with CMYK layer mixing?** Only partly, and the answer depends on orientation:

- **Vertical walls, which the app uses today, do _not_ mix transparent filaments subtractively when you look through them.** The layers are horizontal stripes and the line of sight runs _along_ one stripe, so you see C, M and Y stripes side by side. That is additive or halftone averaging, with no dot gain, because nothing scatters. The results:
  - **Pastel, washed-out mixes.** For transparent M+Y 1:1 seen head-on the model gives salmon L76 C31, versus red-orange L67 C44 when the same filaments are stacked.
  - **Strong view-angle dependence.** At 30° the line of sight crosses about 0.4 mm of stripes and the color turns subtractive. Over all recipes the mean ΔE between 0° and 30° is **14** and the maximum is **28** at dye strength S = 2/mm. At S = 4/mm the mean is **31** and the maximum **57**. Flat panels change by ΔE < 3.
  - **Visible color stripes up close.** Stripe-to-stripe ΔE is about 127, with no optical blur. With 0.12 mm layers a 3-filament period is 0.36 mm, which the eye can resolve within roughly a meter.
- **Flat panels, with layers stacked along the line of sight, behave exactly like transparency film or HueForge.** Transmission multiplies (Beer–Lambert), mixing is truly subtractive and stable with angle, and the see-through gamut is **1.6–2.3× larger** than on vertical walls head-on (Lab hull volume 130k vs 80k at S = 2/mm, 384k vs 164k at S = 4/mm). In absorption, layer **order does not matter**, so layers can be grouped into a few solid blocks. That needs only a handful of filament swaps instead of one swap per layer.
- **In reflection over a white backing,** vertical walls of transparent filaments _do_ mix mostly subtractively. Light makes a diffuse round trip through the 1.2 mm wall and crosses stripes, so mixed colors come within ΔE of about 11 of the flat-stack result on average. This gives the **largest reflective gamut** of any set the model tried: Lab volume 323k, versus 207k for the user's fitted CMYKW. **Over a dark void, though, transparent colors almost vanish** (gamut about 11k, L* ≤ 27). Whatever lies behind the wall dominates.

**What if C, M, Y and K are all transparent?**

- For see-through work (windows, lamp shades, suncatchers), make the colored region a **flat or near-flat panel** and use thickness of transparent CMY plus K (smoke) plus clear as the recipe, the same as HueForge but transparent. On vertical walls you get pastel, angle-shifting, striped color.
- For opaque-looking objects it only works if the part has a **white scattering core or backing.** Then it outperforms opaque filaments in gamut. Without one, colors look dark and glassy and depend on whatever is inside.
- Saturation is set by **dye strength × thickness** (Fig. 4). Optical density of about 2–3 in the absorbed band gives peak chroma. Wall or panel thickness is therefore a real design parameter, and the HueForge TD value is a usable first estimate of strength.
- **Availability:** transparent filaments are mostly sold as red, blue, green, orange, lime and smoke. True transparent cyan and magenta are uncommon, so a "transparent CMYK" set may have to be sourced or approximated. The local HueForge TD library has no transparent C or M entries.

**What about colored opaque filaments plus one clear filament?**

- On vertical walls, clear acts as a nearly linear **alpha or "screen-door" axis.** Direct transmittance is about **0.88 × the clear fraction** (0.23, 0.45 and 0.66 at 25/50/75 % clear, polished). You see through the clear stripes, and the colored stripes form a tinted veil, like a fine net curtain.
- Color strength falls as clear rises. Gamut over a dark void drops from **151k → 113k → 88k → 29k** (Lab volume) as clear goes 0 → 25 → 50 → 75 %, and the lightest achievable color drops from L*90 to L*56.
- The color also **depends on the background.** The mean ΔE between "over white" and "over black" rises from 5 at 0 % clear to 33 at 75 % clear.
- As printed (ridged surfaces), the direct see-through collapses to ≤ 0.02. Clear then only makes the wall more translucent and glowing, with total transmittance 0.07 → 0.35, not see-through.
- On **flat panels, opaque plus clear is _not_ see-through.** Any scattering colored layer sits in the line of sight, so direct transmittance is ≤ 0.07.
- Bambu requires the clear filament to be the same type as the colors, and the mixed-filament feature takes at most 3 filaments per mix. "CMY + clear" in one mix therefore exceeds the limit (see §5).

**Bottom line for the product:**

- A practical first feature is **"stained-glass windows":** flat or near-flat thin panels, transparent CMY/K/clear stacked as thickness blocks, with a transmission model and preview.
- A second feature is a **"transparency" (alpha) slider on vertical walls** using opaque colors plus clear. It is honest only if the UI says it looks frosted unless the surface is coated.
- Fully transparent CMYK on vertical walls should **not** be offered as a general recolor mode.

---

## 2. Evidence from literature and practice

### 2.1 Getting clarity out of FDM at all

| Factor                   | What the sources say                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Physics                                                                                   |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| Material                 | PETG is clearer than "clear" PLA, which is only translucent. PC is clearer still but needs a hot, enclosed printer ([Snapmaker](https://www.snapmaker.com/blog/how-to-3d-print-clear-filament/)). HueForge TD: Prusament PETG Clear 100, Overture PETG Transparent 100, Bambu PETG Transparent 50, PolyLite PETG Clear 14, IIID Max PLA+ Clear 3.6 (local library `prusa/src/data/filament-library-hueforge.json`; [Prusa TD table](https://help.prusa3d.com/article/hueforge-filament-transparency-values-and-hexcodes_762314))                                           | Base bulk scattering and absorption                                                       |
| Infill and walls         | 100 % aligned rectilinear infill at 0°/90°, 1 wall loop, no top/bottom shells ([Bambu wiki: transparent PETG](https://wiki.bambulab.com/en/knowledge-sharing/transparent-petg); [Hackaday 2025](https://hackaday.com/2025/11/29/how-to-print-petg-as-transparently-as-possible))                                                                                                                                                                                                                                                                                           | Fewer line intersections and voids, so fewer index-mismatched interfaces                  |
| Flow, temperature, speed | Raise flow (+5–10 %), print at the hot end of the range, slow down (15–20 mm/s); fan off ([Bambu wiki](https://wiki.bambulab.com/en/knowledge-sharing/transparent-petg), [Snapmaker](https://www.snapmaker.com/blog/how-to-3d-print-clear-filament/)). One controlled study on 1 mm PETG found 0.2 mm layers best (0.1 mm worst), 110 % extrusion best, and _40_ mm/s better than 20 mm/s ([Wang et al., BioResources 2023](https://bioresources.cnr.ncsu.edu/wp-content/uploads/2023/11/BioRes_19_1_500_Wang_J_Effect_Slicing_Param_Light_FDM_3D_Printed_PETG_23056.pdf)) | Closes voids and welds interfaces. Fewer layers means fewer interfaces                    |
| Nozzle and layers        | 0.8 mm nozzle, 0.5 mm lines ([Bambu wiki](https://wiki.bambulab.com/en/knowledge-sharing/transparent-petg)); thicker layers 0.24–0.28 mm ([Snapmaker](https://www.snapmaker.com/blog/how-to-3d-print-clear-filament/))                                                                                                                                                                                                                                                                                                                                                     | Fewer interfaces per mm                                                                   |
| Moisture                 | Dry filament at least 8 h; steam bubbles cause haze ([Bambu wiki](https://wiki.bambulab.com/en/knowledge-sharing/transparent-petg); [QIDI](https://qidi3d.com/blogs/print-lab/multi-material-color-lithophane-printing-guide))                                                                                                                                                                                                                                                                                                                                             | Bubbles are strong scatterers                                                             |
| Surface                  | Sand and polish, clear polyurethane or epoxy coat, or a heat gun on PETG ([Snapmaker](https://www.snapmaker.com/blog/how-to-3d-print-clear-filament/))                                                                                                                                                                                                                                                                                                                                                                                                                     | Removes the layer-line lens array, which is the dominant haze source in our model         |
| Typical result           | Even optimized prints are "lightly frosted", not optically clear ([Hackaday](https://hackaday.com/2025/11/29/how-to-print-petg-as-transparently-as-possible)). 1 mm PETG spectral transmittance falls roughly in the 50–100 % range depending on settings ([Wang 2023](https://bioresources.cnr.ncsu.edu/wp-content/uploads/2023/11/BioRes_19_1_500_Wang_J_Effect_Slicing_Param_Light_FDM_3D_Printed_PETG_23056.pdf), curves only)                                                                                                                                         | Consistent with our "as-printed" case: total transmittance high, direct transmittance low |

Two of these recommendations conflict directly with multi-filament mixing:

- Clear-print recipes want _1 wall and 100 % infill lines_, and _thick layers_.
- Mixed-filament recipes want ≥3 walls and thin (0.08–0.2 mm) alternating layers.

Both lead to more interfaces and more filament changes. Each change is also a chance for color contamination, and contamination is very visible in clear material because nothing scatters to hide it.

### 2.2 Multi-color transparent printing in the hobby world

- **HueForge and filament painting** treat each filament as a filter with a "Transmission Distance" (TD). TD is the thickness at which light penetrates the filament enough that underlying layers stop contributing ([Polymaker wiki](https://wiki.polymaker.com/the-basics/applications/hueforge-painting); [Prusa blog](https://blog.prusa3d.com/lets-play-with-filament-transparency-how-to-make-amazing-lifelike-color-photos-with-just-a-simple-color-change_104338/)). It is the stacked, flat-panel case. The Prusa open model's HueForge-style blend uses opacity = 1 − exp(−1/TD) (`prusa/src/src/hueforge-style.ts`).
- **CMY(K)+W color lithophanes** stack translucent CMY over a white base and backlight them, which is subtractive filtering. They need consistent TD across C, M and Y, 0.08–0.1 mm layers, and generous purge. Vertical printing is preferred mainly for print quality ([QIDI guide](https://qidi3d.com/blogs/print-lab/multi-material-color-lithophane-printing-guide); [Elegoo guide](https://www.elegoo.com/blogs/3d-printer-user-guide/print-your-first-full-color-translucent-lithophane-with-cmyk-filament)). Note that a lithophane's image is a _thickness_ map viewed through the sheet, so the colors are still stacked along the line of sight.
- **"Stained-glass" prints** (suncatchers, lamp shades) are flat panels of different transparent colors placed side by side with an opaque frame. They use no mixing. Kraft's Prusa XL lamp found opaque red and yellow transmit acceptably but blue and green do not, and used no infill for the panes ([Make:](https://makezine.com/article/maker-news/3d-printed-stained-glass-on-the-5-extruder-prusa-xl)).
- **Bambu Studio 2.5.3 mixed filaments ("Color Mixer Studio")** mix 2–3 filaments of the **same type**, recommend a 0.12 mm base / 0.2 mm mixed layer height, and are "only suitable for near-vertical walls", not for sloped or top/bottom layering ([release notes](https://newreleases.io/project/github/bambulab/BambuStudio/release/v02.05.03.61); [Tom's Hardware](https://www.tomshardware.com/3d-printing/bambu-updates-its-3d-printers-to-print-unique-hues-or-gradients-using-two-or-three-filaments-company-acknowledges-orcaslicer-fullspectrum-fork-as-the-basis-for-the-color-prediction-part-of-the-new-feature)). Nothing in the release targets transparency. A third-party guide mentions a transmission-calibration tool in 2.6.0, but I could not verify that claim ([boredom-at-work](https://boredom-at-work.com/bambu-studio-filament-mixing-guide/)).

### 2.3 Research prior art (material-jetting color 3D printing)

- **Brunton, Arikan, Urban 2015, "Pushing the limits of 3D color printing: error diffusion with translucent materials"** ([arXiv 1506.02400](https://arxiv.org/abs/1506.02400)). On a CMYW PolyJet printer, the translucent inks transport light laterally over "up to a few millimeters". The white point needs a minimum white depth d_w, and the black point a CMY depth d_b < d_w. Layered, decorrelated halftoning reduces optical dot gain. This is the same "lateral scattering does the mixing" mechanism our opaque-filament model relies on. With transparent materials that blur disappears.
- **Babaei et al. 2017, "Color contoning for 3D printing"** ([PDF](https://cdfg.mit.edu/pdf/conference/2017-babaei-3d-color-contoning.pdf); [SIGGRAPH](https://history.siggraph.org/?p=102446)). It stacks layers of translucent inks over a white diffuse base and mixes colors by depth in the volume rather than by halftoning. That is the analogue of our "flat panel" or "over white backing" cases, and it confirms that stacking along the line of sight is the subtractive route.
- **Brunton et al. 2018, "3D printing spatially varying color and translucency"** ([SIGGRAPH](https://history.siggraph.org/?p=100816); [PDF](https://zenodo.org/record/2586149/files/colorAndTranslucency.pdf)). It controls color _and_ translucency per surface point by mixing in clear material, using "opaque relative" gamut mapping. That is the research precedent for a per-region color + alpha target.
- **Urban et al. 2019, "Redefining A in RGBA"** ([arXiv 1710.00546](https://arxiv.org/abs/1710.00546)). It defines the A channel physically through the absorption and scattering coefficients of reference materials, mapped to a perceptual scale. It argues A must be subtractive, not 3MF-style additive. It also gives a rule for rescaling coefficients with object size (scale µ by 1/k), which is directly relevant to "wall thickness as a design parameter".
- **Stratasys PolyJet VeroClear and VeroUltraClear** (about 95 % light transmission relative to PMMA) are mixed with CMY for tinted transparent parts ([Stratasys](https://support.stratasys.com/en/materials/polyjet/transparent)). That is a voxel-level, flat-stack-like system. Clarity still needs polishing.

**Takeaway:** every system that produces tinted _transparent_ color does so by stacking colorants along the line of sight (contoning) or by voxel mixing, then polishes. None relies on side-by-side layers seen edge-on, which is what vertical-wall FDM mixing does.

---

## 3. Physics model and simulations

### 3.1 Engine

`scratchpad/research/transparent/tmc.py` is a new numba Monte Carlo engine, an extension of `models/mc2c.py` / `mc3c.py`:

- **Geometry.** A 2D cross-section (x is depth, z is height) with 3D directions. Material sits on a grid of cells: wall loops along x, layer stripes along z for **vertical** walls, or layers stacked along x for **flat** panels.
- **Materials.** Each filament has its own absorption µa and scattering µs per RGB channel, and a Henyey–Greenstein g. Absorption is applied continuously, so clear materials are low-noise.
- **Interface haze.** Every extrusion boundary crossed (layer or loop seam) deflects the photon with probability `pint`, using a forward HG lobe with g = 0.7.
- **Surfaces.** Dielectric (n = 1.5) with Fresnel reflection and refraction about a microfacet tilted uniformly within ±`amax` in the x–z plane. This models the layer-line ridges, which give one-dimensional "reeded-glass" smearing.
- **Outputs.**
  - Reflectance into the app's 19.47° camera cone, normalized to an ideal Lambertian with gloss excluded, over a black void or a white (R = 0.9) backing.
  - Transmittance of a collimated beam at 0° or 30° (tilt across the stripes): total `T_tot`, and direct `T_dir` within 2.5°. Haze = 1 − T_dir/T_tot, as in ASTM D1003.
- **Parity check.** In `legacy=1` mode (Ri = 0.6, mirror back, no Fresnel) the engine reproduces the app's `mc3c` engine to within 0.01–0.03 reflectance on the fitted C, M, Y, W, CM, MY, CY and CMY cases (`e0b.py`).

**Side finding (`dbg.py`, `dbg2.py`):** the older `models/mc2c.py` disagrees with an independent reference MC by up to 0.1 for low-µt filaments (e.g. M red channel 0.55 vs 0.45 with backing). After a boundary reflection it `continue`s, which skips the pending collision. `mc3c` and `mc.ts` (µmax ≥ 60) hide most of this, and the fitted parameters absorb what remains. It is harmless for the app, but it matters if anyone reads the fitted µ values as physical.

### 3.2 Assumed optics (rough and plausible; the main uncertainty)

| Material              | µa R, G, B (1/mm)                              | µs (1/mm)    | Basis                                |
| --------------------- | ---------------------------------------------- | ------------ | ------------------------------------ |
| Clear PETG            | 0.010, 0.008, 0.015                            | 0.03 (g 0.6) | about 98–99 %/mm internal; TD 50–100 |
| Transparent C         | 0.01 + S·(1, 0.15, 0.03)                       | 0.03         | dye with typical side absorption     |
| Transparent M         | 0.01 + S·(0.03, 1, 0.25)                       | 0.03         |                                      |
| Transparent Y         | 0.01 + S·(0.01, 0.06, 1)                       | 0.03         |                                      |
| Transparent K (smoke) | 0.01 + 0.75·S (neutral)                        | 0.03         |                                      |
| Opaque C, M, Y, K, W  | from `model_cone.json` (µt, albedo), isotropic |              | the user's fitted filaments (PLA)    |

- **Dye strength** S = 1, 2 or 4 /mm. With S = 2, a 1.2 mm path transmits 9 % in the absorbed band.
- **"Ideal" finish:** smooth faces, `pint` = 0.
- **"As-printed" finish:**
  - Vertical walls: ±60° ridges on both faces, `pint` = 0.05.
  - Flat panels: ±30° on the top face, smooth bed side, `pint` = 0.05.
- **Default geometry:** wall 1.2 mm (3 × 0.4 mm loops), 0.12 mm layers.

### 3.3 Scenario (a): fully transparent CMY + K + clear

Run as 70 recipes on a ¼-step simplex (`e1_transparent.py`, `analyze.py`, `table1.py`).

| S = 2/mm, ideal finish                        | Lab hull vol. | C*max | L* range | luminance Y range |
| --------------------------------------------- | ------------- | ----- | -------- | ----------------- |
| Vertical, see-through 0°                      | 80k           | 73    | 45–95    | 0.15–0.88         |
| Vertical, see-through 30°                     | 144k          | 74    | 43–95    | 0.13–0.88         |
| Flat, see-through 0°                          | 130k          | 73    | 45–95    | 0.15–0.88         |
| Vertical, over white                          | 323k          | 81    | 13–92    | 0.016–0.80        |
| Vertical, over black/void                     | 12k           | 30    | 1–24     | 0.001–0.04        |
| Vertical as-printed, see-through 0° (`T_dir`) | 6k            | 27    | 6–26     | ≤ 0.05            |
| Vertical as-printed, diffuse glow (`T_tot`)   | 98k           | 65    | 35–87    | 0.09–0.70         |

- At S = 4/mm: vertical 0° gives 164k, vertical 30° 401k and flat 384k. Over white gives 410k vertical and 480k flat.
- At S = 1/mm all gamuts shrink to about 20–30k in transmission.
- For comparison, the user's opaque CMYKW on a vertical wall over a backing gives 207k (same engine).

Representative colors (S = 2, see-through, Lab):

| Recipe         | Vertical 0°          | Vertical 30° | Flat 0°                  | Vertical over white |
| -------------- | -------------------- | ------------ | ------------------------ | ------------------- |
| tM+tY 1:1      | L76 C31 h51 (salmon) | L66 C46 h34  | L67 C44 h33 (red-orange) | L54 C70 h38         |
| tC+tY 1:1      | L83 C24 (pale green) | L79 C51      | L80 C49                  | L67 C65             |
| tC+tM 1:1      | L68 C29 (lilac)      | L56 C46      | L58 C44 (violet)         | L35 C60             |
| tC+tM+tY+clear | L82 C4 (light gray)  | L71          | L69                      | L58                 |

![Fig. 1](transparent-filaments-figs/fig1_swatches.png)

**Angle dependence (vertical, ideal), ΔE between 0° and 30°:**

| Dye strength        | Mean ΔE | Max ΔE |
| ------------------- | ------- | ------ |
| S = 1               | 5.5     | 10     |
| S = 2               | 14      | 28     |
| S = 4               | 31      | 57     |
| Flat panels (any S) | ≤ 3.1   |        |

Vertical-wall versus flat-stack see-through color differs by a mean ΔE of 14 (S = 2) or 31 (S = 4).

**Stripe visibility (`e5_stripes.py`; ΔE between neighboring stripe centers):**

- Transparent filaments in transmission: about 127. The stripes are completely unblurred.
- Transparent filaments over white: 5–15 for tM+tY, and 10–31 for tC+tM+tY, rising with layer height from 0.08 to 0.2.
- The user's opaque-ish filaments in reflection: 4–18.

The scattering blur that makes mixing work for normal filaments is exactly what transparent filaments lack.

**Thickness (`e6_depth.py`, Fig. 4).** See-through chroma of tM peaks at a band optical density S·D ≈ 2–3 (C* about 75–79). Beyond that, side absorptions darken and shift the color. A 0.42 mm single loop needs S ≈ 4 to reach C* 63.

![Fig. 4](transparent-filaments-figs/fig4_depth.png)

### 3.4 Scenario (b): the user's opaque C, M, Y, K, W plus clear

Run as 35 colored recipes × clear fractions {0, ¼, ½, ¾} (`e3_alpha.py`, `an3.py`).

| Vertical, polished, clear fraction | 0    | 0.25 | 0.5  | 0.75 |
| ---------------------------------- | ---- | ---- | ---- | ---- |
| Mean `T_dir` (see-through)         | 0.01 | 0.23 | 0.45 | 0.66 |
| Mean `T_tot`                       | 0.07 | 0.28 | 0.50 | 0.71 |
| Lab vol. over dark void            | 151k | 113k | 88k  | 29k  |
| L*max over dark void               | 90   | 80   | 76   | 56   |
| Mean ΔE (white vs black backing)   | 5    | 11   | 17   | 33   |

- **As printed (vertical):** `T_dir` = 0.000 / 0.004 / 0.010 / 0.022 and `T_tot` = 0.06 / 0.11 / 0.20 / 0.35. The result is translucent, not see-through.
- **Flat panel, polished:** mean `T_dir` ≤ 0.07, because a scattering colored layer always sits in the line of sight.
- **Over white backing** the clear fraction does _not_ lighten colors much. M+clear 1:1 has reflectance Y 0.19 versus 0.16 for pure M, and becomes _more_ saturated (C 65 vs 56). Light that enters through clear stripes comes back through M stripes. Simple alpha compositing, R ≈ (1−f)·R_M + f·R_clear-over-white, which predicts Y 0.48, is therefore wrong. Transmission needs its own model.

![Fig. 3](transparent-filaments-figs/fig3_opaque_clear.png)

A notable aside: by the fitted model, the user's "opaque" filaments are quite translucent at 1.2 mm. Total transmittance is 0.20 for W, 0.09 for M (as a deep red glow) and 0.14 for C. Backlit thin walls in current prints will glow in color.

### 3.5 Scenario (c): what controls haze versus clarity

Clear PETG, `e4_haze.py`, Fig. 2:

- **Surface ridges dominate.** Smooth faces give `T_dir` = 0.88 (Fresnel-limited) on a 1.2 mm wall. Ridges of ±15° drop it to 0.27, ±60° to 0.06, and ±90° to 0.03. Meanwhile `T_tot` stays 0.5–0.9.
  - A ridge deflects light by about (n−1)·tilt, so any facet tilted more than about 5° sends light outside the 2.5° "clear" cone.
  - The smear is one-dimensional (vertical), so as-printed walls look like reeded glass. Horizontal detail survives; vertical detail blurs.
- **Interface scattering** scales with the number of boundaries crossed. Here `pint` is the deflection probability per boundary crossed (as in the engine description above), and the table gives polished `T_dir`:

  | Geometry                    | Boundaries crossed | pint = 0.02 | pint = 0.1 | pint = 0.3 |
  | --------------------------- | ------------------ | ----------- | ---------- | ---------- |
  | Vertical wall, 3 loops      | 2                  | 0.85        | 0.71       | 0.43       |
  | Flat 1.2 mm, 0.12 mm layers | 9                  | 0.73        | 0.34       | 0.04       |
  | Flat 2.4 mm                 | 19                 | 0.57        | 0.11       | 0.00       |

  This is why clear-print guides favor thick layers, and why the Wang study found 0.1 mm layers worst. Flat see-through panels want **few, thick, well-fused layers**, which conflicts with fine interleaving. Blocked stacking is better.

- **Haze makes clear regions look milky over dark backgrounds.** An as-printed clear wall over black reflects Y 0.13 (L*43) versus 0.04 polished. That lowers contrast for everything seen through it.

### 3.6 What works where

| Goal                                          | Orientation             | Filaments                                                 | Thickness                            | Finish                                                                   |
| --------------------------------------------- | ----------------------- | --------------------------------------------------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| Tinted see-through window                     | Flat or near-flat panel | Transparent CMY + smoke + clear (PETG), stacked in blocks | 1–2.4 mm; S·D ≈ 2–3 for full color   | Smooth plate bottom, ironed or coated top; fewest layers                 |
| "Frosted" color glow (lamp)                   | Either                  | Same, or opaque + clear                                   | 0.8–2 mm                             | As printed is fine                                                       |
| Variable-transparency color on vertical walls | Vertical                | Opaque colors + clear (one type)                          | 3 loops                              | Coat both faces for real see-through; otherwise it reads as translucency |
| Saturated reflective color                    | Vertical                | Transparent CMY _over a white core_                       | 2–3 loops color + white loops behind | —                                                                        |
| Don't                                         | Vertical                | Transparent CMY, see-through                              |                                      | Pastel, striped, shifts with angle                                       |

---

## 4. Practical printing and app requirements

**Geometry rules for a see-through region**

- It must be a sheet whose thickness equals the color stack: walls only, or solid 100 % aligned lines for flat panels.
- It must have no sparse infill, top/bottom shells or opposite wall behind it within the region.
- For walls this usually means modeling the region as a separate thin body, or splitting the object. A recolor tool cannot make a patch of a closed solid transparent.
- The app should detect this case and warn ("region has infill or another wall behind it; transparency will show the interior").

**Slicer settings (Bambu Studio)**

- Per-object or modifier settings for the panel: sparse infill 0 % (walls) or 100 % aligned rectilinear (flat), top/bottom shells 0, wall loops = N.
- Cooling and temperature are filament settings, not per-region. Speed can be set per object.
- Mixed filaments allow only 2–3 filaments of the same type, and only on near-vertical walls; they are not recommended for top or bottom layering.
  - A transparent CMY + clear recipe therefore exceeds the 3-filament limit.
  - Flat-panel stacked color is outside what the feature supports. It must be done as plain per-layer filament assignment (a height range modifier or "filament for layers"), which suits the block-stacking approach.

**Purge and contamination.** Transitions into clear or light transparent colors need much larger purge volumes. Ghosting that opaque prints hide is fully visible through clear material. Flat-panel block stacking minimizes the number of transitions.

**Print time**

- Vertical interleaving costs one change per layer per extra filament. For example, 10 mm of height at 0.12 mm layers with a 3-filament recipe is about 80 changes. On a single-nozzle AMS printer each change takes on the order of a minute or more, plus waste.
- A flat 1.2 mm panel stacked in 3 blocks needs about 3 changes.
- PETG clarity wants 15–40 mm/s outer walls.

**What the app needs**

1. **Optics per filament:** µa and µs (or TD plus a haze factor), a `transparent` flag, and a material type for same-type checks.
2. **A transmission model alongside reflection:**
   - Flat stacks: T = F·Πexp(−µa,i·t_i) times haze attenuation. Analytic, angle-stable.
   - Vertical walls: T_dir ≈ F·Σ f_i·exp(−µt,i·D) at normal incidence, drifting toward the stacked product at oblique angles. `T_tot` and the over-backing appearance should come from a baked MC table, as the app already does for reflection.
   - The engine in `tmc.py` is the reference implementation to port into `mc.ts`. That means adding Fresnel faces, transmission mode, continuous absorption and interface `pint`.
3. **A per-region target of color plus transparency (alpha)** with a backing assumption (over void / over white / backlit). Use Brunton 2018's "opaque relative" idea: map colors within the gamut available _at that alpha_. Fig. 3 shows the gamut collapsing above about 50 % clear.
4. **Preview:**
   - Use three.js `MeshPhysicalMaterial` with `transmission` ≈ T_dir/F (or T_tot for frosted), `attenuationColor`/`attenuationDistance` from the dominant µa, `thickness` = wall depth, `roughness` mapped from predicted haze, and `ior` 1.57 for PETG ([three.js docs](https://threejs.org/docs/pages/MeshPhysicalMaterial.html)).
   - Caveat: three.js transmission samples a render of the scene behind the object. Check how it handles overlapping transmissive objects before relying on it for, say, lamp shades with two transparent walls.
   - The one-dimensional reeded blur needs a custom shader or an anisotropic hack; plain `roughness` is isotropic.

---

## 5. Proposed test prints

Use one material family throughout (PETG), with dried filament, a smooth PEI plate, and photos under fixed light with a gray card. The model predictions to check are noted for each test.

| #   | Test                                            | Geometry and recipe                                                                                                                                                                                                                                        | Measure                                                                                                                        | Model prediction                                                                                                                                                                             |
| --- | ----------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T1  | **Clear haze ladder**                           | Clear PETG 30×30 mm coupons: (a) vertical walls of 1, 3 and 5 loops; (b) flat 1.2 and 2.4 mm at 0.12 and 0.24 mm layers, 100 % aligned lines, top ironed. Duplicate each and clear-coat both faces. Vary flow 100 and 108 %.                               | Photograph a printed resolution chart in contact and 50 mm behind; backlit phone-camera luminance; reflectance over black card | As printed: chart readable in contact, blurred vertically at 50 mm. Coated vertical 3-loop clearly better than coated flat at 0.12 mm layers. Thick layers beat thin on flat panels.         |
| T2  | **Transparent filament characterization wedge** | For each transparent filament: a flat step wedge of 0.24 / 0.48 / 0.96 / 1.44 / 2.4 / 3.6 mm (thick layers, ironed).                                                                                                                                       | Backlit RGB transmission through each step, fit µa per channel from the slope of ln T vs t; photo over white and black         | Linear ln T vs t. Intercept gives Fresnel and surface loss, slope gives µa. Measured haze gives `pint`.                                                                                      |
| T3  | **Stripes vs. stack**                           | One recipe, tM+tY (or the closest available transparent red-orange pair) 1:1, 1.2 mm total, as (a) a vertical-wall cylinder interleaved at 0.12 mm, (b) a flat panel interleaved per layer, (c) a flat panel in two 0.6 mm blocks. Add the same for tC+tY. | Backlit photos at 0° and 30–45°; magnifier photo of stripes                                                                    | (a) pastel (C*≈31) head-on, redder (C*≈46) at an angle, stripes visible. (b) ≈ (c), C*≈44 and stable. If (a) does not shift with angle, interface/surface scattering is larger than assumed. |
| T4  | **Opaque + clear alpha ramp**                   | A vertical 3-loop strip in 5 bands with clear fraction 0, ¼, ½, ¾, 1 (for M and for W), same type (clear PETG + colored PETG; or all PLA with clear PLA). Duplicate and coat.                                                                              | Over a checkerboard (contact and 20 mm), over black and white; backlit                                                         | Coated: see-through ∝ clear fraction (0.23 / 0.45 / 0.66). Uncoated: mostly glow. Color over white barely lightens; over black it darkens and greys.                                         |
| T5  | **Over-white-core test**                        | A vertical wall of 2 loops of transparent CMY recipes plus 2 inner loops of white, versus the same recipes in opaque CMY.                                                                                                                                  | Reflectance photos                                                                                                             | Transparent-over-white is more saturated (gamut about 1.5×), with stripe ΔE ≲ 15 at 0.12 mm.                                                                                                 |
| T6  | **Demo**                                        | A lantern with flat transparent stained-glass panes stacked in blocks inside an opaque mixed-color frame.                                                                                                                                                  | Visual                                                                                                                         | Validates the product story.                                                                                                                                                                 |

---

## 6. Staged implementation plan

0. **No app changes.**
   - Run T1–T4 with hand-made 3MFs.
   - Fit µa, `pint` and surface ridge amplitude for one PETG set.
   - Decide go or no-go on "see-through" versus "translucent" positioning.
1. **Optics and engine.**
   - Extend the filament optics schema (`transparent`, µa/µs, haze, material type).
   - Port Fresnel faces, transmission mode and interface scattering from `tmc.py` into `mc.ts` behind a flag, keeping `legacy` parity tests.
   - Add analytic Beer–Lambert stack and stripe-average fast paths with MC-baked corrections.
2. **Stained-glass panels (flat).**
   - A region type "window" on thin flat or near-flat parts.
   - Solver for block thicknesses of transparent C/M/Y/smoke/clear to hit a target transmitted color at a fixed total thickness.
   - Export as per-layer-range filament assignment, plus a modifier (100 % aligned infill, 0 shells).
3. **Alpha on vertical walls.**
   - A per-region opacity slider for opaque palettes plus one clear filament.
   - Gamut-at-alpha mapping, backing assumption, and a "frosted unless coated" warning.
   - Respect the 3-filament, same-type limit of Bambu mixed filaments, or emit explicit per-layer assignments.
4. **Preview.** `MeshPhysicalMaterial` transmission, attenuation and roughness driven by the model; backlit preview toggle.
5. **Polish.** Purge-volume boosts for clear transitions, infill-behind detection, print-time estimate (count of changes).

---

## 7. Open questions and uncertainty

- **Real optics of transparent dyed PETG.** The µa spectra, side absorptions and bulk µs here are assumptions. The real TD → µ mapping is not published. HueForge's TD meter reads a luminance-like value, and TD 100 is a ceiling, not a measurement.
- **Interface haze `pint` and ridge amplitude for real prints** are unknown. They dominate clarity. T1 and T2 are needed before quoting any see-through number to users.
- **Does interleaving itself worsen clarity?** More interfaces, extra thermal cycles, and re-melt of one filament into another might. Index mismatch between dyed and clear grades is assumed to be zero.
- **Bambu limits.** Can mixed filaments run with "walls only" regions? Can a modifier set 100 % aligned infill on near-flat panes? Do the 2.6.x versions add a transmission calibration? Unverified.
- **Fitted CMYKW parameters are model-effective, not physical.** They were fit under the legacy surface convention. Their transmission predictions (§3.4) are extrapolations from reflectance-only data.
- **Availability of transparent cyan and magenta filament.**
- **The perceptual side.** How visible are 0.24–0.36 mm transparent color stripes at typical viewing distance and under the reeded-glass blur of an uncoated surface? That blur may actually help hide the stripes on vertical walls, which deserves a test (T3).

---

## 8. Files

- **Scripts** (`/tmp/claude-0/-home-claude/c0772a2f-22fb-53b3-9406-0acb0a9f016c/scratchpad/research/transparent/`):
  - Engine: `tmc.py`. Materials: `materials.py`, `fitted.py`.
  - Experiments: `e0_validate.py`, `e0b.py`, `e1_transparent.py`, `e2_opaque_clear.py`, `e3_alpha.py`, `e4_haze.py`, `e5_stripes.py`, `e6_depth.py`.
  - Analysis: `analyze.py`, `table1.py`, `an3.py`, `make_figs.py`.
  - Data: `*.json`.
- **Figures:** `transparent-filaments-figs/fig1_swatches.png`, `fig2_haze.png`, `fig3_opaque_clear.png`, `fig4_depth.png`.

## 9. Sources

- Brunton, Arikan, Urban 2015, _Pushing the Limits of 3D Color Printing: Error Diffusion with Translucent Materials_: https://arxiv.org/abs/1506.02400
- Babaei et al. 2017, _Color contoning for 3D printing_: https://cdfg.mit.edu/pdf/conference/2017-babaei-3d-color-contoning.pdf ; https://history.siggraph.org/?p=102446
- Brunton et al. 2018, _3D Printing Spatially Varying Color and Translucency_: https://history.siggraph.org/?p=100816 ; https://zenodo.org/record/2586149/files/colorAndTranslucency.pdf
- Urban et al., _Redefining A in RGBA: Towards a Standard for Graphical 3D Printing_: https://arxiv.org/abs/1710.00546
- Stratasys PolyJet transparent materials: https://support.stratasys.com/en/materials/polyjet/transparent
- Bambu Lab wiki, transparent PETG: https://wiki.bambulab.com/en/knowledge-sharing/transparent-petg
- Hackaday 2025, printing PETG as transparently as possible: https://hackaday.com/2025/11/29/how-to-print-petg-as-transparently-as-possible
- Snapmaker, clear filament guide: https://www.snapmaker.com/blog/how-to-3d-print-clear-filament/
- Wang et al. 2023, _Effect of slicing parameters on light transmittance of FDM PETG_ (BioResources): https://bioresources.cnr.ncsu.edu/wp-content/uploads/2023/11/BioRes_19_1_500_Wang_J_Effect_Slicing_Param_Light_FDM_3D_Printed_PETG_23056.pdf
- Prusa, HueForge TD values: https://help.prusa3d.com/article/hueforge-filament-transparency-values-and-hexcodes_762314
- Prusa blog, filament transparency: https://blog.prusa3d.com/lets-play-with-filament-transparency-how-to-make-amazing-lifelike-color-photos-with-just-a-simple-color-change_104338/
- Polymaker wiki, HueForge painting (TD definition): https://wiki.polymaker.com/the-basics/applications/hueforge-painting
- QIDI, multi-material color lithophane guide: https://qidi3d.com/blogs/print-lab/multi-material-color-lithophane-printing-guide
- Elegoo, CMYK translucent lithophane: https://www.elegoo.com/blogs/3d-printer-user-guide/print-your-first-full-color-translucent-lithophane-with-cmyk-filament
- Make:, stained glass on Prusa XL: https://makezine.com/article/maker-news/3d-printed-stained-glass-on-the-5-extruder-prusa-xl
- Bambu Studio 2.5.3 release notes (color mixing): https://newreleases.io/project/github/bambulab/BambuStudio/release/v02.05.03.61
- Tom's Hardware on Bambu color mixing: https://www.tomshardware.com/3d-printing/bambu-updates-its-3d-printers-to-print-unique-hues-or-gradients-using-two-or-three-filaments-company-acknowledges-orcaslicer-fullspectrum-fork-as-the-basis-for-the-color-prediction-part-of-the-new-feature
- Third-party guide to Bambu filament mixing (claims unverified): https://boredom-at-work.com/bambu-studio-filament-mixing-guide/
- three.js MeshPhysicalMaterial: https://threejs.org/docs/pages/MeshPhysicalMaterial.html
